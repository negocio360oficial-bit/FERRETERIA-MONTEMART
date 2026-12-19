package main

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"log"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Restaurar un respaldo (comando de administrador):
//
//	montemart-servidor restaurar [-si] [archivo]
//
// Sin archivo muestra la lista de respaldos para elegir. Antes de restaurar
// hace un respaldo de lo que hay ahora («antes-de-restaurar»). Lo hecho en la
// tienda después del respaldo que ya estaba en la nube se recupera solo al
// volver a sincronizar (ver recuperacion.json y sync.go).

// Archivo que deja la restauración para que el servidor se recupere al arrancar.
const archivoRecuperacion = "recuperacion.json"

// Separación de la numeración de cambios locales después de restaurar: lo que
// se anote de nuevo nunca coincide con lo que se perdió (ya enviado a la nube).
const saltoTrasRestaurar = int64(100_000_000)

func comandoRestaurar(args []string) (err error) {
	r := defaultRutas()
	fs := flag.NewFlagSet("restaurar", flag.ExitOnError)
	fs.StringVar(&r.Datos, "datos", r.Datos, "carpeta de datos")
	fs.StringVar(&r.PGBin, "pgbin", r.PGBin, "carpeta bin de PostgreSQL")
	si := fs.Bool("si", false, "no pedir confirmación")
	pausa := fs.Bool("pausa", false, "esperar Enter al terminar (acceso directo)")
	_ = fs.Parse(args)
	archivo := fs.Arg(0)
	in := bufio.NewReader(os.Stdin)
	if *pausa {
		defer func() {
			if err != nil {
				fmt.Println("\nERROR:", err)
			}
			fmt.Print("\nPresione Enter para cerrar esta ventana…")
			_, _ = in.ReadString('\n')
		}()
	}

	cfg, err := loadConfig(r.Datos)
	if err != nil {
		return err
	}
	c := cfg.get()
	if c.CopiaInicial == "" {
		return errors.New("este servidor todavía no está vinculado: no hay nada que restaurar")
	}
	if archivo == "" {
		lista := listarRespaldos(carpetaRespaldos(r))
		if len(lista) == 0 {
			return errors.New("no hay respaldos en " + carpetaRespaldos(r))
		}
		fmt.Println("Respaldos disponibles:")
		for i, a := range lista {
			fmt.Printf("  %2d) %s  %-20s %6.1f MB\n", i+1, a.Fecha.Format("02/01/2006 15:04"), a.Tipo, float64(a.Bytes)/1e6)
		}
		fmt.Print("Número del respaldo a restaurar (Enter para salir): ")
		line, _ := in.ReadString('\n')
		n, err := strconv.Atoi(strings.TrimSpace(line))
		if err != nil || n < 1 || n > len(lista) {
			return errors.New("no se restauró nada")
		}
		archivo = filepath.Join(carpetaRespaldos(r), lista[n-1].Nombre)
	}
	if _, err := os.Stat(archivo); err != nil {
		return fmt.Errorf("no se encuentra el respaldo: %w", err)
	}
	if !*si {
		fmt.Printf("\nSe REEMPLAZARÁN los datos de esta computadora por los del respaldo:\n  %s\n", archivo)
		fmt.Println("Lo que ya llegó a la nube después de ese respaldo se recupera solo al volver el internet.")
		fmt.Print("Escriba RESTAURAR para continuar: ")
		line, _ := in.ReadString('\n')
		if strings.TrimSpace(line) != "RESTAURAR" {
			return errors.New("no se restauró nada")
		}
	}
	return restaurar(r, c, archivo)
}

func restaurar(r Rutas, c Config, archivo string) error {
	enMarcha, err := detenerServicio()
	if err != nil {
		return err
	}
	defer func() {
		if enMarcha {
			if err := iniciarServicio(); err != nil {
				fmt.Println("No se pudo volver a iniciar el servicio:", err)
			}
		}
	}()
	if err := startPostgres(r, c); err != nil {
		return err
	}
	defer stopPostgres(r)
	if err := verificarRespaldo(r, c, archivo); err != nil {
		return err
	}
	fmt.Println("Guardando un respaldo de los datos actuales…")
	if previo, err := hacerRespaldo(r, c, tipoAntesRestaurar); err != nil {
		return fmt.Errorf("no se pudo respaldar lo actual (no se restauró nada): %w", err)
	} else {
		fmt.Println("  ", previo)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Minute)
	defer cancel()
	conn, err := pgx.Connect(ctx, dsn(c, "postgres"))
	if err != nil {
		return err
	}
	fmt.Println("Restaurando…")
	_, err = conn.Exec(ctx, "drop database if exists montemart with (force)")
	if err == nil {
		_, err = conn.Exec(ctx, "create database montemart")
	}
	conn.Close(ctx)
	if err != nil {
		return err
	}
	if out, err := runPG(c, exe(r.PGBin, "pg_restore"), "-h", "127.0.0.1", "-p", fmt.Sprint(c.PuertoPG), "-U", "postgres",
		"-d", "montemart", "--exit-on-error", archivo); err != nil {
		return fmt.Errorf("pg_restore: %v %s (el respaldo previo quedó en la carpeta de respaldos)", err, strings.TrimSpace(out))
	}
	db, err := pgx.Connect(ctx, dsn(c, "montemart"))
	if err != nil {
		return err
	}
	defer db.Close(ctx)
	var hasta int64
	// El último número asignado (la secuencia), no solo lo que queda en la
	// tabla: los cambios ya enviados se podan a los 7 días.
	if err := db.QueryRow(ctx, `select greatest(
	    coalesce((select max(id) from app.sync_changes), 0),
	    (select push_cursor from local_srv.sync_estado),
	    (select case when is_called then last_value else last_value - 1 end
	       from app.sync_changes_id_seq))`).Scan(&hasta); err != nil {
		return err
	}
	if _, err := db.Exec(ctx, fmt.Sprintf("alter table app.sync_changes alter column id restart with %d", hasta+saltoTrasRestaurar)); err != nil {
		return err
	}
	b, _ := json.Marshal(map[string]any{"hasta": hasta, "archivo": filepath.Base(archivo), "restaurado": time.Now().Format(time.RFC3339)})
	if err := os.WriteFile(filepath.Join(r.Datos, archivoRecuperacion), b, 0o600); err != nil {
		return err
	}
	fmt.Println("Listo. Al volver a sincronizar se recupera lo que ya estaba en la nube.")
	return nil
}

// aplicarRecuperacion (al arrancar): si se acaba de restaurar un respaldo,
// marca la sincronización para recuperarse desde la nube.
func aplicarRecuperacion(ctx context.Context, r Rutas, pool *pgxpool.Pool) error {
	p := filepath.Join(r.Datos, archivoRecuperacion)
	b, err := os.ReadFile(p)
	if errors.Is(err, os.ErrNotExist) {
		return nil
	} else if err != nil {
		return err
	}
	var rec struct {
		Hasta   int64  `json:"hasta"`
		Archivo string `json:"archivo"`
	}
	if err := json.Unmarshal(b, &rec); err != nil {
		return err
	}
	if _, err := pool.Exec(ctx, `update local_srv.sync_estado set recuperar = true, recuperar_hasta = $1, ultimo_error = null`, rec.Hasta); err != nil {
		return err
	}
	log.Printf("Se restauró el respaldo %s: se recuperará desde la nube lo enviado después de él", rec.Archivo)
	return os.Remove(p)
}
