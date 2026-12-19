package main

// Anuncio en la red del local: las cajas (el mismo programa instalado como «Caja»)
// preguntan por difusión UDP dónde está la computadora principal, y esta responde
// con su puerto y su empresa. Así nadie tiene que escribir direcciones.
// Solo responde cuando ya está configurada (vinculada y con la copia de datos).

import (
	"context"
	"encoding/json"
	"log"
	"net"
	"os"
	"strconv"
	"strings"
	"time"
)

const (
	puertoDescubrirPorDefecto = 8089
	preguntaDescubrir         = "MONTEMART?"
)

// respuestaDescubrir viaja por la red local: nada secreto.
type respuestaDescubrir struct {
	MonteMart int    `json:"montemart"`
	Puerto    int    `json:"puerto"`
	NodoID    string `json:"nodo_id"`
	Nodo      string `json:"nodo"`
	EmpresaID string `json:"empresa_id"`
	Empresa   string `json:"empresa"`
}

func anunciar(ctx context.Context, cfg *configStore) {
	puerto := cfg.get().PuertoDescubrir
	if v, err := strconv.Atoi(os.Getenv("MONTEMART_PUERTO_DESCUBRIR")); err == nil {
		puerto = v // pruebas
	}
	if puerto <= 0 {
		return
	}
	pc, err := net.ListenPacket("udp4", net.JoinHostPort("", strconv.Itoa(puerto)))
	if err != nil {
		log.Printf("Anuncio en la red: no se pudo abrir el puerto UDP %d: %v", puerto, err)
		return
	}
	go func() { <-ctx.Done(); _ = pc.Close() }()
	buf := make([]byte, 512)
	for {
		n, addr, err := pc.ReadFrom(buf)
		if err != nil {
			if ctx.Err() != nil {
				return
			}
			time.Sleep(time.Second)
			continue
		}
		if !strings.HasPrefix(string(buf[:n]), preguntaDescubrir) {
			continue
		}
		if ua, ok := addr.(*net.UDPAddr); !ok || !(ua.IP.IsPrivate() || ua.IP.IsLoopback() || ua.IP.IsLinkLocalUnicast()) {
			continue
		}
		c := cfg.get()
		if c.TokenNodo == "" || c.CopiaInicial == "" {
			continue
		}
		data, _ := json.Marshal(respuestaDescubrir{MonteMart: 1, Puerto: c.Puerto, NodoID: c.NodoID, Nodo: c.NodoNombre,
			EmpresaID: c.EmpresaID, Empresa: c.EmpresaNombre})
		_, _ = pc.WriteTo(data, addr)
	}
}
