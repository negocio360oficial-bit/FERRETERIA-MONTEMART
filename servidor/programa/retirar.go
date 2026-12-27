package main

// Retiro del servidor de la tienda (versión 3) al pasar al programa liviano.
//
// Lo ejecuta el instalador (como administrador) ANTES de tocar nada:
//  1. Lee la configuración del servidor (<ProgramData>\MonteMart Servidor\servidor.json).
//  2. Pregunta al servidor (127.0.0.1) cuántos cambios le faltan por enviar y espera a que
//     sean 0 con una sincronización con la nube hecha DESPUÉS de empezar a esperar (si el
//     servicio está detenido, lo intenta arrancar).
//  3. Avisa a la nube con su token (sync_node_retirar): queda revocado y deja de bloquear las
//     operaciones en la nube.
//
// Si algo falla, no se retira nada y el instalador se detiene sin cambiar la computadora.
// Los datos del servidor (base de datos y respaldos) NUNCA se borran: quedan en ProgramData.

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"
)

// archivoRetirado: marca en la carpeta de datos (volver a instalar no lo vuelve a revisar).
const archivoRetirado = "retirado.json"

const (
	retiroOK          = 0
	retiroPendientes  = 2 // le quedan cambios sin enviar (sin internet)
	retiroNoResponde  = 3 // el servidor no arranca: no se puede saber qué le falta enviar
	retiroNubeNoAvisa = 4 // todo enviado, pero la nube no recibió el retiro (sin internet)
)

type configServidor struct {
	Puerto       int    `json:"puerto"`
	NubeURL      string `json:"nube_url"`
	NubeClave    string `json:"nube_clave"`
	TokenNodo    string `json:"token_nodo"`
	NodoNombre   string `json:"nodo_nombre"`
	CopiaInicial string `json:"copia_inicial"`
}

type estadoServidor struct {
	Vinculado bool   `json:"vinculado"`
	Version   string `json:"version"`
	Sync      *struct {
		UltimoOK        string `json:"ultimo_ok"`
		Error           string `json:"error"`
		Pendientes      int64  `json:"pendientes"`
		Errores         int64  `json:"errores"`
		FotosPendientes int64  `json:"fotos_pendientes"`
		FotosError      int64  `json:"fotos_error"`
	} `json:"sync"`
}

type opcionesRetiro struct {
	dir      string
	espera   time.Duration
	cada     time.Duration // pruebas: más rápido
	iniciar  func() error  // arrancar el servicio si no responde
	log      func(string)
	cliente  *http.Client
	urlLocal string // pruebas
}

type resultadoRetiro struct {
	codigo  int
	mensaje string
	detalle []string
}

func carpetaServidor() string {
	base := os.Getenv("ProgramData")
	if base == "" {
		base = `C:\ProgramData`
	}
	return filepath.Join(base, "MonteMart Servidor")
}

func retirar(ctx context.Context, op opcionesRetiro) resultadoRetiro {
	r := resultadoRetiro{}
	logf := func(f string, a ...any) {
		s := fmt.Sprintf(f, a...)
		r.detalle = append(r.detalle, time.Now().Format("15:04:05")+" "+s)
		if op.log != nil {
			op.log(s)
		}
	}
	if op.cliente == nil {
		op.cliente = &http.Client{Timeout: 20 * time.Second}
	}
	if op.cada == 0 {
		op.cada = 3 * time.Second
	}
	if _, err := os.Stat(filepath.Join(op.dir, archivoRetirado)); err == nil {
		r.mensaje = "El servidor de la tienda de esta computadora ya se había retirado."
		return r
	}
	b, err := os.ReadFile(filepath.Join(op.dir, "servidor.json"))
	if os.IsNotExist(err) {
		r.mensaje = "Esta computadora no tiene servidor de la tienda: no hay nada que retirar."
		return r
	}
	if err != nil {
		r.codigo, r.mensaje = retiroNoResponde, "No se pudo leer la configuración del servidor de la tienda: "+err.Error()
		return r
	}
	var c configServidor
	if err := json.Unmarshal(b, &c); err != nil {
		r.codigo, r.mensaje = retiroNoResponde, "La configuración del servidor de la tienda está dañada: "+err.Error()
		return r
	}
	if c.TokenNodo == "" {
		r.mensaje = "El servidor de la tienda nunca se vinculó a la empresa: no tiene nada que enviar."
		return r
	}
	if c.Puerto == 0 {
		c.Puerto = 8080
	}
	local := op.urlLocal
	if local == "" {
		local = fmt.Sprintf("http://127.0.0.1:%d", c.Puerto)
	}

	if c.CopiaInicial != "" {
		// Si la dueña ya lo revocó desde la nube, no puede enviar nada más: esperar no sirve.
		if _, err := llamarNube(ctx, op.cliente, c, "sync_node_status", map[string]any{"p_token": c.TokenNodo}); err != nil && strings.Contains(err.Error(), "42501") {
			logf("La nube ya había revocado este servidor: lo que no haya enviado ya no puede llegar (sus datos quedan en esta computadora).")
			goto avisar
		}
		logf("Revisando que el servidor de la tienda («%s») haya enviado todo a la nube…", c.NodoNombre)
		inicio := time.Now().Add(-time.Second)
		limite := time.Now().Add(op.espera)
		iniciado, buenos := false, 0
		var ultimo string
		for {
			st, err := leerEstado(ctx, op.cliente, local)
			switch {
			case err != nil:
				ultimo = "el servidor no responde (" + err.Error() + ")"
				if !iniciado && op.iniciar != nil {
					iniciado = true
					logf("El servidor no responde: se intenta arrancar.")
					if e := op.iniciar(); e != nil {
						logf("No arrancó: %v", e)
					}
				}
				buenos = 0
			case st.Sync == nil:
				ultimo, buenos = "el servidor aún no da el estado de la sincronización", 0
			default:
				s := st.Sync
				ok, _ := time.Parse(time.RFC3339, s.UltimoOK)
				fotos := s.FotosPendientes - s.FotosError
				ultimo = fmt.Sprintf("%d cambios y %d fotos por enviar; última vez al día: %s", s.Pendientes, fotos, s.UltimoOK)
				if s.Error != "" {
					ultimo += "; " + s.Error
				}
				if s.Pendientes == 0 && fotos <= 0 && !ok.IsZero() && ok.After(inicio) {
					// Dos lecturas seguidas iguales, para no cortar justo cuando entra una venta.
					if buenos++; buenos >= 2 {
						if s.Errores > 0 {
							logf("Aviso: %d cambios fueron rechazados por la nube antes; quedan guardados en esta computadora.", s.Errores)
						}
						if s.FotosError > 0 {
							logf("Aviso: %d fotos no se pudieron enviar; quedan guardadas en esta computadora.", s.FotosError)
						}
						logf("Todo enviado: %s.", ultimo)
						goto avisar
					}
				} else {
					buenos = 0
				}
			}
			if time.Now().After(limite) {
				logf("Último estado: %s", ultimo)
				if err != nil || strings.HasPrefix(ultimo, "el servidor") {
					r.codigo = retiroNoResponde
					r.mensaje = "No se pudo comprobar qué le falta enviar al servidor de la tienda de esta computadora (" + ultimo + ").\n\n" +
						"No se cambió nada. Reinicie la computadora y vuelva a ejecutar el instalador. Si sigue igual, llame a soporte."
				} else {
					r.codigo = retiroPendientes
					r.mensaje = "El servidor de la tienda de esta computadora todavía tiene cosas sin enviar a la nube (" + ultimo + ").\n\n" +
						"No se cambió nada: siga trabajando como siempre. Conecte la computadora a internet y vuelva a ejecutar el instalador."
				}
				return r
			}
			select {
			case <-ctx.Done():
				r.codigo, r.mensaje = retiroPendientes, "Se canceló la espera."
				return r
			case <-time.After(op.cada):
			}
		}
	}

avisar:
	logf("Avisando a la nube que este servidor se retira…")
	res, err := llamarNube(ctx, op.cliente, c, "sync_node_retirar", map[string]any{"p_token": c.TokenNodo, "p_motivo": "paso al programa sin servidor (instalador)"})
	if err != nil {
		r.codigo = retiroNubeNoAvisa
		r.mensaje = "Todo estaba enviado, pero no se pudo avisar a la nube (" + err.Error() + ").\n\nNo se cambió nada. Revise el internet y vuelva a ejecutar el instalador."
		return r
	}
	if ok, _ := res["ok"].(bool); !ok && res["code"] != "no_vinculado" {
		r.codigo = retiroNubeNoAvisa
		r.mensaje = fmt.Sprintf("La nube no aceptó el retiro: %v.\n\nNo se cambió nada. Llame a soporte.", res["message"])
		return r
	}
	r.mensaje = "Servidor de la tienda retirado: todo lo que tenía ya está en la nube. Sus datos se conservan en " + op.dir + "."
	marca, _ := json.Marshal(map[string]string{"retirado": time.Now().Format(time.RFC3339), "nodo": c.NodoNombre})
	_ = os.WriteFile(filepath.Join(op.dir, archivoRetirado), marca, 0o644)
	logf("%s", r.mensaje)
	return r
}

func leerEstado(ctx context.Context, cl *http.Client, base string) (*estadoServidor, error) {
	ctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	req, _ := http.NewRequestWithContext(ctx, http.MethodGet, base+"/servidor/api/estado", nil)
	res, err := cl.Do(req)
	if err != nil {
		return nil, err
	}
	defer res.Body.Close()
	if res.StatusCode != 200 {
		return nil, fmt.Errorf("respuesta %d", res.StatusCode)
	}
	var st estadoServidor
	if err := json.NewDecoder(io.LimitReader(res.Body, 1<<20)).Decode(&st); err != nil {
		return nil, err
	}
	return &st, nil
}

func llamarNube(ctx context.Context, cl *http.Client, c configServidor, fn string, args map[string]any) (map[string]any, error) {
	if c.NubeURL == "" || c.NubeClave == "" {
		return nil, fmt.Errorf("falta la dirección de la nube en la configuración")
	}
	body, _ := json.Marshal(args)
	req, _ := http.NewRequestWithContext(ctx, http.MethodPost, strings.TrimRight(c.NubeURL, "/")+"/rest/v1/rpc/"+fn, bytes.NewReader(body))
	req.Header.Set("apikey", c.NubeClave)
	req.Header.Set("Authorization", "Bearer "+c.NubeClave)
	req.Header.Set("Content-Type", "application/json")
	res, err := cl.Do(req)
	if err != nil {
		return nil, err
	}
	defer res.Body.Close()
	b, _ := io.ReadAll(io.LimitReader(res.Body, 1<<20))
	if res.StatusCode >= 300 {
		return nil, fmt.Errorf("la nube respondió %d: %s", res.StatusCode, strings.TrimSpace(string(b)))
	}
	var out map[string]any
	if err := json.Unmarshal(b, &out); err != nil {
		return nil, fmt.Errorf("respuesta de la nube no válida")
	}
	return out, nil
}

// guardarRegistro deja lo que pasó en <datos>\registros\retiro.log (para soporte).
func guardarRegistro(dir string, r resultadoRetiro) {
	p := filepath.Join(dir, "registros")
	if _, err := os.Stat(p); err != nil {
		return
	}
	f, err := os.OpenFile(filepath.Join(p, "retiro.log"), os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0o644)
	if err != nil {
		return
	}
	defer f.Close()
	fmt.Fprintf(f, "=== %s (programa %s), código %d\n%s\n%s\n", time.Now().Format(time.RFC3339), version, r.codigo,
		strings.Join(r.detalle, "\n"), r.mensaje)
}
