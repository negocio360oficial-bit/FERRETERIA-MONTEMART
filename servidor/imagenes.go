package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"
)

// Fotos de productos entre la tienda y la nube (en cada ciclo de sincronización,
// después de enviar los cambios, así la nube ya conoce el producto):
//   - Si un producto usa una foto que la tienda no tiene, se descarga del
//     depósito público de la nube (product-images).
//   - Si la tienda tiene la foto y aún no consta en la nube, se sube con la
//     función «sync-imagen» de la nube (token del servidor; la nube verifica).
//
// local_srv.imagenes_nube anota cada foto ya igualada ('ok'), las que no se
// pudieron igualar ('error', se reintentan cada vez más espaciado) y las que
// no corresponde subir ('omitida').
const (
	loteImagenes   = 100
	maxBytesImagen = 512 * 1024 // límite del depósito de la nube
)

func (s *sincronizador) imagenesDir() string { return filepath.Join(s.datos, "imagenes") }

// tipoImagen reconoce el contenido (no confía en la extensión).
func tipoImagen(b []byte) string {
	switch {
	case len(b) >= 12 && string(b[0:4]) == "RIFF" && string(b[8:12]) == "WEBP":
		return "image/webp"
	case len(b) >= 3 && b[0] == 0xff && b[1] == 0xd8 && b[2] == 0xff:
		return "image/jpeg"
	case len(b) >= 8 && string(b[0:4]) == "\x89PNG":
		return "image/png"
	}
	return ""
}

var errSinConexion = errors.New("no hay conexión con la nube")

func (s *sincronizador) imagenes(ctx context.Context) error {
	rows, err := s.cop.pool.Query(ctx, `
	  select distinct p.image_url
	    from public.products p
	    left join local_srv.imagenes_nube i on i.path = p.image_url
	   where p.image_url ~ ('^' || p.company_id::text || '/[A-Za-z0-9_-]{1,80}\.(webp|jpg|jpeg|png)$')
	     and (i.path is null or (i.estado = 'error' and i.reintentar < now()))
	   limit $1`, loteImagenes)
	if err != nil {
		return err
	}
	var pendientes []string
	for rows.Next() {
		var p string
		if rows.Scan(&p) == nil && objPath.MatchString(p) {
			pendientes = append(pendientes, p)
		}
	}
	rows.Close()
	for _, p := range pendientes {
		full := filepath.Join(s.imagenesDir(), filepath.FromSlash(p))
		var estado, msg string
		if _, err := os.Stat(full); err == nil {
			estado, msg, err = s.subirImagen(ctx, p, full)
			if err != nil {
				return err
			}
		} else {
			estado, msg, err = s.bajarImagen(ctx, p, full)
			if err != nil {
				return err
			}
		}
		if _, err := s.cop.pool.Exec(ctx, `
		  insert into local_srv.imagenes_nube(path, estado, error, intentos, reintentar, actualizado)
		  values ($1, $2, nullif($3, ''), case when $2 = 'error' then 1 else 0 end, now() + interval '5 minutes', now())
		  on conflict (path) do update set estado = excluded.estado, error = excluded.error, actualizado = now(),
		    intentos = case when excluded.estado = 'error' then local_srv.imagenes_nube.intentos + 1 else 0 end,
		    reintentar = now() + least(local_srv.imagenes_nube.intentos + 1, 12) * interval '5 minutes'`, p, estado, msg); err != nil {
			return err
		}
		if estado == "error" {
			log.Printf("Foto %s: %s", p, msg)
		}
	}
	s.limpiarImagenes(ctx)
	return nil
}

func (s *sincronizador) bajarImagen(ctx context.Context, path, full string) (string, string, error) {
	cfg := s.cop.cfg.get()
	req, _ := http.NewRequestWithContext(ctx, http.MethodGet, strings.TrimRight(cfg.NubeURL, "/")+"/storage/v1/object/public/product-images/"+path, nil)
	res, err := s.cop.http.Do(req)
	if err != nil {
		return "", "", fmt.Errorf("%w: %v", errSinConexion, err)
	}
	defer res.Body.Close()
	if res.StatusCode != 200 {
		return "error", fmt.Sprintf("la nube no tiene la foto (%d)", res.StatusCode), nil
	}
	b, err := io.ReadAll(io.LimitReader(res.Body, maxBytesImagen+1))
	if err != nil {
		return "", "", fmt.Errorf("%w: %v", errSinConexion, err)
	}
	if len(b) > maxBytesImagen || tipoImagen(b) == "" {
		return "error", "lo descargado no es una imagen válida", nil
	}
	if err := os.MkdirAll(filepath.Dir(full), 0o755); err != nil {
		return "error", err.Error(), nil
	}
	if err := os.WriteFile(full+".parcial", b, 0o644); err != nil {
		return "error", err.Error(), nil
	}
	if err := os.Rename(full+".parcial", full); err != nil {
		return "error", err.Error(), nil
	}
	return "ok", "", nil
}

func (s *sincronizador) subirImagen(ctx context.Context, path, full string) (string, string, error) {
	b, err := os.ReadFile(full)
	if err != nil {
		return "error", err.Error(), nil
	}
	tipo := tipoImagen(b)
	if tipo == "" || len(b) > maxBytesImagen {
		return "omitida", "el archivo no es una imagen válida o pasa de 512 KB", nil
	}
	cfg := s.cop.cfg.get()
	req, _ := http.NewRequestWithContext(ctx, http.MethodPost, strings.TrimRight(cfg.NubeURL, "/")+"/functions/v1/sync-imagen", bytes.NewReader(b))
	req.Header.Set("Content-Type", tipo)
	req.Header.Set("apikey", cfg.NubeClave)
	if !strings.HasPrefix(cfg.NubeClave, "sb_") {
		req.Header.Set("Authorization", "Bearer "+cfg.NubeClave)
	}
	req.Header.Set("x-montemart-nodo", cfg.TokenNodo)
	req.Header.Set("x-montemart-ruta", path)
	res, err := s.cop.http.Do(req)
	if err != nil {
		return "", "", fmt.Errorf("%w: %v", errSinConexion, err)
	}
	defer res.Body.Close()
	var r struct {
		OK      bool   `json:"ok"`
		Motivo  string `json:"motivo"`
		Message string `json:"message"`
	}
	_ = json.NewDecoder(io.LimitReader(res.Body, 1<<16)).Decode(&r)
	switch {
	case r.OK:
		return "ok", "", nil
	case res.StatusCode == 401:
		return "", "", errors.New("servidor no vinculado o revocado")
	case r.Motivo == "ruta" || r.Motivo == "tipo" || r.Motivo == "tamano":
		return "omitida", r.Message, nil
	case r.Message != "":
		return "error", r.Message, nil // p. ej. el producto aún no llega a la nube: se reintenta
	default:
		return "error", fmt.Sprintf("la nube respondió %d", res.StatusCode), nil
	}
}

// limpiarImagenes borra (una vez por hora) las fotos de la tienda que ningún
// producto usa desde hace más de un día (las reemplazadas en la nube).
func (s *sincronizador) limpiarImagenes(ctx context.Context) {
	if time.Since(s.ultimaLimpiezaImg) < time.Hour {
		return
	}
	s.ultimaLimpiezaImg = time.Now()
	usadas := map[string]bool{}
	rows, err := s.cop.pool.Query(ctx, `select image_url from public.products where image_url is not null`)
	if err != nil {
		return
	}
	for rows.Next() {
		var p string
		if rows.Scan(&p) == nil {
			usadas[p] = true
		}
	}
	rows.Close()
	if rows.Err() != nil {
		return
	}
	dirs, _ := os.ReadDir(s.imagenesDir())
	for _, d := range dirs {
		if !d.IsDir() {
			continue
		}
		files, _ := os.ReadDir(filepath.Join(s.imagenesDir(), d.Name()))
		for _, f := range files {
			name := d.Name() + "/" + f.Name()
			info, err := f.Info()
			if err != nil || f.IsDir() || usadas[name] || time.Since(info.ModTime()) < 24*time.Hour {
				continue
			}
			if objPath.MatchString(name) || strings.HasSuffix(name, ".parcial") {
				_ = os.Remove(filepath.Join(s.imagenesDir(), d.Name(), f.Name()))
			}
		}
	}
}
