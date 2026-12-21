#!/usr/bin/env bash
# Prueba de punta a punta con VARIAS COMPUTADORAS de la tienda, cada una con su copia (sin tocar producción):
#  - "Nube" simulada (PostgreSQL erp_nube + PostgREST + intermediario /rest/v1) con los datos de prueba.
#  - Dos servidores de la tienda (A y B) en la misma máquina, con puertos y datos separados.
#  - Ambos se configuran con usuario y contraseña, venden a la vez (con y sin internet) y al final
#    la nube y las dos computadoras deben tener exactamente lo mismo (sin descuadres).
# Uso: PGHOST=/tmp PGPORT=5433 PGUSER=postgres POSTGREST_BIN=/ruta/postgrest bash e2e/varias_computadoras.sh
set -euo pipefail
cd "$(dirname "$0")/.."
: "${POSTGREST_BIN:?Indique POSTGREST_BIN}"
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
# 10 martillos más (quedan 12) para vender desde las dos computadoras.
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
node e2e/nube_proxy.cjs &
export NUBE_PID=$!
for i in $(seq 1 60); do curl -s -o /dev/null http://127.0.0.1:3556/ && curl -s -o /dev/null http://127.0.0.1:3557/rest/v1/ && break; sleep 0.5; done

# 2) Sitio
VITE_SUPABASE_URL=http://nube.invalid VITE_SUPABASE_ANON_KEY=x npx vite build --outDir "$OUT/site" --emptyOutDir >/dev/null

# 3) Dos servidores de la tienda
bash servidor/build.sh prueba >/dev/null
ANON=$(node e2e/jwt.mjs anon)
for n in A:8090:54339:54340:18089 B:8091:54341:54342:18090; do
  IFS=: read -r L P PG PR UDP <<<"$n"
  mkdir -p "$OUT/srv$L/datos"
  cp servidor/dist/montemart-servidor "$POSTGREST_BIN" "$OUT/srv$L/"
  cat > "$OUT/srv$L/datos/servidor.json" <<JSON
{"puerto": $P, "puerto_pg": $PG, "puerto_postgrest": $PR, "nube_url": "http://127.0.0.1:3557", "nube_clave": "$ANON"}
JSON
  export "SRV_CMD_$L=cd $OUT/srv$L && exec env MONTEMART_SYNC_SEGUNDOS=2 MONTEMART_NOMBRE_EQUIPO=CAJA-$L MONTEMART_DIRECCIONES=http://192.168.50.10:$P MONTEMART_PUERTO_DESCUBRIR=$UDP ./montemart-servidor -datos $OUT/srv$L/datos -pgbin $PGBIN -postgrest $OUT/srv$L/postgrest -app $OUT/site"
done
chown -R postgres "$OUT"
cleanup() {
  pkill -INT -f "montemart-servidor -datos $OUT" 2>/dev/null || true; sleep 2
  for L in A B; do pkill -f "$OUT/srv$L/postgrest" 2>/dev/null || true; su postgres -c "$PGBIN/pg_ctl -D $OUT/srv$L/datos/basedatos -m fast stop" >/dev/null 2>&1 || true; done
  kill $NUBE_PID $PGRST_NUBE 2>/dev/null || true; pkill -f "node e2e/nube_proxy.cjs" 2>/dev/null || true
}
trap cleanup EXIT
node e2e/varias_computadoras.mjs
