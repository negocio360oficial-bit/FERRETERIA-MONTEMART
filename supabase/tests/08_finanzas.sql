-- Pruebas de la Fase 4 (módulo 4): finanzas.
\set ON_ERROR_STOP 1

create or replace function pg_temp.login(p_user uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce(p_user::text, ''), false); end $$;
create or replace function pg_temp.check(p_ok boolean, p_label text) returns void language plpgsql as $$
begin
  if not coalesce(p_ok, false) then raise exception 'FALLO: %', p_label; end if;
  raise notice 'OK: %', p_label;
end $$;
create or replace function pg_temp.expect_error(p_sql text, p_label text) returns void language plpgsql as $$
begin
  begin execute p_sql; exception when others then raise notice 'OK (bloqueado): % -> %', p_label, sqlerrm; return; end;
  raise exception 'FALLO: se permitió %', p_label;
end $$;
create or replace function pg_temp.expect_denied(p_sql text, p_label text) returns void language plpgsql as $$
declare r jsonb;
begin
  begin execute p_sql into r; exception when others then raise notice 'OK (bloqueado): % -> %', p_label, sqlerrm; return; end;
  if coalesce((r->>'ok')::boolean, true) then raise exception 'FALLO: se permitió %', p_label; end if;
  raise notice 'OK (denegado y registrado): % -> %', p_label, r->>'message';
end $$;
create temp table k (name text primary key, id uuid);
create or replace function pg_temp.id(p text) returns uuid language sql as $$ select id from k where name = p $$;
create or replace function pg_temp.put(p text, v uuid) returns void language sql as $$
  insert into k values (p, v) on conflict (name) do update set id = excluded.id $$;
create or replace function pg_temp.cash(p numeric) returns jsonb language sql as $$
  select jsonb_build_array(jsonb_build_object('method_id', pg_temp.id('efe'), 'amount', p)) $$;
create or replace function pg_temp.expected() returns numeric language sql as $$
  select (public.cash_session_summary(pg_temp.id('t1'))->>'expected_cash')::numeric $$;
grant all on k to authenticated;
grant execute on all functions in schema pg_temp to authenticated;

insert into auth.users(id, email, raw_user_meta_data) values
 ('81000000-0000-0000-0000-000000000001','dueno.fin@test.local','{"full_name":"Dueño"}'),
 ('82000000-0000-0000-0000-000000000002','cajero.fin@test.local','{"full_name":"Cajero"}'),
 ('83000000-0000-0000-0000-000000000003','contador.fin@test.local','{"full_name":"Contador"}'),
 ('84000000-0000-0000-0000-000000000004','otra.fin@test.local','{"full_name":"Otra"}');
set role authenticated;

select pg_temp.login('81000000-0000-0000-0000-000000000001');
select pg_temp.put('co', public.create_company('Finanzas Pruebas'));
select pg_temp.put('br', (select id from public.branches where company_id = pg_temp.id('co') and is_main));
select pg_temp.put('efe', (select id from public.payment_methods where company_id = pg_temp.id('co') and code = 'EFE'));
select pg_temp.put('trf', (select id from public.payment_methods where company_id = pg_temp.id('co') and code = 'TRF'));
select pg_temp.put('c1', (select id from public.registers where company_id = pg_temp.id('co') and code = 'CAJA1'));
select pg_temp.put('luz', (select id from public.finance_categories where company_id = pg_temp.id('co') and name = 'Energía eléctrica'));
select pg_temp.put('aporte', (select id from public.finance_categories where company_id = pg_temp.id('co') and name = 'Aporte del propietario'));
select pg_temp.check(pg_temp.id('luz') is not null and pg_temp.id('aporte') is not null, 'Categorías iniciales sembradas para empresa nueva');
select public.add_member(pg_temp.id('co'), '82000000-0000-0000-0000-000000000002', (select id from public.roles where company_id = pg_temp.id('co') and code = 'cajero'), true, null);
select public.add_member(pg_temp.id('co'), '83000000-0000-0000-0000-000000000003', (select id from public.roles where company_id = pg_temp.id('co') and code = 'contador'), true, null);

-- Categorías
select pg_temp.put('flete', (public.save_finance_category(pg_temp.id('co'), '{"kind":"gasto","name":"Fletes de importación"}')->>'id')::uuid);
select pg_temp.expect_error($$select public.save_finance_category(pg_temp.id('co'), '{"kind":"gasto","name":"fletes de importación"}')$$, 'categoría duplicada');
select pg_temp.expect_error($$insert into public.finance_categories(company_id, kind, name) values (pg_temp.id('co'), 'gasto', 'Directa')$$, 'insertar categoría directo');

-- Cajero sin permisos
select pg_temp.login('82000000-0000-0000-0000-000000000002');
select pg_temp.expect_denied($$select public.register_finance_entry(pg_temp.id('co'), jsonb_build_object('kind', 'gasto', 'category_id', pg_temp.id('luz'), 'amount', 10, 'method_id', pg_temp.id('efe'), 'description', 'Recibo de luz'))$$, 'cajero registra gasto');
select pg_temp.expect_error($$select public.cash_flow(pg_temp.id('co'), app.company_today(pg_temp.id('co')) - 1, app.company_today(pg_temp.id('co')))$$, 'cajero ve flujo de efectivo');

-- Dueño: turno, venta y gastos de caja
select pg_temp.login('81000000-0000-0000-0000-000000000001');
select pg_temp.put('t1', (public.open_cash_session(pg_temp.id('c1'), 100)->>'id')::uuid);
select pg_temp.put('pr', (public.save_product(pg_temp.id('co'), jsonb_build_object('code', 'SERV', 'name', 'Servicio', 'is_service', true,
  'unit_id', (select id from public.product_units where company_id = pg_temp.id('co') and code = 'UND'),
  'prices', jsonb_build_array(jsonb_build_object('price_list_id', (select id from public.price_lists where company_id = pg_temp.id('co') and position = 1), 'price', 300))))->>'id')::uuid);
select public.create_sale(pg_temp.id('co'), jsonb_build_object('lines', jsonb_build_array(jsonb_build_object('product_id', pg_temp.id('pr'), 'quantity', 1)),
  'payments', jsonb_build_array(jsonb_build_object('method_id', pg_temp.id('efe'), 'amount', 500))));
select pg_temp.check(pg_temp.expected() = 400, 'Turno: fondo 100 + venta 300');

select pg_temp.expect_error($$select public.register_finance_entry(pg_temp.id('co'), jsonb_build_object('kind', 'gasto', 'category_id', pg_temp.id('luz'), 'amount', 401, 'method_id', pg_temp.id('efe'), 'description', 'Recibo de luz', 'from_register', true))$$, 'gasto de caja mayor que el efectivo');
select pg_temp.expect_error($$select public.register_finance_entry(pg_temp.id('co'), jsonb_build_object('kind', 'gasto', 'category_id', pg_temp.id('luz'), 'amount', 10, 'method_id', pg_temp.id('trf'), 'description', 'Recibo de luz', 'from_register', true, 'reference', 'X'))$$, 'gasto de caja con transferencia');
select pg_temp.expect_error($$select public.register_finance_entry(pg_temp.id('co'), jsonb_build_object('kind', 'gasto', 'category_id', pg_temp.id('aporte'), 'amount', 10, 'method_id', pg_temp.id('efe'), 'description', 'Mal'))$$, 'gasto con categoría de ingreso');
select pg_temp.expect_error($$select public.register_finance_entry(pg_temp.id('co'), jsonb_build_object('kind', 'gasto', 'category_id', pg_temp.id('luz'), 'amount', 10, 'method_id', pg_temp.id('trf'), 'description', 'Luz'))$$, 'transferencia sin referencia');
select pg_temp.expect_error($$select public.register_finance_entry(pg_temp.id('co'), jsonb_build_object('kind', 'gasto', 'category_id', pg_temp.id('luz'), 'amount', 10, 'method_id', pg_temp.id('efe'), 'description', 'Luz', 'entry_date', app.company_today(pg_temp.id('co')) + 5))$$, 'gasto con fecha futura');
select pg_temp.expect_error($$select public.register_finance_entry(pg_temp.id('co'), jsonb_build_object('kind', 'gasto', 'category_id', pg_temp.id('luz'), 'amount', 0, 'method_id', pg_temp.id('efe'), 'description', 'Luz'))$$, 'gasto de cero');

select pg_temp.put('g1', (public.register_finance_entry(pg_temp.id('co'), jsonb_build_object('kind', 'gasto', 'category_id', pg_temp.id('luz'), 'amount', 150,
  'method_id', pg_temp.id('efe'), 'description', 'Recibo de luz de noviembre', 'from_register', true, 'client_request_id', 'e8000000-0000-0000-0000-000000000001'))->>'id')::uuid);
select pg_temp.check((public.register_finance_entry(pg_temp.id('co'), jsonb_build_object('kind', 'gasto', 'category_id', pg_temp.id('luz'), 'amount', 150,
  'method_id', pg_temp.id('efe'), 'description', 'Recibo de luz de noviembre', 'from_register', true, 'client_request_id', 'e8000000-0000-0000-0000-000000000001'))->>'duplicate')::boolean, 'Gasto repetido no se duplica');
select pg_temp.check((select number from public.finance_entries where id = pg_temp.id('g1')) like 'G%', 'Gasto numerado');
select pg_temp.check(pg_temp.expected() = 250, 'El gasto de caja sale del efectivo esperado');
select pg_temp.put('i1', (public.register_finance_entry(pg_temp.id('co'), jsonb_build_object('kind', 'ingreso', 'category_id', pg_temp.id('aporte'), 'amount', 1000,
  'method_id', pg_temp.id('efe'), 'description', 'Aporte para cambio', 'from_register', true))->>'id')::uuid);
select pg_temp.check(pg_temp.expected() = 1250, 'El ingreso de caja suma al efectivo esperado');
select pg_temp.check((public.cash_session_summary(pg_temp.id('t1'))->>'gastos_caja')::numeric = 150 and (public.cash_session_summary(pg_temp.id('t1'))->>'ingresos_caja')::numeric = 1000, 'Corte muestra gastos e ingresos de caja');
select pg_temp.check(((public.open_sessions_overview(pg_temp.id('co'))->'totals')->>'gastos_caja')::numeric = 150, 'Turnos abiertos muestran gastos de caja');
select pg_temp.put('g2', (public.register_finance_entry(pg_temp.id('co'), jsonb_build_object('kind', 'gasto', 'category_id', pg_temp.id('flete'), 'amount', 2000,
  'method_id', pg_temp.id('trf'), 'reference', 'BAC-123', 'description', 'Flete contenedor', 'entry_date', app.company_today(pg_temp.id('co')) - 1))->>'id')::uuid);
select pg_temp.check((select session_id from public.finance_entries where id = pg_temp.id('g2')) is null and pg_temp.expected() = 1250, 'Gasto por banco no afecta la caja');

-- Anulación
select pg_temp.login('82000000-0000-0000-0000-000000000002');
select pg_temp.expect_denied($$select public.void_finance_entry(pg_temp.id('g1'), 'Error de captura')$$, 'cajero anula gasto');
select pg_temp.check((select count(*) from public.finance_entries) = 0, 'Cajero no ve movimientos financieros');
select pg_temp.login('83000000-0000-0000-0000-000000000003');
select pg_temp.check((select count(*) from public.finance_entries) = 3, 'Contador ve los movimientos');
select pg_temp.expect_error($$select public.void_finance_entry(pg_temp.id('g1'), 'no')$$, 'anular sin motivo');
select pg_temp.check((public.void_finance_entry(pg_temp.id('g1'), 'Error de captura')->>'ok')::boolean, 'Contador anula el gasto de caja');
select pg_temp.check(pg_temp.expected() = 1400, 'Anular el gasto devuelve el efectivo esperado');
select pg_temp.expect_error($$select public.void_finance_entry(pg_temp.id('g1'), 'Error de captura')$$, 'anular dos veces');

-- Flujo de efectivo
create temp table flow as select public.cash_flow(pg_temp.id('co'), app.company_today(pg_temp.id('co')) - 7, app.company_today(pg_temp.id('co'))) as j;
select pg_temp.check(((select j from flow)->>'inflow')::numeric = 1300, 'Flujo: entradas = venta 300 + aporte 1000');
select pg_temp.check(((select j from flow)->>'outflow')::numeric = 2000, 'Flujo: salidas = flete 2000 (gasto anulado excluido)');
select pg_temp.check(((select j from flow)->>'net')::numeric = -700, 'Flujo neto');
select pg_temp.check((((select j from flow)->'by_concept')->>'ventas')::numeric = 300, 'Ventas netas del vuelto');
select pg_temp.check(jsonb_array_length((select j from flow)->'days') = 2, 'Flujo por día');
select pg_temp.expect_error($$select public.cash_flow(pg_temp.id('co'), app.company_today(pg_temp.id('co')), app.company_today(pg_temp.id('co')) - 1)$$, 'rango de fechas invertido');

-- Turno cerrado: ya no se anula
select pg_temp.login('81000000-0000-0000-0000-000000000001');
select public.close_cash_session(pg_temp.id('t1'), 1400, '[]'::jsonb, null);
select pg_temp.expect_error($$select public.void_finance_entry(pg_temp.id('i1'), 'Error de captura')$$, 'anular ingreso de turno cerrado');

-- Inmutabilidad
select pg_temp.expect_error($$update public.finance_entries set amount = 1 where id = pg_temp.id('g2')$$, 'modificar gasto directo');
reset role;
select pg_temp.expect_error($$update public.finance_entries set amount = 1 where id = pg_temp.id('g2')$$, 'modificar monto como propietario');
select pg_temp.expect_error($$delete from public.finance_entries where id = pg_temp.id('g2')$$, 'borrar gasto como propietario');
set role authenticated;

-- Aislamiento
select pg_temp.login('84000000-0000-0000-0000-000000000004');
select pg_temp.put('co2', public.create_company('Otra Finanzas'));
select pg_temp.check((select count(*) from public.finance_entries) = 0, 'Otra empresa no ve movimientos');
select pg_temp.check((select count(*) from public.finance_categories where company_id = pg_temp.id('co')) = 0, 'Otra empresa no ve categorías ajenas');
select pg_temp.expect_denied($$select public.void_finance_entry(pg_temp.id('g2'), 'Ataque externo')$$, 'otra empresa anula gasto ajeno');
select pg_temp.expect_denied($$select public.register_finance_entry(pg_temp.id('co'), jsonb_build_object('kind', 'gasto', 'category_id', pg_temp.id('luz'), 'amount', 10, 'method_id', pg_temp.id('efe'), 'description', 'Ajeno'))$$, 'otra empresa registra gasto');
select pg_temp.expect_error($$select public.cash_flow(pg_temp.id('co'), app.company_today(pg_temp.id('co')) - 1, app.company_today(pg_temp.id('co')))$$, 'otra empresa ve flujo');

\echo 'TODAS LAS PRUEBAS DE FINANZAS PASARON'
