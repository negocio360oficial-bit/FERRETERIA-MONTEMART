package main

import (
	"context"
	"fmt"
	"io"
	"log"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"sync"
	"time"
)

// Respaldos de la base de la tienda (etapa 3).
//
//   - Uno diario automático (si el último tiene más de 20 horas), uno antes de
//     cada actualización y uno antes de restaurar; también a pedido (panel).
//   - Formato de pg_dump (-Fc). Cada respaldo se comprueba con pg_restore
//     --list antes de darlo por bueno.
//   - Se guardan en <datos>/respaldos y, si se configuró, se copian a otra
//     carpeta (por ejemplo una memoria USB).
//   - La nube es la otra copia de seguridad: lo sincronizado está allá.

const (
	tipoDiario           = "diario"
	tipoManual           = "manual"
	tipoAntesActualizar  = "antes-de-actualizar"
	tipoAntesRestaurar   = "antes-de-restaurar"
	intervaloRespaldo    = 20 * time.Hour
	carpetaRespaldosUSB  = "MonteMart respaldos"
	sufijoRespaldo       = ".dump"
	formatoFechaRespaldo = "20060102-150405"
)

// Cuántos se guardan de cada tipo.
var conservarRespaldos = map[string]int{tipoDiario: 14, tipoManual: 10, tipoAntesActualizar: 3, tipoAntesRestaurar: 3}

var reNombreRespaldo = regexp.MustCompile(`^montemart-(diario|manual|antes-de-actualizar|antes-de-restaurar)-(\d{8}-\d{6})\.dump$`)

type archivoRespaldo struct {
	Nombre string    `json:"nombre"`
	Tipo   string    `json:"tipo"`
	Fecha  time.Time `json:"fecha"`
	Bytes  int64     `json:"bytes"`
}

func carpetaRespaldos(r Rutas) string { return filepath.Join(r.Datos, "respaldos") }

func listarRespaldos(dir string) []archivoRespaldo {
	entries, _ := os.ReadDir(dir)
	var out []archivoRespaldo
	for _, e := range entries {
		m := reNombreRespaldo.FindStringSubmatch(e.Name())
		if m == nil {
			continue
		}
		t, err := time.ParseInLocation(formatoFechaRespaldo, m[2], time.Local)
		if err != nil {
			continue
		}
		var size int64
		if fi, err := e.Info(); err == nil {
			size = fi.Size()
		}
		out = append(out, archivoRespaldo{Nombre: e.Name(), Tipo: m[1], Fecha: t, Bytes: size})
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Fecha.After(out[j].Fecha) })
	return out
}

// podarRespaldos deja solo los más recientes de cada tipo.
func podarRespaldos(dir string) {
	vistos := map[string]int{}
	for _, a := range listarRespaldos(dir) {
		vistos[a.Tipo]++
		if max, ok := conservarRespaldos[a.Tipo]; ok && vistos[a.Tipo] > max {
			_ = os.Remove(filepath.Join(dir, a.Nombre))
		}
	}
}

func pgEnv(c Config) []string {
	return append(os.Environ(), "PGPASSWORD="+c.PGPassword, "PGCONNECT_TIMEOUT=15")
}

func runPG(c Config, name string, args ...string) (string, error) {
	cmd := exec.Command(name, args...)
	cmd.Env = pgEnv(c)
	ocultarVentana(cmd)
	out, err := cmd.CombinedOutput()
	return string(out), err
}

// verificarRespaldo comprueba que pg_restore puede leer el archivo y que trae las tablas del sistema.
func verificarRespaldo(r Rutas, c Config, archivo string) error {
	out, err := runPG(c, exe(r.PGBin, "pg_restore"), "--list", archivo)
	if err != nil {
		return fmt.Errorf("el respaldo no se puede leer: %v %s", err, strings.TrimSpace(out))
	}
	for _, t := range []string{"TABLE DATA public sales ", "TABLE DATA public audit_logs ", "TABLE DATA auth users "} {
		if !strings.Contains(out, t) {
			return fmt.Errorf("el respaldo está incompleto (falta %s)", strings.TrimSpace(strings.TrimPrefix(t, "TABLE DATA ")))
		}
	}
	return nil
}

// hacerRespaldo crea y verifica un respaldo completo de la base de la tienda.
func hacerRespaldo(r Rutas, c Config, tipo string) (string, error) {
	dir := carpetaRespaldos(r)
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return "", err
	}
	nombre := fmt.Sprintf("montemart-%s-%s%s", tipo, time.Now().Format(formatoFechaRespaldo), sufijoRespaldo)
	final := filepath.Join(dir, nombre)
	tmp := final + ".parcial"
	defer os.Remove(tmp)
	out, err := runPG(c, exe(r.PGBin, "pg_dump"), "-h", "127.0.0.1", "-p", fmt.Sprint(c.PuertoPG), "-U", "postgres",
		"-d", "montemart", "-Fc", "-Z", "6", "-f", tmp)
	if err != nil {
		return "", fmt.Errorf("pg_dump: %v %s", err, strings.TrimSpace(out))
	}
	if err := verificarRespaldo(r, c, tmp); err != nil {
		return "", err
	}
	if err := os.Rename(tmp, final); err != nil {
		return "", err
	}
	podarRespaldos(dir)
	return final, nil
}

func copiarArchivo(src, dst string) error {
	in, err := os.Open(src)
	if err != nil {
		return err
	}
	defer in.Close()
	modo := os.FileMode(0o644)
	if st, err := in.Stat(); err == nil {
		modo = st.Mode().Perm()
	}
	tmp := dst + ".parcial"
	out, err := os.OpenFile(tmp, os.O_CREATE|os.O_TRUNC|os.O_WRONLY, modo)
	if err != nil {
		return err
	}
	if _, err := io.Copy(out, in); err != nil {
		out.Close()
		os.Remove(tmp)
		return err
	}
	if err := out.Close(); err != nil {
		os.Remove(tmp)
		return err
	}
	return os.Rename(tmp, dst)
}

// ------------------------------------------------------------ en el servicio

type respaldador struct {
	rutas   Rutas
	cfg     *configStore
	mu      sync.Mutex // un respaldo a la vez
	estMu   sync.Mutex
	error   string
	errorEx string
}

func newRespaldador(r Rutas, cfg *configStore) *respaldador {
	return &respaldador{rutas: r, cfg: cfg}
}

// respaldar hace un respaldo y lo copia a la carpeta externa (si hay).
func (b *respaldador) respaldar(tipo string) (string, error) {
	b.mu.Lock()
	defer b.mu.Unlock()
	c := b.cfg.get()
	archivo, err := hacerRespaldo(b.rutas, c, tipo)
	b.estMu.Lock()
	if err != nil {
		b.error = err.Error()
	} else {
		b.error = ""
	}
	b.estMu.Unlock()
	if err != nil {
		log.Printf("Respaldo %s falló: %v", tipo, err)
		return "", err
	}
	log.Printf("Respaldo %s listo: %s", tipo, filepath.Base(archivo))
	b.copiaExterna(archivo)
	return archivo, nil
}

func (b *respaldador) copiaExterna(archivo string) {
	ext := strings.TrimSpace(b.cfg.get().CopiaExterna)
	msg := ""
	if ext != "" {
		dir := filepath.Join(ext, carpetaRespaldosUSB)
		if err := os.MkdirAll(dir, 0o700); err != nil {
			msg = "No se pudo copiar a " + ext + ": " + err.Error()
		} else if err := copiarArchivo(archivo, filepath.Join(dir, filepath.Base(archivo))); err != nil {
			msg = "No se pudo copiar a " + ext + ": " + err.Error()
		} else {
			podarRespaldos(dir)
		}
	}
	if msg != "" {
		log.Print(msg)
	}
	b.estMu.Lock()
	b.errorEx = msg
	b.estMu.Unlock()
}

func (b *respaldador) run(ctx context.Context) {
	for {
		select {
		case <-ctx.Done():
			return
		case <-time.After(2 * time.Minute):
		}
		c := b.cfg.get()
		if c.CopiaInicial == "" {
			continue
		}
		var ultimo time.Time
		for _, a := range listarRespaldos(carpetaRespaldos(b.rutas)) {
			if a.Tipo == tipoDiario || a.Tipo == tipoManual {
				ultimo = a.Fecha
				break
			}
		}
		if time.Since(ultimo) >= intervaloRespaldo {
			_, _ = b.respaldar(tipoDiario)
		}
		select {
		case <-ctx.Done():
			return
		case <-time.After(8 * time.Minute):
		}
	}
}

func (b *respaldador) estado() map[string]any {
	lista := listarRespaldos(carpetaRespaldos(b.rutas))
	st := map[string]any{"total": len(lista), "carpeta": carpetaRespaldos(b.rutas), "copia_externa": b.cfg.get().CopiaExterna}
	if len(lista) > 5 {
		st["lista"] = lista[:5]
	} else {
		st["lista"] = lista
	}
	if len(lista) > 0 {
		st["ultimo"] = lista[0].Fecha.Format(time.RFC3339)
	}
	b.estMu.Lock()
	if b.error != "" {
		st["error"] = b.error
	}
	if b.errorEx != "" {
		st["error_copia_externa"] = b.errorEx
	}
	b.estMu.Unlock()
	return st
}
