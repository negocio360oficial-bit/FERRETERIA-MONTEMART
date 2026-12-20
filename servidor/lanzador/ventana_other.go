//go:build !windows

package main

import (
	"fmt"
	"os"
	"os/exec"
)

func abrirVentana(url string) error {
	if os.Getenv("MONTEMART_IMPRIMIR_VENTANA") != "" { // pruebas: solo dice qué abriría
		fmt.Println("VENTANA " + url)
		return nil
	}
	return exec.Command("xdg-open", url).Start()
}

func mensaje(titulo, texto string, reintentar bool) bool {
	fmt.Fprintln(os.Stderr, titulo+": "+texto)
	return false
}

// Fuera de Windows (pruebas) no hay servicio: se puede simular con MONTEMART_ESTADO_SERVICIO.
func estadoServicio() (string, string) {
	if v := os.Getenv("MONTEMART_ESTADO_SERVICIO"); v != "" {
		return v, "Servicio simulado: " + v
	}
	return "en_marcha", ""
}
