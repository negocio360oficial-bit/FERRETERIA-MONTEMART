//go:build windows

package main

import (
	"errors"
	"fmt"
	"log"
	"os"
	"os/signal"
	"time"

	"golang.org/x/sys/windows"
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

// instalarServicio crea el servicio o, si ya existe (actualización), lo deja apuntando a este
// programa, automático y con reinicio si falla; luego lo inicia. No se borra y se vuelve a crear:
// un servicio recién borrado queda «marcado para eliminación» hasta que Windows suelta todos
// sus usos, y crearlo encima en ese momento lo deja sin arrancar o desaparece al reiniciar.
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
	cfg := mgr.Config{
		DisplayName: "Ferretería MonteMart - Servidor de la tienda",
		Description: "Sistema completo de la ferretería para trabajar sin internet.",
		StartType:   mgr.StartAutomatic,
		// Cuenta sin privilegios de administrador (como el servicio oficial de PostgreSQL).
		ServiceStartName: `NT AUTHORITY\NetworkService`,
	}
	var s *mgr.Service
	for intento := 0; ; intento++ {
		if s, err = m.OpenService(nombreServicio); err == nil {
			actual, qerr := s.Config()
			if qerr == nil {
				actual.BinaryPathName = fmt.Sprintf(`"%s" servir`, exePath)
				actual.StartType = mgr.StartAutomatic
				actual.DisplayName, actual.Description = cfg.DisplayName, cfg.Description
				actual.ServiceStartName = cfg.ServiceStartName
				err = s.UpdateConfig(actual)
			} else {
				err = qerr
			}
		} else {
			s, err = m.CreateService(nombreServicio, exePath, cfg, "servir")
		}
		if err == nil {
			break
		}
		if s != nil {
			s.Close()
			s = nil
		}
		// ERROR_SERVICE_MARKED_FOR_DELETE (1072): esperar a que Windows termine de borrarlo.
		if errors.Is(err, windows.ERROR_SERVICE_MARKED_FOR_DELETE) && intento < 60 {
			time.Sleep(time.Second)
			continue
		}
		return fmt.Errorf("no se pudo registrar el servicio: %w", err)
	}
	defer s.Close()
	// Si se cae, Windows lo vuelve a iniciar.
	_ = s.SetRecoveryActions([]mgr.RecoveryAction{
		{Type: mgr.ServiceRestart, Delay: 5 * time.Second},
		{Type: mgr.ServiceRestart, Delay: 15 * time.Second},
		{Type: mgr.ServiceRestart, Delay: 60 * time.Second},
	}, 3600)
	if q, err := s.Query(); err == nil && q.State != svc.Stopped {
		return nil // ya está en marcha
	}
	if err := s.Start(); err != nil && !errors.Is(err, windows.ERROR_SERVICE_ALREADY_RUNNING) {
		return fmt.Errorf("no se pudo iniciar el servicio: %w", err)
	}
	return nil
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
