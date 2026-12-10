-- Pruebas de la Fase 4 (módulo 2): órdenes de compra, compras, cuentas por pagar y pagos a proveedores.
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
create or replace function pg_temp.ap_balance() returns numeric language sql as $$
  select coalesce(sum(balance), 0) from public.accounts_payable where supplier_id = pg_temp.id('sup') and status = 'pendiente' $$;
grant all on k to authenticated;
grant execute on all functions in schema pg_temp to authenticated;

insert into auth.users(id, email, raw_user_meta_data) values
 ('e1000000-0000-0000-0000-000000000001','dueno.cp@test.local','{"full_name":"Dueño"}'),
 ('e2000000-0000-0000-0000-000000000002','compras.cp@test.local','{"full_name":"Compras"}'),
 ('e3000000-0000-0000-0000-000000000003','cajero.cp@test.local','{"full_name":"Cajero"}'),
 ('e4000000-0000-0000-0000-000000000004','otra.cp@test.local','{"full_name":"Otra"}');
set role authenticated;

select pg_temp.login('e1000000-0000-0000-0000-000000000001');
select pg_temp.put('co', public.create_company('Compras Pruebas'));
select pg_temp.put('br', (select id from public.branches where company_id = pg_temp.id('co')));
select pg_temp.put('wh', (select id from public.warehouses where company_id = pg_temp.id('co') and is_default));
select pg_temp.put('efe', (select id from public.payment_methods where company_id = pg_temp.id('co') and code = 'EFE'));
select pg_temp.put('trf', (select id from public.payment_methods where company_id = pg_temp.id('co') and code = 'TRF'));
select pg_temp.put('c1', (select id from public.registers where company_id = pg_temp.id('co') and code = 'CAJA1'));
select public.add_member(pg_temp.id('co'), 'e2000000-0000-0000-0000-000000000002', (select id from public.roles where company_id = pg_temp.id('co') and code = 'compras'), true, null);
select public.add_member(pg_temp.id('co'), 'e3000000-0000-0000-0000-000000000003', (select id from public.roles where company_id = pg_temp.id('co') and code = 'cajero'), true, null);
select pg_temp.check((select count(*) from public.document_sequences where branch_id = pg_temp.id('br') and doc_type in ('pago_proveedor','gasto','ingreso','apartado')) = 4, 'Numeración nueva para la sucursal');

insert into public.suppliers(company_id, code, trade_name, payment_terms_days) values (pg_temp.id('co'), 'FERRE', 'Distribuidora Ferre', 30);
select pg_temp.put('sup', (select id from public.suppliers where company_id = pg_temp.id('co') and code = 'FERRE'));
select pg_temp.put('cem', (public.save_product(pg_temp.id('co'), jsonb_build_object('code', 'CEM', 'name', 'Cemento',
  'unit_id', (select id from public.product_units where company_id = pg_temp.id('co') and code = 'UND')))->>'id')::uuid);
select pg_temp.put('pint', (public.save_product(pg_temp.id('co'), jsonb_build_object('code', 'PINT', 'name', 'Pintura', 'tracks_lots', true,
  'unit_id', (select id from public.product_units where company_id = pg_temp.id('co') and code = 'UND')))->>'id')::uuid);
select pg_temp.put('serv', (public.save_product(pg_temp.id('co'), jsonb_build_object('code', 'SERV', 'name', 'Flete', 'is_service', true,
  'unit_id', (select id from public.product_units where company_id = pg_temp.id('co') and code = 'UND')))->>'id')::uuid);

-- ---------------------------------------------------------------------
-- Orden de compra
-- ---------------------------------------------------------------------
select pg_temp.login('e3000000-0000-0000-0000-000000000003');  -- cajero
select pg_temp.expect_denied($$select public.save_purchase_order(pg_temp.id('co'), jsonb_build_object('warehouse_id', pg_temp.id('wh'), 'supplier_id', pg_temp.id('sup'),
  'lines', jsonb_build_array(jsonb_build_object('product_id', pg_temp.id('cem'), 'quantity', 10, 'unit_cost', 300))))$$, 'cajero crea orden de compra');
select pg_temp.check((select count(*) from public.purchases) = 0 and (select count(*) from public.accounts_payable) = 0, 'Cajero no ve compras ni cuentas por pagar');

select pg_temp.login('e2000000-0000-0000-0000-000000000002');  -- encargado de compras
select pg_temp.put('oc', (public.save_purchase_order(pg_temp.id('co'), jsonb_build_object('warehouse_id', pg_temp.id('wh'), 'supplier_id', pg_temp.id('sup'),
  'lines', jsonb_build_array(jsonb_build_object('product_id', pg_temp.id('cem'), 'quantity', 100, 'unit_cost', 300),
                             jsonb_build_object('product_id', pg_temp.id('pint'), 'quantity', 10, 'unit_cost', 500))))->>'id')::uuid);
select pg_temp.check((select total from public.purchase_orders where id = pg_temp.id('oc')) = 35000, 'Orden de compra por C$ 35,000');
select pg_temp.check(pg_temp.qty('cem') = 0, 'La orden no mueve inventario');
select pg_temp.expect_error($$select public.save_purchase_order(pg_temp.id('co'), jsonb_build_object('warehouse_id', pg_temp.id('wh'), 'supplier_id', pg_temp.id('sup'),
  'lines', jsonb_build_array(jsonb_build_object('product_id', pg_temp.id('serv'), 'quantity', 1, 'unit_cost', 10))))$$, 'orden con un servicio');

-- ---------------------------------------------------------------------
-- Compra a crédito recibiendo parcialmente la OC
-- ---------------------------------------------------------------------
select pg_temp.expect_error($$select public.create_purchase(pg_temp.id('co'), jsonb_build_object('warehouse_id', pg_temp.id('wh'), 'supplier_id', pg_temp.id('sup'),
  'payment_type', 'credito', 'lines', jsonb_build_array(jsonb_build_object('product_id', pg_temp.id('pint'), 'quantity', 5, 'unit_cost', 500))))$$, 'producto con lote sin número de lote');
select pg_temp.put('cp1', (public.create_purchase(pg_temp.id('co'), jsonb_build_object('warehouse_id', pg_temp.id('wh'), 'supplier_id', pg_temp.id('sup'),
  'order_id', pg_temp.id('oc'), 'supplier_invoice', 'FAC-100', 'payment_type', 'credito', 'tax_total', 2250,
  'lines', jsonb_build_array(jsonb_build_object('product_id', pg_temp.id('cem'), 'quantity', 50, 'unit_cost', 300),
                             jsonb_build_object('product_id', pg_temp.id('pint'), 'quantity', 10, 'unit_cost', 500, 'lot_number', 'p-01', 'exp_date', '2028-01-01'))))->>'id')::uuid);
select pg_temp.check(pg_temp.qty('cem') = 50 and pg_temp.qty('pint') = 10, 'La compra sube existencias');
select pg_temp.check((select qty_available from public.product_lots where product_id = pg_temp.id('pint') and lot_number = 'P-01') = 10, 'La compra crea el lote');
select pg_temp.check((select count(*) from public.inventory_movements where ref_type = 'purchase_item' and movement_type = 'compra') = 2, 'Kárdex con movimientos de compra');
select pg_temp.check((select status from public.purchase_orders where id = pg_temp.id('oc')) = 'parcial', 'Orden queda parcialmente recibida');
select pg_temp.check((select total from public.purchases where id = pg_temp.id('cp1')) = 22250, 'Total = 20,000 + IVA 2,250');
select pg_temp.check(pg_temp.ap_balance() = 22250, 'Cuenta por pagar por C$ 22,250');
select pg_temp.check((select due_date from public.accounts_payable where purchase_id = pg_temp.id('cp1')) = app.company_today(pg_temp.id('co')) + 30, 'Vence según plazo del proveedor');
select pg_temp.expect_error($$select public.create_purchase(pg_temp.id('co'), jsonb_build_object('warehouse_id', pg_temp.id('wh'), 'supplier_id', pg_temp.id('sup'),
  'supplier_invoice', 'fac-100', 'payment_type', 'credito', 'lines', jsonb_build_array(jsonb_build_object('product_id', pg_temp.id('cem'), 'quantity', 1, 'unit_cost', 300))))$$, 'factura del proveedor duplicada');

select pg_temp.login('e1000000-0000-0000-0000-000000000001');
select pg_temp.check((select avg_cost from public.product_costs where product_id = pg_temp.id('cem')) = 300, 'Costo promedio actualizado');

-- Segunda recepción completa la OC (cemento a otro costo)
select pg_temp.login('e2000000-0000-0000-0000-000000000002');
select pg_temp.put('cp2', (public.create_purchase(pg_temp.id('co'), jsonb_build_object('warehouse_id', pg_temp.id('wh'), 'supplier_id', pg_temp.id('sup'),
  'order_id', pg_temp.id('oc'), 'supplier_invoice', 'FAC-101', 'payment_type', 'credito',
  'lines', jsonb_build_array(jsonb_build_object('product_id', pg_temp.id('cem'), 'quantity', 50, 'unit_cost', 320))))->>'id')::uuid);
select pg_temp.check((select status from public.purchase_orders where id = pg_temp.id('oc')) = 'recibida', 'Orden completamente recibida');
select pg_temp.login('e1000000-0000-0000-0000-000000000001');
select pg_temp.check((select avg_cost from public.product_costs where product_id = pg_temp.id('cem')) = 310, 'Costo promedio ponderado (300 y 320 → 310)');
select pg_temp.check(pg_temp.ap_balance() = 38250, 'Saldo con el proveedor C$ 38,250');

-- ---------------------------------------------------------------------
-- Pagos a proveedores
-- ---------------------------------------------------------------------
select pg_temp.login('e2000000-0000-0000-0000-000000000002');  -- compras no tiene cxp.abonar
select pg_temp.expect_denied($$select public.register_supplier_payment(pg_temp.id('co'), jsonb_build_object('supplier_id', pg_temp.id('sup'), 'branch_id', pg_temp.id('br'), 'method_id', pg_temp.id('trf'), 'amount', 100, 'reference', 'X'))$$, 'encargado de compras paga al proveedor');

select pg_temp.login('e1000000-0000-0000-0000-000000000001');
select pg_temp.put('pp1', (public.register_supplier_payment(pg_temp.id('co'), jsonb_build_object('supplier_id', pg_temp.id('sup'), 'branch_id', pg_temp.id('br'),
  'method_id', pg_temp.id('trf'), 'amount', 22250, 'reference', 'BAC-77'))->>'id')::uuid);
select pg_temp.check((select status from public.accounts_payable where purchase_id = pg_temp.id('cp1')) = 'pagada', 'Pago liquida la factura más antigua');
select pg_temp.check(pg_temp.ap_balance() = 16000, 'Saldo C$ 16,000');
select pg_temp.expect_error($$select public.register_supplier_payment(pg_temp.id('co'), jsonb_build_object('supplier_id', pg_temp.id('sup'), 'branch_id', pg_temp.id('br'), 'method_id', pg_temp.id('trf'), 'amount', 16001, 'reference', 'X'))$$, 'pago mayor que el saldo');
select pg_temp.expect_error($$select public.register_supplier_payment(pg_temp.id('co'), jsonb_build_object('supplier_id', pg_temp.id('sup'), 'branch_id', pg_temp.id('br'), 'method_id', pg_temp.id('trf'), 'amount', 100, 'from_register', true, 'reference', 'X'))$$, 'transferencia «de la caja»');
select pg_temp.expect_error($$select public.register_supplier_payment(pg_temp.id('co'), jsonb_build_object('supplier_id', pg_temp.id('sup'), 'branch_id', pg_temp.id('br'), 'method_id', pg_temp.id('efe'), 'amount', 100, 'from_register', true))$$, 'pago de caja sin turno abierto');

-- Pago en efectivo desde la caja: sale del turno
select pg_temp.put('t1', (public.open_cash_session(pg_temp.id('c1'), 1000)->>'id')::uuid);
select pg_temp.expect_error($$select public.register_supplier_payment(pg_temp.id('co'), jsonb_build_object('supplier_id', pg_temp.id('sup'), 'branch_id', pg_temp.id('br'), 'method_id', pg_temp.id('efe'), 'amount', 1500, 'from_register', true))$$, 'pago de caja sin efectivo suficiente');
select pg_temp.put('pp2', (public.register_supplier_payment(pg_temp.id('co'), jsonb_build_object('supplier_id', pg_temp.id('sup'), 'branch_id', pg_temp.id('br'),
  'method_id', pg_temp.id('efe'), 'amount', 250, 'from_register', true))->>'id')::uuid);
select pg_temp.check((public.cash_session_summary(pg_temp.id('t1'))->>'expected_cash')::numeric = 750, 'Pago al proveedor sale del efectivo de la caja');
select pg_temp.check((public.cash_session_summary(pg_temp.id('t1'))->>'pagos_proveedores')::numeric = 250, 'Corte muestra pagos a proveedores');

-- Anular pago
select pg_temp.expect_error($$select public.void_supplier_payment(pg_temp.id('pp2'), 'x')$$, 'anular pago sin motivo');
select pg_temp.check((public.void_supplier_payment(pg_temp.id('pp2'), 'Pago duplicado')->>'ok')::boolean, 'Anular pago de proveedor');
select pg_temp.check(pg_temp.ap_balance() = 16000 and (public.cash_session_summary(pg_temp.id('t1'))->>'expected_cash')::numeric = 1000, 'Anulación restituye saldo y efectivo');

-- ---------------------------------------------------------------------
-- Compra de contado y anulaciones
-- ---------------------------------------------------------------------
select pg_temp.put('cp3', (public.create_purchase(pg_temp.id('co'), jsonb_build_object('warehouse_id', pg_temp.id('wh'), 'supplier_id', pg_temp.id('sup'),
  'payment_type', 'contado', 'payment', jsonb_build_object('method_id', pg_temp.id('efe'), 'from_register', true),
  'lines', jsonb_build_array(jsonb_build_object('product_id', pg_temp.id('cem'), 'quantity', 2, 'unit_cost', 310))))->>'id')::uuid);
select pg_temp.check((select status from public.accounts_payable where purchase_id = pg_temp.id('cp3')) = 'pagada', 'Compra de contado queda pagada');
select pg_temp.check((public.cash_session_summary(pg_temp.id('t1'))->>'expected_cash')::numeric = 380, 'Compra de contado pagada con efectivo de la caja');
select pg_temp.check(pg_temp.ap_balance() = 16000, 'Contado no cambia el saldo pendiente');

select pg_temp.check((public.void_purchase(pg_temp.id('cp3'), 'Mercancía devuelta')->>'ok')::boolean, 'Anular compra de contado (turno abierto)');
select pg_temp.check((public.cash_session_summary(pg_temp.id('t1'))->>'expected_cash')::numeric = 1000, 'Al anular la compra de contado vuelve el efectivo');
select pg_temp.check(pg_temp.qty('cem') = 100, 'Anulación retira la mercancía');

select pg_temp.expect_error($$select public.void_purchase(pg_temp.id('cp1'), 'Error de captura')$$, 'anular compra con pagos');
select pg_temp.check((public.void_purchase(pg_temp.id('cp2'), 'Factura equivocada')->>'ok')::boolean, 'Anular compra a crédito sin pagos');
select pg_temp.check(pg_temp.qty('cem') = 50 and (select status from public.purchase_orders where id = pg_temp.id('oc')) = 'parcial', 'Anulación revierte existencia y la OC vuelve a parcial');
select pg_temp.check(pg_temp.ap_balance() = 0 and (select status from public.accounts_payable where purchase_id = pg_temp.id('cp2')) = 'anulada', 'Cuenta por pagar anulada');

-- Venta de cemento y luego intento de anular la compra 1 sin existencia
select pg_temp.expect_error($$select public.void_purchase(pg_temp.id('cp2'), 'Otra vez')$$, 'anular dos veces');

-- Escrituras directas
select pg_temp.expect_error($$update public.accounts_payable set balance = 0$$, 'modificar saldo por pagar');
select pg_temp.expect_error($$delete from public.purchases where id = pg_temp.id('cp1')$$, 'borrar compra');
select pg_temp.expect_error($$insert into public.supplier_payments(company_id, branch_id, supplier_id, method_id, kind, number, amount, user_id) values (pg_temp.id('co'), pg_temp.id('br'), pg_temp.id('sup'), pg_temp.id('trf'), 'transferencia', 'X', 1, auth.uid())$$, 'insertar pago sin RPC');

-- Invariante: importe = saldo + pagos vigentes (cuentas no anuladas)
select pg_temp.check(not exists (
  select 1 from public.accounts_payable ap where ap.status <> 'anulada' and ap.amount <> ap.balance
    + coalesce((select sum(a.amount) from public.supplier_payment_allocations a join public.supplier_payments p on p.id = a.payment_id and p.status = 'aplicado' where a.payable_id = ap.id), 0)),
  'Saldos por pagar cuadran con los pagos');
select pg_temp.check(jsonb_array_length(public.payables_overview(pg_temp.id('co'))) = 0, 'Sin saldo pendiente con proveedores');

-- Aislamiento
select pg_temp.login('e4000000-0000-0000-0000-000000000004');
select public.create_company('Otra');
select pg_temp.check((select count(*) from public.purchases) = 0 and (select count(*) from public.supplier_payments) = 0, 'Otra empresa no ve compras ni pagos');
select pg_temp.expect_error($$select public.payables_overview(pg_temp.id('co'))$$, 'otra empresa consulta cuentas por pagar');
select pg_temp.expect_denied($$select public.void_purchase(pg_temp.id('cp1'), 'Intento externo')$$, 'otra empresa anula compra');

reset role;
select 'TODAS LAS PRUEBAS DE COMPRAS PASARON';
