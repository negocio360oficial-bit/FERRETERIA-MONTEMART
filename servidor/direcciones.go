package main

import (
	"context"
	"fmt"
	"net"
	"os"
	"slices"
	"strings"
	"time"
)

// Direcciones del servidor en la red del local, informadas a la nube para que
// las cajas que abren el sistema desde internet lo encuentren solas (y pasen a
// él cuando se cae el internet). Primero la de la tarjeta de red que sale a
// internet; luego las demás privadas (máximo 4; la nube solo acepta redes privadas).
func direccionesLocales(puerto int) []string {
	if v := os.Getenv("MONTEMART_DIRECCIONES"); v != "" { // solo para pruebas
		return strings.Split(v, ",")
	}
	var out []string
	if c, err := net.Dial("udp", "8.8.8.8:53"); err == nil { // no envía nada: solo elige la ruta
		if a, ok := c.LocalAddr().(*net.UDPAddr); ok && a.IP.To4() != nil && a.IP.IsPrivate() {
			out = append(out, fmt.Sprintf("http://%s:%d", a.IP, puerto))
		}
		c.Close()
	}
	for _, u := range lanAddresses(puerto) {
		if !slices.Contains(out, u) {
			out = append(out, u)
		}
	}
	if len(out) > 4 {
		out = out[:4]
	}
	return out
}

func (s *sincronizador) informarDirecciones(ctx context.Context) error {
	dirs := direccionesLocales(s.cop.cfg.get().Puerto)
	clave := strings.Join(dirs, ",")
	if clave == s.dirInformadas && time.Since(s.dirInformadasEn) < time.Hour {
		return nil
	}
	var r struct {
		OK bool `json:"ok"`
	}
	if err := s.cop.cloudRPC(ctx, "sync_report_urls", map[string]any{"p_token": s.cop.cfg.get().TokenNodo, "p_urls": dirs}, &r); err != nil {
		return err
	}
	s.dirInformadas, s.dirInformadasEn = clave, time.Now()
	return nil
}
