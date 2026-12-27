// Ferretería MonteMart para Windows, versión 4: el programa liviano (ARQUITECTURA §12).
//
// No instala base de datos ni servicio. Abre el sistema (la página publicada) en su propia
// ventana de Edge, con un perfil propio del programa: ahí la app guarda su copia local para
// trabajar sin internet. Si se borran los datos del Edge de siempre, la copia no se pierde.
//
// Uso:
//
//	montemart                      abre el sistema; al cerrarlo guarda un respaldo de la copia
//	montemart -restaurar [archivo] restaura un respaldo (acceso «Restaurar respaldo» del menú Inicio)
//	montemart -retirar-servidor    (lo ejecuta el instalador) retira el servidor de la tienda
//	                               de la versión 3 si no le queda nada por enviar a la nube
package main

import (
	"context"
	"flag"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"time"
)

var version = "desarrollo"

const (
	titulo       = "Ferretería MonteMart"
	urlSistema   = "https://negocio360oficial-bit.github.io/FERRETERIA-MONTEMART/?escritorio=4"
	urlRevisar   = "https://negocio360oficial-bit.github.io/FERRETERIA-MONTEMART/version.json"
	marcaAbierto = "abierto-con-internet"
	envSistema   = "MONTEMART_URL_SISTEMA" // pruebas
	envRevisar   = "MONTEMART_URL_REVISAR" // pruebas
	envCarpeta   = "MONTEMART_CARPETA"     // pruebas
)

func main() {
	retirarFlag := flag.Bool("retirar-servidor", false, "retirar el servidor de la tienda (versión 3); lo usa el instalador")
	datos := flag.String("datos", "", "carpeta de datos del servidor de la tienda (pruebas)")
	espera := flag.Duration("espera", 10*time.Minute, "cuánto esperar a que el servidor envíe lo pendiente")
	ver := flag.Bool("version", false, "mostrar la versión")
	restaurarFlag := flag.Bool("restaurar", false, "restaurar un respaldo de la copia de esta computadora (acceso del menú Inicio); opcional: ruta del .zip")
	flag.Parse()
	if *ver {
		fmt.Println(version)
		return
	}
	if *retirarFlag {
		dir := *datos
		if dir == "" {
			dir = carpetaServidor()
		}
		r := retirar(context.Background(), opcionesRetiro{dir: dir, espera: *espera, iniciar: iniciarServicio, log: func(s string) { fmt.Println(s) }})
		fmt.Println(r.mensaje)
		guardarRegistro(dir, r)
		os.Exit(r.codigo)
	}
	if *restaurarFlag {
		restaurarRespaldo(flag.Arg(0))
		return
	}
	abrir()
}

func entorno(clave, def string) string {
	if v := os.Getenv(clave); v != "" {
		return v
	}
	return def
}

// carpetaPrograma: datos de este programa para el usuario de Windows (perfil del navegador).
func carpetaPrograma() string {
	if d := os.Getenv(envCarpeta); d != "" {
		return d
	}
	if d := os.Getenv("LOCALAPPDATA"); d != "" {
		return filepath.Join(d, "MonteMart")
	}
	d, _ := os.UserConfigDir()
	return filepath.Join(d, "MonteMart")
}

// abrir abre el sistema. La primera vez hace falta internet (para guardar el sistema en la
// computadora); después abre aunque no haya.
func abrir() {
	dir := carpetaPrograma()
	_ = os.MkdirAll(dir, 0o700)
	marca := filepath.Join(dir, marcaAbierto)
	for {
		if hayInternet(entorno(envRevisar, urlRevisar)) {
			_ = os.WriteFile(marca, []byte(time.Now().Format(time.RFC3339)), 0o600)
			break
		}
		if _, err := os.Stat(marca); err == nil {
			break // ya se abrió antes con internet: el sistema está guardado en la computadora
		}
		if !mensaje(titulo, "Para abrir el sistema por primera vez en esta computadora hace falta internet.\n\n"+
			"Conéctela a internet y pulse Reintentar. Después ya abre aunque no haya internet.", true) {
			return
		}
	}
	perfil := filepath.Join(dir, "Navegador")
	esperar, err := abrirVentana(entorno(envSistema, urlSistema), perfil)
	if err != nil {
		mensaje(titulo, "No se pudo abrir la ventana del sistema: "+err.Error()+"\n\nInstale Microsoft Edge o Google Chrome.", false)
		return
	}
	if esperar != nil {
		esperar()
		respaldarAlCerrar(perfil)
	}
}

func hayInternet(url string) bool {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	req, _ := http.NewRequestWithContext(ctx, http.MethodHead, url, nil)
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		return false
	}
	res.Body.Close()
	return res.StatusCode < 500
}
