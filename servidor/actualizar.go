package main

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"log"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime"
	"strconv"
	"strings"
	"sync"
	"time"
)

// Actualización automática (etapa 3).
//
// Una tarea programada de Windows ejecuta cada 15 minutos, como SISTEMA:
//
//	montemart-servidor actualizar
//
// que revisa descargas/servidor.json en la página del sistema. Si hay una
// versión mayor:
//   - la instala solo de noche (22:00 a 05:59) o cuando se pidió desde el
//     panel («Actualizar ahora»);
//   - descarga el instalador y comprueba su SHA-256;
//   - hace un respaldo «antes-de-actualizar» (sin respaldo no actualiza);
//   - ejecuta el instalador en silencio y espera que el servidor responda con
//     la versión nueva; si no, vuelve a instalar la anterior.
//
// El servicio (NETWORK SERVICE) no puede escribir en <datos>/actualizaciones:
// así no puede dejar un programa para que lo ejecute SISTEMA. La dirección de
// la página está fija en el programa (no se lee de servidor.json, que el
// servicio sí puede cambiar).

const fuenteActualizaciones = "https://negocio360oficial-bit.github.io/FERRETERIA-MONTEMART/descargas/servidor.json"

// Pedido del panel: instalar sin esperar la noche (lo escribe el servicio).
const archivoActualizarAhora = "actualizar-ahora"

type infoVersion struct {
	Version string `json:"version"`
	Archivo string `json:"archivo"`
	Sha256  string `json:"sha256"`
}

type estadoActualizacion struct {
	Revisado   string `json:"revisado,omitempty"`
	Instalada  string `json:"instalada,omitempty"`
	Disponible string `json:"disponible,omitempty"`
	Mensaje    string `json:"mensaje,omitempty"`
	Error      string `json:"error,omitempty"`
	Fallida    string `json:"fallida,omitempty"` // versión que no arrancó (no se reintenta sola)
	Instalado  string `json:"instalado,omitempty"`
}

var reVersion = regexp.MustCompile(`^(\d+)\.(\d+)\.(\d+)$`)
var reArchivoInstalador = regexp.MustCompile(`^[A-Za-z0-9._-]{1,80}\.exe$`)

// versionMayor indica si a es mayor que b (formato 1.2.3). Una versión que no
// tiene ese formato nunca es mayor.
func versionMayor(a, b string) bool {
	ma, mb := reVersion.FindStringSubmatch(a), reVersion.FindStringSubmatch(b)
	if ma == nil {
		return false
	}
	if mb == nil {
		return true // «desarrollo» u otra: cualquier versión publicada es mayor
	}
	for i := 1; i <= 3; i++ {
		x, _ := strconv.Atoi(ma[i])
		y, _ := strconv.Atoi(mb[i])
		if x != y {
			return x > y
		}
	}
	return false
}

// relojActualizar se reemplaza en las pruebas.
var relojActualizar = time.Now

// ventanaNocturna: horas en que se puede instalar sin interrumpir ventas.
func ventanaNocturna(t time.Time) bool {
	h := t.Hour()
	return h >= 22 || h < 6
}

func carpetaActualizaciones(r Rutas) string { return filepath.Join(r.Datos, "actualizaciones") }

func leerEstadoActualizacion(r Rutas) estadoActualizacion {
	var e estadoActualizacion
	b, err := os.ReadFile(filepath.Join(carpetaActualizaciones(r), "estado.json"))
	if err == nil {
		_ = json.Unmarshal(b, &e)
	}
	return e
}

func guardarEstadoActualizacion(r Rutas, e estadoActualizacion) {
	b, _ := json.MarshalIndent(e, "", "  ")
	p := filepath.Join(carpetaActualizaciones(r), "estado.json")
	if err := os.WriteFile(p+".tmp", b, 0o644); err == nil {
		_ = os.Rename(p+".tmp", p)
	}
}

func obtenerInfoVersion(ctx context.Context, fuente string) (infoVersion, error) {
	var info infoVersion
	req, _ := http.NewRequestWithContext(ctx, http.MethodGet, fuente+"?t="+strconv.FormatInt(time.Now().Unix(), 10), nil)
	res, err := (&http.Client{Timeout: 30 * time.Second}).Do(req)
	if err != nil {
		return info, fmt.Errorf("no hay conexión con la página de actualizaciones: %w", err)
	}
	defer res.Body.Close()
	if res.StatusCode != 200 {
		return info, fmt.Errorf("la página de actualizaciones respondió %d", res.StatusCode)
	}
	if err := json.NewDecoder(io.LimitReader(res.Body, 1<<16)).Decode(&info); err != nil {
		return info, err
	}
	if !reVersion.MatchString(info.Version) || !reArchivoInstalador.MatchString(info.Archivo) || len(info.Sha256) != 64 {
		return info, errors.New("la información de la versión no es válida")
	}
	return info, nil
}

// descargarVerificado baja el instalador y comprueba su SHA-256 antes de dejarlo listo.
func descargarVerificado(ctx context.Context, url, destino, sha string) error {
	req, _ := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	res, err := (&http.Client{Timeout: 30 * time.Minute}).Do(req)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	if res.StatusCode != 200 {
		return fmt.Errorf("la descarga respondió %d", res.StatusCode)
	}
	tmp := destino + ".parcial"
	f, err := os.OpenFile(tmp, os.O_CREATE|os.O_TRUNC|os.O_WRONLY, 0o755)
	if err != nil {
		return err
	}
	h := sha256.New()
	_, err = io.Copy(io.MultiWriter(f, h), io.LimitReader(res.Body, 500<<20))
	if cerr := f.Close(); err == nil {
		err = cerr
	}
	if err != nil {
		os.Remove(tmp)
		return err
	}
	if got := hex.EncodeToString(h.Sum(nil)); !strings.EqualFold(got, sha) {
		os.Remove(tmp)
		return fmt.Errorf("el instalador descargado no coincide (SHA-256 %s, se esperaba %s): no se instala", got, sha)
	}
	return os.Rename(tmp, destino)
}

func ejecutarInstalador(path string) error {
	cmd := exec.Command(path, "/S")
	ocultarVentana(cmd)
	return cmd.Run()
}

// esperarVersion espera que el servidor responda con la versión indicada.
func esperarVersion(puerto int, v string, plazo time.Duration) bool {
	fin := time.Now().Add(plazo)
	cl := &http.Client{Timeout: 5 * time.Second}
	for time.Now().Before(fin) {
		res, err := cl.Get(fmt.Sprintf("http://127.0.0.1:%d/servidor/api/estado", puerto))
		if err == nil {
			var st struct {
				Version string `json:"version"`
			}
			_ = json.NewDecoder(res.Body).Decode(&st)
			res.Body.Close()
			if st.Version == v {
				return true
			}
		}
		time.Sleep(3 * time.Second)
	}
	return false
}

func comandoActualizar(args []string) error {
	r := defaultRutas()
	fs := flag.NewFlagSet("actualizar", flag.ExitOnError)
	fs.StringVar(&r.Datos, "datos", r.Datos, "carpeta de datos")
	fs.StringVar(&r.PGBin, "pgbin", r.PGBin, "carpeta bin de PostgreSQL")
	fuente := fs.String("fuente", fuenteActualizaciones, "dirección de servidor.json (solo para pruebas)")
	espera := fs.Duration("espera", 4*time.Minute, "tiempo máximo para que arranque la versión nueva")
	copia := fs.Bool("copia", false, "uso interno: ya se ejecuta desde la copia")
	_ = fs.Parse(args)

	dir := carpetaActualizaciones(r)
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return err
	}
	// En Windows no se puede reemplazar un programa en ejecución: el
	// actualizador corre desde una copia y deja libre el original.
	if runtime.GOOS == "windows" && !*copia {
		self, err := os.Executable()
		if err != nil {
			return err
		}
		tmp := filepath.Join(dir, "actualizador.exe")
		if err := copiarArchivo(self, tmp); err != nil {
			return err
		}
		cmd := exec.Command(tmp, "actualizar", "-copia", "-datos", r.Datos, "-pgbin", r.PGBin, "-fuente", *fuente, "-espera", espera.String())
		ocultarVentana(cmd)
		// Sin esperar: este proceso debe terminar para liberar el programa original.
		return cmd.Start()
	}

	// Una sola actualización a la vez.
	lock := filepath.Join(dir, "actualizando.lock")
	if st, err := os.Stat(lock); err == nil && time.Since(st.ModTime()) < 2*time.Hour {
		return errors.New("ya hay una actualización en curso")
	}
	if err := os.WriteFile(lock, []byte(strconv.Itoa(os.Getpid())), 0o644); err != nil {
		return err
	}
	defer os.Remove(lock)

	e := leerEstadoActualizacion(r)
	e.Revisado, e.Instalada, e.Error = time.Now().Format(time.RFC3339), version, ""
	defer func() { guardarEstadoActualizacion(r, e) }()
	ctx, cancel := context.WithTimeout(context.Background(), 90*time.Minute)
	defer cancel()

	info, err := obtenerInfoVersion(ctx, *fuente)
	if err != nil {
		e.Error = err.Error()
		return err
	}
	e.Disponible = info.Version
	flagAhora := filepath.Join(r.Datos, archivoActualizarAhora)
	_, errFlag := os.Stat(flagAhora)
	ahora := errFlag == nil
	if !versionMayor(info.Version, version) {
		e.Mensaje = "Al día (versión " + version + ")"
		_ = os.Remove(flagAhora)
		return nil
	}
	if e.Fallida == info.Version && !ahora {
		e.Mensaje = "La versión " + info.Version + " no arrancó antes; se instalará solo si se pide desde el panel"
		return nil
	}
	if !ahora && !ventanaNocturna(relojActualizar()) {
		e.Mensaje = "Versión " + info.Version + " disponible: se instalará esta noche (de 22:00 a 6:00)"
		return nil
	}
	_ = os.Remove(flagAhora)

	instalador := filepath.Join(dir, "MonteMartServidor-Setup-"+info.Version+".exe")
	base := (*fuente)[:strings.LastIndex(*fuente, "/")+1]
	log.Printf("Actualizando a %s: descargando %s", info.Version, base+info.Archivo)
	if err := descargarVerificado(ctx, base+info.Archivo, instalador, info.Sha256); err != nil {
		e.Error = "Descarga: " + err.Error()
		return err
	}
	cfg, err := loadConfig(r.Datos)
	if err != nil {
		e.Error = err.Error()
		return err
	}
	if cfg.get().CopiaInicial != "" {
		if _, err := hacerRespaldo(r, cfg.get(), tipoAntesActualizar); err != nil {
			e.Error = "No se pudo hacer el respaldo previo; no se actualizó: " + err.Error()
			return err
		}
	}
	instalado := filepath.Join(dir, "instalado.exe")
	anterior := filepath.Join(dir, "anterior.exe")
	tieneAnterior := copiarArchivo(instalado, anterior) == nil

	if err := ejecutarInstalador(instalador); err != nil {
		log.Printf("El instalador terminó con error: %v", err)
	}
	if esperarVersion(cfg.get().Puerto, info.Version, *espera) {
		e.Mensaje, e.Instalada, e.Instalado, e.Fallida = "Actualizado a la versión "+info.Version, info.Version, time.Now().Format(time.RFC3339), ""
		limpiarDescargas(dir, instalador)
		return nil
	}
	e.Fallida, e.Mensaje = info.Version, ""
	if tieneAnterior {
		_ = ejecutarInstalador(anterior)
		e.Error = "La versión " + info.Version + " no arrancó; se volvió a instalar la anterior"
	} else {
		e.Error = "La versión " + info.Version + " no arrancó y no hay instalador anterior guardado"
	}
	return errors.New(e.Error)
}

// limpiarDescargas borra instaladores viejos descargados (deja el actual).
func limpiarDescargas(dir, actual string) {
	entries, _ := os.ReadDir(dir)
	for _, en := range entries {
		n := en.Name()
		if strings.HasPrefix(n, "MonteMartServidor-Setup-") && filepath.Join(dir, n) != actual {
			_ = os.Remove(filepath.Join(dir, n))
		}
	}
}

// ------------------------------------------------------------ en el servicio

// verificador consulta cada 6 horas si hay versión nueva (solo para mostrarla
// en el panel; instalar lo hace la tarea programada).
type verificador struct {
	mu         sync.Mutex
	disponible string
	revisado   time.Time
	err        string
}

func (v *verificador) run(ctx context.Context) {
	espera := time.Minute
	for {
		select {
		case <-ctx.Done():
			return
		case <-time.After(espera):
		}
		espera = 6 * time.Hour
		info, err := obtenerInfoVersion(ctx, fuenteActualizaciones)
		v.mu.Lock()
		v.revisado = time.Now()
		if err != nil {
			v.err = err.Error()
		} else {
			v.err, v.disponible = "", info.Version
		}
		v.mu.Unlock()
	}
}

func (v *verificador) estado(r Rutas) map[string]any {
	st := map[string]any{"instalada": version}
	v.mu.Lock()
	if v.disponible != "" {
		st["disponible"] = v.disponible
		st["hay_nueva"] = versionMayor(v.disponible, version)
	}
	v.mu.Unlock()
	t := leerEstadoActualizacion(r)
	if t.Revisado != "" {
		st["tarea"] = t
	}
	if _, err := os.Stat(filepath.Join(r.Datos, archivoActualizarAhora)); err == nil {
		st["pedida"] = true
	}
	return st
}
