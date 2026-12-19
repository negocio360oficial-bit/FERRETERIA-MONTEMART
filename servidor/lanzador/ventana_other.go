//go:build !windows

package main

import (
	"fmt"
	"os"
	"os/exec"
)

func abrirVentana(url string) error { return exec.Command("xdg-open", url).Start() }

func mensaje(titulo, texto string, reintentar bool) bool {
	fmt.Fprintln(os.Stderr, titulo+": "+texto)
	return false
}
