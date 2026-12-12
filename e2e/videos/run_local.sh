#!/usr/bin/env bash
# Videos de capacitación: base local nueva + PostgREST + sitio compilado, y luego el guion.
# NUNCA toca producción (mismo aislamiento que e2e/run_local.sh).
# Uso: PGHOST=/tmp PGPORT=5433 PGUSER=postgres POSTGREST_BIN=... PIPER_VOICE=voz.onnx \
#      VIDEO_OUT=carpeta bash e2e/videos/run_local.sh primeros_pasos|recorrido
set -euo pipefail
cd "$(dirname "$0")/../.."
GUION=${1:?Indique el guion: primeros_pasos o recorrido}
: "${POSTGREST_BIN:?Indique POSTGREST_BIN}" "${PIPER_VOICE:?Indique PIPER_VOICE (voz de Piper .onnx)}"
DB=${E2E_DB:-erp_video}
export E2E_DB=$DB
export E2E_JWT_SECRET=${E2E_JWT_SECRET:-$(node -e "console.log(require('crypto').randomBytes(32).toString('hex'))")}
export E2E_OUT=${E2E_OUT:-$(mktemp -d)}
export VIDEO_OUT=${VIDEO_OUT:-$E2E_OUT}
mkdir -p "$VIDEO_OUT"

psql -q -d postgres -c "drop database if exists $DB" -c "create database $DB" >/dev/null
psql -q -d "$DB" -v ON_ERROR_STOP=1 -f supabase/tests/00_supabase_stub.sql >/dev/null 2>&1
for f in supabase/migrations/*.sql; do psql -q -d "$DB" -v ON_ERROR_STOP=1 -f "$f" >/dev/null 2>&1 || { echo "Falló migración $f"; exit 1; }; done
psql -q -d "$DB" -v ON_ERROR_STOP=1 -f e2e/videos/seed_base.sql >/dev/null
if [ "$GUION" != primeros_pasos ]; then psql -q -d "$DB" -v ON_ERROR_STOP=1 -f e2e/videos/seed_demo.sql >/dev/null; fi

ROLE=${DB}_authenticator
PW=$(node -e "console.log(require('crypto').randomBytes(12).toString('hex'))")
psql -q -d postgres -c "do \$\$ begin if not exists (select 1 from pg_roles where rolname = '$ROLE') then create role $ROLE login noinherit; end if; end \$\$" \
  -c "alter role $ROLE password '$PW'" -c "grant anon, authenticated to $ROLE" >/dev/null
cat > "$E2E_OUT/postgrest.conf" <<CONF
db-uri = "postgres://$ROLE:$PW@/$DB?host=${PGHOST:-/var/run/postgresql}&port=${PGPORT:-5432}"
db-schemas = "public"
db-anon-role = "anon"
jwt-secret = "$E2E_JWT_SECRET"
server-port = ${PGRST_PORT:-3555}
server-host = "127.0.0.1"
CONF
"$POSTGREST_BIN" "$E2E_OUT/postgrest.conf" > "$E2E_OUT/postgrest.log" 2>&1 &
PGRST=$!
trap 'kill $PGRST 2>/dev/null || true' EXIT
for i in $(seq 1 30); do curl -s -o /dev/null http://127.0.0.1:${PGRST_PORT:-3555}/ && break; sleep 0.5; done

if [ ! -f "$E2E_OUT/site/index.html" ]; then
  ANON=$(node e2e/jwt.mjs anon)
  VITE_SUPABASE_URL=http://e2e.local VITE_SUPABASE_ANON_KEY=$ANON npx vite build --outDir "$E2E_OUT/site" --emptyOutDir >/dev/null
fi
node "e2e/videos/$GUION.mjs"
