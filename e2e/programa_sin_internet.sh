#!/usr/bin/env bash
# Prueba de punta a punta del PROGRAMA SIN SERVIDOR (copia local, ARQUITECTURA §12), sin tocar producción:
#  - "Nube" simulada (PostgreSQL erp_nube + PostgREST + intermediario /rest/v1) con los datos de prueba.
#  - El sistema compilado se abre en Chromium (como en el programa), se activa la copia local,
#    se corta el internet, se cierra y abre el programa, se entra, se vende y se cambia un precio;
#    al volver el internet todo debe llegar a la nube.
# Uso: PGHOST=/tmp PGPORT=5433 PGUSER=postgres POSTGREST_BIN=/ruta/postgrest bash e2e/programa_sin_internet.sh
set -euo pipefail
cd "$(dirname "$0")/.."
: "${POSTGREST_BIN:?Indique POSTGREST_BIN}"
OUT=$(mktemp -d); chmod 755 "$OUT"
export E2E_OUT=$OUT
export E2E_JWT_SECRET=$(node -e "console.log(require('crypto').randomBytes(32).toString('hex'))")
export E2E_PASSWORD='Prueba-E2E-2026'
export E2E_SERVICE_KEY=$(node e2e/jwt.mjs service_role)
export E2E_ANON=$(node e2e/jwt.mjs anon)

psql -q -d postgres -c "drop database if exists erp_nube" -c "create database erp_nube" >/dev/null
psql -q -d erp_nube -v ON_ERROR_STOP=1 -f supabase/tests/00_supabase_stub.sql >/dev/null 2>&1
for f in supabase/migrations/*.sql; do psql -q -d erp_nube -v ON_ERROR_STOP=1 -f "$f" >/dev/null 2>&1 || { echo "Falló migración $f"; exit 1; }; done
psql -q -d erp_nube -v ON_ERROR_STOP=1 -f e2e/seed.sql >/dev/null
psql -q -d erp_nube -c "update auth.users set encrypted_password = crypt('$E2E_PASSWORD', gen_salt('bf', 10))" >/dev/null
psql -q -d erp_nube -v ON_ERROR_STOP=1 >/dev/null <<'SQL'
select set_config('request.jwt.claim.sub', 'e2e00000-0000-0000-0000-000000000001', false);
select public.post_inventory_document(c.id, jsonb_build_object('doc_type', 'entrada',
  'warehouse_id', (select w.id from public.warehouses w join public.branches b on b.id = w.branch_id where b.company_id = c.id and w.is_default),
  'reason', 'otro', 'lines', jsonb_build_array(jsonb_build_object('product_id', (select id from public.products where code = 'MART'), 'quantity', 10, 'unit_cost', 60))))
from public.companies c;
SQL
mkdir -p "$OUT/nube_storage"
PW=$(node -e "console.log(require('crypto').randomBytes(12).toString('hex'))")
psql -q -d postgres -c "do \$\$ begin if not exists (select 1 from pg_roles where rolname = 'e2e_authenticator') then create role e2e_authenticator login noinherit; end if; end \$\$" \
  -c "alter role e2e_authenticator password '$PW'" -c "grant anon, authenticated, service_role to e2e_authenticator" >/dev/null
cat > "$OUT/nube.conf" <<CONF
db-uri = "postgres://e2e_authenticator:$PW@/erp_nube?host=${PGHOST:-/var/run/postgresql}&port=${PGPORT:-5432}"
db-schemas = "public"
db-anon-role = "anon"
jwt-secret = "$E2E_JWT_SECRET"
server-port = 3556
server-host = "127.0.0.1"
CONF
"$POSTGREST_BIN" "$OUT/nube.conf" > "$OUT/nube.log" 2>&1 &
PGRST_NUBE=$!
export E2E_SITE="$OUT/site"
VITE_SUPABASE_URL=http://127.0.0.1:3557 VITE_SUPABASE_ANON_KEY=$E2E_ANON npx vite build --outDir "$OUT/site" --emptyOutDir >/dev/null
node e2e/nube_proxy.cjs > "$OUT/proxy.log" 2>&1 &
NUBE_PID=$!
cleanup() { kill $NUBE_PID $PGRST_NUBE 2>/dev/null || true; }
trap cleanup EXIT
for i in $(seq 1 60); do curl -s -o /dev/null http://127.0.0.1:3556/ && curl -s -o /dev/null http://127.0.0.1:3557/rest/v1/ && break; sleep 0.5; done
node e2e/programa_sin_internet.mjs
