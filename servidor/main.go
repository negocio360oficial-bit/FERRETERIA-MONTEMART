// Servidor de la tienda (Ferretería MonteMart): el sistema completo en una
// computadora del local, para trabajar sin internet.
//
//   - PostgreSQL con las MISMAS migraciones que la nube (reglas, permisos, RLS).
//   - PostgREST: la misma API que usa la aplicación.
//   - Cuentas: se entra con el mismo usuario y contraseña (hash copiado de la nube).
//   - Sirve la aplicación a esta y a las demás computadoras de la red local.
//
// Uso:
//
//	montemart-servidor [-datos DIR] [-pgbin DIR] [-postgrest EXE] [-app DIR]
//	montemart-servidor instalar | detener | desinstalar   (servicio de Windows)
//	montemart-servidor restaurar [-si] [archivo] (administrador; ver restaurar.go)
//	montemart-servidor actualizar               (tarea programada; ver actualizar.go)
package main

import (
	"context"
	"flag"
	"fmt"
	"log"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"runtime"
	"time"
)

var version = "desarrollo"

func defaultRutas() Rutas {
	exePath, _ := os.Executable()
	dir := filepath.Dir(exePath)
	datos := filepath.Join(dir, "datos")
	if runtime.GOOS == "windows" {
		if pd := os.Getenv("ProgramData"); pd != "" {
			datos = filepath.Join(pd, "MonteMart Servidor")
		}
	}
	return Rutas{
		Datos:     datos,
		PGBin:     filepath.Join(dir, "pgsql", "bin"),
		Postgrest: exe(dir, "postgrest"),
		App:       filepath.Join(dir, "app"),
	}
}

func parseRutas(args []string) Rutas {
	r := defaultRutas()
	fs := flag.NewFlagSet("servidor", flag.ExitOnError)
	fs.StringVar(&r.Datos, "datos", r.Datos, "carpeta de datos")
	fs.StringVar(&r.PGBin, "pgbin", r.PGBin, "carpeta bin de PostgreSQL")
	fs.StringVar(&r.Postgrest, "postgrest", r.Postgrest, "ejecutable de PostgREST")
	fs.StringVar(&r.App, "app", r.App, "carpeta con el sitio")
	_ = fs.Parse(args)
	return r
}

func setupLog(r Rutas) {
	_ = os.MkdirAll(filepath.Join(r.Datos, "registros"), 0o700)
	p := filepath.Join(r.Datos, "registros", "servidor.log")
	if st, err := os.Stat(p); err == nil && st.Size() > 10<<20 {
		_ = os.Rename(p, p+".anterior")
	}
	f, err := os.OpenFile(p, os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0o600)
	if err == nil {
		log.SetOutput(alArchivoYConsola{f})
	}
}

// alArchivoYConsola escribe el registro en el archivo y, si hay, en la consola. A diferencia de
// io.MultiWriter no se detiene si la consola falla: un servicio de Windows no tiene consola y,
// con MultiWriter, el error de la consola dejaba el archivo de registro vacío.
type alArchivoYConsola struct{ f *os.File }

func (w alArchivoYConsola) Write(p []byte) (int, error) {
	n, err := w.f.Write(p)
	_, _ = os.Stderr.Write(p)
	return n, err
}

// arrancar pone en marcha todo y devuelve una función para detenerlo.
func arrancar(r Rutas) (func(), error) {
	setupLog(r)
	log.Printf("Servidor de la tienda %s iniciando (datos: %s)", version, r.Datos)
	cfg, err := loadConfig(r.Datos)
	if err != nil {
		return nil, fmt.Errorf("configuración: %w", err)
	}
	c := cfg.get()
	if err := initPostgres(r, c); err != nil {
		return nil, err
	}
	if err := startPostgres(r, c); err != nil {
		return nil, err
	}
	ctx, cancel := context.WithCancel(context.Background())
	if err := ensureDatabase(ctx, c); err != nil {
		cancel()
		return nil, fmt.Errorf("base de datos: %w", err)
	}
	if err := migrate(ctx, c); err != nil {
		cancel()
		return nil, err
	}
	pool, err := openPool(ctx, c)
	if err != nil {
		cancel()
		return nil, err
	}
	if err := aplicarRecuperacion(ctx, r, pool); err != nil {
		log.Printf("Recuperación después de restaurar: %v", err)
	}
	sup := &supervisor{}
	if err := sup.runPostgrest(ctx, r, c); err != nil {
		cancel()
		return nil, err
	}
	auth := newAuthService(pool, []byte(c.JWTSecret))
	s := &servidor{
		rutas: r, cfg: cfg, auth: auth,
		fn:     &funciones{auth: auth, restBase: fmt.Sprintf("http://127.0.0.1:%d", c.PuertoPostgrest)},
		rest:   newRestProxy(c.PuertoPostgrest),
		copia:  newCopiador(pool, cfg),
		inicio: time.Now(),
	}
	s.sync = newSincronizador(s.copia, r.Datos)
	go s.sync.run(ctx)
	s.respaldos = newRespaldador(r, cfg)
	go s.respaldos.run(ctx)
	s.primera = newPrimera(s.copia, s.sync.ahora)
	go s.primera.run(ctx)
	go anunciar(ctx, cfg)
	s.version = &verificador{}
	go s.version.run(ctx)
	srv := &http.Server{Handler: s.routes(), ReadHeaderTimeout: 15 * time.Second}
	ln, err := net.Listen("tcp", fmt.Sprintf(":%d", c.Puerto))
	if err != nil {
		sup.shutdown()
		cancel()
		return nil, fmt.Errorf("el puerto %d está ocupado por otro programa: %w", c.Puerto, err)
	}
	go func() {
		if err := srv.Serve(ln); err != nil && err != http.ErrServerClosed {
			log.Printf("Servidor web: %v", err)
		}
	}()
	// Vigila PostgreSQL: si se detiene, lo vuelve a iniciar.
	go func() {
		for {
			select {
			case <-ctx.Done():
				return
			case <-time.After(30 * time.Second):
			}
			if !pgRunning(r) {
				log.Print("PostgreSQL no está en marcha; se reinicia")
				if err := startPostgres(r, c); err != nil {
					log.Print(err)
				}
			}
		}
	}()
	log.Printf("Listo: http://localhost:%d  (red local: %v)", c.Puerto, lanAddresses(c.Puerto))
	return func() {
		log.Print("Deteniendo el servidor de la tienda…")
		cancel()
		sctx, c2 := context.WithTimeout(context.Background(), 10*time.Second)
		defer c2()
		_ = srv.Shutdown(sctx)
		sup.shutdown()
		pool.Close()
		stopPostgres(r)
	}, nil
}

func main() {
	args := os.Args[1:]
	cmd := ""
	if len(args) > 0 {
		switch args[0] {
		case "restaurar", "actualizar":
			f := comandoRestaurar
			if args[0] == "actualizar" {
				setupLogActualizar()
				f = comandoActualizar
			}
			if err := f(args[1:]); err != nil {
				fmt.Fprintln(os.Stderr, err)
				log.Print(err)
				os.Exit(1)
			}
			return
		case "detener":
			// Lo usa el instalador antes de reemplazar archivos (no borra el servicio).
			if _, err := detenerServicio(); err != nil {
				fmt.Fprintln(os.Stderr, err)
				os.Exit(1)
			}
			return
		case "instalar", "desinstalar", "servir":
			cmd, args = args[0], args[1:]
		}
	}
	r := parseRutas(args)
	switch cmd {
	case "instalar":
		if err := instalarServicio(); err != nil {
			fmt.Fprintln(os.Stderr, err)
			os.Exit(1)
		}
		return
	case "desinstalar":
		if err := desinstalarServicio(); err != nil {
			fmt.Fprintln(os.Stderr, err)
			os.Exit(1)
		}
		return
	}
	if esServicio() {
		correrComoServicio(r)
		return
	}
	stop, err := arrancar(r)
	if err != nil {
		log.Fatal(err)
	}
	esperarSenal()
	stop()
}

// setupLogActualizar: el actualizador escribe en su propio registro.
func setupLogActualizar() {
	r := defaultRutas()
	for i, a := range os.Args {
		if a == "-datos" && i+1 < len(os.Args) {
			r.Datos = os.Args[i+1]
		}
	}
	_ = os.MkdirAll(filepath.Join(r.Datos, "registros"), 0o755)
	f, err := os.OpenFile(filepath.Join(r.Datos, "registros", "actualizar.log"), os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0o644)
	if err == nil {
		log.SetOutput(alArchivoYConsola{f})
	}
}
