-- Video 2 · Recorrido completo: negocio de ejemplo con movimiento (todo ficticio).
-- Se carga sobre seed_base.sql y usa las mismas RPC que la aplicación.
\set ON_ERROR_STOP 1
create temp table k (name text primary key, id uuid);
select set_config('request.jwt.claim.sub', 'd1d00000-0000-0000-0000-000000000001', false);
insert into k select 'co', id from public.companies where name = 'Ferretería MonteMart';
insert into k select 'br', id from public.branches where company_id = (select id from k where name = 'co');
insert into k select 'wh', w.id from public.warehouses w where w.branch_id = (select id from k where name = 'br') and w.is_default;
create function pg_temp.kid(p text) returns uuid language sql as $$ select id from k where name = p $$;
create function pg_temp.pm(p text) returns uuid language sql as $$ select id from public.payment_methods where company_id = pg_temp.kid('co') and code = p $$;
create function pg_temp.prod(p text) returns uuid language sql as $$ select id from public.products where company_id = pg_temp.kid('co') and code = p $$;
create function pg_temp.cust(p text) returns uuid language sql as $$ select id from public.customers where company_id = pg_temp.kid('co') and code = p $$;
create function pg_temp.ok(r jsonb) returns jsonb language plpgsql as $$ begin if coalesce((r->>'ok')::boolean, true) = false then raise exception 'RPC: %', r; end if; return r; end $$;

update public.companies set legal_name = 'Ferretería MonteMart, S.A.', tax_id = 'J0310000123456', phone = '2255-0000', address = 'Del semáforo 2 cuadras al sur, Managua' where id = pg_temp.kid('co');
update public.company_settings set tax_mode = 'opcional', tax_default_on = true, usd_enabled = true, credit_default_days = 30, credit_default_limit = 10000, credit_grace_days = 5
 where company_id = pg_temp.kid('co');
select public.set_exchange_rate(pg_temp.kid('co'), 36.62);

-- Cajera
insert into auth.users(id, email, raw_user_meta_data) values ('d1d00000-0000-0000-0000-000000000002', 'maria@usuarios.montemart.invalid', '{"full_name":"María López"}');
select pg_temp.ok(public.add_member(pg_temp.kid('co'), 'd1d00000-0000-0000-0000-000000000002',
  (select id from public.roles where company_id = pg_temp.kid('co') and code = 'cajero'), false, array[pg_temp.kid('br')]));

-- Proveedores
insert into public.suppliers(company_id, code, trade_name, legal_name, tax_id, phone, contact_name, payment_terms_days) values
 (pg_temp.kid('co'), 'PROV01', 'Distribuidora Ferretera Central', 'Distribuidora Ferretera Central, S.A.', 'J0310000111111', '2266-1000', 'Carlos Méndez', 30),
 (pg_temp.kid('co'), 'PROV02', 'Pinturas del Pacífico', 'Pinturas del Pacífico, S.A.', 'J0310000222222', '2277-2000', 'Ana Ruiz', 15),
 (pg_temp.kid('co'), 'PROV03', 'Cementos y Agregados Norte', null, 'J0310000333333', '2788-3000', 'Luis Pérez', 0);

-- Productos con existencia inicial (importación, igual que desde Excel)
select pg_temp.ok(public.import_products(pg_temp.kid('co'), $j$[
 {"code":"MART-16","name":"Martillo de uña 16 oz","category":"Herramientas","brand":"Truper","unit":"UND","cost":160,"price1":250,"price2":230,"price3":220,"min_stock":5,"initial_stock":24,"barcode":"7401234567890"},
 {"code":"DEST-PH2","name":"Destornillador Phillips #2","category":"Herramientas","brand":"Truper","unit":"UND","cost":45,"price1":85,"price2":75,"min_stock":10,"initial_stock":40},
 {"code":"ALIC-8","name":"Alicate universal 8 pulgadas","category":"Herramientas","brand":"Stanley","unit":"UND","cost":180,"price1":295,"price2":270,"min_stock":4,"initial_stock":12},
 {"code":"CINTA-5M","name":"Cinta métrica 5 metros","category":"Herramientas","brand":"Stanley","unit":"UND","cost":95,"price1":165,"price2":150,"min_stock":6,"initial_stock":18},
 {"code":"TALAD-12","name":"Taladro percutor 1/2 pulgada 650 W","category":"Herramientas eléctricas","brand":"Black+Decker","unit":"UND","cost":1620,"price1":2650,"price2":2490,"min_stock":2,"initial_stock":5},
 {"code":"ESMER-4","name":"Esmeriladora angular 4 1/2 pulgadas","category":"Herramientas eléctricas","brand":"Black+Decker","unit":"UND","cost":1450,"price1":2150,"price2":1990,"min_stock":2,"initial_stock":3},
 {"code":"CLAVO-2","name":"Clavo de acero 2 pulgadas (libra)","category":"Fijaciones","brand":"","unit":"LB","cost":28,"price1":45,"price2":40,"price3":38,"min_stock":20,"initial_stock":150},
 {"code":"CLAVO-3","name":"Clavo de acero 3 pulgadas (libra)","category":"Fijaciones","brand":"","unit":"LB","cost":28,"price1":45,"price2":40,"price3":38,"min_stock":20,"initial_stock":8},
 {"code":"TORN-15","name":"Tornillo gypsum 1 1/2 pulgadas (cien)","category":"Fijaciones","brand":"","unit":"UND","cost":55,"price1":95,"price2":85,"min_stock":10,"initial_stock":60},
 {"code":"TACO-8","name":"Taco plástico 5/16 (cien)","category":"Fijaciones","brand":"Fischer","unit":"UND","cost":40,"price1":70,"price2":62,"min_stock":10,"initial_stock":35},
 {"code":"CEM-42","name":"Cemento gris bolsa 42.5 kg","category":"Construcción","brand":"Canal","unit":"UND","cost":228,"price1":315,"price2":300,"price3":295,"min_stock":30,"initial_stock":120},
 {"code":"VAR-38","name":"Varilla corrugada 3/8 x 6 m","category":"Construcción","brand":"","unit":"UND","cost":118,"price1":185,"price2":175,"price3":170,"min_stock":50,"initial_stock":200},
 {"code":"ARENA-M3","name":"Arena de río (metro cúbico)","category":"Construcción","brand":"","unit":"UND","cost":650,"price1":900,"price2":850,"min_stock":2,"initial_stock":10},
 {"code":"PINT-BL-G","name":"Pintura de aceite blanca galón","category":"Pinturas","brand":"Protecto","unit":"UND","cost":520,"price1":745,"price2":700,"min_stock":6,"initial_stock":20},
 {"code":"PINT-AZ-G","name":"Pintura de agua azul galón","category":"Pinturas","brand":"Protecto","unit":"UND","cost":380,"price1":560,"price2":530,"min_stock":6,"initial_stock":4},
 {"code":"BROCHA-3","name":"Brocha 3 pulgadas","category":"Pinturas","brand":"Truper","unit":"UND","cost":38,"price1":70,"price2":62,"min_stock":10,"initial_stock":30},
 {"code":"RODILLO-9","name":"Rodillo 9 pulgadas con bandeja","category":"Pinturas","brand":"Truper","unit":"UND","cost":120,"price1":210,"price2":195,"min_stock":5,"initial_stock":14},
 {"code":"TUBO-PVC-12","name":"Tubo PVC 1/2 pulgada x 6 m","category":"Fontanería","brand":"Durman","unit":"UND","cost":85,"price1":125,"price2":115,"min_stock":20,"initial_stock":80},
 {"code":"CODO-PVC-12","name":"Codo PVC 1/2 pulgada","category":"Fontanería","brand":"Durman","unit":"UND","cost":6,"price1":12,"price2":10,"min_stock":50,"initial_stock":300},
 {"code":"LLAVE-PASO","name":"Llave de paso 1/2 pulgada","category":"Fontanería","brand":"Durman","unit":"UND","cost":95,"price1":160,"price2":145,"min_stock":8,"initial_stock":22},
 {"code":"CABLE-12","name":"Cable eléctrico THHN #12 (metro)","category":"Electricidad","brand":"Phelps Dodge","unit":"MT","cost":14,"price1":24,"price2":21,"min_stock":100,"initial_stock":500},
 {"code":"FOCO-LED9","name":"Bombillo LED 9 W","category":"Electricidad","brand":"Sylvania","unit":"UND","cost":45,"price1":85,"price2":75,"min_stock":20,"initial_stock":60},
 {"code":"TOMA-DOB","name":"Tomacorriente doble","category":"Electricidad","brand":"Eagle","unit":"UND","cost":48,"price1":90,"price2":80,"min_stock":15,"initial_stock":45},
 {"code":"GUANTE-CU","name":"Guantes de cuero","category":"Seguridad","brand":"Truper","unit":"PAR","cost":75,"price1":135,"price2":120,"min_stock":10,"initial_stock":25},
 {"code":"LENTE-SEG","name":"Lentes de seguridad","category":"Seguridad","brand":"Truper","unit":"UND","cost":35,"price1":70,"price2":60,"min_stock":10,"initial_stock":3}
]$j$::jsonb, pg_temp.kid('wh')));

-- Clientes con crédito
insert into public.customers(company_id, code, name, tax_id, phone, credit_limit, credit_days, price_list_position) values
 (pg_temp.kid('co'), 'CLI001', 'Constructora El Roble', 'J0310000654321', '8888-1111', 25000, 30, 3),
 (pg_temp.kid('co'), 'CLI002', 'José Martínez (maestro de obra)', '001-150380-0001A', '8777-2222', 8000, 15, 2),
 (pg_temp.kid('co'), 'CLI003', 'Hotel Laguna Azul', 'J0310000765432', '2266-3333', 15000, 30, 1),
 (pg_temp.kid('co'), 'CLI004', 'Ana Gutiérrez', null, '8555-4444', 0, 0, 1);

-- Compra a crédito al proveedor (entra a inventario y genera cuenta por pagar)
select pg_temp.ok(public.create_purchase(pg_temp.kid('co'), jsonb_build_object(
  'supplier_id', (select id from public.suppliers where company_id = pg_temp.kid('co') and code = 'PROV01'),
  'warehouse_id', pg_temp.kid('wh'), 'supplier_invoice', 'FAC-55821', 'payment_type', 'credito',
  'lines', jsonb_build_array(
    jsonb_build_object('product_id', pg_temp.prod('MART-16'), 'quantity', 12, 'unit_cost', 158),
    jsonb_build_object('product_id', pg_temp.prod('ALIC-8'), 'quantity', 6, 'unit_cost', 178)))));
select pg_temp.ok(public.create_purchase(pg_temp.kid('co'), jsonb_build_object(
  'supplier_id', (select id from public.suppliers where company_id = pg_temp.kid('co') and code = 'PROV03'),
  'warehouse_id', pg_temp.kid('wh'), 'supplier_invoice', 'R-3310', 'payment_type', 'contado', 'payment', jsonb_build_object('method_id', pg_temp.pm('TRF'), 'reference', 'BAC-551030'),
  'lines', jsonb_build_array(jsonb_build_object('product_id', pg_temp.prod('CEM-42'), 'quantity', 40, 'unit_cost', 226)))));

-- Ventas del día hechas por la cajera en la Caja 1 (el turno queda abierto)
select set_config('request.jwt.claim.sub', 'd1d00000-0000-0000-0000-000000000002', false);
select pg_temp.ok(public.open_cash_session((select id from public.registers where company_id = pg_temp.kid('co') and code = 'CAJA1'), 1500, null, 20));
create function pg_temp.sale(p_cust text, p_lines jsonb, p_pays jsonb, p_tax boolean default true) returns jsonb language sql as $$
  select pg_temp.ok(public.create_sale(pg_temp.kid('co'), jsonb_build_object('customer_id', pg_temp.cust(p_cust), 'apply_tax', p_tax,
    'lines', (select jsonb_agg(jsonb_build_object('product_id', pg_temp.prod(l->>0), 'quantity', (l->>1)::numeric)) from jsonb_array_elements(p_lines) l),
    'payments', (select jsonb_agg(jsonb_build_object('method_id', pg_temp.pm(x->>0), 'amount', (x->>1)::numeric, 'foreign_amount', (x->>2)::numeric, 'reference', x->>3)) from jsonb_array_elements(p_pays) x))))
$$;
select pg_temp.sale('PUBLICO', '[["MART-16",1],["CLAVO-2",3]]', '[["EFE",385]]');
select pg_temp.sale('PUBLICO', '[["CEM-42",10]]', '[["TC",3150,null,"AUT-482913"]]');
select pg_temp.sale('PUBLICO', '[["PINT-BL-G",2],["BROCHA-3",2],["RODILLO-9",1]]', '[["USD",null,60]]');
select pg_temp.sale('CLI001', '[["VAR-38",40],["CEM-42",25]]', '[["CRE",14175]]');
select pg_temp.sale('CLI002', '[["TUBO-PVC-12",10],["CODO-PVC-12",20],["LLAVE-PASO",2]]', '[["CRE",1640]]');
select pg_temp.sale('PUBLICO', '[["FOCO-LED9",4],["TOMA-DOB",2]]', '[["EFE",520]]', false);
select pg_temp.sale('CLI003', '[["TALAD-12",1]]', '[["TRF",2650,null,"BAC-778201"]]');
select pg_temp.sale('PUBLICO', '[["GUANTE-CU",2],["LENTE-SEG",2],["CINTA-5M",1]]', '[["EFE",575]]');
select pg_temp.ok(public.add_cash_movement((select id from public.cash_sessions where status = 'abierto' and user_id = 'd1d00000-0000-0000-0000-000000000002'), 'salida', 150, 'Compra de agua purificada'));
-- Abono del maestro de obra
select pg_temp.ok(public.register_customer_payment(pg_temp.kid('co'), jsonb_build_object('customer_id', pg_temp.cust('CLI002'), 'amount', 500, 'method_id', pg_temp.pm('EFE'))));
-- Cotización y apartado
select pg_temp.ok(public.save_quotation(pg_temp.kid('co'), jsonb_build_object('branch_id', pg_temp.kid('br'), 'customer_id', pg_temp.cust('CLI003'), 'valid_days', 15,
  'lines', jsonb_build_array(jsonb_build_object('product_id', pg_temp.prod('ESMER-4'), 'quantity', 2), jsonb_build_object('product_id', pg_temp.prod('GUANTE-CU'), 'quantity', 4)))));
select pg_temp.ok(public.create_layaway(pg_temp.kid('co'), jsonb_build_object('customer_id', pg_temp.cust('CLI004'), 'due_days', 30,
  'lines', jsonb_build_array(jsonb_build_object('product_id', pg_temp.prod('ESMER-4'), 'quantity', 1)),
  'payments', jsonb_build_array(jsonb_build_object('method_id', pg_temp.pm('EFE'), 'amount', 500)))));

-- Gasto general pagado por el dueño
select set_config('request.jwt.claim.sub', 'd1d00000-0000-0000-0000-000000000001', false);
select pg_temp.ok(public.register_finance_entry(pg_temp.kid('co'), jsonb_build_object('kind', 'gasto',
  'category_id', (select id from public.finance_categories where company_id = pg_temp.kid('co') and kind = 'gasto' and name = 'Energía eléctrica'),
  'amount', 3850, 'method_id', pg_temp.pm('TRF'), 'reference', 'DISNORTE-1120', 'description', 'Factura de energía de noviembre')));
-- Caja 2 para las demostraciones del administrador
insert into public.registers(company_id, branch_id, code, name) values (pg_temp.kid('co'), pg_temp.kid('br'), 'CAJA2', 'Caja 2');
