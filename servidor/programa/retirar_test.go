package main

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

// servidorFalso simula el servidor de la tienda (versión 3) y la nube.
type servidorFalso struct {
	mu         sync.Mutex
	pendientes int64
	ultimoOK   time.Time
	caido      bool
	retiros    atomic.Int32
	token      string
	nubeCaida  bool
	revocado   bool
}

func (f *servidorFalso) local() *httptest.Server {
	return httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		f.mu.Lock()
		defer f.mu.Unlock()
		if f.caido {
			http.Error(w, "", 503)
			return
		}
		_ = json.NewEncoder(w).Encode(map[string]any{"vinculado": true, "sync": map[string]any{
			"pendientes": f.pendientes, "ultimo_ok": f.ultimoOK.Format(time.RFC3339), "fotos_pendientes": 0, "fotos_error": 0}})
	}))
}

func (f *servidorFalso) nube() *httptest.Server {
	return httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if f.nubeCaida {
			http.Error(w, "", 503)
			return
		}
		var b map[string]string
		_ = json.NewDecoder(r.Body).Decode(&b)
		if r.URL.Path == "/rest/v1/rpc/sync_node_status" {
			if f.revocado {
				w.WriteHeader(403)
				_, _ = w.Write([]byte(`{"code":"42501","message":"Servidor no vinculado o revocado"}`))
				return
			}
			_ = json.NewEncoder(w).Encode(map[string]any{"ok": true})
			return
		}
		if f.revocado {
			_ = json.NewEncoder(w).Encode(map[string]any{"ok": false, "code": "no_vinculado"})
			return
		}
		if r.URL.Path != "/rest/v1/rpc/sync_node_retirar" || r.Header.Get("apikey") != "clave-anon" || b["p_token"] != f.token {
			_ = json.NewEncoder(w).Encode(map[string]any{"ok": false, "code": "no_vinculado"})
			return
		}
		f.retiros.Add(1)
		_ = json.NewEncoder(w).Encode(map[string]any{"ok": true})
	}))
}

func preparar(t *testing.T, f *servidorFalso, conf map[string]any) (opcionesRetiro, func()) {
	t.Helper()
	dir := t.TempDir()
	loc, nub := f.local(), f.nube()
	conf["nube_url"], conf["nube_clave"] = nub.URL, "clave-anon"
	b, _ := json.Marshal(conf)
	if err := os.WriteFile(filepath.Join(dir, "servidor.json"), b, 0o600); err != nil {
		t.Fatal(err)
	}
	return opcionesRetiro{dir: dir, espera: 2 * time.Second, cada: 50 * time.Millisecond, urlLocal: loc.URL}, func() { loc.Close(); nub.Close() }
}

func TestRetiroSinServidor(t *testing.T) {
	r := retirar(context.Background(), opcionesRetiro{dir: t.TempDir()})
	if r.codigo != retiroOK {
		t.Fatalf("sin servidor debe seguir: %+v", r)
	}
}

func TestRetiroEsperaQueSeEnvieTodo(t *testing.T) {
	f := &servidorFalso{pendientes: 3, ultimoOK: time.Now().Add(-time.Hour), token: "tok-1"}
	op, cerrar := preparar(t, f, map[string]any{"token_nodo": "tok-1", "copia_inicial": "x", "nodo_nombre": "PC1"})
	defer cerrar()
	go func() { // el servidor envía lo pendiente un momento después
		time.Sleep(300 * time.Millisecond)
		f.mu.Lock()
		f.pendientes, f.ultimoOK = 0, time.Now().Add(time.Second)
		f.mu.Unlock()
	}()
	r := retirar(context.Background(), op)
	if r.codigo != retiroOK || f.retiros.Load() != 1 {
		t.Fatalf("debió retirarse al quedar todo enviado: %+v retiros=%d", r, f.retiros.Load())
	}
	f.mu.Lock()
	f.caido = true // el instalador ya quitó el servicio
	f.mu.Unlock()
	if r := retirar(context.Background(), op); r.codigo != retiroOK || f.retiros.Load() != 1 {
		t.Fatalf("instalar de nuevo después del retiro no debe fallar: %+v", r)
	}
}

func TestRetiroNoSeHaceConPendientes(t *testing.T) {
	f := &servidorFalso{pendientes: 5, ultimoOK: time.Now().Add(time.Second), token: "tok-1"}
	op, cerrar := preparar(t, f, map[string]any{"token_nodo": "tok-1", "copia_inicial": "x"})
	defer cerrar()
	r := retirar(context.Background(), op)
	if r.codigo != retiroPendientes || f.retiros.Load() != 0 {
		t.Fatalf("con cambios sin enviar no se retira: %+v", r)
	}
}

func TestRetiroYaRevocadoDesdeLaNube(t *testing.T) {
	// Revocado por la dueña: nunca va a sincronizar; el instalador sigue sin esperar.
	f := &servidorFalso{pendientes: 2, ultimoOK: time.Now().Add(-time.Hour), token: "tok-1", revocado: true}
	op, cerrar := preparar(t, f, map[string]any{"token_nodo": "tok-1", "copia_inicial": "x"})
	defer cerrar()
	op.espera = time.Minute
	t0 := time.Now()
	r := retirar(context.Background(), op)
	if r.codigo != retiroOK || time.Since(t0) > 5*time.Second {
		t.Fatalf("ya revocado debe seguir enseguida: %+v (%s)", r, time.Since(t0))
	}
	if _, err := os.Stat(filepath.Join(op.dir, archivoRetirado)); err != nil {
		t.Fatal("debe quedar la marca de retiro")
	}
}

func TestRetiroExigeSincronizacionNueva(t *testing.T) {
	// 0 pendientes pero la última sincronización es vieja (sin internet): no se sabe si la nube lo tiene todo.
	f := &servidorFalso{pendientes: 0, ultimoOK: time.Now().Add(-48 * time.Hour), token: "tok-1"}
	op, cerrar := preparar(t, f, map[string]any{"token_nodo": "tok-1", "copia_inicial": "x"})
	defer cerrar()
	r := retirar(context.Background(), op)
	if r.codigo != retiroPendientes || f.retiros.Load() != 0 {
		t.Fatalf("sin sincronización reciente no se retira: %+v", r)
	}
}

func TestRetiroServidorCaido(t *testing.T) {
	f := &servidorFalso{caido: true, token: "tok-1"}
	op, cerrar := preparar(t, f, map[string]any{"token_nodo": "tok-1", "copia_inicial": "x"})
	defer cerrar()
	intentos := 0
	op.iniciar = func() error { intentos++; return nil }
	r := retirar(context.Background(), op)
	if r.codigo != retiroNoResponde || f.retiros.Load() != 0 || intentos != 1 {
		t.Fatalf("servidor que no responde: no se retira (intenta arrancarlo una vez): %+v intentos=%d", r, intentos)
	}
}

func TestRetiroNubeSinInternet(t *testing.T) {
	f := &servidorFalso{pendientes: 0, ultimoOK: time.Now().Add(time.Second), token: "tok-1", nubeCaida: true}
	op, cerrar := preparar(t, f, map[string]any{"token_nodo": "tok-1", "copia_inicial": "x"})
	defer cerrar()
	r := retirar(context.Background(), op)
	if r.codigo != retiroNubeNoAvisa {
		t.Fatalf("si la nube no recibe el retiro, no se sigue: %+v", r)
	}
}

func TestRetiroSinVincular(t *testing.T) {
	f := &servidorFalso{caido: true}
	op, cerrar := preparar(t, f, map[string]any{})
	defer cerrar()
	if r := retirar(context.Background(), op); r.codigo != retiroOK {
		t.Fatalf("un servidor nunca vinculado no tiene nada que enviar: %+v", r)
	}
}

func TestAbrirSinInternetLaPrimeraVez(t *testing.T) {
	dir := t.TempDir()
	t.Setenv(envCarpeta, dir)
	t.Setenv(envRevisar, "http://127.0.0.1:1/version.json")
	abrir() // sin internet y sin haber abierto nunca: solo avisa (fuera de Windows, sin reintentar)
	if _, err := os.Stat(filepath.Join(dir, marcaAbierto)); err == nil {
		t.Fatal("no debió marcarse como abierto")
	}
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {}))
	defer srv.Close()
	t.Setenv(envRevisar, srv.URL)
	abrir()
	if _, err := os.Stat(filepath.Join(dir, marcaAbierto)); err != nil {
		t.Fatal("con internet debió quedar marcado")
	}
}
