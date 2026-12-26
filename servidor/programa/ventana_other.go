//go:build !windows

package main

import (
	"fmt"
	"os"
)

// Fuera de Windows (pruebas) solo se dice qué se abriría.
func abrirVentana(url, perfil string) error {
	fmt.Println("VENTANA " + url + " PERFIL " + perfil)
	return nil
}

func mensaje(titulo, texto string, reintentar bool) bool {
	fmt.Fprintln(os.Stderr, titulo+": "+texto)
	return false
}

func iniciarServicio() error { return fmt.Errorf("sin servicio fuera de Windows") }
