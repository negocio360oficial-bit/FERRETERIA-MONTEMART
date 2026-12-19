package main

import (
	"context"
	"embed"
	"fmt"
	"io/fs"
	"log"
	"path"
	"sort"
	"strings"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// sql/base: lo que provee Supabase en la nube. sql/migraciones: copia de
// supabase/migrations (la hace build.sh), idénticas a producción.
//
//go:embed sql
var sqlFS embed.FS

func dsn(c Config, db string) string {
	return fmt.Sprintf("postgres://postgres:%s@127.0.0.1:%d/%s?sslmode=disable", c.PGPassword, c.PuertoPG, db)
}

func ensureDatabase(ctx context.Context, c Config) error {
	conn, err := pgx.Connect(ctx, dsn(c, "postgres"))
	if err != nil {
		return err
	}
	defer conn.Close(ctx)
	var exists bool
	if err := conn.QueryRow(ctx, "select exists(select 1 from pg_database where datname = 'montemart')").Scan(&exists); err != nil {
		return err
	}
	if !exists {
		if _, err := conn.Exec(ctx, "create database montemart"); err != nil {
			return err
		}
	}
	return nil
}

func execScript(ctx context.Context, conn *pgx.Conn, script string) error {
	_, err := conn.PgConn().Exec(ctx, script).ReadAll()
	return err
}

func listSQL(dir string) []string {
	entries, err := fs.ReadDir(sqlFS, dir)
	if err != nil {
		return nil
	}
	var out []string
	for _, e := range entries {
		if strings.HasSuffix(e.Name(), ".sql") {
			out = append(out, e.Name())
		}
	}
	sort.Strings(out)
	return out
}

// migrate aplica la base local y las migraciones pendientes (cada una en su transacción).
func migrate(ctx context.Context, c Config) error {
	conn, err := pgx.Connect(ctx, dsn(c, "montemart"))
	if err != nil {
		return err
	}
	defer conn.Close(ctx)
	for _, f := range listSQL("sql/base") {
		b, _ := sqlFS.ReadFile(path.Join("sql/base", f))
		if err := execScript(ctx, conn, string(b)); err != nil {
			return fmt.Errorf("%s: %w", f, err)
		}
	}
	if _, err := conn.Exec(ctx, fmt.Sprintf("alter role authenticator password '%s'", c.AuthPassword)); err != nil {
		return err
	}
	migs := listSQL("sql/migraciones")
	if len(migs) == 0 {
		return fmt.Errorf("el programa no trae migraciones (compilación incompleta)")
	}
	for _, f := range migs {
		var done bool
		if err := conn.QueryRow(ctx, "select exists(select 1 from local_srv.migraciones where nombre = $1)", f).Scan(&done); err != nil {
			return err
		}
		if done {
			continue
		}
		b, _ := sqlFS.ReadFile(path.Join("sql/migraciones", f))
		script := "begin;\n" + string(b) + "\n;insert into local_srv.migraciones(nombre) values ('" + f + "');\ncommit;"
		if err := execScript(ctx, conn, script); err != nil {
			_, _ = conn.Exec(ctx, "rollback")
			return fmt.Errorf("migración %s: %w", f, err)
		}
		log.Printf("Migración aplicada: %s", f)
	}
	for _, f := range listSQL("sql/post") {
		b, _ := sqlFS.ReadFile(path.Join("sql/post", f))
		if err := execScript(ctx, conn, string(b)); err != nil {
			return fmt.Errorf("%s: %w", f, err)
		}
	}
	return nil
}

func openPool(ctx context.Context, c Config) (*pgxpool.Pool, error) {
	cfg, err := pgxpool.ParseConfig(dsn(c, "montemart"))
	if err != nil {
		return nil, err
	}
	cfg.MaxConns = 10
	return pgxpool.NewWithConfig(ctx, cfg)
}
