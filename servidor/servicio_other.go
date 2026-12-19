//go:build !windows

package main

import (
	"errors"
	"os"
	"os/signal"
	"syscall"
)

func esServicio() bool           { return false }
func correrComoServicio(r Rutas) {}
func instalarServicio() error    { return errors.New("solo en Windows") }
func desinstalarServicio() error { return errors.New("solo en Windows") }

func esperarSenal() {
	ch := make(chan os.Signal, 1)
	signal.Notify(ch, os.Interrupt, syscall.SIGTERM)
	<-ch
}

// Fuera de Windows (pruebas) no hay servicio que detener.
func detenerServicio() (bool, error) { return false, nil }
func iniciarServicio() error         { return nil }
