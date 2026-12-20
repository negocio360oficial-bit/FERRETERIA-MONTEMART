// Ferretería MonteMart para Windows: el programa que abre el sistema en su propia ventana.
//
//   - En la computadora PRINCIPAL abre el sistema que guarda esta misma computadora
//     (funciona sin internet). La primera vez pide el usuario y la contraseña de la dueña.
//   - En una CAJA busca sola a la computadora principal en la red del local (mismo router)
//     y abre el sistema desde ella. Si no la encuentra pero hay internet, abre el sistema en línea.
//
// La ventana se abre AL INSTANTE con una pantalla «Iniciando…» que sirve este mismo programa
// (solo dentro de la computadora, 127.0.0.1); cuando sabe qué abrir, la ventana pasa sola al
// sistema. Si algo falla, la pantalla lo explica y ofrece «Reintentar».
//
// El rol se elige al instalar y queda en «rol.txt» junto a este programa.
// En la principal, «montemart -estado» abre la página de estado (respaldos, actualizaciones).
// Uso de prueba: montemart -buscar [-puerto N] [-destino IP]  (imprime la principal encontrada)
package main

import (
	"context"
	"encoding/json"
	"flag"
	"fmt"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"
)

const (
	urlNube         = "https://negocio360oficial-bit.github.io/FERRETERIA-MONTEMART/?escritorio=3"
	urlNubeRevisar  = "https://negocio360oficial-bit.github.io/FERRETERIA-MONTEMART/version.json"
	puertoDescubrir = 8089
	puertoPrincipal = 8080
	titulo          = "Ferretería MonteMart"
)

type cacheCaja struct {
	URL    string `json:"url"`
	NodoID string `json:"nodo_id"`
}

// progreso: lo que muestra la pantalla «Iniciando…».
type progreso struct {
	mu       sync.Mutex
	Fase     string `json:"fase"` // trabajando | listo | error
	Texto    string `json:"texto"`
	URL      string `json:"url,omitempty"`
	Detalles string `json:"detalles,omitempty"`
	visto    time.Time
}

func (p *progreso) poner(fase, texto, url, detalles string) {
	p.mu.Lock()
	p.Fase, p.Texto, p.URL, p.Detalles = fase, texto, url, detalles
	p.mu.Unlock()
}

type opciones struct {
	destinos []string
	puerto   int
	estado   bool
}

func main() {
	buscar := flag.Bool("buscar", false, "solo buscar la principal e imprimirla (pruebas)")
	puerto := flag.Int("puerto", puertoDescubrir, "puerto UDP de búsqueda")
	destino := flag.String("destino", "", "dirección a la que preguntar (pruebas)")
	estado := flag.Bool("estado", false, "abrir el estado de la computadora principal")
	flag.Parse()
	op := opciones{destinos: destinosDifusion(), puerto: *puerto, estado: *estado}
	if *destino != "" {
		op.destinos = []string{*destino}
	}
	if *buscar {
		p, err := buscarPrincipal(context.Background(), *puerto, op.destinos, "", 2*time.Second)
		if err != nil {
			fmt.Println(err)
			os.Exit(1)
		}
		out, _ := json.Marshal(map[string]any{"url": p.url(), "nodo_id": p.NodoID, "empresa": p.Empresa})
		fmt.Println(string(out))
		return
	}

	pr := &progreso{Fase: "trabajando", Texto: "Abriendo…"}
	var trabajando sync.Mutex
	var decidir func()
	decidir = func() {
		if !trabajando.TryLock() {
			return
		}
		defer trabajando.Unlock()
		url, msg, det := elegirURL(op, func(t string) { pr.poner("trabajando", t, "", "") })
		if url != "" {
			pr.poner("listo", "Abriendo el sistema…", url, "")
		} else {
			pr.poner("error", msg, "", det)
			if rol() == "caja" {
				// La caja sigue buscando sola (p. ej., la principal todavía se está encendiendo).
				time.AfterFunc(30*time.Second, func() {
					pr.mu.Lock()
					fase := pr.Fase
					pr.mu.Unlock()
					if fase == "error" {
						decidir()
					}
				})
			}
		}
	}

	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		sinPantalla(op)
		return
	}
	mux := http.NewServeMux()
	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		w.Header().Set("Cache-Control", "no-store")
		_, _ = w.Write([]byte(pantallaHTML))
	})
	mux.HandleFunc("/estado", func(w http.ResponseWriter, r *http.Request) {
		pr.mu.Lock()
		pr.visto = time.Now()
		b, _ := json.Marshal(pr)
		pr.mu.Unlock()
		w.Header().Set("Content-Type", "application/json")
		w.Header().Set("Cache-Control", "no-store")
		_, _ = w.Write(b)
	})
	mux.HandleFunc("/reintentar", func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			http.Error(w, "", 405)
			return
		}
		pr.poner("trabajando", "Reintentando…", "", "")
		go decidir()
		w.WriteHeader(204)
	})
	go func() { _ = http.Serve(ln, mux) }()
	go decidir()

	if err := abrirVentana("http://" + ln.Addr().String() + "/"); err != nil {
		sinPantalla(op)
		return
	}
	// Termina cuando la ventana ya pasó al sistema, o si nadie la mira (se cerró) un buen rato.
	inicio := time.Now()
	for {
		time.Sleep(time.Second)
		pr.mu.Lock()
		fase, visto := pr.Fase, pr.visto
		pr.mu.Unlock()
		switch {
		case fase == "listo" && !visto.IsZero() && time.Since(visto) > 5*time.Second:
			return
		case visto.IsZero() && time.Since(inicio) > 2*time.Minute:
			// La ventana nunca pidió el estado: el navegador no la abrió.
			sinPantalla(op)
			return
		case !visto.IsZero() && time.Since(visto) > 2*time.Minute:
			return // ventana cerrada
		}
	}
}

// sinPantalla: sin ventana de «Iniciando…» (no se pudo abrir el navegador); avisos de Windows.
func sinPantalla(op opciones) {
	for {
		url, msg, _ := elegirURL(op, func(string) {})
		if url != "" {
			if err := abrirVentana(url); err != nil {
				mensaje(titulo, "No se pudo abrir la ventana del sistema: "+err.Error()+"\n\nInstale Microsoft Edge o Google Chrome.", false)
			}
			return
		}
		if !mensaje(titulo, msg, true) {
			return
		}
	}
}

func rol() string {
	exe, _ := os.Executable()
	b, _ := os.ReadFile(filepath.Join(filepath.Dir(exe), "rol.txt"))
	if strings.TrimSpace(strings.ToLower(string(b))) == "principal" {
		return "principal"
	}
	return "caja"
}

// elegirURL decide qué abrir. Si no hay nada que abrir devuelve el mensaje para la persona
// (y, si los hay, detalles para soporte).
func elegirURL(op opciones, avance func(string)) (string, string, string) {
	if rol() == "principal" {
		local := fmt.Sprintf("http://127.0.0.1:%d/", puertoPrincipal)
		if op.estado {
			local += "servidor/"
		}
		// Al encender la computadora (o la primera vez, que crea la base de datos) el programa de
		// la tienda tarda en arrancar: se espera mientras el servicio esté iniciando o en marcha.
		avance("Iniciando el sistema de esta computadora…")
		inicio := time.Now()
		var detenidoDesde time.Time
		for {
			if responde(local, 3*time.Second) {
				return local, "", ""
			}
			est, det := estadoServicio()
			switch est {
			case "no_instalado":
				return "", "Falta el programa de la tienda en esta computadora.\n\nVuelva a instalar Ferretería MonteMart y elija " +
					"«Computadora principal». Los datos de la tienda no se pierden.", diagnostico(det)
			case "detenido":
				if detenidoDesde.IsZero() {
					detenidoDesde = time.Now()
				}
				// Windows lo reinicia solo si se cayó (a los 5, 15 y 60 s).
				if time.Since(detenidoDesde) > 80*time.Second {
					return "", "El sistema de esta computadora se detuvo y no vuelve a arrancar.\n\nPulse Reintentar. Si sigue igual, " +
						"envíe a soporte una foto de los detalles de abajo.", diagnostico(det)
				}
			default:
				detenidoDesde = time.Time{}
			}
			if time.Since(inicio) > 15*time.Second {
				avance("Preparando el sistema de esta computadora…\nLa primera vez, o después de una actualización, puede tardar varios minutos. No cierre esta ventana.")
			}
			if time.Since(inicio) > 12*time.Minute {
				return "", "El sistema de esta computadora no terminó de arrancar.\n\nPulse Reintentar o reinicie la computadora. " +
					"Si sigue igual, envíe a soporte una foto de los detalles de abajo.", diagnostico(det)
			}
			time.Sleep(2 * time.Second)
		}
	}

	avance("Buscando la computadora principal de la tienda…")
	cachePath := filepath.Join(carpetaUsuario(), "caja.json")
	var c cacheCaja
	if b, err := os.ReadFile(cachePath); err == nil {
		_ = json.Unmarshal(b, &c)
	}
	if c.URL != "" && responde(c.URL, 2*time.Second) {
		return c.URL, "", ""
	}
	ctx := context.Background()
	// Esta caja ya trabajó con una principal: al encender todo a la vez (o al volver la luz)
	// la principal tarda en arrancar, así que se la espera un rato antes de ir a la nube.
	espera := 10 * time.Second
	if c.NodoID != "" {
		espera = esperaPrincipal()
	}
	inicio := time.Now()
	for intento := 0; intento < 3 || time.Since(inicio) < espera; intento++ {
		if intento == 3 {
			avance("Esperando a la computadora principal…\nSi se está encendiendo, esta caja entrará sola en cuanto esté lista.")
		}
		p, err := buscarPrincipal(ctx, op.puerto, op.destinos, c.NodoID, 2*time.Second)
		if err == nil && responde(p.url(), 3*time.Second) {
			_ = os.MkdirAll(filepath.Dir(cachePath), 0o700)
			b, _ := json.Marshal(cacheCaja{URL: p.url(), NodoID: p.NodoID})
			_ = os.WriteFile(cachePath, b, 0o600)
			return p.url(), "", ""
		}
		if c.URL != "" && responde(c.URL, 2*time.Second) {
			return c.URL, "", ""
		}
		if err == nil {
			time.Sleep(2 * time.Second) // contestó pero su sistema aún no responde
		}
	}
	avance("No se encontró la computadora principal. Probando el sistema en línea…")
	if responde(urlNubeRevisar, 6*time.Second) {
		return urlNube, "", ""
	}
	return "", "No se encontró la computadora principal de la tienda y no hay internet.\n\n" +
		"Revise que la computadora principal esté encendida y que esta caja esté conectada al mismo " +
		"router (Wi-Fi o cable). Luego pulse Reintentar.", ""
}

// esperaPrincipal: cuánto esperar a una principal conocida que no contesta (3 minutos;
// MONTEMART_ESPERA_PRINCIPAL en segundos, para pruebas).
func esperaPrincipal() time.Duration {
	if n, err := strconv.Atoi(os.Getenv("MONTEMART_ESPERA_PRINCIPAL")); err == nil && n >= 0 {
		return time.Duration(n) * time.Second
	}
	return 3 * time.Minute
}

// diagnostico: estado del servicio y el final de los registros del programa de la tienda (los
// puede leer cualquier usuario de la computadora), para que soporte vea por qué no arrancó.
func diagnostico(servicio string) string {
	partes := []string{servicio}
	base := os.Getenv("ProgramData")
	if base == "" {
		base = `C:\ProgramData`
	}
	for _, f := range []struct {
		nombre string
		n      int
	}{{"servidor.log", 30}, {"postgrest.log", 10}, {"postgresql.log", 8}} {
		p := filepath.Join(base, "MonteMart Servidor", "registros", f.nombre)
		b, err := os.ReadFile(p)
		switch {
		case err != nil:
			partes = append(partes, "--- "+f.nombre+": no se pudo leer ("+err.Error()+")")
		case strings.TrimSpace(string(b)) == "":
			partes = append(partes, "--- "+f.nombre+": vacío")
		default:
			lineas := strings.Split(strings.TrimRight(strings.ReplaceAll(string(b), "\r", ""), "\n"), "\n")
			if len(lineas) > f.n {
				lineas = lineas[len(lineas)-f.n:]
			}
			partes = append(partes, "--- "+f.nombre+":\n"+strings.Join(lineas, "\n"))
		}
	}
	return strings.Join(partes, "\n")
}

func responde(url string, t time.Duration) bool {
	ctx, cancel := context.WithTimeout(context.Background(), t)
	defer cancel()
	u := url
	if strings.HasPrefix(url, "http://") {
		u = strings.TrimSuffix(strings.TrimRight(url, "/"), "/servidor") + "/auth/v1/health"
	}
	req, _ := http.NewRequestWithContext(ctx, http.MethodGet, u, nil)
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		return false
	}
	res.Body.Close()
	return res.StatusCode < 400
}

func carpetaUsuario() string {
	if d := os.Getenv("LOCALAPPDATA"); d != "" {
		return filepath.Join(d, "MonteMart")
	}
	d, _ := os.UserConfigDir()
	return filepath.Join(d, "MonteMart")
}

const pantallaHTML = `<!doctype html>
<html lang="es"><head><meta charset="utf-8"><title>Ferretería MonteMart</title>
<style>
 html,body{height:100%;margin:0}
 body{font-family:system-ui,Segoe UI,Arial,sans-serif;background:#f4f5f9;color:#1f2340;display:flex;align-items:center;justify-content:center}
 .card{background:#fff;border-radius:14px;padding:32px 36px;max-width:560px;box-shadow:0 2px 10px #0002;text-align:center}
 h1{font-size:22px;margin:0 0 18px} p{line-height:1.5;white-space:pre-line}
 .giro{width:38px;height:38px;border:4px solid #d7daea;border-top-color:#262b4d;border-radius:50%;margin:0 auto 16px;animation:g 1s linear infinite}
 @keyframes g{to{transform:rotate(360deg)}}
 .err{color:#b91c1c;font-weight:600}
 button{font:inherit;background:#262b4d;color:#fff;border:0;border-radius:8px;padding:10px 22px;cursor:pointer;margin-top:8px}
 details{text-align:left;margin-top:16px;font-size:12px;color:#556} pre{white-space:pre-wrap;max-height:220px;overflow:auto;background:#eef0f7;padding:8px;border-radius:6px}
</style></head><body><div class="card">
<h1>Ferretería MonteMart</h1>
<div id="giro" class="giro"></div>
<p id="texto">Abriendo…</p>
<div id="error" hidden><button id="reintentar">Reintentar</button>
<details id="det" open hidden><summary>Detalles para soporte</summary><pre id="detalles"></pre><button id="copiar" type="button">Copiar detalles</button></details></div>
</div>
<script>
const $ = (id) => document.getElementById(id);
async function ver() {
  let e = null;
  try { e = await fetch('/estado', {cache: 'no-store'}).then(r => r.json()); } catch (x) {}
  if (!e) return setTimeout(ver, 1000);
  $('texto').textContent = e.texto || '';
  if (e.fase === 'listo') { location.replace(e.url); return; }
  const err = e.fase === 'error';
  $('error').hidden = !err; $('giro').hidden = err; $('texto').className = err ? 'err' : '';
  $('det').hidden = !e.detalles; $('detalles').textContent = e.detalles || '';
  setTimeout(ver, err ? 3000 : 700);
}
$('copiar').onclick = async () => { try { await navigator.clipboard.writeText($('detalles').textContent); $('copiar').textContent = 'Copiado'; } catch (x) {} };
$('reintentar').onclick = async () => { await fetch('/reintentar', {method: 'POST'}).catch(() => {}); };
ver();
</script></body></html>`
