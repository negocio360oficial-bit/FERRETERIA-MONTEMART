-- Pruebas de la Fase 4 (módulo 1): ventas a crédito, cuentas por cobrar y abonos.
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
create or replace function pg_temp.ln(p_qty numeric) returns jsonb language sql as $$
  select jsonb_build_array(jsonb_build_object('product_id', pg_temp.id('clavo'), 'quantity', p_qty)) $$;
create or replace function pg_temp.pay(p_method text, p_amount numeric) returns jsonb language sql as $$
  select jsonb_build_object('method_id', pg_temp.id(p_method), 'amount', p_amount) $$;
create or replace function pg_temp.sale(p_qty numeric, p_payments jsonb, p_customer text default 'juan') returns jsonb language sql as $$
  select public.create_sale(pg_temp.id('co'), jsonb_build_object('lines', pg_temp.ln(p_qty), 'payments', p_payments, 'customer_id', pg_temp.id(p_customer))) $$;
create or replace function pg_temp.balance(p_customer text default 'juan') returns numeric language sql as $$
  select coalesce(sum(balance), 0) from public.accounts_receivable where customer_id = pg_temp.id(p_customer) and status = 'pendiente' $$;
create or replace function pg_temp.expected(p_session text default 't1') returns numeric language sql as $$
  select (public.cash_session_summary(pg_temp.id(p_session))->>'expected_cash')::numeric $$;
grant all on k to authenticated;
grant execute on all functions in schema pg_temp to authenticated;

insert into auth.users(id, email, raw_user_meta_data) values
 ('c1000000-0000-0000-0000-000000000001','dueno.cxc@test.local','{"full_name":"Dueño"}'),
 ('c2000000-0000-0000-0000-000000000002','cajero.cxc@test.local','{"full_name":"Cajero"}'),
 ('c3000000-0000-0000-0000-000000000003','vendedor.cxc@test.local','{"full_name":"Vendedor"}'),
 ('c4000000-0000-0000-0000-000000000004','otra.cxc@test.local','{"full_name":"Otra empresa"}'),
 ('c5000000-0000-0000-0000-000000000005','super.cxc@test.local','{"full_name":"Supervisor"}');
set role authenticated;

-- ---------------------------------------------------------------------
-- Preparación
-- ---------------------------------------------------------------------
select pg_temp.login('c1000000-0000-0000-0000-000000000001');
select pg_temp.put('co', public.create_company('Crédito Pruebas'));
select pg_temp.put('br', (select id from public.branches where company_id = pg_temp.id('co')));
select pg_temp.put('wh', (select id from public.warehouses where company_id = pg_temp.id('co') and is_default));
select pg_temp.put('efe', (select id from public.payment_methods where company_id = pg_temp.id('co') and code = 'EFE'));
select pg_temp.put('trf', (select id from public.payment_methods where company_id = pg_temp.id('co') and code = 'TRF'));
select pg_temp.put('cre', (select id from public.payment_methods where company_id = pg_temp.id('co') and code = 'CRE'));
select pg_temp.check(pg_temp.id('cre') is not null, 'Forma de pago Crédito sembrada');
select pg_temp.put('pub', (select id from public.customers where company_id = pg_temp.id('co') and is_default));
select pg_temp.put('c1', (select id from public.registers where company_id = pg_temp.id('co') and code = 'CAJA1'));
insert into public.registers(company_id, branch_id, code, name) values (pg_temp.id('co'), pg_temp.id('br'), 'CAJA2', 'Caja 2');
select pg_temp.put('c2', (select id from public.registers where company_id = pg_temp.id('co') and code = 'CAJA2'));
select public.add_member(pg_temp.id('co'), 'c2000000-0000-0000-0000-000000000002', (select id from public.roles where company_id = pg_temp.id('co') and code = 'cajero'), true, null);
select public.add_member(pg_temp.id('co'), 'c3000000-0000-0000-0000-000000000003', (select id from public.roles where company_id = pg_temp.id('co') and code = 'vendedor'), true, null);
select public.add_member(pg_temp.id('co'), 'c5000000-0000-0000-0000-000000000005', (select id from public.roles where company_id = pg_temp.id('co') and code = 'supervisor'), true, null);

select pg_temp.put('clavo', (public.save_product(pg_temp.id('co'), jsonb_build_object('code', 'CLAVO', 'name', 'Clavo',
  'unit_id', (select id from public.product_units where company_id = pg_temp.id('co') and code = 'UND'),
  'prices', jsonb_build_array(jsonb_build_object('price_list_id', (select id from public.price_lists where company_id = pg_temp.id('co') and position = 1), 'price', 10))))->>'id')::uuid);
select public.post_inventory_document(pg_temp.id('co'), jsonb_build_object('doc_type', 'entrada', 'warehouse_id', pg_temp.id('wh'), 'reason', 'inventario_inicial',
  'lines', jsonb_build_array(jsonb_build_object('product_id', pg_temp.id('clavo'), 'quantity', 500, 'unit_cost', 2))));

insert into public.customers(company_id, code, name, tax_id, credit_limit, credit_days) values (pg_temp.id('co'), 'JUAN', 'Ferretero Juan', 'J0310000000001', 500, 30);
insert into public.customers(company_id, code, name) values (pg_temp.id('co'), 'SINCRED', 'Cliente sin crédito');
select pg_temp.put('juan', (select id from public.customers where company_id = pg_temp.id('co') and code = 'JUAN'));
select pg_temp.put('sin', (select id from public.customers where company_id = pg_temp.id('co') and code = 'SINCRED'));

-- ---------------------------------------------------------------------
-- Ventas a crédito
-- ---------------------------------------------------------------------
select pg_temp.login('c2000000-0000-0000-0000-000000000002');  -- cajero
select pg_temp.put('t1', (public.open_cash_session(pg_temp.id('c1'), 500)->>'id')::uuid);
select pg_temp.expect_error($$select pg_temp.sale(5, jsonb_build_array(pg_temp.pay('cre', 50)), 'pub')$$, 'crédito a Público en general');
select pg_temp.expect_denied($$select pg_temp.sale(5, jsonb_build_array(pg_temp.pay('cre', 50)), 'sin')$$, 'crédito a cliente sin límite');

select pg_temp.put('v1', (pg_temp.sale(30, jsonb_build_array(pg_temp.pay('cre', 300)))->>'id')::uuid);
select pg_temp.check(pg_temp.balance() = 300, 'Venta a crédito crea cuenta por cobrar de C$ 300');
select pg_temp.check((select due_date from public.accounts_receivable where sale_id = pg_temp.id('v1')) = app.company_today(pg_temp.id('co')) + 30, 'Vencimiento según días de crédito del cliente');
select pg_temp.check((select (customer_credit(pg_temp.id('juan'))->>'available')::numeric) = 200, 'Crédito disponible C$ 200');

select pg_temp.expect_denied($$select pg_temp.sale(30, jsonb_build_array(pg_temp.pay('cre', 300)))$$, 'exceder el límite sin autorización');
select pg_temp.login('c1000000-0000-0000-0000-000000000001');
select pg_temp.check(exists (select 1 from public.audit_logs where company_id = pg_temp.id('co') and action = 'limite_credito_excedido'), 'Intento de exceder límite queda en bitácora');
select pg_temp.login('c2000000-0000-0000-0000-000000000002');
select pg_temp.check(pg_temp.balance() = 300, 'El intento rechazado no cambió el saldo');
select pg_temp.expect_error($$select pg_temp.sale(10, jsonb_build_array(pg_temp.pay('cre', 150)))$$, 'crédito mayor que el total');

-- Venta mixta: C$ 100 en efectivo + C$ 200 a crédito (llega justo al límite).
select pg_temp.put('v2', (pg_temp.sale(30, jsonb_build_array(pg_temp.pay('efe', 100), pg_temp.pay('cre', 200)))->>'id')::uuid);
select pg_temp.check(pg_temp.balance() = 500, 'Venta mixta: saldo llega al límite (C$ 500)');
select pg_temp.check(pg_temp.expected() = 600, 'Efectivo esperado: fondo 500 + 100 de contado');

-- El superadministrador sí puede autorizar el exceso.
select pg_temp.login('c1000000-0000-0000-0000-000000000001');
select pg_temp.put('t2', (public.open_cash_session(pg_temp.id('c2'), 0)->>'id')::uuid);
select pg_temp.put('v3', (pg_temp.sale(10, jsonb_build_array(pg_temp.pay('cre', 100)))->>'id')::uuid);
select pg_temp.check(pg_temp.balance() = 600, 'Con autorización se excede el límite (saldo C$ 600)');

-- ---------------------------------------------------------------------
-- Abonos
-- ---------------------------------------------------------------------
select pg_temp.login('c3000000-0000-0000-0000-000000000003');  -- vendedor
select pg_temp.expect_denied($$select public.register_customer_payment(pg_temp.id('co'), jsonb_build_object('customer_id', pg_temp.id('juan'), 'method_id', pg_temp.id('efe'), 'amount', 10))$$, 'vendedor registra abono');
select pg_temp.check((select count(*) from public.accounts_receivable) = 0, 'Vendedor no ve cuentas por cobrar');

select pg_temp.login('c2000000-0000-0000-0000-000000000002');  -- cajero
select pg_temp.put('a1', (public.register_customer_payment(pg_temp.id('co'), jsonb_build_object('customer_id', pg_temp.id('juan'), 'method_id', pg_temp.id('efe'), 'amount', 150))->>'id')::uuid);
select pg_temp.check((select balance from public.accounts_receivable where sale_id = pg_temp.id('v1')) = 150, 'Abono se aplica a la cuenta más antigua');
select pg_temp.check(pg_temp.balance() = 450, 'Saldo del cliente C$ 450');
select pg_temp.check(pg_temp.expected() = 750, 'Abono en efectivo suma al efectivo esperado del turno');
select pg_temp.check((public.cash_session_summary(pg_temp.id('t1'))->>'abonos_cash')::numeric = 150, 'Corte muestra abonos en efectivo');
select pg_temp.check((select number from public.customer_payments where id = pg_temp.id('a1')) like 'R%', 'Abono con número de recibo');

select pg_temp.expect_error($$select public.register_customer_payment(pg_temp.id('co'), jsonb_build_object('customer_id', pg_temp.id('juan'), 'method_id', pg_temp.id('efe'), 'amount', 451))$$, 'abono mayor que el saldo');
select pg_temp.expect_error($$select public.register_customer_payment(pg_temp.id('co'), jsonb_build_object('customer_id', pg_temp.id('juan'), 'method_id', pg_temp.id('trf'), 'amount', 10))$$, 'transferencia sin referencia');
select pg_temp.expect_error($$select public.register_customer_payment(pg_temp.id('co'), jsonb_build_object('customer_id', pg_temp.id('juan'), 'method_id', pg_temp.id('cre'), 'amount', 10))$$, 'abono con forma de pago crédito');
select pg_temp.expect_error($$select public.register_customer_payment(pg_temp.id('co'), jsonb_build_object('customer_id', pg_temp.id('juan'), 'method_id', pg_temp.id('efe'), 'amount', 0))$$, 'abono de cero');

-- Abono dirigido a una cuenta específica (la de la venta 3), por transferencia.
select pg_temp.put('a2', (public.register_customer_payment(pg_temp.id('co'), jsonb_build_object('customer_id', pg_temp.id('juan'), 'method_id', pg_temp.id('trf'), 'amount', 100,
  'reference', 'BAC-123', 'allocations', jsonb_build_array(jsonb_build_object('receivable_id', (select id from public.accounts_receivable where sale_id = pg_temp.id('v3')), 'amount', 100))))->>'id')::uuid);
select pg_temp.check((select status from public.accounts_receivable where sale_id = pg_temp.id('v3')) = 'pagada', 'Cuenta liquidada queda pagada');
select pg_temp.check(pg_temp.expected() = 750, 'Abono por transferencia no cambia el efectivo');
select pg_temp.expect_error($$select public.register_customer_payment(pg_temp.id('co'), jsonb_build_object('customer_id', pg_temp.id('juan'), 'method_id', pg_temp.id('efe'), 'amount', 10,
  'allocations', jsonb_build_array(jsonb_build_object('receivable_id', (select id from public.accounts_receivable where sale_id = pg_temp.id('v3')), 'amount', 10))))$$, 'abonar a cuenta ya pagada');

-- Idempotencia: el mismo client_request_id no duplica el abono.
select public.register_customer_payment(pg_temp.id('co'), jsonb_build_object('customer_id', pg_temp.id('juan'), 'method_id', pg_temp.id('efe'), 'amount', 5, 'client_request_id', 'd0000000-0000-0000-0000-00000000000d'));
select pg_temp.check((public.register_customer_payment(pg_temp.id('co'), jsonb_build_object('customer_id', pg_temp.id('juan'), 'method_id', pg_temp.id('efe'), 'amount', 5, 'client_request_id', 'd0000000-0000-0000-0000-00000000000d'))->>'duplicate')::boolean, 'Abono repetido no se duplica');
select pg_temp.check(pg_temp.balance() = 345, 'Saldo C$ 345 tras abono de C$ 5');

-- Escrituras directas bloqueadas
select pg_temp.expect_error($$update public.accounts_receivable set balance = 0 where customer_id = pg_temp.id('juan')$$, 'modificar saldo directamente');
select pg_temp.expect_error($$delete from public.customer_payments where id = pg_temp.id('a1')$$, 'borrar un abono');
select pg_temp.expect_error($$insert into public.customer_payments(company_id, branch_id, customer_id, method_id, kind, number, amount, user_id) values (pg_temp.id('co'), pg_temp.id('br'), pg_temp.id('juan'), pg_temp.id('trf'), 'transferencia', 'X1', 10, auth.uid())$$, 'insertar abono sin RPC');
select pg_temp.expect_error($$truncate public.payment_allocations$$, 'vaciar aplicaciones de abonos');

-- ---------------------------------------------------------------------
-- Anulaciones y devoluciones
-- ---------------------------------------------------------------------
select pg_temp.login('c5000000-0000-0000-0000-000000000005');  -- supervisor
select pg_temp.expect_error($$select public.void_sale(pg_temp.id('v1'), 'Prueba de anulación')$$, 'anular venta a crédito con abonos');
select pg_temp.check((public.void_sale(pg_temp.id('v2'), 'Cliente desistió')->>'ok')::boolean, 'Anular venta a crédito sin abonos');
select pg_temp.check((select status from public.accounts_receivable where sale_id = pg_temp.id('v2')) = 'anulada', 'La cuenta por cobrar de la venta anulada queda anulada');
select pg_temp.check(pg_temp.balance() = 145, 'Saldo C$ 145 tras anular la venta 2');
select pg_temp.check(pg_temp.expected() = 655, 'La anulación quita los C$ 100 de contado del efectivo esperado');

select pg_temp.login('c2000000-0000-0000-0000-000000000002');  -- cajero
select pg_temp.expect_denied($$select public.void_customer_payment(pg_temp.id('a1'), 'Error de digitación')$$, 'cajero anula abono');
-- Devolución de 20 clavos (C$ 200) de la venta 1, que debe C$ 145: 145 reducen la deuda y 55 salen en efectivo
-- (la registra el dueño en su turno de la caja 2, con C$ 100 de entrada de efectivo).
select pg_temp.login('c1000000-0000-0000-0000-000000000001');
select public.add_cash_movement(pg_temp.id('t2'), 'entrada', 100, 'Fondo para devoluciones');
select pg_temp.check((public.create_sale_return(jsonb_build_object('sale_id', pg_temp.id('v1'), 'reason', 'Producto dañado',
  'lines', jsonb_build_array(jsonb_build_object('sale_item_id', (select id from public.sale_items where sale_id = pg_temp.id('v1')), 'quantity', 20))))->>'credit_applied')::numeric = 145,
  'Devolución de venta a crédito reduce primero la deuda');
select pg_temp.check((select status from public.accounts_receivable where sale_id = pg_temp.id('v1')) = 'pagada', 'Cuenta de la venta 1 queda pagada');
select pg_temp.check(pg_temp.expected('t2') = 45, 'Solo C$ 55 salen de caja por la devolución');

select pg_temp.login('c5000000-0000-0000-0000-000000000005');  -- supervisor
select pg_temp.expect_error($$select public.void_customer_payment(pg_temp.id('a1'), 'x')$$, 'anular abono sin motivo');
select pg_temp.check((public.void_customer_payment(pg_temp.id('a1'), 'Error de digitación')->>'ok')::boolean, 'Supervisor anula abono');
select pg_temp.check((select status from public.accounts_receivable where sale_id = pg_temp.id('v1')) = 'pendiente' and pg_temp.balance() = 150, 'Anular el abono restituye el saldo (C$ 150)');
select pg_temp.expect_error($$select public.void_customer_payment(pg_temp.id('a1'), 'Otra vez anulado')$$, 'anular dos veces el mismo abono');

-- Invariante: importe = saldo + abonos vigentes + devoluciones aplicadas al crédito
select pg_temp.check(not exists (
  select 1 from public.accounts_receivable ar
   where ar.status <> 'anulada' and ar.amount <> ar.balance
     + coalesce((select sum(pa.amount) from public.payment_allocations pa join public.customer_payments cp on cp.id = pa.payment_id and cp.status = 'aplicado' where pa.receivable_id = ar.id), 0)
     + coalesce((select sum(r.credit_applied) from public.sale_returns r where r.sale_id = ar.sale_id), 0)), 'Saldos cuadran con abonos y devoluciones');

select pg_temp.login('c1000000-0000-0000-0000-000000000001');
select pg_temp.check((select (x->>'balance')::numeric from jsonb_array_elements(public.receivables_overview(pg_temp.id('co'))) x where x->>'code' = 'JUAN') = 150, 'Cartera muestra el saldo del cliente');
select pg_temp.check(jsonb_array_length(public.receivables_overview(pg_temp.id('co'), true)) = 0, 'Sin morosos (nada vencido)');

-- Cierre del turno con abonos
select pg_temp.login('c2000000-0000-0000-0000-000000000002');
select pg_temp.check((public.close_cash_session(pg_temp.id('t1'), 505)->>'difference')::numeric = 0, 'Corte cuadra con abonos y devoluciones');
select pg_temp.login('c5000000-0000-0000-0000-000000000005');
select pg_temp.expect_error($$select public.void_customer_payment((select id from public.customer_payments where session_id = pg_temp.id('t1') and status = 'aplicado' limit 1), 'Turno ya cerrado')$$, 'anular abono de un turno cerrado');

-- ---------------------------------------------------------------------
-- Aislamiento entre empresas
-- ---------------------------------------------------------------------
select pg_temp.login('c4000000-0000-0000-0000-000000000004');
select public.create_company('Otra ferretería');
select pg_temp.check((select count(*) from public.accounts_receivable) = 0 and (select count(*) from public.customer_payments) = 0, 'Otra empresa no ve la cartera');
select pg_temp.expect_error($$select public.receivables_overview(pg_temp.id('co'))$$, 'otra empresa consulta la cartera');
select pg_temp.expect_error($$select public.customer_credit(pg_temp.id('juan'))$$, 'otra empresa consulta el crédito de un cliente');
select pg_temp.expect_denied($$select public.register_customer_payment(pg_temp.id('co'), jsonb_build_object('customer_id', pg_temp.id('juan'), 'method_id', pg_temp.id('efe'), 'amount', 10))$$, 'otra empresa registra abono');

reset role;
select 'TODAS LAS PRUEBAS DE CRÉDITO Y ABONOS PASARON';
