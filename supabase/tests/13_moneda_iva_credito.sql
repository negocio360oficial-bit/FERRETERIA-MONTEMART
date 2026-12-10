-- Pruebas de las decisiones del cliente: IVA opcional, córdobas y dólares sin descuadres, crédito configurable.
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
-- Vista previa de 1 clavo (precio 100) con o sin la casilla «Cobrar IVA».
create or replace function pg_temp.calc(p_apply boolean) returns jsonb language sql as $$
  select app.price_lines(pg_temp.id('co'), jsonb_build_array(jsonb_build_object('product_id', pg_temp.id('cl'), 'quantity', 1)), 1, false, p_apply) $$;
create or replace function pg_temp.sale(p_payments jsonb, p_extra jsonb default '{}') returns jsonb language sql as $$
  select public.create_sale(pg_temp.id('co'), jsonb_build_object('lines', jsonb_build_array(jsonb_build_object('product_id', pg_temp.id('cl'), 'quantity', 1)),
    'payments', p_payments) || p_extra) $$;
create or replace function pg_temp.summ() returns jsonb language sql as $$ select public.cash_session_summary(pg_temp.id('t1')) $$;
grant all on k to authenticated;
grant execute on all functions in schema pg_temp to authenticated;
insert into auth.users(id, email, raw_user_meta_data) values
 ('51000000-0000-0000-0000-000000000001','dueno.usd@test.local','{"full_name":"Dueño"}'),
 ('52000000-0000-0000-0000-000000000002','cajero.usd@test.local','{"full_name":"Cajero"}'),
 ('54000000-0000-0000-0000-000000000004','otra.usd@test.local','{"full_name":"Otra"}');
set role authenticated;

select pg_temp.login('51000000-0000-0000-0000-000000000001');
select pg_temp.put('co', public.create_company('Monedas Pruebas'));
select pg_temp.put('efe', (select id from public.payment_methods where company_id = pg_temp.id('co') and code = 'EFE'));
select pg_temp.put('usd', (select id from public.payment_methods where company_id = pg_temp.id('co') and code = 'USD'));
select pg_temp.put('cre', (select id from public.payment_methods where company_id = pg_temp.id('co') and code = 'CRE'));
select pg_temp.put('c1', (select id from public.registers where company_id = pg_temp.id('co') and code = 'CAJA1'));
select public.add_member(pg_temp.id('co'), '52000000-0000-0000-0000-000000000002', (select id from public.roles where company_id = pg_temp.id('co') and code = 'cajero'), true, null);
select pg_temp.put('cl', (public.save_product(pg_temp.id('co'), jsonb_build_object('code', 'CLAVO', 'name', 'Clavo 2"', 'is_service', true,
  'unit_id', (select id from public.product_units where company_id = pg_temp.id('co') and code = 'UND'),
  'tax_rate_id', (select id from public.tax_rates where company_id = pg_temp.id('co') and is_default),
  'prices', jsonb_build_array(jsonb_build_object('price_list_id', (select id from public.price_lists where company_id = pg_temp.id('co') and position = 1), 'price', 100))))->>'id')::uuid);

-- Configuración inicial
select pg_temp.check((select usd_method.currency = 'USD' and usd_method.kind = 'efectivo' from public.payment_methods usd_method where id = pg_temp.id('usd')), 'Empresa nueva trae «Efectivo dólares»');
select pg_temp.check((select not allow_negative_stock and tax_mode = 'siempre' and not usd_enabled and credit_block_overdue from public.company_settings where company_id = pg_temp.id('co')),
  'Valores por defecto: sin existencias negativas, IVA siempre, dólares apagados, bloqueo por vencidos');
select pg_temp.expect_error($$update public.payment_methods set currency = 'NIO' where id = pg_temp.id('usd')$$, 'cambiar la moneda de una forma de pago');
select pg_temp.expect_error($$insert into public.payment_methods(company_id, code, name, kind, currency) values (pg_temp.id('co'), 'TUSD', 'Tarjeta dólares', 'tarjeta_credito', 'USD')$$, 'forma de pago en dólares que no es efectivo');

-- ===================== IVA =====================
reset role;  -- app.price_lines es interna: se prueba directo
select pg_temp.check((pg_temp.calc(null)->>'tax_total')::numeric = 13.04 and (pg_temp.calc(null)->>'total')::numeric = 100, 'IVA siempre: precio con IVA incluido (13.04 de 100)');
select pg_temp.check((pg_temp.calc(false)->>'tax_total')::numeric = 13.04, 'IVA siempre: la venta no puede quitarlo');
update public.company_settings set tax_mode = 'nunca' where company_id = pg_temp.id('co');
select pg_temp.check((pg_temp.calc(true)->>'tax_total')::numeric = 0 and (pg_temp.calc(true)->>'total')::numeric = 100, 'IVA nunca: sin impuesto aunque la venta lo pida');
update public.company_settings set tax_mode = 'opcional', tax_default_on = false where company_id = pg_temp.id('co');
select pg_temp.check((pg_temp.calc(null)->>'tax_total')::numeric = 0, 'IVA opcional: sin indicación usa la casilla por defecto (desmarcada)');
select pg_temp.check((pg_temp.calc(true)->>'tax_total')::numeric = 13.04, 'IVA opcional: la venta con IVA lo calcula');
select pg_temp.check(((pg_temp.calc(false)->'lines'->0)->>'tax_rate')::numeric = 0, 'IVA opcional: sin IVA la tasa del renglón queda en 0');
update public.company_settings set prices_include_tax = false where company_id = pg_temp.id('co');
select pg_temp.check((pg_temp.calc(true)->>'total')::numeric = 115 and (pg_temp.calc(false)->>'total')::numeric = 100, 'Precios sin IVA: con IVA suma 15 %, sin IVA queda el precio');
update public.company_settings set prices_include_tax = true where company_id = pg_temp.id('co');
set role authenticated;

-- ===================== Dólares =====================
select pg_temp.login('52000000-0000-0000-0000-000000000002');
select pg_temp.expect_denied($$select public.set_exchange_rate(pg_temp.id('co'), 40)$$, 'cajero cambia el tipo de cambio');
select pg_temp.put('t1', (public.open_cash_session(pg_temp.id('c1'), 500, null, 10)->>'id')::uuid);
select pg_temp.expect_error($$select pg_temp.sale(jsonb_build_array(jsonb_build_object('method_id', pg_temp.id('usd'), 'foreign_amount', 5)))$$, 'cobrar en dólares sin habilitarlos');

select pg_temp.login('51000000-0000-0000-0000-000000000001');
select pg_temp.expect_error($$select public.set_exchange_rate(pg_temp.id('co'), 0.5)$$, 'tipo de cambio absurdo');
select public.set_exchange_rate(pg_temp.id('co'), 36.5);
update public.company_settings set usd_enabled = true where company_id = pg_temp.id('co');
select pg_temp.check((select usd_rate = 36.5 and usd_rate_updated_at is not null from public.company_settings where company_id = pg_temp.id('co')), 'Tipo de cambio guardado con fecha');

select pg_temp.login('52000000-0000-0000-0000-000000000002');
-- Venta de C$ 100 (sin IVA en modo opcional) pagada con US$ 5: el servidor ignora el monto en C$ que mande la pantalla.
select pg_temp.put('v1', (pg_temp.sale(jsonb_build_array(jsonb_build_object('method_id', pg_temp.id('usd'), 'foreign_amount', 5, 'amount', 9999)))->>'id')::uuid);
select pg_temp.check((select amount = 182.50 and foreign_amount = 5 and exchange_rate = 36.5 and currency = 'USD' from public.sale_payments where sale_id = pg_temp.id('v1')),
  'Pago en dólares guardado: US$ 5 × 36.50 = C$ 182.50');
select pg_temp.check((select total = 100 and paid_total = 182.50 and change_amount = 82.50 from public.sales where id = pg_temp.id('v1')), 'Cambio entregado en córdobas: C$ 82.50');
select pg_temp.check((pg_temp.summ()->>'expected_cash')::numeric = 417.50 and (pg_temp.summ()->>'expected_usd')::numeric = 15,
  'Caja: C$ 500 − 82.50 = 417.50 y US$ 10 + 5 = 15');
-- Pago mixto: US$ 2 (C$ 73) + C$ 27.
select pg_temp.sale(jsonb_build_array(jsonb_build_object('method_id', pg_temp.id('usd'), 'foreign_amount', 2), jsonb_build_object('method_id', pg_temp.id('efe'), 'amount', 27)));
select pg_temp.check((pg_temp.summ()->>'expected_cash')::numeric = 444.50 and (pg_temp.summ()->>'expected_usd')::numeric = 17, 'Pago mixto suma a cada moneda lo suyo');
select pg_temp.expect_error($$select pg_temp.sale(jsonb_build_array(jsonb_build_object('method_id', pg_temp.id('usd'), 'amount', 100)))$$, 'pago en dólares sin indicar los US$');
select pg_temp.expect_error($$select pg_temp.sale(jsonb_build_array(jsonb_build_object('method_id', pg_temp.id('usd'), 'foreign_amount', 2)))$$, 'dólares que no alcanzan el total');
-- Venta con IVA marcada en modo opcional.
select pg_temp.put('v3', (pg_temp.sale(jsonb_build_array(jsonb_build_object('method_id', pg_temp.id('efe'), 'amount', 100)), '{"apply_tax": true}')->>'id')::uuid);
select pg_temp.check((select tax_total = 13.04 and total = 100 from public.sales where id = pg_temp.id('v3')), 'Venta con «Cobrar IVA» marcada guarda el IVA');
-- Salidas por moneda.
select pg_temp.expect_error($$select public.add_cash_movement(pg_temp.id('t1'), 'salida', 20, 'Depósito', 'USD')$$, 'sacar más dólares de los que hay');
select public.add_cash_movement(pg_temp.id('t1'), 'salida', 7, 'Depósito en dólares', 'USD');
select pg_temp.check((pg_temp.summ()->>'expected_usd')::numeric = 10 and (pg_temp.summ()->>'expected_cash')::numeric = 544.50, 'Salida en dólares solo toca la caja de dólares');
-- Anular una venta en dólares devuelve la caja a como estaba.
select pg_temp.login('51000000-0000-0000-0000-000000000001');
select public.void_sale(pg_temp.id('v1'), 'Prueba de anulación');
select pg_temp.check((pg_temp.summ()->>'expected_usd')::numeric = 5 and (pg_temp.summ()->>'expected_cash')::numeric = 627, 'Anular la venta en dólares descuenta los US$ y devuelve el cambio');

-- ===================== Crédito =====================
select pg_temp.put('cu', (select id from public.customers where company_id = pg_temp.id('co') and is_default));
insert into public.customers(company_id, code, name, tax_id, credit_limit, credit_days) values (pg_temp.id('co'), 'FERR', 'Constructora Uno', 'J0310000000001', 1000, 15);
select pg_temp.put('cu', (select id from public.customers where company_id = pg_temp.id('co') and code = 'FERR'));
select pg_temp.login('52000000-0000-0000-0000-000000000002');
select pg_temp.put('cr1', (pg_temp.sale(jsonb_build_array(jsonb_build_object('method_id', pg_temp.id('cre'), 'amount', 100)), jsonb_build_object('customer_id', pg_temp.id('cu')))->>'id')::uuid);
select pg_temp.check((select due_date = app.company_today(pg_temp.id('co')) + 15 from public.accounts_receivable where sale_id = pg_temp.id('cr1')), 'Crédito vence según los días del cliente');
select pg_temp.expect_error($$select public.register_customer_payment(pg_temp.id('co'), jsonb_build_object('customer_id', pg_temp.id('cu'), 'method_id', pg_temp.id('usd'), 'amount', 50))$$, 'abono en dólares (solo ventas)');
-- La factura queda vencida hace 3 días.
reset role;
set session_replication_role = replica;
update public.accounts_receivable set due_date = app.company_today(pg_temp.id('co')) - 3 where sale_id = pg_temp.id('cr1');
set session_replication_role = origin;
update public.company_settings set credit_grace_days = 5 where company_id = pg_temp.id('co');
set role authenticated;
select pg_temp.check(not (public.customer_credit(pg_temp.id('cu'))->>'blocked')::boolean, 'Dentro de los días de gracia el cliente no está bloqueado');
select pg_temp.put('cr2', (pg_temp.sale(jsonb_build_array(jsonb_build_object('method_id', pg_temp.id('cre'), 'amount', 100)), jsonb_build_object('customer_id', pg_temp.id('cu')))->>'id')::uuid);
reset role;
update public.company_settings set credit_grace_days = 0 where company_id = pg_temp.id('co');
set role authenticated;
select pg_temp.check((public.customer_credit(pg_temp.id('cu'))->>'blocked')::boolean and (public.customer_credit(pg_temp.id('cu'))->>'blocked_amount')::numeric = 100,
  'Pasada la gracia el cliente aparece bloqueado por C$ 100 vencidos');
select pg_temp.expect_denied($$select pg_temp.sale(jsonb_build_array(jsonb_build_object('method_id', pg_temp.id('cre'), 'amount', 100)), jsonb_build_object('customer_id', pg_temp.id('cu')))$$,
  'cajero vende a crédito a cliente con facturas vencidas');
select pg_temp.check((pg_temp.sale(jsonb_build_array(jsonb_build_object('method_id', pg_temp.id('efe'), 'amount', 100)), jsonb_build_object('customer_id', pg_temp.id('cu')))->>'ok')::boolean,
  'Al contado sigue pudiendo comprar');
-- El dueño (puede exceder el límite) autoriza la excepción desde su propia caja.
select pg_temp.login('51000000-0000-0000-0000-000000000001');
insert into public.registers(company_id, branch_id, code, name)
select pg_temp.id('co'), branch_id, 'CAJA2', 'Caja 2' from public.registers where id = pg_temp.id('c1');
select pg_temp.put('t2', (public.open_cash_session((select id from public.registers where company_id = pg_temp.id('co') and code = 'CAJA2'), 0)->>'id')::uuid);
select pg_temp.check((pg_temp.sale(jsonb_build_array(jsonb_build_object('method_id', pg_temp.id('cre'), 'amount', 100)), jsonb_build_object('customer_id', pg_temp.id('cu')))->>'ok')::boolean is not false,
  'Quien puede exceder el límite autoriza el crédito con vencidos');
-- Política desactivada: ya no se bloquea.
reset role;
update public.company_settings set credit_block_overdue = false where company_id = pg_temp.id('co');
set role authenticated;
select pg_temp.login('52000000-0000-0000-0000-000000000002');
select pg_temp.check(not (public.customer_credit(pg_temp.id('cu'))->>'blocked')::boolean, 'Sin la política, el cliente con vencidos no se bloquea');
select pg_temp.check((pg_temp.sale(jsonb_build_array(jsonb_build_object('method_id', pg_temp.id('cre'), 'amount', 100)), jsonb_build_object('customer_id', pg_temp.id('cu')))->>'ok')::boolean,
  'Sin la política, el cajero vende a crédito dentro del límite');

-- ===================== Cierre en dos monedas =====================
select pg_temp.expect_error($$select public.close_cash_session(pg_temp.id('t1'), 627)$$, 'cerrar sin contar los dólares');
select pg_temp.put('x', null);
select pg_temp.check((public.close_cash_session(pg_temp.id('t1'), (pg_temp.summ()->>'expected_cash')::numeric, null, null, 4)->>'difference_usd')::numeric = -1,
  'Cierre: falta US$ 1 y se registra la diferencia en dólares');
select pg_temp.check((select difference = 0 and expected_usd = 5 and counted_usd = 4 and difference_usd = -1 from public.cash_sessions where id = pg_temp.id('t1')), 'Turno guarda esperado, contado y diferencia de cada moneda');
reset role;
select pg_temp.check(exists (select 1 from public.audit_logs where company_id = pg_temp.id('co') and action = 'tipo_cambio_actualizado'), 'Cambio del tipo de cambio en bitácora');
select pg_temp.check(exists (select 1 from public.audit_logs where company_id = pg_temp.id('co') and event_type = 'security' and action = 'cliente_con_vencidos'), 'Crédito negado por vencidos en bitácora');
set role authenticated;

-- Aislamiento
select pg_temp.login('54000000-0000-0000-0000-000000000004');
select public.create_company('Otra Moneda');
select pg_temp.expect_denied($$select public.set_exchange_rate(pg_temp.id('co'), 40)$$, 'otra empresa cambia el tipo de cambio');

\echo 'TODAS LAS PRUEBAS DE MONEDA, IVA Y CRÉDITO PASARON'
