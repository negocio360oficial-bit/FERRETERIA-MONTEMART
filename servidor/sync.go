package main

import (
	"context"
	"encoding/json"
	"fmt"
	"log"
	"math"
	"os"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
)

// Sincronización con la nube (etapa 2). Cada ciclo:
//  1. RECIBE los cambios hechos en la nube (catálogo, clientes, usuarios…)
//     y los aplica sin repetir reglas de negocio. Si la misma fila cambió en
//     la tienda y aún no se envió, gana la tienda (se anota el conflicto).
//  2. ENVÍA los cambios hechos en la tienda (ventas, caja, inventario…).
//
// Sin internet el ciclo falla sin consecuencias: los cambios siguen anotados
// en app.sync_changes y se envían cuando vuelve la conexión.
type sincronizador struct {
	cop       *copiador
	datos     string // carpeta de datos (fotos en <datos>/imagenes)
	intervalo time.Duration
	despertar chan struct{}

	ultimaLimpiezaImg time.Time
	dirInformadas     string
	dirInformadasEn   time.Time
}

const (
	loteRecibir = 500
	loteEnviar  = 300
)

func newSincronizador(cop *copiador, datos string) *sincronizador {
	seg := 15
	if v, err := strconv.Atoi(os.Getenv("MONTEMART_SYNC_SEGUNDOS")); err == nil && v > 0 {
		seg = v
	}
	return &sincronizador{cop: cop, datos: datos, intervalo: time.Duration(seg) * time.Second, despertar: make(chan struct{}, 1)}
}

// ahora pide un ciclo inmediato (por ejemplo, al terminar la copia inicial).
func (s *sincronizador) ahora() {
	select {
	case s.despertar <- struct{}{}:
	default:
	}
}

func (s *sincronizador) run(ctx context.Context) {
	for {
		select {
		case <-ctx.Done():
			return
		case <-time.After(s.intervalo):
		case <-s.despertar:
		}
		c := s.cop.cfg.get()
		if c.TokenNodo == "" || c.CopiaInicial == "" {
			continue
		}
		if !s.cop.trabajo.TryLock() {
			continue // copia en curso
		}
		err := s.ciclo(ctx)
		s.cop.trabajo.Unlock()
		s.anotar(ctx, err)
	}
}

func (s *sincronizador) anotar(ctx context.Context, err error) {
	pool := s.cop.pool
	if err == nil {
		_, _ = pool.Exec(ctx, `update local_srv.sync_estado set ultimo_ok = now(), ultimo_intento = now(), ultimo_error = null`)
		return
	}
	msg := err.Error()
	if strings.Contains(msg, "no hay conexión") {
		msg = "Sin conexión con la nube"
	} else if strings.Contains(msg, "no vinculado o revocado") {
		msg = "La nube ya no reconoce este servidor (fue revocado)"
	}
	var anterior *string
	_ = pool.QueryRow(ctx, `select ultimo_error from local_srv.sync_estado`).Scan(&anterior)
	if anterior == nil || *anterior != msg {
		log.Printf("Sincronización: %v", err)
	}
	_, _ = pool.Exec(ctx, `update local_srv.sync_estado set ultimo_intento = now(), ultimo_error = $1`, msg)
}

func (s *sincronizador) ciclo(ctx context.Context) error {
	ctx, cancel := context.WithTimeout(ctx, 10*time.Minute)
	defer cancel()
	if err := s.identidad(ctx); err != nil {
		return err
	}
	if err := s.recuperar(ctx); err != nil {
		return err
	}
	if err := s.recibir(ctx, false); err != nil {
		return err
	}
	if err := s.enviar(ctx); err != nil {
		return err
	}
	if err := s.imagenes(ctx); err != nil {
		return fmt.Errorf("fotos: %w", err)
	}
	if err := s.informarDirecciones(ctx); err != nil {
		return fmt.Errorf("direcciones: %w", err)
	}
	// Lo enviado hace más de 7 días ya no hace falta.
	_, _ = s.cop.pool.Exec(ctx, `delete from app.sync_changes
	   where id <= (select push_cursor from local_srv.sync_estado) and capturado < now() - interval '7 days'`)
	return nil
}

// identidad: la computadora guarda su número (serie propia). Las vinculadas antes de
// la versión con varias computadoras lo piden una vez a la nube; mientras no lo
// tengan siguen con la serie de siempre.
func (s *sincronizador) identidad(ctx context.Context) error {
	c := s.cop.cfg.get()
	if c.Numero == 0 {
		var st struct {
			Numero int `json:"numero"`
		}
		if err := s.cop.cloudRPC(ctx, "sync_node_status", map[string]any{"p_token": c.TokenNodo}, &st); err != nil {
			return err
		}
		if st.Numero > 0 {
			if err := s.cop.cfg.update(func(k *Config) { k.Numero = st.Numero }); err != nil {
				return err
			}
			log.Printf("Esta computadora es la número %d de la empresa (serie propia de documentos y turnos)", st.Numero)
			c = s.cop.cfg.get()
		}
	}
	return escribirIdentidad(ctx, s.cop.pool, c.Numero, c)
}

// recuperar se ejecuta una vez después de restaurar un respaldo:
//  1. Lo que la nube ya recibió de la tienda no se vuelve a enviar.
//  2. Se vuelven a recibir los cambios de la nube DESDE el punto del respaldo,
//     incluidos los que envió la propia tienda después (perdidos al restaurar).
//
// Hasta terminar no se envía nada (el ciclo recibe antes de enviar).
func (s *sincronizador) recuperar(ctx context.Context) error {
	var pendiente bool
	var hasta *int64
	if err := s.cop.pool.QueryRow(ctx, `select recuperar, recuperar_hasta from local_srv.sync_estado`).Scan(&pendiente, &hasta); err != nil {
		return err
	}
	if !pendiente {
		return nil
	}
	var st struct {
		PushLocalID int64 `json:"push_local_id"`
	}
	if err := s.cop.cloudRPC(ctx, "sync_node_status", map[string]any{"p_token": s.cop.cfg.get().TokenNodo}, &st); err != nil {
		return err
	}
	h := int64(0)
	if hasta != nil {
		h = *hasta
	}
	recibido := st.PushLocalID
	if recibido > h {
		recibido = h
	}
	if _, err := s.cop.pool.Exec(ctx, `update local_srv.sync_estado set push_cursor = greatest(push_cursor, $1)`, recibido); err != nil {
		return err
	}
	if err := s.recibir(ctx, true); err != nil {
		return err
	}
	// Lo recuperado trae identificadores posteriores al respaldo: las
	// secuencias siguen desde ahí (si no, la próxima venta chocaría).
	if _, err := s.cop.pool.Exec(ctx, `select local_srv.adelantar_secuencias($1)`, max(s.cop.cfg.get().IDBase, inicioIDsLocales)); err != nil {
		return err
	}
	if _, err := s.cop.pool.Exec(ctx, `update local_srv.sync_estado set recuperar = false`); err != nil {
		return err
	}
	log.Printf("Recuperación después de restaurar: terminada (la nube tenía hasta el cambio %d de la tienda)", st.PushLocalID)
	return nil
}

func (s *sincronizador) recibir(ctx context.Context, propios bool) error {
	token := s.cop.cfg.get().TokenNodo
	for i := 0; i < 100; i++ {
		var cursor int64
		if err := s.cop.pool.QueryRow(ctx, `select pull_cursor from local_srv.sync_estado`).Scan(&cursor); err != nil {
			return err
		}
		var res struct {
			Changes json.RawMessage `json:"changes"`
			Cursor  int64           `json:"cursor"`
			More    bool            `json:"more"`
		}
		if err := s.cop.cloudRPC(ctx, "sync_pull", map[string]any{"p_token": token, "p_after": cursor, "p_limit": loteRecibir, "p_propios": propios}, &res); err != nil {
			return err
		}
		if res.Cursor <= cursor && !res.More {
			return nil
		}
		tx, err := s.cop.pool.BeginTx(ctx, pgx.TxOptions{})
		if err != nil {
			return err
		}
		// Sin disparadores ni revisión de llaves: la fila llega tal como quedó en la nube.
		if _, err := tx.Exec(ctx, "set local session_replication_role = replica"); err != nil {
			tx.Rollback(ctx)
			return err
		}
		var out string
		if err := tx.QueryRow(ctx, `select local_srv.sync_aplicar_nube($1::jsonb)::text`, string(res.Changes)).Scan(&out); err != nil {
			tx.Rollback(ctx)
			return fmt.Errorf("aplicar cambios de la nube: %w", err)
		}
		if _, err := tx.Exec(ctx, `update local_srv.sync_estado set pull_cursor = $1`, res.Cursor); err != nil {
			tx.Rollback(ctx)
			return err
		}
		if err := tx.Commit(ctx); err != nil {
			return err
		}
		if out != `{"errores": 0, "aplicados": 0, "conflictos": 0}` {
			log.Printf("Recibido de la nube: %s", out)
		}
		if !res.More {
			return nil
		}
	}
	return nil
}

func (s *sincronizador) enviar(ctx context.Context) error {
	token := s.cop.cfg.get().TokenNodo
	for i := 0; i < 200; i++ {
		var lote string
		var hasta *int64
		var n int
		tx, err := s.cop.pool.BeginTx(ctx, pgx.TxOptions{})
		if err != nil {
			return err
		}
		// Espera a que terminen las operaciones en curso: ningún cambio con
		// número menor puede aparecer después de leer.
		if _, err := tx.Exec(ctx, `select app.sync_read_lock()`); err != nil {
			tx.Rollback(ctx)
			return err
		}
		err = tx.QueryRow(ctx, `select coalesce(json_agg(json_build_object('id', id, 'tabla', tabla, 'op', op, 'pk', pk, 'fila', fila) order by id), '[]')::text,
		        max(id), count(*)
		   from (select * from app.sync_changes where id > (select push_cursor from local_srv.sync_estado) order by id limit $1) x`,
			loteEnviar).Scan(&lote, &hasta, &n)
		tx.Rollback(ctx)
		if err != nil {
			return err
		}
		if n == 0 || hasta == nil {
			return nil
		}
		var res struct {
			Aplicados int `json:"aplicados"`
			Errores   []struct {
				ID    int64  `json:"id"`
				Error string `json:"error"`
			} `json:"errores"`
		}
		if err := s.cop.cloudRPC(ctx, "sync_push", map[string]any{"p_token": token, "p_changes": json.RawMessage(lote)}, &res); err != nil {
			return err
		}
		tx, err = s.cop.pool.BeginTx(ctx, pgx.TxOptions{})
		if err != nil {
			return err
		}
		for _, e := range res.Errores {
			if _, err := tx.Exec(ctx, `insert into local_srv.sync_errores(direccion, cambio_id, tabla, pk, error)
			     select 'tienda a nube', c.id, c.tabla, c.pk, $2 from app.sync_changes c where c.id = $1`, e.ID, e.Error); err != nil {
				tx.Rollback(ctx)
				return err
			}
		}
		if _, err := tx.Exec(ctx, `update local_srv.sync_estado set push_cursor = $1`, *hasta); err != nil {
			tx.Rollback(ctx)
			return err
		}
		if err := tx.Commit(ctx); err != nil {
			return err
		}
		log.Printf("Enviado a la nube: %d cambios (%d rechazados)", res.Aplicados+len(res.Errores), len(res.Errores))
		if n < loteEnviar {
			return nil
		}
	}
	return nil
}

// estadoSync resume la sincronización para el panel y la aplicación.
func (s *sincronizador) estadoSync(ctx context.Context) map[string]any {
	st := map[string]any{}
	var ok, intento *time.Time
	var errMsg *string
	var pendientes, conflictos, errores, fotosPend, fotosErr int64
	err := s.cop.pool.QueryRow(ctx, `select e.ultimo_ok, e.ultimo_intento, e.ultimo_error, local_srv.operaciones_locales(),
	        (select count(*) from local_srv.sync_conflictos), (select count(*) from local_srv.sync_errores),
	        (select count(distinct p.image_url) from public.products p left join local_srv.imagenes_nube i on i.path = p.image_url
	          where p.image_url ~ '^[0-9a-f-]{36}/' and (i.path is null or i.estado = 'error')),
	        (select count(*) from local_srv.imagenes_nube where estado = 'error')
	   from local_srv.sync_estado e`).Scan(&ok, &intento, &errMsg, &pendientes, &conflictos, &errores, &fotosPend, &fotosErr)
	if err != nil {
		return st
	}
	if ok != nil {
		st["ultimo_ok"] = ok.Format(time.RFC3339)
		st["dias_sin_internet"] = math.Floor(time.Since(*ok).Hours()/24*10) / 10
	}
	st["limite_dias"] = int(limiteSinInternet.Hours() / 24)
	if intento != nil {
		st["ultimo_intento"] = intento.Format(time.RFC3339)
	}
	if errMsg != nil {
		st["error"] = *errMsg
	}
	st["pendientes"], st["conflictos"], st["errores"] = pendientes, conflictos, errores
	st["fotos_pendientes"], st["fotos_error"] = fotosPend, fotosErr
	return st
}
