package main

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestVersionMayor(t *testing.T) {
	casos := []struct {
		a, b string
		ok   bool
	}{
		{"1.2.0", "1.1.9", true}, {"1.10.0", "1.9.0", true}, {"2.0.0", "1.99.99", true},
		{"1.1.0", "1.1.0", false}, {"1.0.9", "1.1.0", false}, {"x", "1.0.0", false},
		{"1.0.0", "desarrollo", true}, {"1.0", "0.9.0", false},
	}
	for _, c := range casos {
		if got := versionMayor(c.a, c.b); got != c.ok {
			t.Errorf("versionMayor(%q, %q) = %v", c.a, c.b, got)
		}
	}
}

func TestVentanaNocturna(t *testing.T) {
	for h, ok := range map[int]bool{21: false, 22: true, 23: true, 0: true, 5: true, 6: false, 12: false} {
		if got := ventanaNocturna(time.Date(2026, 12, 20, h, 30, 0, 0, time.Local)); got != ok {
			t.Errorf("hora %d: %v", h, got)
		}
	}
}

func TestPodarRespaldos(t *testing.T) {
	dir := t.TempDir()
	base := time.Date(2026, 12, 1, 10, 0, 0, 0, time.Local)
	for i := 0; i < 20; i++ {
		for _, tipo := range []string{tipoDiario, tipoAntesActualizar} {
			n := fmt.Sprintf("montemart-%s-%s.dump", tipo, base.Add(time.Duration(i)*time.Hour).Format(formatoFechaRespaldo))
			_ = os.WriteFile(filepath.Join(dir, n), []byte("x"), 0o600)
		}
	}
	_ = os.WriteFile(filepath.Join(dir, "otro-archivo.txt"), []byte("x"), 0o600)
	podarRespaldos(dir)
	cuenta := map[string]int{}
	for _, a := range listarRespaldos(dir) {
		cuenta[a.Tipo]++
	}
	if cuenta[tipoDiario] != 14 || cuenta[tipoAntesActualizar] != 3 {
		t.Fatalf("quedaron %v", cuenta)
	}
	if l := listarRespaldos(dir); !l[0].Fecha.Equal(base.Add(19 * time.Hour)) {
		t.Fatalf("se borraron los más nuevos: %v", l[0].Fecha)
	}
	if _, err := os.Stat(filepath.Join(dir, "otro-archivo.txt")); err != nil {
		t.Fatal("se borró un archivo ajeno")
	}
}

// Flujo completo del actualizador con un «instalador» falso (guion de shell).
func TestActualizar(t *testing.T) {
	datos := t.TempDir()
	marca := filepath.Join(datos, "marca.txt")
	instalador := []byte("#!/bin/sh\necho nuevo \"$@\" >> " + marca + "\n")
	shaBueno := sha256.Sum256(instalador)
	var publicada, reportada, shaPublicado string

	mux := http.NewServeMux()
	mux.HandleFunc("/descargas/servidor.json", func(w http.ResponseWriter, r *http.Request) {
		_ = json.NewEncoder(w).Encode(map[string]string{"version": publicada, "archivo": "MonteMartServidor-Setup.exe", "sha256": shaPublicado})
	})
	mux.HandleFunc("/descargas/MonteMartServidor-Setup.exe", func(w http.ResponseWriter, r *http.Request) { _, _ = w.Write(instalador) })
	mux.HandleFunc("/servidor/api/estado", func(w http.ResponseWriter, r *http.Request) {
		_ = json.NewEncoder(w).Encode(map[string]string{"version": reportada})
	})
	srv := httptest.NewServer(mux)
	defer srv.Close()
	u, _ := url.Parse(srv.URL)
	var puerto int
	fmt.Sscanf(u.Port(), "%d", &puerto)
	_ = os.WriteFile(filepath.Join(datos, "servidor.json"), []byte(fmt.Sprintf(`{"puerto": %d}`, puerto)), 0o600)

	version = "1.0.0"
	mediodia := func() time.Time { return time.Date(2026, 12, 20, 12, 0, 0, 0, time.Local) }
	relojActualizar = mediodia
	defer func() { relojActualizar = time.Now }()
	correr := func() (estadoActualizacion, error) {
		err := comandoActualizar([]string{"-datos", datos, "-fuente", srv.URL + "/descargas/servidor.json", "-espera", "2s"})
		return leerEstadoActualizacion(Rutas{Datos: datos}), err
	}
	leerMarca := func() string { b, _ := os.ReadFile(marca); return string(b) }
	pedir := func() { _ = os.WriteFile(filepath.Join(datos, archivoActualizarAhora), []byte("x"), 0o600) }

	// 1) Misma versión: al día.
	publicada, shaPublicado = "1.0.0", hex.EncodeToString(shaBueno[:])
	if e, err := correr(); err != nil || !strings.Contains(e.Mensaje, "Al día") {
		t.Fatalf("al día: %v %+v", err, e)
	}
	// 2) Versión nueva de día y sin pedirla: espera la noche, no descarga.
	publicada = "1.1.0"
	if e, _ := correr(); !strings.Contains(e.Mensaje, "esta noche") || leerMarca() != "" {
		t.Fatalf("de día no debía instalar: %+v", e)
	}
	// 3) Pedida, pero el archivo no coincide: no se instala.
	pedir()
	shaPublicado = strings.Repeat("0", 64)
	if e, err := correr(); err == nil || !strings.Contains(e.Error, "no coincide") || leerMarca() != "" {
		t.Fatalf("archivo alterado: %v %+v", err, e)
	}
	// 4) Pedida y correcta: instala y la nueva versión responde.
	pedir()
	shaPublicado, reportada = hex.EncodeToString(shaBueno[:]), "1.1.0"
	if e, err := correr(); err != nil || e.Instalada != "1.1.0" || !strings.Contains(leerMarca(), "nuevo /S") {
		t.Fatalf("instalar: %v %+v marca=%q", err, e, leerMarca())
	}
	if _, err := os.Stat(filepath.Join(datos, archivoActualizarAhora)); err == nil {
		t.Fatal("el pedido debía borrarse")
	}
	// 5) La versión nueva no arranca: vuelve a instalar la anterior.
	_ = os.WriteFile(filepath.Join(datos, "actualizaciones", "instalado.exe"), []byte("#!/bin/sh\necho anterior \"$@\" >> "+marca+"\n"), 0o700)
	publicada, reportada = "1.2.0", "1.0.0"
	_ = os.Remove(marca)
	relojActualizar = func() time.Time { return time.Date(2026, 12, 20, 23, 0, 0, 0, time.Local) } // de noche
	if e, err := correr(); err == nil || e.Fallida != "1.2.0" || !strings.Contains(leerMarca(), "anterior /S") {
		t.Fatalf("volver atrás: %v %+v marca=%q", err, e, leerMarca())
	}
	// 6) La versión que falló no se reintenta sola.
	_ = os.Remove(marca)
	if e, _ := correr(); !strings.Contains(e.Mensaje, "no arrancó") || leerMarca() != "" {
		t.Fatalf("no debía reintentar: %+v", e)
	}
}
