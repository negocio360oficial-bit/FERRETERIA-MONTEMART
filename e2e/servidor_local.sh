#!/usr/bin/env bash
# Prueba de punta a punta del SERVIDOR DE LA TIENDA (sin tocar producción):
#  - "Nube" simulada: PostgreSQL local (erp_nube) + PostgREST, con las migraciones y datos de prueba.
#  - El servidor de la tienda (programa en Go) con su propio PostgreSQL y PostgREST.
#  - Se vincula con un código, copia los datos, se APAGA la nube y se trabaja igual.
#  - Vuelve la nube: lo hecho en la tienda sube y lo cambiado en la nube baja.
#  - Fotos de productos: depósito simulado y la Edge Function real sync-imagen (en Deno).
# Uso: PGHOST=/tmp PGPORT=5433 PGUSER=postgres POSTGREST_BIN=/ruta/postgrest [DENO_BIN=/ruta/deno] bash e2e/servidor_local.sh
set -euo pipefail
cd "$(dirname "$0")/.."
: "${POSTGREST_BIN:?Indique POSTGREST_BIN}"
DENO_BIN=${DENO_BIN:-deno}
command -v "$DENO_BIN" >/dev/null || { echo "Falta Deno (para la función sync-imagen): indique DENO_BIN o instale con «npm i -g deno»"; exit 1; }
export PGBIN=${PGBIN:-/usr/lib/postgresql/16/bin}
OUT=$(mktemp -d); chmod 755 "$OUT"
export E2E_OUT=$OUT
export E2E_JWT_SECRET=$(node -e "console.log(require('crypto').randomBytes(32).toString('hex'))")
export E2E_PASSWORD='Prueba-E2E-2026'
export E2E_SERVICE_KEY=$(node e2e/jwt.mjs service_role)

# 1) Nube simulada
psql -q -d postgres -c "drop database if exists erp_nube" -c "create database erp_nube" >/dev/null
psql -q -d erp_nube -v ON_ERROR_STOP=1 -f supabase/tests/00_supabase_stub.sql >/dev/null 2>&1
for f in supabase/migrations/*.sql; do psql -q -d erp_nube -v ON_ERROR_STOP=1 -f "$f" >/dev/null 2>&1 || { echo "Falló migración $f"; exit 1; }; done
psql -q -d erp_nube -v ON_ERROR_STOP=1 -f e2e/seed.sql >/dev/null
psql -q -d erp_nube -c "update auth.users set encrypted_password = crypt('$E2E_PASSWORD', gen_salt('bf', 10))" >/dev/null
# Fotos en la nube: MART ya tiene una; CLAVO tiene una foto vieja sin uso (se borrará al subir la nueva desde la tienda).
mkdir -p "$OUT/nube_storage"
CO=$(psql -At -d erp_nube -c "select id from public.companies limit 1")
MART=$(psql -At -d erp_nube -c "select id from public.products where code = 'MART'")
CLAVO=$(psql -At -d erp_nube -c "select id from public.products where code = 'CLAVO'")
mkdir -p "$OUT/nube_storage/$CO"
WEBP='UklGRiQAAABXRUJQVlA4IBgAAAAwAQCdASoBAAEAAwA0JaQAA3AA/vuUAAA='
{ echo "$WEBP" | base64 -d; printf 'nube'; } > "$OUT/nube_storage/$CO/$MART-nube.webp"
{ echo "$WEBP" | base64 -d; printf 'vieja'; } > "$OUT/nube_storage/$CO/$CLAVO-vieja.webp"
psql -q -d erp_nube -v ON_ERROR_STOP=1 \
  -c "insert into storage.objects(bucket_id, name, created_at) values ('product-images', '$CO/$MART-nube.webp', now() - interval '3 hours'), ('product-images', '$CO/$CLAVO-vieja.webp', now() - interval '3 hours')" \
  -c "update public.products set image_url = '$CO/$MART-nube.webp' where id = '$MART'" >/dev/null
CODE=$(psql -At -d erp_nube -c "select set_config('request.jwt.claim.sub', 'e2e00000-0000-0000-0000-000000000001', false)" \
  -c "select public.sync_link_create((select id from public.companies limit 1), 'Caja de prueba')->>'code'" | tail -1)
export E2E_CODE=$CODE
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
# Como en Supabase, la API de la nube vive bajo /rest/v1 (intermediario que quita el prefijo).
node e2e/nube_proxy.cjs &
export NUBE_PID=$!
# La Edge Function real, con la clave service_role de PRUEBA (firmada con el secreto local).
NO_PROXY=127.0.0.1,localhost no_proxy=127.0.0.1,localhost DENO_SERVE_ADDRESS=tcp:127.0.0.1:3558 \
  SUPABASE_URL=http://127.0.0.1:3557 SUPABASE_SERVICE_ROLE_KEY=$E2E_SERVICE_KEY \
  "$DENO_BIN" run --allow-net=127.0.0.1 --allow-env supabase/functions/sync-imagen/index.ts > "$OUT/funcion.log" 2>&1 &
FUNC_PID=$!
for i in $(seq 1 60); do curl -s -o /dev/null http://127.0.0.1:3556/ && curl -s -o /dev/null http://127.0.0.1:3557/rest/v1/ && curl -s -o /dev/null http://127.0.0.1:3558/ && break; sleep 0.5; done

# 2) Sitio (si alguna vez intentara usar la nube "real", apuntaría a un dominio inexistente)
VITE_SUPABASE_URL=http://nube.invalid VITE_SUPABASE_ANON_KEY=x npx vite build --outDir "$OUT/site" --emptyOutDir >/dev/null

# 3) Servidor de la tienda (corre como el usuario postgres: initdb no admite root)
bash servidor/build.sh prueba >/dev/null
mkdir -p "$OUT/srv/datos"
cp servidor/dist/montemart-servidor "$POSTGREST_BIN" "$OUT/srv/"
cat > "$OUT/srv/datos/servidor.json" <<JSON
{"puerto": 8090, "puerto_pg": 54339, "puerto_postgrest": 54340,
 "nube_url": "http://127.0.0.1:3557", "nube_clave": "$(node e2e/jwt.mjs anon)"}
JSON
chown -R postgres "$OUT"
export SRV_CMD="cd $OUT/srv && exec env MONTEMART_SYNC_SEGUNDOS=2 MONTEMART_DIRECCIONES=http://192.168.50.10:8090 ./montemart-servidor -datos $OUT/srv/datos -pgbin $PGBIN -postgrest $OUT/srv/postgrest -app $OUT/site"
cleanup() { pkill -INT -f "montemart-servidor -datos $OUT" 2>/dev/null || true; sleep 2; pkill -f "$OUT/srv/postgrest" 2>/dev/null || true; su postgres -c "$PGBIN/pg_ctl -D $OUT/srv/datos/basedatos -m fast stop" >/dev/null 2>&1 || true; kill $NUBE_PID $PGRST_NUBE $FUNC_PID 2>/dev/null || true; pkill -f "node e2e/nube_proxy.cjs" 2>/dev/null || true; }
trap cleanup EXIT
node e2e/servidor_local.mjs
