#!/usr/bin/env bash
# Ejecuta migraciones + pruebas SQL sobre un PostgreSQL local vacío.
# Uso: PGHOST=/tmp PGPORT=5433 PGUSER=postgres ./supabase/tests/run_local.sh
set -euo pipefail
cd "$(dirname "$0")/../.."
DB=${TEST_DB:-erp_test}
psql -q -d postgres -c "drop database if exists $DB" -c "create database $DB"
psql -q -d "$DB" -v ON_ERROR_STOP=1 -f supabase/tests/00_supabase_stub.sql >/dev/null 2>&1
for f in supabase/migrations/*.sql; do
  psql -q -d "$DB" -v ON_ERROR_STOP=1 -f "$f" 2>&1 | grep -v 'NOTICE' || true
done
status=0
for f in supabase/tests/[0-9][0-9]_*.sql; do
  [ "$(basename "$f")" = "00_supabase_stub.sql" ] && continue
  echo "== $f"
  out=$(psql -q -At -d "$DB" -v ON_ERROR_STOP=1 -f "$f" 2>&1) || status=1
  echo "$out" | grep -E 'OK|FALLO|ERROR|PASARON' | sed 's/^psql:[^ ]* //; s/^NOTICE:  //'
done
for f in supabase/tests/[0-9][0-9]_*.sh; do
  [ -e "$f" ] || continue
  echo "== $f"
  TEST_DB=$DB bash "$f" 2>&1 | grep -E 'OK|FALLO|ERROR|PASARON' || status=1
  [ "${PIPESTATUS[0]}" = 0 ] || status=1
done
exit $status
