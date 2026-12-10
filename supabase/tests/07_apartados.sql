-- Pruebas de la Fase 4 (módulo 3): apartados.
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
create or replace function pg_temp.qty(p_prod text) returns numeric language sql as $$
  select coalesce((select quantity from public.inventory_stock where warehouse_id = pg_temp.id('wh') and product_id = pg_temp.id(p_prod)), 0) $$;
create or replace function pg_temp.cash(p numeric) returns jsonb language sql as $$
  select jsonb_build_array(jsonb_build_object('method_id', pg_temp.id('efe'), 'amount', p)) $$;
create or replace function pg_temp.expected() returns numeric language sql as $$
  select (public.cash_session_summary(pg_temp.id('t1'))->>'expected_cash')::numeric $$;
grant all on k to authenticated;
grant execute on all functions in schema pg_temp to authenticated;

insert into auth.users(id, email, raw_user_meta_data) values
 ('71000000-0000-0000-0000-000000000001','dueno.ap@test.local','{"full_name":"Dueño"}'),
 ('72000000-0000-0000-0000-000000000002','cajero.ap@test.local','{"full_name":"Cajero"}'),
 ('73000000-0000-0000-0000-000000000003','vendedor.ap@test.local','{"full_name":"Vendedor"}'),
 ('74000000-0000-0000-0000-000000000004','otra.ap@test.local','{"full_name":"Otra"}');
set role authenticated;

select pg_temp.login('71000000-0000-0000-0000-000000000001');
select pg_temp.put('co', public.create_company('Apartados Pruebas'));
select pg_temp.put('wh', (select id from public.warehouses where company_id = pg_temp.id('co') and is_default));
select pg_temp.put('efe', (select id from public.payment_methods where company_id = pg_temp.id('co') and code = 'EFE'));
select pg_temp.put('ant', (select id from public.payment_methods where company_id = pg_temp.id('co') and code = 'ANT'));
select pg_temp.put('c1', (select id from public.registers where company_id = pg_temp.id('co') and code = 'CAJA1'));
insert into public.registers(company_id, branch_id, code, name) select pg_temp.id('co'), branch_id, 'CAJA2', 'Caja 2' from public.registers where id = pg_temp.id('c1');
select pg_temp.put('c2', (select id from public.registers where company_id = pg_temp.id('co') and code = 'CAJA2'));
select pg_temp.check(pg_temp.id('ant') is not null, 'Forma de pago interna Anticipo sembrada');
select pg_temp.expect_error($$insert into public.payment_methods(company_id, code, name, kind) values (pg_temp.id('co'), 'ANT2', 'Anticipo falso', 'anticipo')$$, 'crear forma de pago anticipo a mano');
select public.add_member(pg_temp.id('co'), '72000000-0000-0000-0000-000000000002', (select id from public.roles where company_id = pg_temp.id('co') and code = 'cajero'), true, null);
select public.add_member(pg_temp.id('co'), '73000000-0000-0000-0000-000000000003', (select id from public.roles where company_id = pg_temp.id('co') and code = 'vendedor'), true, null);
select pg_temp.put('bici', (public.save_product(pg_temp.id('co'), jsonb_build_object('code', 'BICI', 'name', 'Bicicleta',
  'unit_id', (select id from public.product_units where company_id = pg_temp.id('co') and code = 'UND'),
  'prices', jsonb_build_array(jsonb_build_object('price_list_id', (select id from public.price_lists where company_id = pg_temp.id('co') and position = 1), 'price', 1000))))->>'id')::uuid);
select public.post_inventory_document(pg_temp.id('co'), jsonb_build_object('doc_type', 'entrada', 'warehouse_id', pg_temp.id('wh'), 'reason', 'inventario_inicial',
  'lines', jsonb_build_array(jsonb_build_object('product_id', pg_temp.id('bici'), 'quantity', 3, 'unit_cost', 600))));
insert into public.customers(company_id, code, name) values (pg_temp.id('co'), 'ANA', 'Ana López');
select pg_temp.put('ana', (select id from public.customers where company_id = pg_temp.id('co') and code = 'ANA'));
select pg_temp.put('pub', (select id from public.customers where company_id = pg_temp.id('co') and is_default));

select pg_temp.login('73000000-0000-0000-0000-000000000003');  -- vendedor
select pg_temp.expect_denied($$select public.create_layaway(pg_temp.id('co'), jsonb_build_object('customer_id', pg_temp.id('ana'), 'lines', jsonb_build_array(jsonb_build_object('product_id', pg_temp.id('bici'), 'quantity', 1)), 'payments', pg_temp.cash(100)))$$, 'vendedor crea apartado');

select pg_temp.login('72000000-0000-0000-0000-000000000002');  -- cajero
select pg_temp.expect_error($$select public.create_layaway(pg_temp.id('co'), jsonb_build_object('customer_id', pg_temp.id('ana'), 'lines', jsonb_build_array(jsonb_build_object('product_id', pg_temp.id('bici'), 'quantity', 1)), 'payments', pg_temp.cash(100)))$$, 'apartado sin turno abierto');
select pg_temp.put('t1', (public.open_cash_session(pg_temp.id('c1'), 0)->>'id')::uuid);
select pg_temp.expect_error($$select public.create_layaway(pg_temp.id('co'), jsonb_build_object('customer_id', pg_temp.id('pub'), 'lines', jsonb_build_array(jsonb_build_object('product_id', pg_temp.id('bici'), 'quantity', 1)), 'payments', pg_temp.cash(100)))$$, 'apartado a Público en general');
select pg_temp.expect_error($$select public.create_layaway(pg_temp.id('co'), jsonb_build_object('customer_id', pg_temp.id('ana'), 'lines', jsonb_build_array(jsonb_build_object('product_id', pg_temp.id('bici'), 'quantity', 1)), 'payments', '[]'::jsonb))$$, 'apartado sin anticipo');
select pg_temp.expect_error($$select public.create_layaway(pg_temp.id('co'), jsonb_build_object('customer_id', pg_temp.id('ana'), 'lines', jsonb_build_array(jsonb_build_object('product_id', pg_temp.id('bici'), 'quantity', 1)), 'payments', pg_temp.cash(1001)))$$, 'anticipo mayor que el total');
select pg_temp.expect_error($$select pg_temp.id('co') from (select public.create_sale(pg_temp.id('co'), jsonb_build_object('lines', jsonb_build_array(jsonb_build_object('product_id', pg_temp.id('bici'), 'quantity', 1)), 'payments', jsonb_build_array(jsonb_build_object('method_id', pg_temp.id('ant'), 'amount', 1000))))) x$$, 'vender con la forma de pago Anticipo');

select pg_temp.put('ap1', (public.create_layaway(pg_temp.id('co'), jsonb_build_object('customer_id', pg_temp.id('ana'),
  'lines', jsonb_build_array(jsonb_build_object('product_id', pg_temp.id('bici'), 'quantity', 1)), 'payments', pg_temp.cash(200)))->>'id')::uuid);
select pg_temp.check(pg_temp.qty('bici') = 2, 'El apartado reserva la mercancía');
select pg_temp.check(pg_temp.expected() = 200, 'El anticipo entra al efectivo del turno');
select pg_temp.check((select number from public.layaways where id = pg_temp.id('ap1')) like 'AP%', 'Apartado numerado');
select pg_temp.check((select due_date from public.layaways where id = pg_temp.id('ap1')) = app.company_today(pg_temp.id('co')) + 30, 'Fecha límite a 30 días');

select pg_temp.expect_error($$select public.pay_layaway(pg_temp.id('ap1'), jsonb_build_object('payments', pg_temp.cash(801)))$$, 'abono mayor que el saldo');
select pg_temp.check((public.pay_layaway(pg_temp.id('ap1'), jsonb_build_object('payments', pg_temp.cash(300)))->>'balance')::numeric = 500, 'Abono al apartado (saldo C$ 500)');
select pg_temp.put('v1', (public.pay_layaway(pg_temp.id('ap1'), jsonb_build_object('payments', pg_temp.cash(500)))->>'sale_id')::uuid);
select pg_temp.check(pg_temp.id('v1') is not null and (select status from public.layaways where id = pg_temp.id('ap1')) = 'liquidado', 'Pago completo liquida el apartado y crea la venta');
select pg_temp.check((select total from public.sales where id = pg_temp.id('v1')) = 1000 and (select kind from public.sale_payments where sale_id = pg_temp.id('v1')) = 'anticipo', 'Venta pagada con anticipos');
select pg_temp.check(pg_temp.qty('bici') = 2, 'Liquidar no vuelve a descontar existencia');
reset role;
select pg_temp.check((select count(*) from public.inventory_movements m join public.sale_items i on i.id = m.ref_id where i.sale_id = pg_temp.id('v1') and m.movement_type = 'venta') = 1, 'Kárdex: la mercancía pasa de apartado a venta');
set role authenticated;
select pg_temp.check(pg_temp.expected() = 1000, 'El turno cuenta solo los C$ 1,000 de anticipos (no dos veces)');
select pg_temp.expect_error($$select public.pay_layaway(pg_temp.id('ap1'), jsonb_build_object('payments', pg_temp.cash(1)))$$, 'abonar a un apartado liquidado');

-- Cancelación con reembolso parcial
select pg_temp.put('ap2', (public.create_layaway(pg_temp.id('co'), jsonb_build_object('customer_id', pg_temp.id('ana'),
  'lines', jsonb_build_array(jsonb_build_object('product_id', pg_temp.id('bici'), 'quantity', 2)), 'payments', pg_temp.cash(400)))->>'id')::uuid);
select pg_temp.check(pg_temp.qty('bici') = 0, 'Segundo apartado reserva 2 bicicletas');
select pg_temp.expect_error($$select pg_temp.id('co') from (select public.create_sale(pg_temp.id('co'), jsonb_build_object('lines', jsonb_build_array(jsonb_build_object('product_id', pg_temp.id('bici'), 'quantity', 1)), 'payments', pg_temp.cash(1000)))) x$$, 'vender mercancía apartada');
select pg_temp.expect_denied($$select public.cancel_layaway(pg_temp.id('ap2'), 'Cliente desistió', 400)$$, 'cajero cancela apartado');

select pg_temp.login('71000000-0000-0000-0000-000000000001');
select pg_temp.expect_error($$select public.cancel_layaway(pg_temp.id('ap2'), 'Cliente desistió', 500)$$, 'reembolso mayor que lo pagado');
select pg_temp.put('t2', (public.open_cash_session(pg_temp.id('c2'), 0)->>'id')::uuid);
select pg_temp.expect_error($$select public.cancel_layaway(pg_temp.id('ap2'), 'Cliente desistió', 100)$$, 'reembolso sin efectivo suficiente en el turno');
select public.add_cash_movement(pg_temp.id('t2'), 'entrada', 300, 'Fondo para reembolso');
select pg_temp.check((public.cancel_layaway(pg_temp.id('ap2'), 'Cliente desistió', 250)->>'retained')::numeric = 150, 'Cancelación con reembolso parcial');
select pg_temp.check(pg_temp.qty('bici') = 2, 'La cancelación devuelve la mercancía');
select pg_temp.check((public.cash_session_summary(pg_temp.id('t2'))->>'expected_cash')::numeric = 50, 'El reembolso sale del turno de quien cancela');
select pg_temp.check((select refund_amount from public.layaways where id = pg_temp.id('ap2')) = 250, 'Reembolso registrado');
select pg_temp.expect_error($$select public.cancel_layaway(pg_temp.id('ap2'), 'Otra vez', 0)$$, 'cancelar dos veces');
select pg_temp.expect_error($$select public.void_sale(pg_temp.id('v1'), 'Prueba de anulación')$$, 'anular la venta que liquidó un apartado');

-- Apartado pagado completo de una vez y artículos genéricos
select pg_temp.check((public.create_layaway(pg_temp.id('co'), jsonb_build_object('customer_id', pg_temp.id('ana'),
  'lines', jsonb_build_array(jsonb_build_object('product_id', pg_temp.id('bici'), 'quantity', 1)), 'payments', pg_temp.cash(1000)))->>'sale_id') is not null, 'Anticipo total liquida de inmediato');
select pg_temp.expect_error($$select public.create_layaway(pg_temp.id('co'), jsonb_build_object('customer_id', pg_temp.id('ana'), 'lines', jsonb_build_array(jsonb_build_object('generic', true, 'description', 'X', 'quantity', 1, 'unit_price', 10)), 'payments', pg_temp.cash(5)))$$, 'apartar artículo genérico');

-- Inmutabilidad y RLS
select pg_temp.expect_error($$update public.layaways set total = 1 where id = pg_temp.id('ap1')$$, 'modificar apartado directo');
select pg_temp.expect_error($$delete from public.layaway_payments where layaway_id = pg_temp.id('ap1')$$, 'borrar pagos de apartado');
reset role;
select pg_temp.expect_error($$update public.layaways set total = 1 where id = pg_temp.id('ap1')$$, 'modificar total como propietario');
select pg_temp.expect_error($$delete from public.layaways where id = pg_temp.id('ap1')$$, 'borrar apartado como propietario');
set role authenticated;

select pg_temp.login('73000000-0000-0000-0000-000000000003');
select pg_temp.check((select count(*) from public.layaways) = 0, 'Vendedor sin permiso no ve apartados');

-- Aislamiento entre empresas
select pg_temp.login('74000000-0000-0000-0000-000000000004');
select pg_temp.put('co2', public.create_company('Otra Empresa Ap'));
select pg_temp.check((select count(*) from public.layaways) = 0, 'Otra empresa no ve apartados');
select pg_temp.expect_denied($$select public.pay_layaway(pg_temp.id('ap2'), jsonb_build_object('payments', pg_temp.cash(1)))$$, 'otra empresa abona a apartado ajeno');
select pg_temp.expect_denied($$select public.cancel_layaway(pg_temp.id('ap2'), 'Ajeno total', 0)$$, 'otra empresa cancela apartado ajeno');
reset role;
select pg_temp.check((select count(*) from public.audit_logs where company_id = pg_temp.id('co') and module = 'pos' and action = 'permiso_denegado') >= 2, 'Intentos denegados en bitácora');

\echo 'TODAS LAS PRUEBAS DE APARTADOS PASARON'
