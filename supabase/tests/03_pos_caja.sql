-- Pruebas de la Fase 3: punto de venta, caja, ventas, devoluciones, cotizaciones e imágenes.
\set ON_ERROR_STOP 1

create or replace function pg_temp.login(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', coalesce(p_user::text, ''), false);
end $$;

create or replace function pg_temp.check(p_ok boolean, p_label text) returns void language plpgsql as $$
begin
  if not coalesce(p_ok, false) then raise exception 'FALLO: %', p_label; end if;
  raise notice 'OK: %', p_label;
end $$;

create or replace function pg_temp.expect_error(p_sql text, p_label text) returns void language plpgsql as $$
begin
  begin
    execute p_sql;
  exception when others then
    raise notice 'OK (bloqueado): % -> %', p_label, sqlerrm;
    return;
  end;
  raise exception 'FALLO: se permitió %', p_label;
end $$;

create or replace function pg_temp.expect_denied(p_sql text, p_label text) returns void language plpgsql as $$
declare r jsonb;
begin
  begin
    execute p_sql into r;
  exception when others then
    raise notice 'OK (bloqueado): % -> %', p_label, sqlerrm;
    return;
  end;
  if coalesce((r->>'ok')::boolean, true) then raise exception 'FALLO: se permitió %', p_label; end if;
  raise notice 'OK (denegado y registrado): % -> %', p_label, r->>'message';
end $$;

create temp table k (name text primary key, id uuid);
create or replace function pg_temp.id(p text) returns uuid language sql as $$ select id from k where name = p $$;
create or replace function pg_temp.put(p text, v uuid) returns void language sql as $$
  insert into k values (p, v) on conflict (name) do update set id = excluded.id $$;
create or replace function pg_temp.qty(p_prod text) returns numeric language sql as $$
  select coalesce((select quantity from public.inventory_stock where warehouse_id = pg_temp.id('wh') and product_id = pg_temp.id(p_prod)), 0) $$;
create or replace function pg_temp.ln(p_prod text, p_qty numeric, p_extra jsonb default '{}'::jsonb) returns jsonb language sql as $$
  select jsonb_build_object('product_id', pg_temp.id(p_prod), 'quantity', p_qty) || p_extra $$;
create or replace function pg_temp.cash(p_amount numeric) returns jsonb language sql as $$
  select jsonb_build_array(jsonb_build_object('method_id', pg_temp.id('efe'), 'amount', p_amount)) $$;
create or replace function pg_temp.sale(p_lines jsonb, p_payments jsonb, p_extra jsonb default '{}'::jsonb) returns jsonb language sql as $$
  select public.create_sale(pg_temp.id('co'), jsonb_build_object('lines', p_lines, 'payments', p_payments) || p_extra) $$;
create or replace function pg_temp.summary() returns jsonb language sql as $$
  select public.cash_session_summary(pg_temp.id('t1')) $$;

grant all on k to authenticated;
grant execute on all functions in schema pg_temp to authenticated;

insert into auth.users(id, email, raw_user_meta_data) values
 ('a1000000-0000-0000-0000-000000000001','dueno.pos@test.local','{"full_name":"Dueño POS"}'),
 ('a2000000-0000-0000-0000-000000000002','cajero.pos@test.local','{"full_name":"Cajero"}'),
 ('a3000000-0000-0000-0000-000000000003','vendedor.pos@test.local','{"full_name":"Vendedor"}'),
 ('a4000000-0000-0000-0000-000000000004','otra.pos@test.local','{"full_name":"Otra empresa"}'),
 ('a5000000-0000-0000-0000-000000000005','super.pos@test.local','{"full_name":"Supervisor"}');

set role authenticated;

-- ---------------------------------------------------------------------
-- Preparación
-- ---------------------------------------------------------------------
select pg_temp.login('a1000000-0000-0000-0000-000000000001');
select pg_temp.put('co', public.create_company('MonteMart POS'));
select pg_temp.put('br', (select id from public.branches where company_id = pg_temp.id('co')));
select pg_temp.put('wh', (select id from public.warehouses where company_id = pg_temp.id('co') and is_default));
select pg_temp.put('und', (select id from public.product_units where company_id = pg_temp.id('co') and code = 'UND'));
select pg_temp.put('iva', (select id from public.tax_rates where company_id = pg_temp.id('co') and is_default));
select pg_temp.put('pl1', (select id from public.price_lists where company_id = pg_temp.id('co') and position = 1));
select pg_temp.put('pl2', (select id from public.price_lists where company_id = pg_temp.id('co') and position = 2));
select pg_temp.put('efe', (select id from public.payment_methods where company_id = pg_temp.id('co') and code = 'EFE'));
select pg_temp.put('tc', (select id from public.payment_methods where company_id = pg_temp.id('co') and code = 'TC'));
select pg_temp.check((select count(*) from public.payment_methods where company_id = pg_temp.id('co')) = 8, 'Formas de pago iniciales (incluye Crédito, Anticipo y Efectivo dólares)');
select pg_temp.check((select count(*) from public.customers where company_id = pg_temp.id('co') and is_default and name = 'PÚBLICO EN GENERAL') = 1, 'Cliente PÚBLICO EN GENERAL');
select pg_temp.put('pub', (select id from public.customers where company_id = pg_temp.id('co') and is_default));

insert into public.registers(company_id, branch_id, code, name) values (pg_temp.id('co'), pg_temp.id('br'), 'CAJA2', 'Caja 2');
select pg_temp.put('c1', (select id from public.registers where company_id = pg_temp.id('co') and code = 'CAJA1'));
select pg_temp.put('c2', (select id from public.registers where company_id = pg_temp.id('co') and code = 'CAJA2'));

select pg_temp.check((public.add_member(pg_temp.id('co'), 'a2000000-0000-0000-0000-000000000002',
  (select id from public.roles where company_id = pg_temp.id('co') and code = 'cajero'), true, null)->>'ok')::boolean, 'Alta de cajero');
select pg_temp.check((public.add_member(pg_temp.id('co'), 'a3000000-0000-0000-0000-000000000003',
  (select id from public.roles where company_id = pg_temp.id('co') and code = 'vendedor'), true, null)->>'ok')::boolean, 'Alta de vendedor');
select pg_temp.check((public.add_member(pg_temp.id('co'), 'a5000000-0000-0000-0000-000000000005',
  (select id from public.roles where company_id = pg_temp.id('co') and code = 'supervisor'), true, null)->>'ok')::boolean, 'Alta de supervisor');

-- Productos: martillo C$115 IVA incluido (15%), clavo sin IVA, pegamento con lotes, kit y servicio.
select pg_temp.put('mart', (public.save_product(pg_temp.id('co'), jsonb_build_object('code', 'MART', 'name', 'Martillo', 'unit_id', pg_temp.id('und'),
  'tax_rate_id', pg_temp.id('iva'), 'prices', jsonb_build_array(jsonb_build_object('price_list_id', pg_temp.id('pl1'), 'price', 115),
  jsonb_build_object('price_list_id', pg_temp.id('pl2'), 'price', 103.5))))->>'id')::uuid);
select pg_temp.put('clavo', (public.save_product(pg_temp.id('co'), jsonb_build_object('code', 'CLAVO', 'name', 'Clavo', 'unit_id', pg_temp.id('und'),
  'barcodes', jsonb_build_array('7500000000001'), 'prices', jsonb_build_array(jsonb_build_object('price_list_id', pg_temp.id('pl1'), 'price', 10))))->>'id')::uuid);
select pg_temp.put('peg', (public.save_product(pg_temp.id('co'), jsonb_build_object('code', 'PEG', 'name', 'Pegamento', 'unit_id', pg_temp.id('und'), 'tracks_lots', true,
  'prices', jsonb_build_array(jsonb_build_object('price_list_id', pg_temp.id('pl1'), 'price', 50))))->>'id')::uuid);
select pg_temp.put('kit', (public.save_product(pg_temp.id('co'), jsonb_build_object('code', 'KIT', 'name', 'Kit', 'unit_id', pg_temp.id('und'), 'is_kit', true,
  'kit_items', jsonb_build_array(jsonb_build_object('component_id', pg_temp.id('mart'), 'quantity', 1), jsonb_build_object('component_id', pg_temp.id('clavo'), 'quantity', 10)),
  'prices', jsonb_build_array(jsonb_build_object('price_list_id', pg_temp.id('pl1'), 'price', 200))))->>'id')::uuid);
select pg_temp.put('serv', (public.save_product(pg_temp.id('co'), jsonb_build_object('code', 'CORTE', 'name', 'Corte de llave', 'unit_id', pg_temp.id('und'), 'is_service', true,
  'prices', jsonb_build_array(jsonb_build_object('price_list_id', pg_temp.id('pl1'), 'price', 30))))->>'id')::uuid);
select public.post_inventory_document(pg_temp.id('co'), jsonb_build_object('doc_type', 'entrada', 'warehouse_id', pg_temp.id('wh'), 'reason', 'inventario_inicial', 'lines', jsonb_build_array(
  jsonb_build_object('product_id', pg_temp.id('mart'), 'quantity', 20, 'unit_cost', 60),
  jsonb_build_object('product_id', pg_temp.id('clavo'), 'quantity', 100, 'unit_cost', 2),
  jsonb_build_object('product_id', pg_temp.id('peg'), 'quantity', 5, 'unit_cost', 20, 'lot_number', 'L2', 'exp_date', '2027-09-01'))));
select public.post_inventory_document(pg_temp.id('co'), jsonb_build_object('doc_type', 'entrada', 'warehouse_id', pg_temp.id('wh'), 'reason', 'inventario_inicial', 'lines', jsonb_build_array(
  jsonb_build_object('product_id', pg_temp.id('peg'), 'quantity', 5, 'unit_cost', 20, 'lot_number', 'L1', 'exp_date', '2027-03-01'))));

-- ---------------------------------------------------------------------
-- Imágenes de productos
-- ---------------------------------------------------------------------
select pg_temp.check((public.set_product_image(pg_temp.id('mart'), pg_temp.id('co')::text || '/mart-1.webp')->>'ok')::boolean, 'Asignar imagen al producto');
select pg_temp.expect_error($$select public.set_product_image(pg_temp.id('mart'), 'otra/mart.webp')$$, 'imagen en carpeta de otra empresa');
select pg_temp.expect_error($$select public.set_product_image(pg_temp.id('mart'), pg_temp.id('co')::text || '/../x.webp')$$, 'ruta de imagen con ..');
select public.save_product(pg_temp.id('co'), jsonb_build_object('id', pg_temp.id('mart'), 'code', 'MART', 'name', 'Martillo de uña', 'unit_id', pg_temp.id('und'), 'tax_rate_id', pg_temp.id('iva')));
select pg_temp.check((select image_url from public.products where id = pg_temp.id('mart')) = pg_temp.id('co')::text || '/mart-1.webp', 'Guardar producto sin imagen no borra la imagen');
insert into storage.objects(bucket_id, name) values ('product-images', pg_temp.id('co')::text || '/mart-2.webp');
select pg_temp.check((select count(*) from storage.objects where name like pg_temp.id('co')::text || '/%') = 1, 'Subir imagen a la carpeta de la empresa');

-- ---------------------------------------------------------------------
-- Turnos
-- ---------------------------------------------------------------------
select pg_temp.login('a3000000-0000-0000-0000-000000000003');  -- vendedor
select pg_temp.expect_denied($$select public.open_cash_session(pg_temp.id('c1'), 500)$$, 'vendedor abre turno');
select pg_temp.expect_error($$select pg_temp.sale(jsonb_build_array(pg_temp.ln('clavo', 1)), pg_temp.cash(10))$$, 'vender sin turno abierto');
select pg_temp.expect_error($$insert into storage.objects(bucket_id, name) values ('product-images', pg_temp.id('co')::text || '/x.webp')$$, 'vendedor sube imagen');

select pg_temp.login('a2000000-0000-0000-0000-000000000002');  -- cajero
select pg_temp.expect_error($$select public.open_cash_session(pg_temp.id('c1'), -1)$$, 'fondo inicial negativo');
select pg_temp.put('t1', (public.open_cash_session(pg_temp.id('c1'), 500)->>'id')::uuid);
select pg_temp.check((select number from public.cash_sessions where id = pg_temp.id('t1')) = 1, 'Turno 1 abierto');
select pg_temp.expect_error($$select public.open_cash_session(pg_temp.id('c2'), 0)$$, 'cajero abre segundo turno');
select pg_temp.expect_error($$insert into public.cash_sessions(company_id, branch_id, register_id, user_id, number, opening_amount) values (pg_temp.id('co'), pg_temp.id('br'), pg_temp.id('c2'), auth.uid(), 99, 0)$$, 'abrir turno sin RPC');

select pg_temp.login('a5000000-0000-0000-0000-000000000005');  -- supervisor
select pg_temp.expect_error($$select public.open_cash_session(pg_temp.id('c1'), 0)$$, 'abrir turno en caja ocupada');
select pg_temp.login('a2000000-0000-0000-0000-000000000002');

-- ---------------------------------------------------------------------
-- Ventas
-- ---------------------------------------------------------------------
-- 2 martillos (230 con IVA incluido) + 3 clavos (30 sin IVA) = 260; paga 300, cambio 40.
select pg_temp.put('v1', (pg_temp.sale(jsonb_build_array(pg_temp.ln('mart', 2), pg_temp.ln('clavo', 3)), pg_temp.cash(300),
  '{"client_request_id": "11111111-1111-1111-1111-111111111111"}')->>'id')::uuid);
select pg_temp.check((select total = 260 and change_amount = 40 and paid_total = 300 from public.sales where id = pg_temp.id('v1')), 'Venta: total 260, cambio 40');
select pg_temp.check((select tax_total = 30 and subtotal = 230 from public.sales where id = pg_temp.id('v1')), 'IVA incluido desglosado (230 + 30)');
select pg_temp.check((select number from public.sales where id = pg_temp.id('v1')) like 'T%-000001', 'Numeración de tickets');
select pg_temp.check(pg_temp.qty('mart') = 18 and pg_temp.qty('clavo') = 97, 'Venta descuenta existencias');
select pg_temp.check((select cost_total from public.sales where id = pg_temp.id('v1')) = 126, 'Costo de la venta (2×60 + 3×2)');
select pg_temp.check((pg_temp.sale(jsonb_build_array(pg_temp.ln('mart', 2), pg_temp.ln('clavo', 3)), pg_temp.cash(300),
  '{"client_request_id": "11111111-1111-1111-1111-111111111111"}')->>'duplicate')::boolean, 'Reintento idempotente no duplica la venta');
select pg_temp.check(pg_temp.qty('mart') = 18, 'Reintento no descuenta dos veces');

select pg_temp.expect_error($$select pg_temp.sale(jsonb_build_array(pg_temp.ln('clavo', 1)), pg_temp.cash(5))$$, 'pago insuficiente');
select pg_temp.expect_error($$select pg_temp.sale(jsonb_build_array(pg_temp.ln('clavo', 1)), jsonb_build_array(jsonb_build_object('method_id', pg_temp.id('tc'), 'amount', 10)))$$, 'tarjeta sin referencia');
select pg_temp.expect_error($$select pg_temp.sale(jsonb_build_array(pg_temp.ln('clavo', 1)), jsonb_build_array(jsonb_build_object('method_id', pg_temp.id('tc'), 'amount', 20, 'reference', '1234')))$$, 'tarjeta mayor al total (cambio sin efectivo)');
select pg_temp.expect_error($$select pg_temp.sale(jsonb_build_array(pg_temp.ln('mart', 1, '{"unit_price": 1}')), pg_temp.cash(1))$$, 'cajero cambia precio');
select pg_temp.expect_error($$select pg_temp.sale(jsonb_build_array(pg_temp.ln('mart', 1, '{"discount_pct": 50}')), pg_temp.cash(115))$$, 'cajero aplica descuento');
select pg_temp.expect_error($$select pg_temp.sale(jsonb_build_array(jsonb_build_object('generic', jsonb_build_object('description', 'Varios', 'price', 5), 'quantity', 1)), pg_temp.cash(5))$$, 'cajero vende artículo genérico');
select pg_temp.expect_error($$select pg_temp.sale(jsonb_build_array(pg_temp.ln('mart', 1)), pg_temp.cash(115), '{"price_list_position": 2}')$$, 'cajero usa lista mayorista');
select pg_temp.expect_error($$select pg_temp.sale(jsonb_build_array(pg_temp.ln('mart', 50)), pg_temp.cash(10000))$$, 'vender más que la existencia');
select pg_temp.check(pg_temp.qty('mart') = 18, 'Venta rechazada no altera existencias');
select pg_temp.expect_error($$select pg_temp.sale(jsonb_build_array(pg_temp.ln('mart', 1)), pg_temp.cash(115), '{"doc_type": "factura"}')$$, 'factura a público en general');
select pg_temp.expect_error($$insert into public.sales(company_id, branch_id, register_id, session_id, customer_id, doc_type, number, customer_name, subtotal, total, paid_total) values (pg_temp.id('co'), pg_temp.id('br'), pg_temp.id('c1'), pg_temp.id('t1'), pg_temp.id('pub'), 'ticket', 'X', 'X', 0, 0, 0)$$, 'insertar venta sin RPC');
select pg_temp.expect_error($$update public.sales set total = 1 where id = pg_temp.id('v1')$$, 'modificar venta');

-- Kit: descuenta componentes. Servicio: no mueve existencias. Pago mixto.
select pg_temp.put('v2', (pg_temp.sale(jsonb_build_array(pg_temp.ln('kit', 1), pg_temp.ln('serv', 1)),
  jsonb_build_array(jsonb_build_object('method_id', pg_temp.id('tc'), 'amount', 130, 'reference', '4321'), jsonb_build_object('method_id', pg_temp.id('efe'), 'amount', 100)))->>'id')::uuid);
select pg_temp.check(pg_temp.qty('mart') = 17 and pg_temp.qty('clavo') = 87, 'Kit descuenta sus componentes');
select pg_temp.check((select change_amount from public.sales where id = pg_temp.id('v2')) = 0, 'Pago mixto exacto');
-- Lotes FEFO
select pg_temp.put('v3', (pg_temp.sale(jsonb_build_array(pg_temp.ln('peg', 6)), pg_temp.cash(300))->>'id')::uuid);
select pg_temp.check((select qty_available from public.product_lots where product_id = pg_temp.id('peg') and lot_number = 'L1') = 0
  and (select qty_available from public.product_lots where product_id = pg_temp.id('peg') and lot_number = 'L2') = 4, 'Venta con lotes usa FEFO');

-- Supervisor: descuento, precio y genérico permitidos (pero sin turno no cobra).
select pg_temp.login('a5000000-0000-0000-0000-000000000005');
select pg_temp.put('t2', (public.open_cash_session(pg_temp.id('c2'), 100)->>'id')::uuid);
select pg_temp.put('v4', (pg_temp.sale(jsonb_build_array(pg_temp.ln('mart', 1, '{"discount_pct": 10}'),
  jsonb_build_object('generic', jsonb_build_object('description', 'Tornillería suelta', 'price', 20), 'quantity', 2)), pg_temp.cash(200))->>'id')::uuid);
select pg_temp.check((select total from public.sales where id = pg_temp.id('v4')) = 143.5, 'Descuento 10% + genérico (103.50 + 40)');
select pg_temp.check((select discount_total from public.sales where id = pg_temp.id('v4')) = 11.5, 'Descuento registrado');
select pg_temp.check(pg_temp.qty('mart') = 16, 'Genérico no mueve existencias');

-- ---------------------------------------------------------------------
-- Entradas/salidas de efectivo, anulación y devolución
-- ---------------------------------------------------------------------
select pg_temp.login('a2000000-0000-0000-0000-000000000002');
select pg_temp.check((public.add_cash_movement(pg_temp.id('t1'), 'entrada', 50, 'Cambio adicional')->>'ok')::boolean, 'Entrada de efectivo');
select pg_temp.check((public.add_cash_movement(pg_temp.id('t1'), 'salida', 20, 'Pago de flete', 'NIO', 'c0000000-0000-0000-0000-0000000000f1')->>'ok')::boolean, 'Salida de efectivo');
-- La misma petición dos veces (Enter repetido, reintento): se registra una sola vez.
select pg_temp.check((public.add_cash_movement(pg_temp.id('t1'), 'salida', 20, 'Pago de flete', 'NIO', 'c0000000-0000-0000-0000-0000000000f1')->>'duplicate')::boolean, 'Salida repetida devuelve la ya registrada');
select pg_temp.check((select count(*) = 1 from public.cash_movements where session_id = pg_temp.id('t1') and type = 'salida'), 'La salida repetida no se suma dos veces');
select pg_temp.expect_error($$select public.add_cash_movement(pg_temp.id('t1'), 'salida', 100000, 'Retiro')$$, 'salida mayor al efectivo en caja');
select pg_temp.expect_denied($$select public.add_cash_movement(pg_temp.id('t2'), 'entrada', 10, 'Ajena')$$, 'movimiento en turno ajeno');
select pg_temp.expect_error($$delete from public.cash_movements$$, 'borrar movimientos de caja');

select pg_temp.expect_denied($$select public.void_sale(pg_temp.id('v1'), 'Error de captura')$$, 'cajero anula venta');
select pg_temp.expect_denied($$select public.create_sale_return(jsonb_build_object('sale_id', pg_temp.id('v1'), 'reason', 'No sirve', 'lines', jsonb_build_array(jsonb_build_object('sale_item_id', (select id from public.sale_items where sale_id = pg_temp.id('v1') and code = 'MART'), 'quantity', 1))))$$, 'cajero registra devolución');

select pg_temp.login('a5000000-0000-0000-0000-000000000005');
select pg_temp.check((public.void_sale(pg_temp.id('v3'), 'Cliente desistió')->>'ok')::boolean, 'Supervisor anula venta del turno abierto');
select pg_temp.check((select status from public.sales where id = pg_temp.id('v3')) = 'anulada' and pg_temp.qty('peg') = 10, 'Anulación devuelve existencias');
select pg_temp.check((select qty_available from public.product_lots where product_id = pg_temp.id('peg') and lot_number = 'L1') = 5, 'Anulación regresa al lote original');
select pg_temp.expect_error($$select public.void_sale(pg_temp.id('v3'), 'Otra vez')$$, 'anular dos veces');

-- Devolución de 1 martillo de v1 (cobrado por el cajero) desde el turno del supervisor.
select pg_temp.put('d1', (public.create_sale_return(jsonb_build_object('sale_id', pg_temp.id('v1'), 'reason', 'Mango quebrado', 'restock', true,
  'lines', jsonb_build_array(jsonb_build_object('sale_item_id', (select id from public.sale_items where sale_id = pg_temp.id('v1') and code = 'MART'), 'quantity', 1))))->>'id')::uuid);
select pg_temp.check((select refund_amount from public.sale_returns where id = pg_temp.id('d1')) = 115, 'Devolución reembolsa 115');
select pg_temp.check(pg_temp.qty('mart') = 17, 'Devolución con reingreso regresa existencia');
select pg_temp.check((select returned_qty from public.sale_items where sale_id = pg_temp.id('v1') and code = 'MART') = 1, 'Cantidad devuelta registrada');
select pg_temp.expect_error($$select public.create_sale_return(jsonb_build_object('sale_id', pg_temp.id('v1'), 'reason', 'Más', 'lines', jsonb_build_array(jsonb_build_object('sale_item_id', (select id from public.sale_items where sale_id = pg_temp.id('v1') and code = 'MART'), 'quantity', 2))))$$, 'devolver más de lo vendido');
select pg_temp.expect_error($$select public.void_sale(pg_temp.id('v1'), 'Error de captura')$$, 'anular venta con devolución');
select pg_temp.expect_error($$update public.sale_returns set refund_amount = 1 where id = pg_temp.id('d1')$$, 'modificar devolución');
-- Devolución de kit sin reingreso
select pg_temp.expect_error($$select public.create_sale_return(jsonb_build_object('sale_id', pg_temp.id('v2'), 'reason', 'Dañado', 'restock', false, 'lines', jsonb_build_array(jsonb_build_object('sale_item_id', (select id from public.sale_items where sale_id = pg_temp.id('v2') and code = 'KIT'), 'quantity', 1))))$$, 'reembolso mayor al efectivo del turno');
select public.add_cash_movement(pg_temp.id('t2'), 'entrada', 900, 'Fondo para devoluciones');
select public.create_sale_return(jsonb_build_object('sale_id', pg_temp.id('v2'), 'reason', 'Dañado', 'restock', false,
  'lines', jsonb_build_array(jsonb_build_object('sale_item_id', (select id from public.sale_items where sale_id = pg_temp.id('v2') and code = 'KIT'), 'quantity', 1))));
select pg_temp.check(pg_temp.qty('clavo') = 87, 'Devolución sin reingreso no mueve existencias');

-- ---------------------------------------------------------------------
-- Corte de caja
-- ---------------------------------------------------------------------
select pg_temp.login('a2000000-0000-0000-0000-000000000002');
-- t1: fondo 500 + efectivo 300+100+300(anulada no cuenta) → 400 − cambio 40 + entrada 50 − salida 20 = 890
select pg_temp.check((pg_temp.summary()->>'expected_cash')::numeric = 890, 'Efectivo esperado del turno = 890');
select pg_temp.check((pg_temp.summary()->>'sales_count')::int = 2 and (pg_temp.summary()->>'voided_count')::int = 1, 'Resumen cuenta ventas y anuladas');
select pg_temp.expect_error($$select public.cash_session_summary(pg_temp.id('t2'))$$, 'cajero ve corte ajeno');
select pg_temp.check((select count(*) from public.sales where session_id = pg_temp.id('t2')) = 0, 'Cajero no ve ventas de otro usuario');
select pg_temp.check((public.open_sessions_overview(pg_temp.id('co'))->'sessions'->0->>'number')::int = 1
  and jsonb_array_length(public.open_sessions_overview(pg_temp.id('co'))->'sessions') = 1, 'Panel: cajero solo ve su turno');
select pg_temp.check((select (r->>'difference')::numeric = -10 from (select public.close_cash_session(pg_temp.id('t1'), 880, null, 'Faltan 10') as r) x), 'Cierre con diferencia −10');
select pg_temp.check((select status = 'cerrado' and expected_cash = 890 from public.cash_sessions where id = pg_temp.id('t1')), 'Turno cerrado con esperado guardado');
select pg_temp.expect_error($$select public.close_cash_session(pg_temp.id('t1'), 880)$$, 'cerrar dos veces');
select pg_temp.expect_error($$select public.add_cash_movement(pg_temp.id('t1'), 'entrada', 5, 'Tarde')$$, 'movimiento en turno cerrado');

select pg_temp.login('a5000000-0000-0000-0000-000000000005');
select pg_temp.check(jsonb_array_length(public.open_sessions_overview(pg_temp.id('co'))->'sessions') = 1, 'Panel: supervisor ve turnos abiertos');
select pg_temp.expect_error($$select public.void_sale(pg_temp.id('v2'), 'Turno ya cerrado')$$, 'anular venta de turno cerrado');
-- t2: fondo 100 + 200 − cambio 56.5 + entrada 900 − devoluciones (115 + 200) = 828.5
select pg_temp.check((public.cash_session_summary(pg_temp.id('t2'))->>'expected_cash')::numeric = 828.5, 'Devoluciones salen del efectivo del turno');

-- ---------------------------------------------------------------------
-- Cotizaciones y ventas en espera
-- ---------------------------------------------------------------------
select pg_temp.login('a3000000-0000-0000-0000-000000000003');  -- vendedor
select pg_temp.put('q1', (public.save_quotation(pg_temp.id('co'), jsonb_build_object('branch_id', pg_temp.id('br'), 'lines', jsonb_build_array(pg_temp.ln('mart', 3))))->>'id')::uuid);
select pg_temp.check((select total = 345 and status = 'vigente' and number like 'C%' from public.quotations where id = pg_temp.id('q1')), 'Cotización guardada (3 × 115)');
select pg_temp.check(pg_temp.qty('mart') = 17, 'Cotizar no aparta existencias');
insert into public.suspended_sales(company_id, branch_id, label, cart, total) values (pg_temp.id('co'), pg_temp.id('br'), 'Cliente de gorra', '{"lines":[]}', 0);
select pg_temp.check((select count(*) from public.suspended_sales) = 1, 'Venta en espera guardada');

select pg_temp.login('a5000000-0000-0000-0000-000000000005');
select pg_temp.put('v5', (pg_temp.sale(jsonb_build_array(pg_temp.ln('mart', 3)), pg_temp.cash(345), jsonb_build_object('quotation_id', pg_temp.id('q1')))->>'id')::uuid);
select pg_temp.check((select status = 'convertida' and sale_id = pg_temp.id('v5') from public.quotations where id = pg_temp.id('q1')), 'Cotización convertida en venta');
select pg_temp.check((public.close_cash_session(pg_temp.id('t2'), 1173.5)->>'difference')::numeric = 0, 'Supervisor cierra su turno cuadrado');

-- Clientes
select pg_temp.login('a2000000-0000-0000-0000-000000000002');
insert into public.customers(company_id, code, name, tax_id) values (pg_temp.id('co'), 'C001', 'Constructora Pérez', 'J0310000000001');
select pg_temp.expect_error($$update public.customers set credit_limit = 99999 where code = 'C001'$$, 'cajero cambia límite de crédito');
select pg_temp.expect_error($$update public.customers set status = 'inactivo' where is_default$$, 'desactivar PÚBLICO EN GENERAL');

-- ---------------------------------------------------------------------
-- Aislamiento entre empresas
-- ---------------------------------------------------------------------
select pg_temp.login('a4000000-0000-0000-0000-000000000004');
select public.create_company('Competencia POS');
select pg_temp.check((select count(*) from public.sales where company_id = pg_temp.id('co')) = 0, 'Otra empresa no ve ventas');
select pg_temp.check((select count(*) from public.customers where company_id = pg_temp.id('co')) = 0, 'Otra empresa no ve clientes');
select pg_temp.check((select count(*) from public.cash_sessions where company_id = pg_temp.id('co')) = 0, 'Otra empresa no ve turnos');
select pg_temp.expect_denied($$select pg_temp.sale(jsonb_build_array(pg_temp.ln('clavo', 1)), pg_temp.cash(10))$$, 'otra empresa vende');
select pg_temp.expect_denied($$select public.void_sale(pg_temp.id('v5'), 'Sabotaje total')$$, 'otra empresa anula venta');
select pg_temp.expect_error($$select public.open_sessions_overview(pg_temp.id('co'))$$, 'otra empresa consulta panel');
select pg_temp.expect_error($$select * from public.pos_products(pg_temp.id('co'), pg_temp.id('br'), 'mart')$$, 'otra empresa busca precios');
select pg_temp.expect_error($$insert into storage.objects(bucket_id, name) values ('product-images', pg_temp.id('co')::text || '/y.webp')$$, 'otra empresa sube imagen');

reset role;
select pg_temp.check((select count(*) from public.inventory_stock s
  where s.quantity <> (select coalesce(sum(m.quantity), 0) from public.inventory_movements m where m.warehouse_id = s.warehouse_id and m.product_id = s.product_id)) = 0,
  'Consistencia: existencia = suma del kárdex');
select pg_temp.check((select count(*) from public.sales where subtotal + tax_total <> total) = 0, 'Consistencia: subtotal + IVA = total');
select pg_temp.check((select count(*) from public.audit_logs where company_id = (select id from k where name = 'co') and action in ('venta_registrada','turno_cerrado','venta_anulada','devolucion_registrada')) >= 7, 'Operaciones en bitácora');

select 'TODAS LAS PRUEBAS DE FASE 3 PASARON' as resultado;
