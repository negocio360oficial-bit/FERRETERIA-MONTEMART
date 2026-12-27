//go:build !windows

package main

import (
	"fmt"
	"os"
)

// Fuera de Windows (pruebas) solo se dice qué se abriría.
func abrirVentana(url, perfil string) (func(), error) {
	fmt.Println("VENTANA " + url + " PERFIL " + perfil)
	return nil, nil
}

func otrasUnidades() []string { return nil }

func preguntar(titulo, texto string) bool {
	fmt.Fprintln(os.Stderr, titulo+": "+texto)
	return os.Getenv("MONTEMART_RESPONDER") == "si"
}

func elegirArchivo(titulo, dir string) string { return "" }

func mensaje(titulo, texto string, reintentar bool) bool {
	fmt.Fprintln(os.Stderr, titulo+": "+texto)
	return false
}

func iniciarServicio() error { return fmt.Errorf("sin servicio fuera de Windows") }
