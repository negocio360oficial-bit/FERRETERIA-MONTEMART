package main

import (
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"sync"
)

// Config se guarda en <datos>/servidor.json. Contiene secretos locales
// (clave JWT, contraseñas de PostgreSQL y el token del nodo): la carpeta de
// datos solo debe ser legible por el sistema y los administradores.
type Config struct {
	Puerto          int `json:"puerto"`
	PuertoPG        int `json:"puerto_pg"`
	PuertoPostgrest int `json:"puerto_postgrest"`
	// Puerto UDP en el que la principal contesta a las cajas que la buscan (-1: no contestar).
	PuertoDescubrir int    `json:"puerto_descubrir,omitempty"`
	JWTSecret       string `json:"jwt_secret"`
	PGPassword      string `json:"pg_password"`
	AuthPassword    string `json:"authenticator_password"`

	NubeURL   string `json:"nube_url"`
	NubeClave string `json:"nube_clave"`

	// Vinculación con la nube (vacío hasta canjear el código).
	TokenNodo     string `json:"token_nodo,omitempty"`
	NodoID        string `json:"nodo_id,omitempty"`
	NodoNombre    string `json:"nodo_nombre,omitempty"`
	EmpresaID     string `json:"empresa_id,omitempty"`
	EmpresaNombre string `json:"empresa_nombre,omitempty"`
	CopiaInicial  string `json:"copia_inicial,omitempty"`
	// Rango propio de identificadores numéricos (lo asigna la nube al vincular).
	IDBase int64 `json:"id_base,omitempty"`
	// Número de esta computadora dentro de la empresa (1, 2, 3…): serie propia de documentos y turnos.
	Numero int `json:"numero,omitempty"`
	// Carpeta adicional para copiar los respaldos (por ejemplo una memoria USB).
	CopiaExterna string `json:"copia_externa,omitempty"`
}

// Proyecto de la nube (mismos valores públicos que el sitio).
const (
	nubeURLPorDefecto   = "https://tygpjsdbferfkohjsyji.supabase.co"
	nubeClavePorDefecto = "sb_publishable_q-8C4s47zgzNGyKfiUv9iQ_ejm_mi7q"
)

type configStore struct {
	mu   sync.Mutex
	path string
	c    Config
}

func randHex(n int) string {
	b := make([]byte, n)
	if _, err := rand.Read(b); err != nil {
		panic(err)
	}
	return hex.EncodeToString(b)
}

func loadConfig(dir string) (*configStore, error) {
	s := &configStore{path: filepath.Join(dir, "servidor.json")}
	data, err := os.ReadFile(s.path)
	if err != nil && !errors.Is(err, os.ErrNotExist) {
		return nil, err
	}
	if err == nil {
		if err := json.Unmarshal(data, &s.c); err != nil {
			return nil, err
		}
	}
	c := &s.c
	if c.Puerto == 0 {
		c.Puerto = 8080
	}
	if c.PuertoPG == 0 {
		c.PuertoPG = 54329
	}
	if c.PuertoPostgrest == 0 {
		c.PuertoPostgrest = 54330
	}
	if c.PuertoDescubrir == 0 {
		c.PuertoDescubrir = puertoDescubrirPorDefecto
	}
	if c.JWTSecret == "" {
		c.JWTSecret = randHex(32)
	}
	if c.PGPassword == "" {
		c.PGPassword = randHex(18)
	}
	if c.AuthPassword == "" {
		c.AuthPassword = randHex(18)
	}
	if c.NubeURL == "" {
		c.NubeURL = nubeURLPorDefecto
	}
	if c.NubeClave == "" {
		c.NubeClave = nubeClavePorDefecto
	}
	return s, s.save()
}

func (s *configStore) get() Config {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.c
}

func (s *configStore) update(f func(c *Config)) error {
	s.mu.Lock()
	f(&s.c)
	s.mu.Unlock()
	return s.save()
}

func (s *configStore) save() error {
	s.mu.Lock()
	data, err := json.MarshalIndent(s.c, "", "  ")
	s.mu.Unlock()
	if err != nil {
		return err
	}
	tmp := s.path + ".tmp"
	if err := os.WriteFile(tmp, data, 0o600); err != nil {
		return err
	}
	return os.Rename(tmp, s.path)
}
