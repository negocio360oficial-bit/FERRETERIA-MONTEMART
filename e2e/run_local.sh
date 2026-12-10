#!/usr/bin/env bash
# Pruebas E2E con backend real local: PostgreSQL con todas las migraciones +
# PostgREST (mismas RPC y RLS que producción). Solo el servicio de Auth se
# simula en el navegador (emite JWT firmados con una clave local).
# NUNCA toca el proyecto de producción: el sitio se compila apuntando a
# http://e2e.local y el navegador bloquea cualquier otro origen.
#
# Uso: PGHOST=/tmp PGPORT=5433 PGUSER=postgres POSTGREST_BIN=/ruta/postgrest bash e2e/run_local.sh
# Requiere: PostgreSQL 16 local, PostgREST v12 y Playwright con Chromium.
set -euo pipefail
cd "$(dirname "$0")/.."
: "${POSTGREST_BIN:?Indique POSTGREST_BIN (binario de PostgREST v12)}"
DB=erp_e2e
export E2E_JWT_SECRET=${E2E_JWT_SECRET:-$(node -e "console.log(require('crypto').randomBytes(32).toString('hex'))")}
export E2E_OUT=${E2E_OUT:-$(mktemp -d)}

psql -q -d postgres -c "drop database if exists $DB" -c "create database $DB" >/dev/null
psql -q -d "$DB" -v ON_ERROR_STOP=1 -f supabase/tests/00_supabase_stub.sql >/dev/null 2>&1
for f in supabase/migrations/*.sql; do psql -q -d "$DB" -v ON_ERROR_STOP=1 -f "$f" >/dev/null 2>&1 || { echo "Falló migración $f"; exit 1; }; done
psql -q -d "$DB" -v ON_ERROR_STOP=1 -f e2e/seed.sql >/dev/null

PW=$(node -e "console.log(require('crypto').randomBytes(12).toString('hex'))")
psql -q -d postgres -c "do \$\$ begin if not exists (select 1 from pg_roles where rolname = 'e2e_authenticator') then create role e2e_authenticator login noinherit; end if; end \$\$" \
  -c "alter role e2e_authenticator password '$PW'" -c "grant anon, authenticated to e2e_authenticator" >/dev/null
cat > "$E2E_OUT/postgrest.conf" <<CONF
db-uri = "postgres://e2e_authenticator:$PW@/$DB?host=${PGHOST:-/var/run/postgresql}&port=${PGPORT:-5432}"
db-schemas = "public"
db-anon-role = "anon"
jwt-secret = "$E2E_JWT_SECRET"
server-port = 3555
server-host = "127.0.0.1"
CONF
"$POSTGREST_BIN" "$E2E_OUT/postgrest.conf" > "$E2E_OUT/postgrest.log" 2>&1 &
PGRST=$!
trap 'kill $PGRST 2>/dev/null || true' EXIT
for i in $(seq 1 30); do curl -s -o /dev/null http://127.0.0.1:3555/ && break; sleep 0.5; done

ANON=$(node e2e/jwt.mjs anon)
VITE_SUPABASE_URL=http://e2e.local VITE_SUPABASE_ANON_KEY=$ANON npx vite build --outDir "$E2E_OUT/site" --emptyOutDir >/dev/null
node e2e/run.mjs
