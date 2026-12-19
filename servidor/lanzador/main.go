// Ferretería MonteMart para Windows: el programa que abre el sistema en su propia ventana.
//
//   - En la computadora PRINCIPAL abre el sistema que guarda esta misma computadora
//     (funciona sin internet). La primera vez pide el usuario y la contraseña de la dueña.
//   - En una CAJA busca sola a la computadora principal en la red del local (mismo router)
//     y abre el sistema desde ella. Si no la encuentra pero hay internet, abre el sistema en línea.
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
	"net/http"
	"os"
	"path/filepath"
	"strings"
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

func main() {
	buscar := flag.Bool("buscar", false, "solo buscar la principal e imprimirla (pruebas)")
	puerto := flag.Int("puerto", puertoDescubrir, "puerto UDP de búsqueda")
	destino := flag.String("destino", "", "dirección a la que preguntar (pruebas)")
	estado := flag.Bool("estado", false, "abrir el estado de la computadora principal")
	flag.Parse()
	destinos := destinosDifusion()
	if *destino != "" {
		destinos = []string{*destino}
	}
	if *buscar {
		p, err := buscarPrincipal(context.Background(), *puerto, destinos, "", 2*time.Second)
		if err != nil {
			fmt.Println(err)
			os.Exit(1)
		}
		out, _ := json.Marshal(map[string]any{"url": p.url(), "nodo_id": p.NodoID, "empresa": p.Empresa})
		fmt.Println(string(out))
		return
	}
	for {
		url, msg := elegirURL(destinos, *puerto)
		if *estado && url != "" && rol() == "principal" {
			url += "servidor/"
		}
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

// elegirURL decide qué abrir; si no hay nada que abrir devuelve el mensaje para la persona.
func elegirURL(destinos []string, puertoUDP int) (string, string) {
	if rol() == "principal" {
		local := fmt.Sprintf("http://127.0.0.1:%d/", puertoPrincipal)
		// Al encender la computadora el programa de la tienda tarda un poco en arrancar.
		for i := 0; i < 90; i++ {
			if responde(local, 2*time.Second) {
				return local, ""
			}
			time.Sleep(time.Second)
		}
		return "", "El sistema de esta computadora todavía no arranca.\n\nEspere un momento y pulse Reintentar. Si sigue igual, reinicie la computadora."
	}

	cachePath := filepath.Join(carpetaUsuario(), "caja.json")
	var c cacheCaja
	if b, err := os.ReadFile(cachePath); err == nil {
		_ = json.Unmarshal(b, &c)
	}
	if c.URL != "" && responde(c.URL, 2*time.Second) {
		return c.URL, ""
	}
	ctx := context.Background()
	for intento := 0; intento < 3; intento++ {
		p, err := buscarPrincipal(ctx, puertoUDP, destinos, c.NodoID, 2*time.Second)
		if err == nil && responde(p.url(), 3*time.Second) {
			_ = os.MkdirAll(filepath.Dir(cachePath), 0o700)
			b, _ := json.Marshal(cacheCaja{URL: p.url(), NodoID: p.NodoID})
			_ = os.WriteFile(cachePath, b, 0o600)
			return p.url(), ""
		}
	}
	if responde(urlNubeRevisar, 6*time.Second) {
		return urlNube, ""
	}
	return "", "No se encontró la computadora principal de la tienda y no hay internet.\n\n" +
		"Revise que la computadora principal esté encendida, con el programa abierto, y que esta caja " +
		"esté conectada al mismo router (Wi-Fi o cable). Luego pulse Reintentar."
}

func responde(url string, t time.Duration) bool {
	ctx, cancel := context.WithTimeout(context.Background(), t)
	defer cancel()
	u := url
	if strings.HasPrefix(url, "http://") {
		u = strings.TrimRight(url, "/") + "/auth/v1/health"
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
