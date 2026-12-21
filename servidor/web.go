package main

import (
	"context"
	"encoding/json"
	"fmt"
	"html"
	"io"
	"net"
	"net/http"
	"net/http/httputil"
	"net/url"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"strings"
	"time"
)

type servidor struct {
	rutas  Rutas
	cfg    *configStore
	auth   *authService
	fn     *funciones
	rest   *httputil.ReverseProxy
	copia  *copiador
	sync   *sincronizador
	inicio time.Time

	primera   *primera
	respaldos *respaldador
	version   *verificador
}

func newRestProxy(port int) *httputil.ReverseProxy {
	target, _ := url.Parse(fmt.Sprintf("http://127.0.0.1:%d", port))
	p := httputil.NewSingleHostReverseProxy(target)
	base := p.Director
	p.Director = func(r *http.Request) {
		base(r)
		r.URL.Path = strings.TrimPrefix(r.URL.Path, "/rest/v1")
		if r.URL.Path == "" {
			r.URL.Path = "/"
		}
		r.Header.Del("apikey")
		r.Host = target.Host
	}
	p.ErrorHandler = func(w http.ResponseWriter, r *http.Request, err error) {
		writeJSON(w, 503, map[string]any{"message": "La base de datos de la tienda no responde; intente de nuevo en unos segundos"})
	}
	return p
}

func (s *servidor) routes() http.Handler {
	mux := http.NewServeMux()
	mux.Handle("/rest/v1/", s.rest)
	mux.Handle("/auth/v1/", s.auth)
	mux.Handle("/functions/v1/", s.fn)
	mux.HandleFunc("/storage/v1/", s.storage)
	mux.HandleFunc("/servidor/", s.panel)
	mux.HandleFunc("/", s.app)
	return securityHeaders(mux)
}

func securityHeaders(h http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Referrer-Policy", "same-origin")
		w.Header().Set("X-Frame-Options", "SAMEORIGIN")
		h.ServeHTTP(w, r)
	})
}

// ---------------------------------------------------------------- aplicación

// rutaApp limpia la ruta pedida («/», «/assets/x.js») a una relativa con «/». Usa path y no
// filepath: en Windows filepath.Clean("/") da «\» y la página de inicio respondía 404.
func rutaApp(urlPath string) string {
	return strings.TrimPrefix(path.Clean("/"+urlPath), "/")
}

func (s *servidor) app(w http.ResponseWriter, r *http.Request) {
	c := s.cfg.get()
	p := rutaApp(r.URL.Path)
	if p == "" || p == "index.html" {
		if c.TokenNodo == "" || c.CopiaInicial == "" {
			http.Redirect(w, r, "/servidor/", http.StatusFound)
			return
		}
		b, err := os.ReadFile(filepath.Join(s.rutas.App, "index.html"))
		if err != nil {
			http.Error(w, "Faltan los archivos del sistema", 500)
			return
		}
		cfg, _ := json.Marshal(map[string]any{
			"anonKey": anonKey(s.auth.secret), "empresa": c.EmpresaNombre, "nodo": c.NodoNombre, "nodoId": c.NodoID,
		})
		inject := `<script>window.__MONTEMART_SERVIDOR__=Object.assign(` + string(cfg) + `,{url:location.origin})</script>`
		page := strings.Replace(string(b), "<head>", "<head>"+inject, 1)
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		w.Header().Set("Cache-Control", "no-cache")
		_, _ = io.WriteString(w, page)
		return
	}
	if strings.HasPrefix(p, "descargas/") {
		http.NotFound(w, r)
		return
	}
	full := filepath.Join(s.rutas.App, filepath.FromSlash(p))
	if st, err := os.Stat(full); err != nil || st.IsDir() {
		http.NotFound(w, r)
		return
	}
	if strings.HasPrefix(p, "assets/") {
		w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
	} else {
		w.Header().Set("Cache-Control", "no-cache")
	}
	http.ServeFile(w, r, full)
}

// ---------------------------------------------------------------- imágenes

var objPath = regexp.MustCompile(`^[0-9a-fA-F-]{36}/[A-Za-z0-9._-]{1,120}$`)

func (s *servidor) imagesDir() string { return filepath.Join(s.rutas.Datos, "imagenes") }

// storage atiende lo que usa la app: subir, borrar y ver imágenes de productos.
// Mismas reglas que las políticas de la nube: carpeta = empresa, permiso productos.editar.
func (s *servidor) storage(w http.ResponseWriter, r *http.Request) {
	p := strings.TrimPrefix(r.URL.Path, "/storage/v1/object/")
	if strings.HasPrefix(p, "public/product-images/") && r.Method == http.MethodGet {
		name := strings.TrimPrefix(p, "public/product-images/")
		if !objPath.MatchString(name) {
			http.NotFound(w, r)
			return
		}
		w.Header().Set("Cache-Control", "public, max-age=31536000")
		http.ServeFile(w, r, filepath.Join(s.imagesDir(), filepath.FromSlash(name)))
		return
	}
	claims, ok := s.auth.claims(r)
	if !ok {
		writeJSON(w, 401, map[string]any{"statusCode": "401", "error": "Unauthorized", "message": "Sesión no válida"})
		return
	}
	canEdit := func(name string) bool {
		var allowed bool
		err := s.auth.pool.QueryRow(r.Context(), `select allowed from local_srv.puede_editar_imagen($1::uuid, $2)`, claims["sub"], name).Scan(&allowed)
		return err == nil && allowed
	}
	switch {
	case strings.HasPrefix(p, "product-images/") && (r.Method == http.MethodPost || r.Method == http.MethodPut):
		name := strings.TrimPrefix(p, "product-images/")
		if !objPath.MatchString(name) || !canEdit(name) {
			writeJSON(w, 403, map[string]any{"statusCode": "403", "error": "Unauthorized", "message": "No tiene permiso para subir imágenes"})
			return
		}
		full := filepath.Join(s.imagesDir(), filepath.FromSlash(name))
		_ = os.MkdirAll(filepath.Dir(full), 0o755)
		f, err := os.Create(full)
		if err != nil {
			writeJSON(w, 500, map[string]any{"message": err.Error()})
			return
		}
		_, err = io.Copy(f, io.LimitReader(r.Body, 2<<20))
		f.Close()
		if err != nil {
			writeJSON(w, 500, map[string]any{"message": err.Error()})
			return
		}
		writeJSON(w, 200, map[string]any{"Key": "product-images/" + name, "Id": name})
	case p == "product-images" && r.Method == http.MethodDelete:
		var body struct{ Prefixes []string }
		_ = json.NewDecoder(r.Body).Decode(&body)
		out := []map[string]any{}
		for _, name := range body.Prefixes {
			if objPath.MatchString(name) && canEdit(name) {
				_ = os.Remove(filepath.Join(s.imagesDir(), filepath.FromSlash(name)))
				out = append(out, map[string]any{"name": name})
			}
		}
		writeJSON(w, 200, out)
	default:
		writeJSON(w, 404, map[string]any{"message": "No disponible en el servidor local"})
	}
}

// ---------------------------------------------------------------- panel del servidor

func isLocalRequest(r *http.Request) bool {
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		return false
	}
	ip := net.ParseIP(host)
	return ip != nil && ip.IsLoopback()
}

func lanAddresses(port int) []string {
	var out []string
	addrs, _ := net.InterfaceAddrs()
	for _, a := range addrs {
		if n, ok := a.(*net.IPNet); ok && n.IP.To4() != nil && !n.IP.IsLoopback() && n.IP.IsPrivate() {
			out = append(out, fmt.Sprintf("http://%s:%d", n.IP, port))
		}
	}
	return out
}

func (s *servidor) estado(ctx context.Context) map[string]any {
	c := s.cfg.get()
	st := map[string]any{
		"vinculado": c.TokenNodo != "", "empresa": c.EmpresaNombre, "nodo": c.NodoNombre,
		"copia_inicial": c.CopiaInicial, "direcciones": lanAddresses(c.Puerto), "copiando": s.copia.estado(),
		"version": version, "en_marcha_desde": s.inicio.Format(time.RFC3339),
	}
	if c.CopiaInicial != "" {
		st["sync"] = s.sync.estadoSync(ctx)
		st["respaldos"] = s.respaldos.estado()
	}
	st["actualizacion"] = s.version.estado(s.rutas)
	st["configuracion"] = s.primera.estado()
	return st
}

func (s *servidor) panel(w http.ResponseWriter, r *http.Request) {
	switch r.URL.Path {
	case "/servidor/api/estado":
		writeJSON(w, 200, s.estado(r.Context()))
		return
	case "/servidor/api/vincular":
		if r.Method != http.MethodPost {
			http.Error(w, "Método no permitido", 405)
			return
		}
		if !isLocalRequest(r) {
			writeJSON(w, 403, map[string]any{"ok": false, "message": "La vinculación solo se hace desde la computadora servidor"})
			return
		}
		var body struct {
			Codigo string `json:"codigo"`
		}
		_ = json.NewDecoder(r.Body).Decode(&body)
		if err := s.copia.vincularYCopiar(body.Codigo); err != nil {
			writeJSON(w, 400, map[string]any{"ok": false, "message": err.Error()})
			return
		}
		s.sync.ahora()
		writeJSON(w, 200, map[string]any{"ok": true})
		return
	case "/servidor/api/configurar":
		if r.Method != http.MethodPost {
			http.Error(w, "Método no permitido", 405)
			return
		}
		if !isLocalRequest(r) {
			writeJSON(w, 403, map[string]any{"ok": false, "message": "La configuración solo se hace desde la computadora principal"})
			return
		}
		var ped pedidoPrimera
		_ = json.NewDecoder(io.LimitReader(r.Body, 4096)).Decode(&ped)
		e := s.primera.configurar(ped)
		writeJSON(w, 200, map[string]any{"ok": e.Estado == "listo", "configuracion": e})
		return
	case "/servidor/api/respaldar", "/servidor/api/copia-externa", "/servidor/api/actualizar":
		if r.Method != http.MethodPost {
			http.Error(w, "Método no permitido", 405)
			return
		}
		if !isLocalRequest(r) {
			writeJSON(w, 403, map[string]any{"ok": false, "message": "Esto solo se hace desde la computadora servidor"})
			return
		}
		s.panelAccion(w, r)
		return
	case "/servidor/", "/servidor":
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		w.Header().Set("Cache-Control", "no-store")
		_, _ = io.WriteString(w, strings.ReplaceAll(panelHTML, "{{LOCAL}}", fmt.Sprint(isLocalRequest(r))))
		return
	}
	http.NotFound(w, r)
}

var _ = html.EscapeString

// panelAccion: botones del panel (solo desde la computadora servidor).
func (s *servidor) panelAccion(w http.ResponseWriter, r *http.Request) {
	switch r.URL.Path {
	case "/servidor/api/respaldar":
		if s.cfg.get().CopiaInicial == "" {
			writeJSON(w, 400, map[string]any{"ok": false, "message": "Primero vincule el servidor"})
			return
		}
		archivo, err := s.respaldos.respaldar(tipoManual)
		if err != nil {
			writeJSON(w, 500, map[string]any{"ok": false, "message": err.Error()})
			return
		}
		writeJSON(w, 200, map[string]any{"ok": true, "archivo": filepath.Base(archivo)})
	case "/servidor/api/copia-externa":
		var body struct {
			Carpeta string `json:"carpeta"`
		}
		_ = json.NewDecoder(io.LimitReader(r.Body, 4096)).Decode(&body)
		dir := strings.TrimSpace(body.Carpeta)
		if dir != "" {
			if !filepath.IsAbs(dir) {
				writeJSON(w, 400, map[string]any{"ok": false, "message": "Escriba la ruta completa de la carpeta (por ejemplo E:\\)"})
				return
			}
			if st, err := os.Stat(dir); err != nil || !st.IsDir() {
				writeJSON(w, 400, map[string]any{"ok": false, "message": "No se encuentra esa carpeta o unidad"})
				return
			}
		}
		if err := s.cfg.update(func(k *Config) { k.CopiaExterna = dir }); err != nil {
			writeJSON(w, 500, map[string]any{"ok": false, "message": err.Error()})
			return
		}
		writeJSON(w, 200, map[string]any{"ok": true})
	case "/servidor/api/actualizar":
		if err := os.WriteFile(filepath.Join(s.rutas.Datos, archivoActualizarAhora), []byte(time.Now().Format(time.RFC3339)), 0o600); err != nil {
			writeJSON(w, 500, map[string]any{"ok": false, "message": err.Error()})
			return
		}
		writeJSON(w, 200, map[string]any{"ok": true, "message": "Se instalará en los próximos 15 minutos"})
	}
}
