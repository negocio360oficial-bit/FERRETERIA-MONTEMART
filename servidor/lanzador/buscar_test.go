package main

import (
	"context"
	"encoding/json"
	"net"
	"testing"
	"time"
)

func responder(t *testing.T, ip string, port int, nodo string) {
	t.Helper()
	pc, err := net.ListenUDP("udp4", &net.UDPAddr{IP: net.ParseIP(ip), Port: port})
	if err != nil {
		t.Skipf("sin %s: %v", ip, err)
	}
	t.Cleanup(func() { pc.Close() })
	go func() {
		buf := make([]byte, 64)
		for {
			n, addr, err := pc.ReadFromUDP(buf)
			if err != nil {
				return
			}
			if string(buf[:n]) != preguntaDescubrir {
				continue
			}
			b, _ := json.Marshal(map[string]any{"montemart": 1, "puerto": 8080, "nodo_id": nodo, "empresa": "Prueba"})
			_, _ = pc.WriteToUDP(b, addr)
		}
	}()
}

func TestBuscarPrincipal(t *testing.T) {
	probe, _ := net.ListenUDP("udp4", &net.UDPAddr{IP: net.ParseIP("127.0.0.1")})
	port := probe.LocalAddr().(*net.UDPAddr).Port
	probe.Close()

	ctx := context.Background()
	if _, err := buscarPrincipal(ctx, port, []string{"127.0.0.1"}, "", 300*time.Millisecond); err != errNoEncontrada {
		t.Fatalf("sin principal debía fallar: %v", err)
	}
	responder(t, "127.0.0.1", port, "nodo-a")
	responder(t, "127.0.0.2", port, "nodo-b")
	p, err := buscarPrincipal(ctx, port, []string{"127.0.0.1", "127.0.0.2"}, "nodo-b", time.Second)
	if err != nil || p.NodoID != "nodo-b" || p.url() != "http://127.0.0.2:8080/" {
		t.Fatalf("debía preferir la principal conocida: %+v %v", p, err)
	}
	p, err = buscarPrincipal(ctx, port, []string{"127.0.0.1"}, "otra", 500*time.Millisecond)
	if err != nil || p.NodoID != "nodo-a" {
		t.Fatalf("si la conocida no contesta, sirve otra principal: %+v %v", p, err)
	}
}

func TestDestinosDifusion(t *testing.T) {
	d := destinosDifusion()
	if len(d) == 0 || d[0] != "255.255.255.255" {
		t.Fatalf("destinos: %v", d)
	}
}
