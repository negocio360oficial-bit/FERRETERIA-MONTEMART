-- Pruebas de la Fase 2: productos, existencias, lotes, documentos, inventario físico y permisos.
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
create or replace function pg_temp.qty(p_wh text, p_prod text) returns numeric language sql as $$
  select coalesce((select quantity from public.inventory_stock where warehouse_id = pg_temp.id(p_wh) and product_id = pg_temp.id(p_prod)), 0) $$;
create or replace function pg_temp.doc(p_type text, p_wh text, p_lines jsonb, p_extra jsonb default '{}'::jsonb) returns jsonb language sql as $$
  select public.post_inventory_document(pg_temp.id('co'),
    jsonb_build_object('doc_type', p_type, 'warehouse_id', pg_temp.id(p_wh), 'lines', p_lines) || p_extra) $$;
create or replace function pg_temp.line(p_prod text, p_qty numeric, p_extra jsonb default '{}'::jsonb) returns jsonb language sql as $$
  select jsonb_build_array(jsonb_build_object('product_id', pg_temp.id(p_prod), 'quantity', p_qty) || p_extra) $$;

grant all on k to authenticated;
grant execute on all functions in schema pg_temp to authenticated;

insert into auth.users(id, email, raw_user_meta_data) values
 ('f1000000-0000-0000-0000-000000000001','dueno.inv@test.local','{"full_name":"Dueño Inventario"}'),
 ('f2000000-0000-0000-0000-000000000002','vendedor.inv@test.local','{"full_name":"Vendedor"}'),
 ('f3000000-0000-0000-0000-000000000003','bodega.inv@test.local','{"full_name":"Bodeguero"}'),
 ('f4000000-0000-0000-0000-000000000004','otra.empresa@test.local','{"full_name":"Otra empresa"}');

set role authenticated;

-- ---------------------------------------------------------------------
-- Preparación: empresa, catálogos y miembros
-- ---------------------------------------------------------------------
select pg_temp.login('f1000000-0000-0000-0000-000000000001');
select pg_temp.put('co', public.create_company('MonteMart Pruebas'));
select pg_temp.check((select count(*) from public.product_units where company_id = pg_temp.id('co')) >= 12, 'Unidades de medida iniciales creadas');
select pg_temp.check((select count(*) from public.price_lists where company_id = pg_temp.id('co')) = 5, '5 listas de precios');
select pg_temp.check((select count(*) from public.tax_rates where company_id = pg_temp.id('co') and is_default) = 1, 'IVA por defecto');
select pg_temp.put('wh1', (select id from public.warehouses where company_id = pg_temp.id('co') and is_default));
select pg_temp.check(pg_temp.id('wh1') is not null, 'Bodega principal creada con la sucursal');
select pg_temp.put('und', (select id from public.product_units where company_id = pg_temp.id('co') and code = 'UND'));
select pg_temp.put('kg', (select id from public.product_units where company_id = pg_temp.id('co') and code = 'KG'));
select pg_temp.put('pl1', (select id from public.price_lists where company_id = pg_temp.id('co') and position = 1));

insert into public.branches(company_id, code, name) values (pg_temp.id('co'), 'SUR', 'Sucursal Sur');
select pg_temp.put('wh2', (select w.id from public.warehouses w join public.branches b on b.id = w.branch_id where b.code = 'SUR' and w.company_id = pg_temp.id('co')));
select pg_temp.check(pg_temp.id('wh2') is not null, 'Sucursal nueva recibe su bodega');
select pg_temp.check((select count(*) from public.document_sequences where company_id = pg_temp.id('co') and doc_type in ('entrada','salida')) = 4,
  'Numeración de entradas y salidas por sucursal');

select pg_temp.check((public.add_member(pg_temp.id('co'), 'f2000000-0000-0000-0000-000000000002',
  (select id from public.roles where company_id = pg_temp.id('co') and code = 'vendedor'), true, null)->>'ok')::boolean, 'Alta de vendedor');
select pg_temp.check((public.add_member(pg_temp.id('co'), 'f3000000-0000-0000-0000-000000000003',
  (select id from public.roles where company_id = pg_temp.id('co') and code = 'inventario'), false,
  array[(select branch_id from public.warehouses where id = pg_temp.id('wh1'))])->>'ok')::boolean, 'Alta de bodeguero (solo sucursal principal)');

-- ---------------------------------------------------------------------
-- Productos
-- ---------------------------------------------------------------------
select pg_temp.put('p1', (public.save_product(pg_temp.id('co'), jsonb_build_object(
  'code', 'mart-16', 'name', 'Martillo 16 oz', 'unit_id', pg_temp.id('und'), 'cost', 100, 'min_stock', 5,
  'barcodes', jsonb_build_array('7501000000016'), 'prices', jsonb_build_array(jsonb_build_object('price_list_id', pg_temp.id('pl1'), 'price', 150))))->>'id')::uuid);
select pg_temp.check((select code from public.products where id = pg_temp.id('p1')) = 'MART-16', 'Código interno normalizado a mayúsculas');
select pg_temp.put('p2', (public.save_product(pg_temp.id('co'), jsonb_build_object('code', 'CLAVO-2', 'name', 'Clavo 2 pulgadas', 'unit_id', pg_temp.id('kg')))->>'id')::uuid);
select pg_temp.put('pl', (public.save_product(pg_temp.id('co'), jsonb_build_object('code', 'PEG-01', 'name', 'Pegamento PVC', 'unit_id', pg_temp.id('und'), 'tracks_lots', true))->>'id')::uuid);
select pg_temp.put('kit', (public.save_product(pg_temp.id('co'), jsonb_build_object('code', 'KIT-01', 'name', 'Kit carpintero', 'unit_id', pg_temp.id('und'), 'is_kit', true,
  'kit_items', jsonb_build_array(jsonb_build_object('component_id', pg_temp.id('p1'), 'quantity', 1))))->>'id')::uuid);

select pg_temp.expect_error($$select public.save_product(pg_temp.id('co'), jsonb_build_object('code', 'MART-16', 'name', 'Duplicado', 'unit_id', pg_temp.id('und')))$$, 'código interno duplicado');
select pg_temp.expect_error($$select public.save_product(pg_temp.id('co'), jsonb_build_object('code', 'OTRO', 'name', 'Otro', 'unit_id', pg_temp.id('und'), 'barcodes', jsonb_build_array('7501000000016')))$$, 'código de barras duplicado');
select pg_temp.expect_error($$select public.save_product(pg_temp.id('co'), jsonb_build_object('code', 'KIT-02', 'name', 'Kit vacío', 'unit_id', pg_temp.id('und'), 'is_kit', true))$$, 'kit sin componentes');
select pg_temp.expect_error($$select public.save_product(pg_temp.id('co'), jsonb_build_object('code', 'KIT-03', 'name', 'Kit lote', 'unit_id', pg_temp.id('und'), 'is_kit', true, 'tracks_lots', true))$$, 'kit con lotes');
select pg_temp.expect_error($$insert into public.products(company_id, code, name, unit_id) values (pg_temp.id('co'), 'DIRECTO', 'Directo', pg_temp.id('und'))$$, 'insertar producto sin RPC');
select pg_temp.check((select count(*) from public.search_products(pg_temp.id('co'), '7501000000016')) = 1, 'Búsqueda por código de barras');
select pg_temp.check((select count(*) from public.search_products(pg_temp.id('co'), 'martillo')) = 1, 'Búsqueda por nombre');

-- Cambio de precio queda en historial
select public.save_product(pg_temp.id('co'), jsonb_build_object('id', pg_temp.id('p1'), 'code', 'MART-16', 'name', 'Martillo 16 oz', 'unit_id', pg_temp.id('und'),
  'min_stock', 5, 'prices', jsonb_build_array(jsonb_build_object('price_list_id', pg_temp.id('pl1'), 'price', 160))));
select pg_temp.check((select count(*) from public.product_price_history where product_id = pg_temp.id('p1')) = 2, 'Historial de precios');

-- ---------------------------------------------------------------------
-- Entradas, costo promedio, salidas y existencias
-- ---------------------------------------------------------------------
select pg_temp.doc('entrada', 'wh1', pg_temp.line('p1', 10, '{"unit_cost": 100}'), '{"reason": "inventario_inicial"}');
select pg_temp.doc('entrada', 'wh1', pg_temp.line('p1', 10, '{"unit_cost": 200}'), '{"reason": "inventario_inicial"}');
select pg_temp.check(pg_temp.qty('wh1', 'p1') = 20, 'Existencia 20 tras dos entradas');
select pg_temp.check((select avg_cost from public.product_costs where product_id = pg_temp.id('p1')) = 150, 'Costo promedio ponderado = 150');
select pg_temp.check((select last_cost from public.product_costs where product_id = pg_temp.id('p1')) = 200, 'Último costo = 200');
select pg_temp.check((select number from public.inventory_documents where company_id = pg_temp.id('co') and doc_type = 'entrada' order by created_at, number limit 1) = 'ENA-000001', 'Numeración de entradas');

select pg_temp.expect_error($$select pg_temp.doc('salida', 'wh1', pg_temp.line('p1', 25), '{"reason": "merma"}')$$, 'salida mayor a la existencia');
select pg_temp.check(pg_temp.qty('wh1', 'p1') = 20, 'Salida rechazada no altera existencia');
select pg_temp.put('sal1', (pg_temp.doc('salida', 'wh1', pg_temp.line('p1', 5), '{"reason": "merma"}')->>'id')::uuid);
select pg_temp.check(pg_temp.qty('wh1', 'p1') = 15, 'Salida aplicada: existencia 15');
select pg_temp.check((select count(*) from public.inventory_movements where product_id = pg_temp.id('p1')) = 3, 'Kárdex con 3 movimientos');
select pg_temp.check((select qty_before = 20 and qty_after = 15 from public.inventory_movements where product_id = pg_temp.id('p1') order by id desc limit 1), 'Kárdex guarda saldo antes y después');

select pg_temp.expect_error($$select pg_temp.doc('entrada', 'wh1', pg_temp.line('p1', 1.5))$$, 'decimales en unidad entera');
select pg_temp.doc('entrada', 'wh1', pg_temp.line('p2', 2.5, '{"unit_cost": 40}'));
select pg_temp.check(pg_temp.qty('wh1', 'p2') = 2.5, 'Decimales permitidos en KG');
select pg_temp.expect_error($$select pg_temp.doc('entrada', 'wh1', pg_temp.line('kit', 1))$$, 'mover existencias de un kit');
select pg_temp.expect_error($$select pg_temp.doc('salida', 'wh1', pg_temp.line('p1', -1))$$, 'cantidad negativa en salida');
select pg_temp.expect_error($$select pg_temp.doc('entrada', 'wh1', pg_temp.line('p1', 1) || pg_temp.line('p1', 1))$$, 'producto repetido en documento');

-- Idempotencia
select pg_temp.doc('entrada', 'wh1', pg_temp.line('p1', 1, '{"unit_cost": 150}'), '{"client_request_id": "99999999-0000-0000-0000-000000000001"}');
select pg_temp.check((pg_temp.doc('entrada', 'wh1', pg_temp.line('p1', 1, '{"unit_cost": 150}'), '{"client_request_id": "99999999-0000-0000-0000-000000000001"}')->>'duplicate')::boolean,
  'Reintento devuelve el mismo documento');
select pg_temp.check(pg_temp.qty('wh1', 'p1') = 16, 'Reintento no duplica existencia');

-- Ajuste (positivo y negativo)
select pg_temp.doc('ajuste', 'wh1', pg_temp.line('p1', -2), '{"reason": "correccion"}');
select pg_temp.check(pg_temp.qty('wh1', 'p1') = 14, 'Ajuste negativo aplicado');

-- ---------------------------------------------------------------------
-- Lotes, FEFO y traslados
-- ---------------------------------------------------------------------
select pg_temp.doc('entrada', 'wh1', pg_temp.line('pl', 5, '{"lot_number": "a", "exp_date": "2027-06-01", "unit_cost": 50}'));
select pg_temp.doc('entrada', 'wh1', pg_temp.line('pl', 5, '{"lot_number": "B", "exp_date": "2027-01-01", "unit_cost": 50}'));
select pg_temp.expect_error($$select pg_temp.doc('entrada', 'wh1', pg_temp.line('pl', 5))$$, 'entrada de producto con lote sin número de lote');
select pg_temp.doc('salida', 'wh1', pg_temp.line('pl', 7));
select pg_temp.check((select qty_available from public.product_lots where warehouse_id = pg_temp.id('wh1') and product_id = pg_temp.id('pl') and lot_number = 'B') = 0, 'FEFO: primero el lote que vence antes');
select pg_temp.check((select qty_available from public.product_lots where warehouse_id = pg_temp.id('wh1') and product_id = pg_temp.id('pl') and lot_number = 'A') = 3, 'FEFO: resto del lote siguiente');
select pg_temp.check(pg_temp.qty('wh1', 'pl') = 3, 'Existencia total = suma de lotes');

select pg_temp.put('tr1', (pg_temp.doc('traslado', 'wh1', pg_temp.line('pl', 2) || pg_temp.line('p1', 4), jsonb_build_object('target_warehouse_id', pg_temp.id('wh2')))->>'id')::uuid);
select pg_temp.check(pg_temp.qty('wh1', 'pl') = 1 and pg_temp.qty('wh2', 'pl') = 2, 'Traslado mueve existencias');
select pg_temp.check(pg_temp.qty('wh1', 'p1') = 10 and pg_temp.qty('wh2', 'p1') = 4, 'Traslado de producto sin lote');
select pg_temp.check((select exp_date from public.product_lots where warehouse_id = pg_temp.id('wh2') and product_id = pg_temp.id('pl') and lot_number = 'A') = '2027-06-01', 'El lote conserva su caducidad en destino');
select pg_temp.expect_error($$select pg_temp.doc('traslado', 'wh1', pg_temp.line('p1', 1), jsonb_build_object('target_warehouse_id', pg_temp.id('wh1')))$$, 'traslado a la misma bodega');

-- Anulación
select pg_temp.check((public.void_inventory_document(pg_temp.id('tr1'), 'Traslado capturado por error')->>'ok')::boolean, 'Anulación de traslado');
select pg_temp.check(pg_temp.qty('wh1', 'pl') = 3 and pg_temp.qty('wh2', 'pl') = 0 and pg_temp.qty('wh1', 'p1') = 14 and pg_temp.qty('wh2', 'p1') = 0, 'La anulación revierte existencias y lotes');
select pg_temp.expect_error($$select public.void_inventory_document(pg_temp.id('tr1'), 'Otra vez por error')$$, 'anular dos veces');
select pg_temp.check((select status from public.inventory_documents where id = pg_temp.id('tr1')) = 'anulado', 'Documento queda anulado, no borrado');

-- Inmutabilidad
select pg_temp.expect_error($$update public.inventory_movements set quantity = 1000$$, 'editar kárdex como usuario');
select pg_temp.expect_error($$update public.inventory_stock set quantity = 1000$$, 'editar existencias directamente');
reset role;
select pg_temp.expect_error($$update public.inventory_movements set quantity = 1000$$, 'editar kárdex incluso como propietario de la base');
select pg_temp.expect_error($$delete from public.inventory_documents$$, 'borrar documentos de inventario');
set role authenticated;

-- ---------------------------------------------------------------------
-- Existencias negativas solo si la empresa lo permite
-- ---------------------------------------------------------------------
select pg_temp.expect_error($$select pg_temp.doc('salida', 'wh1', pg_temp.line('p2', 10))$$, 'salida sin existencia (negativos desactivados)');
reset role;
update public.company_settings set allow_negative_stock = true where company_id = (select id from k where name = 'co');
set role authenticated;
select pg_temp.doc('salida', 'wh1', pg_temp.line('p2', 10));
select pg_temp.check(pg_temp.qty('wh1', 'p2') = -7.5, 'Con negativos permitidos la existencia queda en -7.5');
select pg_temp.expect_error($$select pg_temp.doc('salida', 'wh1', pg_temp.line('pl', 50))$$, 'lotes nunca quedan negativos');
reset role;
update public.company_settings set allow_negative_stock = false where company_id = (select id from k where name = 'co');
set role authenticated;

-- ---------------------------------------------------------------------
-- Inventario físico
-- ---------------------------------------------------------------------
select pg_temp.put('ses', (public.create_inventory_session(pg_temp.id('co'), pg_temp.id('wh1'), null, array[pg_temp.id('p1'), pg_temp.id('pl')])->>'id')::uuid);
select pg_temp.expect_error($$select public.create_inventory_session(pg_temp.id('co'), pg_temp.id('wh1'))$$, 'dos inventarios abiertos en la misma bodega');
select public.save_inventory_counts(pg_temp.id('ses'), jsonb_build_array(
  jsonb_build_object('product_id', pg_temp.id('p1'), 'counted_qty', 12), jsonb_build_object('product_id', pg_temp.id('pl'), 'counted_qty', 5)));

-- Bodeguero puede contar pero no aplicar
select pg_temp.login('f3000000-0000-0000-0000-000000000003');
select pg_temp.check((public.save_inventory_counts(pg_temp.id('ses'), jsonb_build_array(jsonb_build_object('product_id', pg_temp.id('p1'), 'counted_qty', 12)))->>'ok')::boolean, 'Bodeguero registra conteo');
select pg_temp.expect_denied($$select public.apply_inventory_session(pg_temp.id('ses'))$$, 'bodeguero aplica ajuste sin autorización');

select pg_temp.login('f1000000-0000-0000-0000-000000000001');
select pg_temp.check((public.apply_inventory_session(pg_temp.id('ses'))->>'differences')::int = 2, 'Inventario físico aplicado con 2 diferencias');
select pg_temp.check(pg_temp.qty('wh1', 'p1') = 12 and pg_temp.qty('wh1', 'pl') = 5, 'Existencias ajustadas al conteo');
select pg_temp.check((select sum(qty_available) from public.product_lots where warehouse_id = pg_temp.id('wh1') and product_id = pg_temp.id('pl')) = 5, 'Sobrante de lote registrado en lote de ajuste');

-- ---------------------------------------------------------------------
-- Importación masiva
-- ---------------------------------------------------------------------
select pg_temp.put('imp', null);
create temp table imp as select public.import_products(pg_temp.id('co'), jsonb_build_array(
  jsonb_build_object('code', 'TUBO-1', 'name', 'Tubo PVC 1/2', 'unit', 'UND', 'category', 'Plomería', 'brand', 'Durman', 'cost', '80', 'price1', '120', 'initial_stock', '30', 'barcode', '7400000000001'),
  jsonb_build_object('code', 'CEM-42', 'name', 'Cemento 42.5 kg', 'unit', 'BLS', 'price1', '380', 'price2', '360'),
  jsonb_build_object('code', 'MALO', 'name', 'Unidad inexistente', 'unit', 'XYZ'),
  jsonb_build_object('code', 'MART-16', 'name', 'Martillo 16 oz (actualizado)', 'unit', 'UND')
), pg_temp.id('wh1')) as r;
grant all on imp to authenticated;
select pg_temp.check((select (r->>'created')::int = 2 and (r->>'updated')::int = 1 and jsonb_array_length(r->'errors') = 1 from imp), 'Importación: 2 nuevos, 1 actualizado, 1 error');
select pg_temp.check((select quantity from public.inventory_stock s join public.products p on p.id = s.product_id where p.code = 'TUBO-1' and s.warehouse_id = pg_temp.id('wh1')) = 30, 'Importación crea existencia inicial');
select pg_temp.check((select count(*) from public.product_categories where company_id = pg_temp.id('co') and name = 'Plomería') = 1, 'Importación crea categoría');
select pg_temp.check((select name from public.products where id = pg_temp.id('p1')) = 'Martillo 16 oz (actualizado)', 'Importación actualiza por código');
select pg_temp.check((select count(*) from public.product_barcodes where product_id = pg_temp.id('p1')) = 1, 'Actualización conserva códigos de barras');

-- ---------------------------------------------------------------------
-- Permisos y aislamiento
-- ---------------------------------------------------------------------
select pg_temp.login('f2000000-0000-0000-0000-000000000002');  -- vendedor
select pg_temp.check((select count(*) from public.products where company_id = pg_temp.id('co')) >= 5, 'Vendedor ve productos');
select pg_temp.check((select count(*) from public.product_costs where company_id = pg_temp.id('co')) = 0, 'Vendedor NO ve costos');
select pg_temp.check((select avg_cost is null from public.stock_report(pg_temp.id('co'), pg_temp.id('wh1')) limit 1), 'Reporte de existencias sin costo para vendedor');
select pg_temp.check((select count(*) from public.inventory_movements where company_id = pg_temp.id('co')) = 0, 'Vendedor NO ve kárdex');
select pg_temp.expect_denied($$select pg_temp.doc('entrada', 'wh1', pg_temp.line('p1', 100))$$, 'vendedor registra entrada');
select pg_temp.expect_denied($$select public.save_product(pg_temp.id('co'), jsonb_build_object('code', 'V-1', 'name', 'Del vendedor', 'unit_id', pg_temp.id('und')))$$, 'vendedor crea producto');
select pg_temp.expect_denied($$select public.set_product_status(pg_temp.id('p1'), 'inactivo')$$, 'vendedor desactiva producto');

select pg_temp.login('f3000000-0000-0000-0000-000000000003');  -- bodeguero, solo sucursal principal
select pg_temp.check((pg_temp.doc('entrada', 'wh1', pg_temp.line('p1', 3, '{"unit_cost": 150}'))->>'ok')::boolean, 'Bodeguero registra entrada en su sucursal');
select pg_temp.expect_denied($$select pg_temp.doc('entrada', 'wh2', pg_temp.line('p1', 3))$$, 'bodeguero opera bodega de otra sucursal');
select pg_temp.check((select count(*) from public.inventory_stock where warehouse_id = pg_temp.id('wh2')) = 0, 'Bodeguero no ve existencias de otra sucursal');
select pg_temp.expect_denied($$select public.void_inventory_document(pg_temp.id('sal1'), 'Quiero anular esto')$$, 'bodeguero anula documento');
select pg_temp.expect_error($$select public.save_product(pg_temp.id('co'), jsonb_build_object('id', pg_temp.id('p1'), 'code', 'MART-16', 'name', 'Martillo', 'unit_id', pg_temp.id('und'), 'prices', jsonb_build_array(jsonb_build_object('price_list_id', pg_temp.id('pl1'), 'price', 1))))$$, 'bodeguero cambia precio sin permiso');
select pg_temp.expect_error($$select public.save_product(pg_temp.id('co'), jsonb_build_object('id', pg_temp.id('p1'), 'code', 'MART-16', 'name', 'Martillo', 'unit_id', pg_temp.id('und'), 'cost', 1))$$, 'bodeguero cambia costo sin permiso');

select pg_temp.login('f4000000-0000-0000-0000-000000000004');  -- otra empresa
select public.create_company('Competencia');
select pg_temp.check((select count(*) from public.products where company_id = pg_temp.id('co')) = 0, 'Otra empresa no ve productos');
select pg_temp.check((select count(*) from public.inventory_stock where company_id = pg_temp.id('co')) = 0, 'Otra empresa no ve existencias');
select pg_temp.expect_denied($$select pg_temp.doc('salida', 'wh1', pg_temp.line('p1', 1))$$, 'otra empresa saca mercancía');
select pg_temp.expect_error($$select * from public.search_products(pg_temp.id('co'))$$, 'otra empresa busca productos');
select pg_temp.expect_error($$select public.save_product((select id from public.companies limit 1), jsonb_build_object('code', 'X1', 'name', 'Producto X', 'unit_id', pg_temp.id('und')))$$, 'usar unidad de otra empresa');

reset role;
select pg_temp.check((select count(*) from public.audit_logs where company_id = (select id from k where name = 'co') and event_type = 'security') >= 6, 'Intentos denegados quedan en bitácora');
select pg_temp.check((select count(*) from public.inventory_stock s join public.products p on p.id = s.product_id where p.tracks_lots
  and s.quantity <> (select coalesce(sum(l.qty_available), 0) from public.product_lots l where l.warehouse_id = s.warehouse_id and l.product_id = s.product_id)) = 0,
  'Consistencia: existencia de productos con lote = suma de lotes');
select pg_temp.check((select count(*) from public.inventory_stock s
  where s.quantity <> (select coalesce(sum(m.quantity), 0) from public.inventory_movements m where m.warehouse_id = s.warehouse_id and m.product_id = s.product_id)) = 0,
  'Consistencia: existencia = suma del kárdex');

select 'TODAS LAS PRUEBAS DE FASE 2 PASARON' as resultado;
