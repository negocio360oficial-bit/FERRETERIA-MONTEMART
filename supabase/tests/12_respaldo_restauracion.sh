#!/usr/bin/env bash
# Respaldo y restauración verificada: se genera el respaldo de una empresa de
# prueba con las mismas RPC que usa la pantalla (backup_start/backup_table, como
# su dueño), se restaura con scripts/restaurar-respaldo.mjs en una base nueva y
# se comparan todas las filas, tabla por tabla.
set -uo pipefail
cd "$(dirname "$0")/../.."
DB=${TEST_DB:-erp_test}
DST=${DB}_restaurada
W=$(mktemp -d)
trap '[ -n "${KEEP:-}" ] || rm -rf "$W"' EXIT; [ -n "${KEEP:-}" ] && echo "dir=$W"
P() { psql -q -At -d "$1" -v ON_ERROR_STOP=1 "${@:2}"; }
fail=0
check() { if [ "$1" = "$2" ]; then echo "OK: $3"; else echo "FALLO: $3 (esperado $2, obtenido $1)"; fail=1; fi; }

# Empresa con ventas, devoluciones, finanzas y bitácora (de la prueba 10)
OWNER=11000000-0000-0000-0000-000000000001
CO=$(P "$DB" -c "select id from public.companies where name = 'Reportes Pruebas'")
[ -n "$CO" ] || { echo "FALLO: no existe la empresa de la prueba 10"; exit 1; }

# 1) Respaldo como lo hace la pantalla: backup_start y páginas de backup_table
P "$DB" -c "select set_config('request.jwt.claim.sub', '$OWNER', false)" -c "set role authenticated" -c "
  with s as (select public.backup_start('$CO') as r),
  t as (select e->>'table' as name, (e->>'rows')::int as n from s, jsonb_array_elements(r->'tables') e),
  rows as (
    select t.name, coalesce((select jsonb_agg(x order by g, ord) from generate_series(0, greatest(t.n - 1, 0), 2) g,
                      jsonb_array_elements(public.backup_table('$CO', t.name, g, 2)->'rows') with ordinality as y(x, ord)), '[]'::jsonb) as data
      from t)
  select jsonb_build_object('format', 'montemart-respaldo', 'version', 1, 'company_id', '$CO', 'company_name', 'Reportes Pruebas',
           'generated_at', (select r->>'generated_at' from s),
           'counts', (select jsonb_object_agg(name, jsonb_array_length(data)) from rows),
           'tables', (select jsonb_object_agg(name, data) from rows))" | tail -n 1 > "$W/respaldo.json"
check "$(node -e "const b=require('$W/respaldo.json'); console.log(b.tables.sales.length > 0 && b.tables.audit_logs.length > 0)")" true "Respaldo generado con ventas y bitácora (páginas de 2 filas)"

# 2) Archivos manipulados se rechazan
node -e "const b=require('$W/respaldo.json'); b.tables.sales[0].company_id='00000000-0000-0000-0000-000000000000'; require('fs').writeFileSync('$W/malo1.json', JSON.stringify(b))"
node -e "const b=require('$W/respaldo.json'); b.tables.sales.pop(); require('fs').writeFileSync('$W/malo2.json', JSON.stringify(b))"
node -e "const b=require('$W/respaldo.json'); b.tables['sales; drop table x']=[]; require('fs').writeFileSync('$W/malo3.json', JSON.stringify(b))"
for m in 1 2 3; do node scripts/restaurar-respaldo.mjs "$W/malo$m.json" >/dev/null 2>"$W/err$m" && r=aceptado || r=rechazado
  grep -q 'ENOENT\|Unexpected' "$W/err$m" && r=error_de_prueba
  check "$r" rechazado "Respaldo manipulado $m rechazado: $(tr -d '\n' < "$W/err$m")"; done

# 3) Restaurar en una base nueva con las migraciones
node scripts/restaurar-respaldo.mjs "$W/respaldo.json" > "$W/restaurar.sql" || { echo "FALLO: no se generó el SQL"; exit 1; }
psql -q -d postgres -c "drop database if exists $DST" -c "create database $DST" >/dev/null
P "$DST" -f supabase/tests/00_supabase_stub.sql >/dev/null 2>&1
for f in supabase/migrations/*.sql; do P "$DST" -f "$f" >/dev/null 2>&1 || { echo "FALLO: migración $f"; exit 1; }; done
out=$(psql -q -d "$DST" -v ON_ERROR_STOP=1 -f "$W/restaurar.sql" 2>&1)
check "$(grep -c 'RESTAURACIÓN VERIFICADA' <<<"$out")" 1 "Restauración en base nueva con verificación interna"

# 4) Comparar cada tabla fila por fila (huella md5 ordenada por clave)
CANON=$W/canon.cjs
cat > "$CANON" <<'JS'
const c = (v) => Array.isArray(v) ? `[${v.map(c).join(',')}]` : v && typeof v === 'object'
  ? `{${Object.keys(v).sort().map((k) => JSON.stringify(k) + ':' + c(v[k])).join(',')}}` : JSON.stringify(v)
let s = ''; process.stdin.on('data', (d) => (s += d)).on('end', () => {
  const rows = JSON.parse(s).map(c).sort()
  console.log(require('crypto').createHash('md5').update(rows.join('\n')).digest('hex'), rows.length)
})
JS
tables=$(node -e "console.log(Object.keys(require('$W/respaldo.json').tables).join(' '))")
diff=0
for t in $tables; do
  col=$([ "$t" = companies ] && echo id || echo company_id)
  extra=""  # la bitácora recibe «respaldo_generado» justo después de la foto: comparar hasta el último id respaldado
  [ "$t" = audit_logs ] && extra="and id <= $(node -e "console.log(Math.max(...require('$W/respaldo.json').tables.audit_logs.map(r => r.id)))")"
  # Comparación por valor: 15.000 y 15 son el mismo número (así viaja por JSON)
  q="select coalesce(jsonb_agg(to_jsonb(r)), '[]') from public.$t r where $col = '$CO' $extra"
  [ "$(P "$DB" -c "$q" | node "$CANON")" = "$(P "$DST" -c "$q" | node "$CANON")" ] || { echo "  difiere: $t"; diff=$((diff+1)); }
done
check "$diff" 0 "Las $(wc -w <<<"$tables") tablas restauradas son idénticas al original"

# 5) La base restaurada funciona: reporte y bitácora siguen inmutables
esperado=$(P "$DST" -c "select set_config('request.jwt.claim.sub', '$OWNER', false)" -c "select sum(revenue) from app.report_sale_lines('$CO', current_date - 5, current_date + 1, null)" | tail -n 1)
obtenido=$(P "$DST" -c "select set_config('request.jwt.claim.sub', '$OWNER', false)" -c "set role authenticated" -c "select public.report_profit('$CO', current_date - 5, current_date + 1)->>'net_sales'" | tail -n 1)
check "$obtenido" "$esperado" "Reportes funcionan sobre la base restaurada (ventas netas $esperado)"
P "$DST" -c "update public.audit_logs set action = 'x' where company_id = '$CO'" >/dev/null 2>&1 && r=modificable || r=bloqueado
check "$r" bloqueado "La bitácora restaurada sigue siendo inmutable"
P "$DST" -f "$W/restaurar.sql" >/dev/null 2>&1 && r=sobrescrito || r=rechazado
check "$r" rechazado "Restaurar dos veces sobre la misma base se rechaza (no sobrescribe)"

[ -n "${KEEP:-}" ] || psql -q -d postgres -c "drop database $DST" >/dev/null
[ $fail = 0 ] && echo "PRUEBAS DE RESPALDO Y RESTAURACIÓN PASARON"
exit $fail
