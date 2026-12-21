package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Desde aquí empiezan los identificadores numéricos creados en la tienda, para
// que nunca coincidan con los de la nube al sincronizar.
const inicioIDsLocales = int64(1_000_000_000_000)

type copiador struct {
	mu      sync.Mutex
	pool    *pgxpool.Pool
	cfg     *configStore
	msg     string
	running bool
	http    *http.Client
	// trabajo: la copia y la sincronización nunca corren a la vez.
	trabajo sync.Mutex
}

func newCopiador(pool *pgxpool.Pool, cfg *configStore) *copiador {
	return &copiador{pool: pool, cfg: cfg, http: &http.Client{Timeout: 90 * time.Second}}
}

func (c *copiador) estado() string {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.msg
}

func (c *copiador) set(msg string) {
	c.mu.Lock()
	c.msg = msg
	c.mu.Unlock()
	log.Print(msg)
}

func (c *copiador) cloudRPC(ctx context.Context, name string, args any, out any) error {
	return c.cloudRPCComo(ctx, "", name, args, out)
}

// errSinNube: no se pudo llegar a la nube (sin internet); se puede reintentar.
type errSinNube struct{ err error }

func (e errSinNube) Error() string { return "no hay conexión con la nube: " + e.err.Error() }
func (e errSinNube) Unwrap() error { return e.err }

// cloudRPCComo llama una función de la nube; con sesion (JWT de un usuario) actúa
// como ese usuario, sin ella como anónimo (la autoriza el token del nodo).
func (c *copiador) cloudRPCComo(ctx context.Context, sesion, name string, args any, out any) error {
	cfg := c.cfg.get()
	body, _ := json.Marshal(args)
	req, _ := http.NewRequestWithContext(ctx, http.MethodPost, strings.TrimRight(cfg.NubeURL, "/")+"/rest/v1/rpc/"+name, bytes.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("apikey", cfg.NubeClave)
	if sesion != "" {
		req.Header.Set("Authorization", "Bearer "+sesion)
	} else if !strings.HasPrefix(cfg.NubeClave, "sb_") {
		req.Header.Set("Authorization", "Bearer "+cfg.NubeClave)
	}
	res, err := c.http.Do(req)
	if err != nil {
		return errSinNube{err}
	}
	defer res.Body.Close()
	data, _ := io.ReadAll(res.Body)
	if res.StatusCode >= 500 {
		return errSinNube{fmt.Errorf("la nube respondió %d", res.StatusCode)}
	}
	if res.StatusCode >= 300 {
		var e struct{ Message string }
		_ = json.Unmarshal(data, &e)
		if e.Message == "" {
			e.Message = fmt.Sprintf("la nube respondió %d", res.StatusCode)
		}
		return errors.New(e.Message)
	}
	return json.Unmarshal(data, out)
}

// vinculo: lo que devuelve la nube al vincular (sync_link_claim / sync_link_auto).
type vinculo struct {
	Ok          bool   `json:"ok"`
	Code        string `json:"code"`
	Message     string `json:"message"`
	Nombre      string `json:"nombre"`
	Ultimo      string `json:"ultimo_contacto"`
	Token       string `json:"token"`
	NodeID      string `json:"node_id"`
	CompanyID   string `json:"company_id"`
	CompanyName string `json:"company_name"`
	NodeName    string `json:"node_name"`
}

// errNoVinculado: la nube respondió pero no vinculó (permiso, ya hay principal…).
type errNoVinculado struct{ v vinculo }

func (e errNoVinculado) Error() string {
	if e.v.Message != "" {
		return e.v.Message
	}
	return "La nube no vinculó esta computadora"
}

// vincularYCopiar canjea el código y copia todos los datos de la empresa.
func (c *copiador) vincularYCopiar(code string) error {
	return c.vincularCon("Canjeando el código de vinculación…", func(ctx context.Context) (vinculo, error) {
		var v vinculo
		err := c.cloudRPC(ctx, "sync_link_claim", map[string]any{"p_code": code}, &v)
		return v, err
	})
}

// vincularCon obtiene el vínculo con la función dada y copia los datos de la empresa.
func (c *copiador) vincularCon(aviso string, obtener func(ctx context.Context) (vinculo, error)) error {
	c.mu.Lock()
	if c.running {
		c.mu.Unlock()
		return errors.New("ya hay una copia en curso")
	}
	c.running = true
	c.mu.Unlock()
	defer func() { c.mu.Lock(); c.running = false; c.mu.Unlock() }()
	c.trabajo.Lock()
	defer c.trabajo.Unlock()

	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Minute)
	defer cancel()

	var locales int64
	if err := c.pool.QueryRow(ctx, "select local_srv.operaciones_locales()").Scan(&locales); err != nil {
		return err
	}
	if locales > 0 {
		return fmt.Errorf("esta computadora tiene %d operaciones propias que aún no están en la nube; no se puede volver a copiar", locales)
	}

	c.set(aviso)
	claim, err := obtener(ctx)
	if err == nil && (!claim.Ok || claim.Token == "") {
		err = errNoVinculado{claim}
	}
	if err != nil {
		var nv errNoVinculado
		if errors.As(err, &nv) {
			c.set("") // el panel muestra el motivo
		} else {
			c.set("Vinculación fallida: " + err.Error())
		}
		return err
	}
	if err := c.cfg.update(func(k *Config) {
		k.TokenNodo, k.NodoID, k.EmpresaID, k.EmpresaNombre, k.NodoNombre = claim.Token, claim.NodeID, claim.CompanyID, claim.CompanyName, claim.NodeName
		k.CopiaInicial = ""
	}); err != nil {
		return err
	}
	return c.copiarAhora(ctx)
}

// copiarAhora hace (o repite) la copia inicial con el token ya guardado.
func (c *copiador) copiarAhora(ctx context.Context) error {
	if err := c.copiar(ctx); err != nil {
		c.set("La copia falló: " + err.Error())
		return err
	}
	return nil
}

// reintentarCopia: el vínculo quedó hecho pero la copia se cortó (por ejemplo se fue el internet).
func (c *copiador) reintentarCopia() error {
	c.mu.Lock()
	if c.running {
		c.mu.Unlock()
		return errors.New("ya hay una copia en curso")
	}
	c.running = true
	c.mu.Unlock()
	defer func() { c.mu.Lock(); c.running = false; c.mu.Unlock() }()
	c.trabajo.Lock()
	defer c.trabajo.Unlock()
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Minute)
	defer cancel()
	c.set("Copiando los datos de la empresa…")
	return c.copiarAhora(ctx)
}

type exportPage struct {
	Ok     bool              `json:"ok"`
	Tables []string          `json:"tables"`
	Rows   []json.RawMessage `json:"rows"`
}

func (c *copiador) copiar(ctx context.Context) error {
	token := c.cfg.get().TokenNodo
	// Punto de partida de la sincronización: lo que cambie en la nube desde
	// aquí llegará después por sync_pull (lo anterior viene en la copia).
	var start struct {
		Cursor int64 `json:"cursor"`
		IDBase int64 `json:"id_base"`
		Numero int   `json:"numero"`
	}
	if err := c.cloudRPC(ctx, "sync_start", map[string]any{"p_token": token}, &start); err != nil {
		return err
	}
	if start.IDBase < inicioIDsLocales {
		start.IDBase = inicioIDsLocales
	}
	var list exportPage
	if err := c.cloudRPC(ctx, "sync_export", map[string]any{"p_token": token}, &list); err != nil {
		return err
	}
	// Se descarga todo primero y se escribe en una sola transacción: o queda
	// la copia completa o no cambia nada.
	data := map[string][]json.RawMessage{}
	total := 0
	for _, t := range list.Tables {
		for off := 0; ; off += 1000 {
			c.set(fmt.Sprintf("Descargando %s (%d filas en total)…", t, total))
			var page exportPage
			if err := c.cloudRPC(ctx, "sync_export", map[string]any{"p_token": token, "p_table": t, "p_offset": off, "p_limit": 1000}, &page); err != nil {
				return fmt.Errorf("%s: %w", t, err)
			}
			data[t] = append(data[t], page.Rows...)
			total += len(page.Rows)
			if len(page.Rows) < 1000 {
				break
			}
		}
	}
	c.set(fmt.Sprintf("Guardando %d filas en la base de la tienda…", total))
	tx, err := c.pool.BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	// Sin disparadores ni revisión de llaves durante la carga (la copia ya es consistente).
	if _, err := tx.Exec(ctx, "set local session_replication_role = replica"); err != nil {
		return err
	}
	var localTables []string
	rows, err := tx.Query(ctx, "select relname::text from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' order by 1")
	if err != nil {
		return err
	}
	for rows.Next() {
		var n string
		_ = rows.Scan(&n)
		localTables = append(localTables, n)
	}
	rows.Close()
	quoted := make([]string, 0, len(localTables))
	for _, t := range localTables {
		quoted = append(quoted, pgx.Identifier{"public", t}.Sanitize())
	}
	if _, err := tx.Exec(ctx, "truncate "+strings.Join(quoted, ", ")+", auth.users, auth.sessions, storage.objects cascade"); err != nil {
		return fmt.Errorf("vaciar: %w", err)
	}
	for _, t := range localTables {
		rowsT := data[t]
		if len(rowsT) == 0 {
			continue
		}
		payload, _ := json.Marshal(rowsT)
		q := fmt.Sprintf("insert into %s overriding system value select * from jsonb_populate_recordset(null::%s, $1::jsonb)",
			pgx.Identifier{"public", t}.Sanitize(), pgx.Identifier{"public", t}.Sanitize())
		if _, err := tx.Exec(ctx, q, string(payload)); err != nil {
			return fmt.Errorf("guardar %s: %w", t, err)
		}
	}
	if users := data["_auth_users"]; len(users) > 0 {
		payload, _ := json.Marshal(users)
		if _, err := tx.Exec(ctx, `insert into auth.users(id, email, encrypted_password, raw_user_meta_data, banned_until, created_at)
		    select id, email, encrypted_password, coalesce(raw_user_meta_data, '{}'::jsonb), banned_until, coalesce(created_at, now())
		      from jsonb_to_recordset($1::jsonb) as x(id uuid, email text, encrypted_password text, raw_user_meta_data jsonb, banned_until timestamptz, created_at timestamptz)`,
			string(payload)); err != nil {
			return fmt.Errorf("guardar usuarios: %w", err)
		}
	}
	// Numeración local separada de la de la nube (y de otros servidores).
	if _, err := tx.Exec(ctx, `select local_srv.separar_secuencias($1)`, start.IDBase); err != nil {
		return fmt.Errorf("secuencias: %w", err)
	}
	// Identidad de esta computadora (serie propia de documentos y turnos, cajas asignadas).
	if err := escribirIdentidad(ctx, tx, start.Numero, c.cfg.get()); err != nil {
		return fmt.Errorf("identidad: %w", err)
	}
	// Sincronización desde cero a partir de esta copia.
	if _, err := tx.Exec(ctx, `truncate app.sync_changes, local_srv.sync_conflictos, local_srv.sync_errores, local_srv.imagenes_nube restart identity`); err != nil {
		return fmt.Errorf("sincronización: %w", err)
	}
	if _, err := tx.Exec(ctx, `update local_srv.sync_estado set pull_cursor = $1, push_cursor = 0, ultimo_ok = now(), ultimo_error = null`, start.Cursor); err != nil {
		return fmt.Errorf("sincronización: %w", err)
	}
	if err := tx.Commit(ctx); err != nil {
		return err
	}
	now := time.Now().Format(time.RFC3339)
	if err := c.cfg.update(func(k *Config) { k.CopiaInicial = now; k.IDBase = start.IDBase; k.Numero = start.Numero }); err != nil {
		return err
	}
	c.set(fmt.Sprintf("Copia completa: %d filas de %s", total, c.cfg.get().EmpresaNombre))
	return nil
}

type ejecutor interface {
	Exec(ctx context.Context, sql string, args ...any) (pgconn.CommandTag, error)
}

// escribirIdentidad guarda en app.sync_local el número, el id y el nombre de esta
// computadora. Con número, la base usa series propias (TA1-…) y turnos propios (10001…).
func escribirIdentidad(ctx context.Context, db ejecutor, numero int, c Config) error {
	if numero <= 0 || c.NodoID == "" {
		return nil
	}
	_, err := db.Exec(ctx, `insert into app.sync_local(clave, valor)
	    values ('numero', $1), ('nodo_id', $2), ('nodo_nombre', $3)
	    on conflict (clave) do update set valor = excluded.valor where app.sync_local.valor is distinct from excluded.valor`,
		strconv.Itoa(numero), c.NodoID, c.NodoNombre)
	return err
}
