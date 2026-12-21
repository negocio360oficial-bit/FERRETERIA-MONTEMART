package main

// Primera configuración de la computadora principal: la dueña entra con su usuario
// y contraseña de siempre (los de la nube) y esta computadora queda vinculada como
// la principal de su empresa, sin código. Si en ese momento no hay internet, la
// configuración queda en espera (los datos de acceso solo en memoria, nunca en
// disco) y se completa sola en cuanto vuelve la conexión.

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"os"
	"strconv"
	"strings"
	"sync"
	"time"
)

// Debe coincidir con src/lib/usuario.ts (usuarios sin correo).
const dominioUsuarios = "usuarios.montemart.invalid"

func usuarioACorreo(u string) string {
	v := strings.ToLower(strings.TrimSpace(u))
	if strings.Contains(v, "@") {
		return v
	}
	return v + "@" + dominioUsuarios
}

type empresaRef struct {
	ID     string `json:"id"`
	Nombre string `json:"nombre"`
}

type pedidoPrimera struct {
	Usuario    string `json:"usuario"`
	Password   string `json:"password"`
	Empresa    string `json:"empresa"`
	Reemplazar bool   `json:"reemplazar"`
}

// Resultado de un intento, tal como lo muestra el panel.
type estadoPrimera struct {
	Estado    string       `json:"estado"` // "", esperando_internet, elegir_empresa, ya_hay_principal, error, listo
	Mensaje   string       `json:"mensaje,omitempty"`
	Empresas  []empresaRef `json:"empresas,omitempty"`
	Principal string       `json:"principal,omitempty"`
	Ultimo    string       `json:"ultimo_contacto,omitempty"`
}

type primera struct {
	cop      *copiador
	alListo  func()
	nombre   string
	reintent time.Duration

	mu        sync.Mutex
	pendiente *pedidoPrimera
	est       estadoPrimera
	despertar chan struct{}
}

func newPrimera(cop *copiador, alListo func()) *primera {
	nombre, _ := os.Hostname()
	if v := os.Getenv("MONTEMART_NOMBRE_EQUIPO"); v != "" { // solo para pruebas (varias en la misma máquina)
		nombre = v
	}
	nombre = strings.TrimSpace(nombre)
	if len(nombre) < 2 {
		nombre = "Computadora principal"
	}
	seg := 30
	if v, err := strconv.Atoi(os.Getenv("MONTEMART_SYNC_SEGUNDOS")); err == nil && v > 0 {
		seg = v // pruebas
	}
	return &primera{cop: cop, alListo: alListo, nombre: nombre, reintent: time.Duration(seg) * time.Second, despertar: make(chan struct{}, 1)}
}

func (p *primera) estado() estadoPrimera {
	p.mu.Lock()
	defer p.mu.Unlock()
	return p.est
}

func (p *primera) poner(e estadoPrimera, pend *pedidoPrimera) {
	p.mu.Lock()
	p.est, p.pendiente = e, pend
	p.mu.Unlock()
}

// configurar hace un intento con los datos que escribió la persona.
func (p *primera) configurar(ped pedidoPrimera) estadoPrimera {
	if strings.TrimSpace(ped.Usuario) == "" || ped.Password == "" {
		return estadoPrimera{Estado: "error", Mensaje: "Escriba su usuario y su contraseña"}
	}
	e := p.intentar(ped)
	if e.Estado == "esperando_internet" {
		p.poner(e, &ped)
		select {
		case p.despertar <- struct{}{}:
		default:
		}
	} else {
		p.poner(e, nil)
	}
	return e
}

// run reintenta en segundo plano: la configuración pendiente por falta de internet
// y la copia inicial que se haya cortado a medias.
func (p *primera) run(ctx context.Context) {
	for {
		select {
		case <-ctx.Done():
			return
		case <-p.despertar:
		case <-time.After(p.reintent):
		}
		cfg := p.cop.cfg.get()
		if cfg.TokenNodo != "" && cfg.CopiaInicial != "" {
			continue
		}
		if cfg.TokenNodo != "" {
			// Ya vinculada, falta la copia (se cortó el internet a mitad).
			if err := p.cop.reintentarCopia(); err != nil {
				log.Printf("Copia inicial pendiente: %v", err)
				continue
			}
			p.poner(estadoPrimera{Estado: "listo"}, nil)
			p.alListo()
			continue
		}
		p.mu.Lock()
		ped := p.pendiente
		p.mu.Unlock()
		if ped == nil {
			continue
		}
		e := p.intentar(*ped)
		if e.Estado == "esperando_internet" {
			p.poner(e, ped)
		} else {
			p.poner(e, nil)
		}
	}
}

func (p *primera) intentar(ped pedidoPrimera) estadoPrimera {
	cfg := p.cop.cfg.get()
	if cfg.TokenNodo != "" && cfg.CopiaInicial != "" {
		return estadoPrimera{Estado: "listo"}
	}
	if cfg.TokenNodo != "" {
		if err := p.cop.reintentarCopia(); err != nil {
			return estadoDeError(err, "La copia de los datos no terminó")
		}
		p.alListo()
		return estadoPrimera{Estado: "listo"}
	}
	ctx, cancel := context.WithTimeout(context.Background(), 60*time.Second)
	defer cancel()
	sesion, err := p.entrar(ctx, ped.Usuario, ped.Password)
	if err != nil {
		return estadoDeError(err, "")
	}
	var ctxs []struct {
		CompanyID   string `json:"company_id"`
		CompanyName string `json:"company_name"`
		Locked      bool   `json:"locked"`
	}
	if err := p.cop.cloudRPCComo(ctx, sesion, "my_context", map[string]any{}, &ctxs); err != nil {
		return estadoDeError(err, "")
	}
	var empresas []empresaRef
	for _, c := range ctxs {
		empresas = append(empresas, empresaRef{ID: c.CompanyID, Nombre: c.CompanyName})
	}
	empresa := ""
	switch {
	case len(empresas) == 0:
		return estadoPrimera{Estado: "error", Mensaje: "Ese usuario no pertenece a ninguna empresa activa"}
	case len(empresas) == 1:
		empresa = empresas[0].ID
	default:
		for _, e := range empresas {
			if e.ID == ped.Empresa {
				empresa = e.ID
			}
		}
		if empresa == "" {
			return estadoPrimera{Estado: "elegir_empresa", Empresas: empresas, Mensaje: "Elija la empresa de esta tienda"}
		}
	}
	err = p.cop.vincularCon("Configurando esta computadora como la principal…", func(ctx context.Context) (vinculo, error) {
		var v vinculo
		err := p.cop.cloudRPCComo(ctx, sesion, "sync_link_auto",
			map[string]any{"p_company": empresa, "p_name": p.nombre, "p_reemplazar": ped.Reemplazar}, &v)
		return v, err
	})
	if err != nil {
		var nv errNoVinculado
		if errors.As(err, &nv) && nv.v.Code == "ya_hay_principal" {
			return estadoPrimera{Estado: "ya_hay_principal", Mensaje: nv.v.Message, Principal: nv.v.Nombre, Ultimo: nv.v.Ultimo, Empresas: empresas}
		}
		return estadoDeError(err, "")
	}
	p.alListo()
	return estadoPrimera{Estado: "listo"}
}

func estadoDeError(err error, prefijo string) estadoPrimera {
	var sn errSinNube
	if errors.As(err, &sn) {
		return estadoPrimera{Estado: "esperando_internet",
			Mensaje: "Sin internet. En cuanto vuelva la conexión, esta computadora se configura sola."}
	}
	m := err.Error()
	if prefijo != "" {
		m = prefijo + ": " + m
	}
	return estadoPrimera{Estado: "error", Mensaje: m}
}

var errCredenciales = errors.New("Usuario o contraseña incorrectos")

// entrar inicia sesión en la nube y devuelve el token de acceso del usuario.
func (p *primera) entrar(ctx context.Context, usuario, password string) (string, error) {
	cfg := p.cop.cfg.get()
	body, _ := json.Marshal(map[string]string{"email": usuarioACorreo(usuario), "password": password})
	req, _ := http.NewRequestWithContext(ctx, http.MethodPost,
		strings.TrimRight(cfg.NubeURL, "/")+"/auth/v1/token?grant_type=password", bytes.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("apikey", cfg.NubeClave)
	res, err := p.cop.http.Do(req)
	if err != nil {
		return "", errSinNube{err}
	}
	defer res.Body.Close()
	data, _ := io.ReadAll(io.LimitReader(res.Body, 1<<20))
	if res.StatusCode >= 500 {
		return "", errSinNube{fmt.Errorf("la nube respondió %d", res.StatusCode)}
	}
	if res.StatusCode == 400 || res.StatusCode == 401 || res.StatusCode == 403 {
		return "", errCredenciales
	}
	if res.StatusCode == 429 {
		return "", errors.New("Demasiados intentos; espere unos minutos y vuelva a intentar")
	}
	var tok struct {
		AccessToken string `json:"access_token"`
	}
	if err := json.Unmarshal(data, &tok); err != nil || res.StatusCode >= 300 || tok.AccessToken == "" {
		return "", fmt.Errorf("la nube respondió %d al iniciar sesión", res.StatusCode)
	}
	return tok.AccessToken, nil
}
