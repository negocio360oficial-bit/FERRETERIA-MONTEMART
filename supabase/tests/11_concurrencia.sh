#!/usr/bin/env bash
# Pruebas de concurrencia con sesiones paralelas reales sobre la BD de pruebas.
# Lo ejecuta run_local.sh después de las pruebas SQL (necesita las migraciones aplicadas).
set -uo pipefail
DB=${TEST_DB:-erp_test}
N=${N:-12}
P() { psql -q -At -d "$DB" -v ON_ERROR_STOP=1 "$@"; }
fail=0
check() { if [ "$1" = "$2" ]; then echo "OK: $3"; else echo "FALLO: $3 (esperado $2, obtenido $1)"; fail=1; fi; }

OWNER=c0c00000-0000-0000-0000-000000000001
# --- Preparación: empresa, N cajeros con su caja y turno abierto, producto con existencia 1
P >/dev/null <<SQL
insert into auth.users(id, email, raw_user_meta_data) values ('$OWNER', 'dueno.conc@test.local', '{"full_name":"Dueño"}');
select set_config('request.jwt.claim.sub', '$OWNER', false);
create table if not exists public._conc (k text primary key, v uuid);
grant all on public._conc to authenticated;
insert into public._conc values ('co', public.create_company('Concurrencia Pruebas'));
insert into public._conc values
  ('br', (select id from public.branches where company_id = (select v from public._conc where k = 'co'))),
  ('wh', (select id from public.warehouses where company_id = (select v from public._conc where k = 'co') and is_default)),
  ('efe', (select id from public.payment_methods where company_id = (select v from public._conc where k = 'co') and code = 'EFE')),
  ('rol', (select id from public.roles where company_id = (select v from public._conc where k = 'co') and code = 'cajero'));
do \$\$
declare i int; u uuid; co uuid := (select v from public._conc where k = 'co'); br uuid := (select v from public._conc where k = 'br');
begin
  for i in 1..$N loop
    u := ('c1c00000-0000-0000-0000-' || lpad(i::text, 12, '0'))::uuid;
    insert into auth.users(id, email, raw_user_meta_data) values (u, 'cajero' || i || '.conc@test.local', '{"full_name":"Cajero"}');
    perform public.add_member(co, u, (select v from public._conc where k = 'rol'), true, null);
    insert into public.registers(company_id, branch_id, code, name) values (co, br, 'CC' || i, 'Caja ' || i);
  end loop;
end \$\$;
insert into public._conc values ('ult', (public.save_product((select v from public._conc where k = 'co'), jsonb_build_object('code', 'ULTIMO', 'name', 'Último artículo',
  'unit_id', (select id from public.product_units where company_id = (select v from public._conc where k = 'co') and code = 'UND'),
  'prices', jsonb_build_array(jsonb_build_object('price_list_id', (select id from public.price_lists where company_id = (select v from public._conc where k = 'co') and position = 1), 'price', 100))))->>'id')::uuid);
insert into public._conc values ('srv', (public.save_product((select v from public._conc where k = 'co'), jsonb_build_object('code', 'SERV', 'name', 'Servicio de corte', 'is_service', true,
  'unit_id', (select id from public.product_units where company_id = (select v from public._conc where k = 'co') and code = 'UND'),
  'prices', jsonb_build_array(jsonb_build_object('price_list_id', (select id from public.price_lists where company_id = (select v from public._conc where k = 'co') and position = 1), 'price', 10))))->>'id')::uuid);
select public.post_inventory_document((select v from public._conc where k = 'co'), jsonb_build_object('doc_type', 'entrada', 'warehouse_id', (select v from public._conc where k = 'wh'),
  'reason', 'inventario_inicial', 'lines', jsonb_build_array(jsonb_build_object('product_id', (select v from public._conc where k = 'ult'), 'quantity', 1, 'unit_cost', 50))));
SQL
for i in $(seq 1 "$N"); do
  u=c1c00000-0000-0000-0000-$(printf %012d "$i")
  P >/dev/null -c "select set_config('request.jwt.claim.sub', '$u', false)" -c "set role authenticated" \
    -c "select public.open_cash_session((select id from public.registers where code = 'CC$i' and company_id = (select v from public._conc where k = 'co')), 100)"
done
v() { P -c "select v from public._conc where k = '$1'"; }
CO=$(v co); EFE=$(v efe); ULT=$(v ult); SRV=$(v srv)

# Ejecuta el SQL dado como cajero i, todos arrancando al mismo instante.
run_as() { # i start sql
  local u=c1c00000-0000-0000-0000-$(printf %012d "$1")
  psql -q -At -d "$DB" -v ON_ERROR_STOP=1 -c "select set_config('request.jwt.claim.sub', '$u', false)" -c "set role authenticated" \
    -c "select pg_sleep(greatest(0, extract(epoch from ('$2'::timestamptz - clock_timestamp()))))" -c "$3" 2>/dev/null \
    | grep -q '"ok": false' && echo denied || { [ "${PIPESTATUS[0]}" = 0 ] && echo ok || echo err; }
}
start() { P -c "select (clock_timestamp() + interval '1.5 seconds')::text"; }
sale_json() { echo "jsonb_build_object('lines', jsonb_build_array(jsonb_build_object('product_id', '$1', 'quantity', 1)), 'payments', jsonb_build_array(jsonb_build_object('method_id', '$EFE', 'amount', $2))${3:+, 'client_request_id', '$3'})"; }

# 1) N cajeros venden a la vez el último artículo
T=$(start); out=$(for i in $(seq 1 "$N"); do run_as "$i" "$T" "select public.create_sale('$CO', $(sale_json "$ULT" 100))" & done; wait)
check "$(grep -c '^ok' <<<"$out")" 1 "De $N ventas simultáneas del último artículo solo una pasa"
check "$(P -c "select quantity from public.inventory_stock where product_id = '$ULT'")" "0.000" "La existencia queda en 0 (nunca negativa)"
check "$(P -c "select count(*) from public.inventory_movements where product_id = '$ULT' and movement_type = 'venta'")" 1 "Un solo movimiento de kárdex por la venta"

# 2) Numeración sin huecos ni duplicados bajo carga: N cajeros × 15 ventas
T=$(start); for i in $(seq 1 "$N"); do
  ( for k in $(seq 1 15); do run_as "$i" "$T" "select public.create_sale('$CO', $(sale_json "$SRV" 10))"; done ) &
done > /tmp/conc_num.$$ ; wait
check "$(grep -c '^ok' /tmp/conc_num.$$)" $((N * 15)) "Todas las ventas concurrentes se registran"
rm -f /tmp/conc_num.$$
check "$(P -c "select count(*) - count(distinct number) from public.sales where company_id = '$CO'")" 0 "Sin números de venta duplicados"
check "$(P -c "select max(regexp_replace(number, '\D', '', 'g')::int) - min(regexp_replace(number, '\D', '', 'g')::int) + 1 - count(*) from public.sales where company_id = '$CO' and doc_type = 'ticket'")" 0 "Numeración consecutiva sin huecos"

# 3) Mismo client_request_id enviado a la vez (doble clic / reintento): una sola venta
REQ=$(P -c "select gen_random_uuid()")
T=$(start); for k in 1 2 3 4; do run_as 1 "$T" "select public.create_sale('$CO', $(sale_json "$SRV" 10 "$REQ"))" & done >/dev/null; wait
check "$(P -c "select count(*) from public.sales where client_request_id = '$REQ'")" 1 "Reintentos simultáneos con el mismo identificador crean una sola venta"

# 4) Doble cierre del mismo turno
SES=$(P -c "select id from public.cash_sessions where user_id = 'c1c00000-0000-0000-0000-000000000002' and status = 'abierto'")
T=$(start); out=$(for k in 1 2 3; do run_as 2 "$T" "select public.close_cash_session('$SES', 0, '{}'::jsonb, 'cierre')" & done; wait)
check "$(grep -c '^ok' <<<"$out")" 1 "Tres cierres simultáneos del mismo turno: solo uno pasa"
check "$(P -c "select count(*) from public.cash_sessions where id = '$SES' and status = 'cerrado'")" 1 "El turno queda cerrado una vez"

# 5) Dos cajeros abren la misma caja a la vez
P >/dev/null -c "select set_config('request.jwt.claim.sub', '$OWNER', false)" -c "insert into public.registers(company_id, branch_id, code, name) values ('$CO', '$(v br)', 'CCX', 'Caja compartida')"
for i in 3 4 5; do  # cerrar sus turnos para que puedan abrir otro
  s=$(P -c "select id from public.cash_sessions where user_id = 'c1c00000-0000-0000-0000-$(printf %012d $i)' and status = 'abierto'")
  run_as "$i" "$(P -c 'select now()::text')" "select public.close_cash_session('$s', 0, '{}'::jsonb, null)" >/dev/null
done
T=$(start); out=$(for i in 3 4 5; do run_as "$i" "$T" "select public.open_cash_session((select id from public.registers where code = 'CCX' and company_id = '$CO'), 0)" & done; wait)
check "$(grep -c '^ok' <<<"$out")" 1 "Tres aperturas simultáneas de la misma caja: solo una pasa"

# 6) Límite de crédito: dos ventas a crédito simultáneas que juntas lo exceden
P >/dev/null -c "insert into public.customers(company_id, code, name, credit_limit, credit_days) values ('$CO', 'CRED', 'Cliente crédito', 150, 30)"
CLI=$(P -c "select id from public.customers where company_id = '$CO' and code = 'CRED'")
CRE=$(P -c "select id from public.payment_methods where company_id = '$CO' and code = 'CRE'")
credit_sale() { echo "jsonb_build_object('customer_id', '$CLI', 'lines', jsonb_build_array(jsonb_build_object('product_id', '$SRV', 'quantity', 10)), 'payments', jsonb_build_array(jsonb_build_object('method_id', '$CRE', 'amount', 100)))"; }
T=$(start); out=$(for i in 6 7 8; do run_as "$i" "$T" "select public.create_sale('$CO', $(credit_sale))" & done; wait)
check "$(grep -c '^ok' <<<"$out")" 1 "Tres ventas a crédito simultáneas que exceden el límite: solo una pasa"
check "$(P -c "select coalesce(sum(balance), 0) from public.accounts_receivable where customer_id = '$CLI'")" "100.00" "El saldo del cliente no supera su límite"

# 7) Dos abonos simultáneos por el saldo completo: el saldo nunca queda negativo
T=$(start); out=$(for i in 6 7; do run_as "$i" "$T" "select public.register_customer_payment('$CO', jsonb_build_object('customer_id', '$CLI', 'method_id', '$EFE', 'amount', 100))" & done; wait)
check "$(grep -c '^ok' <<<"$out")" 1 "Dos abonos simultáneos por el saldo total: solo uno pasa"
check "$(P -c "select sum(balance) from public.accounts_receivable where customer_id = '$CLI'")" "0.00" "Saldo final en cero, nunca negativo"

P >/dev/null -c "drop table public._conc"
[ $fail = 0 ] && echo "PRUEBAS DE CONCURRENCIA PASARON"
exit $fail
