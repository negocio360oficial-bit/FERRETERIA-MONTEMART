//go:build windows

package main

import (
	"fmt"
	"log"
	"os"
	"os/signal"
	"time"

	"golang.org/x/sys/windows/svc"
	"golang.org/x/sys/windows/svc/mgr"
)

const nombreServicio = "MonteMartServidor"

func esServicio() bool {
	ok, err := svc.IsWindowsService()
	return err == nil && ok
}

type handler struct{ r Rutas }

func (h handler) Execute(_ []string, req <-chan svc.ChangeRequest, st chan<- svc.Status) (bool, uint32) {
	st <- svc.Status{State: svc.StartPending}
	stop, err := arrancar(h.r)
	if err != nil {
		log.Printf("No se pudo iniciar: %v", err)
		return true, 1
	}
	st <- svc.Status{State: svc.Running, Accepts: svc.AcceptStop | svc.AcceptShutdown}
	for c := range req {
		switch c.Cmd {
		case svc.Interrogate:
			st <- c.CurrentStatus
		case svc.Stop, svc.Shutdown:
			st <- svc.Status{State: svc.StopPending}
			stop()
			return false, 0
		}
	}
	return false, 0
}

func correrComoServicio(r Rutas) {
	if err := svc.Run(nombreServicio, handler{r}); err != nil {
		log.Printf("Servicio: %v", err)
	}
}

func instalarServicio() error {
	exePath, err := os.Executable()
	if err != nil {
		return err
	}
	m, err := mgr.Connect()
	if err != nil {
		return fmt.Errorf("abra el instalador como administrador: %w", err)
	}
	defer m.Disconnect()
	if s, err := m.OpenService(nombreServicio); err == nil {
		s.Close()
		return nil // ya instalado
	}
	s, err := m.CreateService(nombreServicio, exePath, mgr.Config{
		DisplayName: "Ferretería MonteMart - Servidor de la tienda",
		Description: "Sistema completo de la ferretería para trabajar sin internet.",
		StartType:   mgr.StartAutomatic,
		// Cuenta sin privilegios de administrador (como el servicio oficial de PostgreSQL).
		ServiceStartName: `NT AUTHORITY\NetworkService`,
	}, "servir")
	if err != nil {
		return err
	}
	defer s.Close()
	// Si se cae, Windows lo vuelve a iniciar.
	_ = s.SetRecoveryActions([]mgr.RecoveryAction{
		{Type: mgr.ServiceRestart, Delay: 5 * time.Second},
		{Type: mgr.ServiceRestart, Delay: 15 * time.Second},
		{Type: mgr.ServiceRestart, Delay: 60 * time.Second},
	}, 3600)
	return s.Start()
}

func desinstalarServicio() error {
	m, err := mgr.Connect()
	if err != nil {
		return err
	}
	defer m.Disconnect()
	s, err := m.OpenService(nombreServicio)
	if err != nil {
		return nil
	}
	defer s.Close()
	_, _ = s.Control(svc.Stop)
	for i := 0; i < 30; i++ {
		if q, err := s.Query(); err != nil || q.State == svc.Stopped {
			break
		}
		time.Sleep(time.Second)
	}
	return s.Delete()
}

func esperarSenal() {
	ch := make(chan os.Signal, 1)
	signal.Notify(ch, os.Interrupt)
	<-ch
}

// detenerServicio detiene el servicio (si estaba en marcha) y avisa si lo estaba.
func detenerServicio() (bool, error) {
	m, err := mgr.Connect()
	if err != nil {
		return false, fmt.Errorf("ejecute como administrador: %w", err)
	}
	defer m.Disconnect()
	s, err := m.OpenService(nombreServicio)
	if err != nil {
		return false, nil
	}
	defer s.Close()
	q, err := s.Query()
	if err != nil || q.State == svc.Stopped {
		return false, nil
	}
	if _, err := s.Control(svc.Stop); err != nil {
		return false, fmt.Errorf("no se pudo detener el servicio: %w", err)
	}
	for i := 0; i < 60; i++ {
		if q, err := s.Query(); err != nil || q.State == svc.Stopped {
			return true, nil
		}
		time.Sleep(time.Second)
	}
	return true, fmt.Errorf("el servicio no se detuvo a tiempo")
}

func iniciarServicio() error {
	m, err := mgr.Connect()
	if err != nil {
		return err
	}
	defer m.Disconnect()
	s, err := m.OpenService(nombreServicio)
	if err != nil {
		return err
	}
	defer s.Close()
	return s.Start()
}
