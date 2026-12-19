package main

import (
	"context"
	"encoding/json"
	"errors"
	"net"
	"strconv"
	"time"
)

// Debe coincidir con servidor/descubrir.go.
const preguntaDescubrir = "MONTEMART?"

type principal struct {
	MonteMart int    `json:"montemart"`
	Puerto    int    `json:"puerto"`
	NodoID    string `json:"nodo_id"`
	Nodo      string `json:"nodo"`
	EmpresaID string `json:"empresa_id"`
	Empresa   string `json:"empresa"`
	IP        string `json:"-"`
}

func (p principal) url() string {
	return "http://" + net.JoinHostPort(p.IP, strconv.Itoa(p.Puerto)) + "/"
}

// destinosDifusion: la difusión general y la de cada red del equipo (en Windows la
// general sale por una sola tarjeta de red; la dirigida llega a todas).
func destinosDifusion() []string {
	out := []string{"255.255.255.255"}
	ifs, _ := net.Interfaces()
	for _, i := range ifs {
		if i.Flags&net.FlagUp == 0 || i.Flags&net.FlagLoopback != 0 || i.Flags&net.FlagBroadcast == 0 {
			continue
		}
		addrs, _ := i.Addrs()
		for _, a := range addrs {
			n, ok := a.(*net.IPNet)
			if !ok || n.IP.To4() == nil || !n.IP.IsPrivate() {
				continue
			}
			ip, mask := n.IP.To4(), n.Mask
			if len(mask) == 16 {
				mask = mask[12:]
			}
			b := make(net.IP, 4)
			for k := 0; k < 4; k++ {
				b[k] = ip[k] | ^mask[k]
			}
			out = append(out, b.String())
		}
	}
	return out
}

var errNoEncontrada = errors.New("no se encontró la computadora principal")

// buscarPrincipal pregunta en la red y devuelve la principal que contesta. Si hay una
// preferida (la última usada por esta caja) y contesta, gana esa.
func buscarPrincipal(ctx context.Context, puerto int, destinos []string, preferida string, espera time.Duration) (principal, error) {
	conn, err := net.ListenUDP("udp4", &net.UDPAddr{})
	if err != nil {
		return principal{}, err
	}
	defer conn.Close()
	for _, d := range destinos {
		if ip := net.ParseIP(d); ip != nil {
			_, _ = conn.WriteToUDP([]byte(preguntaDescubrir), &net.UDPAddr{IP: ip, Port: puerto})
		}
	}
	limite := time.Now().Add(espera)
	if dl, ok := ctx.Deadline(); ok && dl.Before(limite) {
		limite = dl
	}
	_ = conn.SetReadDeadline(limite)
	var primera *principal
	buf := make([]byte, 2048)
	for {
		n, addr, err := conn.ReadFromUDP(buf)
		if err != nil {
			break
		}
		var p principal
		if json.Unmarshal(buf[:n], &p) != nil || p.MonteMart != 1 || p.Puerto <= 0 || p.Puerto > 65535 {
			continue
		}
		if !(addr.IP.IsPrivate() || addr.IP.IsLoopback() || addr.IP.IsLinkLocalUnicast()) {
			continue
		}
		p.IP = addr.IP.String()
		if preferida == "" || p.NodoID == preferida {
			return p, nil
		}
		if primera == nil {
			primera = &p
		}
	}
	if primera != nil {
		return *primera, nil
	}
	return principal{}, errNoEncontrada
}
