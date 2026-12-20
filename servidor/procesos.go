package main

import (
	"context"
	"fmt"
	"io"
	"log"
	"net"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"sync"
	"time"
)

// Rutas de los programas incluidos.
type Rutas struct {
	Datos     string // carpeta de datos (config, base de datos, registros, imágenes)
	PGBin     string // carpeta con pg_ctl, initdb, postgres
	Postgrest string // ejecutable de PostgREST
	App       string // archivos del sitio
}

func exe(dir, name string) string {
	if runtime.GOOS == "windows" {
		name += ".exe"
	}
	return filepath.Join(dir, name)
}

func (r Rutas) pgdata() string { return filepath.Join(r.Datos, "basedatos") }

// run ejecuta un programa auxiliar y devuelve lo que escribió. La salida va a un archivo
// temporal y NO a una tubería: en Windows «pg_ctl start» deja a PostgreSQL (que sigue en
// marcha) con una copia heredada de la tubería, y esperar su fin colgaba el arranque para siempre.
func run(name string, args ...string) (string, error) {
	f, err := os.CreateTemp("", "montemart-salida-*.txt")
	if err != nil {
		// Sin carpeta temporal: se ejecuta igual, sin guardar lo que escribe.
		cmd := exec.Command(name, args...)
		ocultarVentana(cmd)
		return "", cmd.Run()
	}
	defer os.Remove(f.Name())
	defer f.Close()
	cmd := exec.Command(name, args...)
	ocultarVentana(cmd)
	cmd.Stdout, cmd.Stderr = f, f
	err = cmd.Run()
	_, _ = f.Seek(0, 0)
	out, _ := io.ReadAll(io.LimitReader(f, 1<<20))
	return string(out), err
}

// initPostgres crea el clúster la primera vez (solo escucha en 127.0.0.1).
func initPostgres(r Rutas, c Config) error {
	if _, err := os.Stat(filepath.Join(r.pgdata(), "PG_VERSION")); err == nil {
		return nil
	}
	pw := filepath.Join(r.Datos, ".pw-inicial")
	if err := os.WriteFile(pw, []byte(c.PGPassword+"\n"), 0o600); err != nil {
		return err
	}
	defer os.Remove(pw)
	out, err := run(exe(r.PGBin, "initdb"), "-D", r.pgdata(), "-U", "postgres", "--pwfile="+pw,
		"-A", "scram-sha-256", "-E", "UTF8", "--no-locale")
	if err != nil {
		return fmt.Errorf("initdb: %v\n%s", err, out)
	}
	return nil
}

func pgRunning(r Rutas) bool {
	_, err := run(exe(r.PGBin, "pg_ctl"), "-D", r.pgdata(), "status")
	return err == nil
}

func startPostgres(r Rutas, c Config) error {
	if pgRunning(r) {
		return nil
	}
	logf := filepath.Join(r.Datos, "registros", "postgresql.log")
	opts := fmt.Sprintf("-p %d -c listen_addresses=127.0.0.1 -c max_connections=60", c.PuertoPG)
	if runtime.GOOS != "windows" {
		// En Linux (pruebas) el socket va en la carpeta de datos.
		opts += " -k " + r.pgdata()
	}
	out, err := run(exe(r.PGBin, "pg_ctl"), "-D", r.pgdata(), "-l", logf, "-w", "-t", "90", "-o", opts, "start")
	if err != nil {
		return fmt.Errorf("pg_ctl start: %v\n%s", err, out)
	}
	return nil
}

func stopPostgres(r Rutas) {
	if out, err := run(exe(r.PGBin, "pg_ctl"), "-D", r.pgdata(), "-m", "fast", "-w", "stop"); err != nil {
		log.Printf("Al detener PostgreSQL: %v %s", err, out)
	}
}

// Supervisor de PostgREST: lo reinicia si se cae.
type supervisor struct {
	mu   sync.Mutex
	cmd  *exec.Cmd
	stop bool
}

func (s *supervisor) runPostgrest(ctx context.Context, r Rutas, c Config) error {
	conf := filepath.Join(r.Datos, "postgrest.conf")
	content := fmt.Sprintf(`db-uri = "postgres://authenticator:%s@127.0.0.1:%d/montemart"
db-schemas = "public"
db-anon-role = "anon"
jwt-secret = "%s"
server-host = "127.0.0.1"
server-port = %d
db-pool = 20
`, c.AuthPassword, c.PuertoPG, c.JWTSecret, c.PuertoPostgrest)
	if err := os.WriteFile(conf, []byte(content), 0o600); err != nil {
		return err
	}
	matarPostgrestHuerfano(r)
	go func() {
		for {
			s.mu.Lock()
			if s.stop {
				s.mu.Unlock()
				return
			}
			logf, _ := os.OpenFile(filepath.Join(r.Datos, "registros", "postgrest.log"), os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0o600)
			cmd := exec.Command(r.Postgrest, conf)
			ocultarVentana(cmd)
			// PostgREST para Windows necesita LIBPQ.dll (y sus librerías), que vienen con PostgreSQL.
			cmd.Env = conPGBinEnPath(r)
			cmd.Dir = r.Datos
			cmd.Stdout, cmd.Stderr = logf, logf
			err := cmd.Start()
			s.cmd = cmd
			s.mu.Unlock()
			if err == nil {
				err = cmd.Wait()
			}
			if logf != nil {
				logf.Close()
			}
			select {
			case <-ctx.Done():
				return
			default:
			}
			log.Printf("PostgREST terminó (%v); se reinicia en 3 s", err)
			time.Sleep(3 * time.Second)
		}
	}()
	// Espera a que responda.
	for i := 0; i < 60; i++ {
		if conn, err := net.DialTimeout("tcp", "127.0.0.1:"+strconv.Itoa(c.PuertoPostgrest), time.Second); err == nil {
			conn.Close()
			return nil
		}
		time.Sleep(500 * time.Millisecond)
	}
	return fmt.Errorf("PostgREST no respondió; vea registros/postgrest.log")
}

func (s *supervisor) shutdown() {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.stop = true
	if s.cmd != nil && s.cmd.Process != nil {
		_ = s.cmd.Process.Kill()
	}
}

// matarPostgrestHuerfano detiene un PostgREST que quedó de una ejecución anterior
// (por ejemplo, si el servicio se cerró de golpe) y que ocuparía el puerto.
func matarPostgrestHuerfano(r Rutas) {
	if runtime.GOOS == "windows" {
		_, _ = run("taskkill", "/F", "/IM", filepath.Base(r.Postgrest))
	} else {
		_, _ = run("pkill", "-f", "^"+r.Postgrest+" ")
	}
	time.Sleep(300 * time.Millisecond)
}

// conPGBinEnPath: el entorno con la carpeta bin de PostgreSQL al principio del PATH.
func conPGBinEnPath(r Rutas) []string {
	env := os.Environ()
	for i, e := range env {
		if len(e) > 5 && strings.EqualFold(e[:5], "PATH=") {
			env[i] = "PATH=" + r.PGBin + string(os.PathListSeparator) + e[5:]
			return env
		}
	}
	return append(env, "PATH="+r.PGBin)
}
