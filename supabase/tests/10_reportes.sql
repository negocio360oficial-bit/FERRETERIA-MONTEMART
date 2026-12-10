-- Pruebas de la Fase 5: reportes, utilidad y respaldo.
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
create or replace function pg_temp.rep(p text) returns jsonb language plpgsql as $$
declare r jsonb; begin execute p into r; return r; end $$;
grant all on k to authenticated;
grant execute on all functions in schema pg_temp to authenticated;
insert into auth.users(id, email, raw_user_meta_data) values
 ('11000000-0000-0000-0000-000000000001','dueno.rep@test.local','{"full_name":"Dueño Reportes"}'),
 ('12000000-0000-0000-0000-000000000002','cajero.rep@test.local','{"full_name":"Cajero"}'),
 ('13000000-0000-0000-0000-000000000003','super.rep@test.local','{"full_name":"Supervisor"}'),
 ('15000000-0000-0000-0000-000000000005','admin.rep@test.local','{"full_name":"Administrador"}'),
 ('14000000-0000-0000-0000-000000000004','otra.rep@test.local','{"full_name":"Otra"}');
set role authenticated;

select pg_temp.login('11000000-0000-0000-0000-000000000001');
select pg_temp.put('co', public.create_company('Reportes Pruebas'));
select pg_temp.put('wh', (select id from public.warehouses where company_id = pg_temp.id('co') and is_default));
select pg_temp.put('efe', (select id from public.payment_methods where company_id = pg_temp.id('co') and code = 'EFE'));
select pg_temp.put('c1', (select id from public.registers where company_id = pg_temp.id('co') and code = 'CAJA1'));
select public.add_member(pg_temp.id('co'), '12000000-0000-0000-0000-000000000002', (select id from public.roles where company_id = pg_temp.id('co') and code = 'cajero'), true, null);
select public.add_member(pg_temp.id('co'), '13000000-0000-0000-0000-000000000003', (select id from public.roles where company_id = pg_temp.id('co') and code = 'supervisor'), true, null);
select public.add_member(pg_temp.id('co'), '15000000-0000-0000-0000-000000000005', (select id from public.roles where company_id = pg_temp.id('co') and code = 'admin_empresa'), true, null);
select pg_temp.put('cl', (public.save_product(pg_temp.id('co'), jsonb_build_object('code', 'CLAVO', 'name', 'Clavo 2"',
  'unit_id', (select id from public.product_units where company_id = pg_temp.id('co') and code = 'UND'),
  'prices', jsonb_build_array(jsonb_build_object('price_list_id', (select id from public.price_lists where company_id = pg_temp.id('co') and position = 1), 'price', 10))))->>'id')::uuid);
select public.post_inventory_document(pg_temp.id('co'), jsonb_build_object('doc_type', 'entrada', 'warehouse_id', pg_temp.id('wh'), 'reason', 'inventario_inicial',
  'lines', jsonb_build_array(jsonb_build_object('product_id', pg_temp.id('cl'), 'quantity', 100, 'unit_cost', 2))));

-- Venta de 3 clavos y devolución de 1
select public.open_cash_session(pg_temp.id('c1'), 0);
select pg_temp.put('v1', (public.create_sale(pg_temp.id('co'), jsonb_build_object('lines', jsonb_build_array(jsonb_build_object('product_id', pg_temp.id('cl'), 'quantity', 3)),
  'payments', jsonb_build_array(jsonb_build_object('method_id', pg_temp.id('efe'), 'amount', 30))))->>'id')::uuid);
select public.create_sale_return(jsonb_build_object('sale_id', pg_temp.id('v1'), 'reason', 'Sobró', 'restock', true,
  'lines', jsonb_build_array(jsonb_build_object('sale_item_id', (select id from public.sale_items where sale_id = pg_temp.id('v1')), 'quantity', 1))));
-- Venta anulada: no debe contar
select pg_temp.put('v2', (public.create_sale(pg_temp.id('co'), jsonb_build_object('lines', jsonb_build_array(jsonb_build_object('product_id', pg_temp.id('cl'), 'quantity', 5)),
  'payments', jsonb_build_array(jsonb_build_object('method_id', pg_temp.id('efe'), 'amount', 50))))->>'id')::uuid);
select public.void_sale(pg_temp.id('v2'), 'Error de captura');
-- Gasto e ingreso
select public.register_finance_entry(pg_temp.id('co'), jsonb_build_object('kind', 'gasto', 'amount', 5, 'method_id', pg_temp.id('efe'), 'description', 'Recibo de agua',
  'category_id', (select id from public.finance_categories where company_id = pg_temp.id('co') and name = 'Agua')));
select public.register_finance_entry(pg_temp.id('co'), jsonb_build_object('kind', 'ingreso', 'amount', 3, 'method_id', pg_temp.id('efe'), 'description', 'Intereses ganados',
  'category_id', (select id from public.finance_categories where company_id = pg_temp.id('co') and name = 'Intereses')));

create temp table exp as
  select round(line_subtotal * 2 / 3, 2) as revenue, round(tax_amount * 2 / 3, 2) as tax, round(line_total * 2 / 3, 2) as total
    from public.sale_items where sale_id = (select id from k where name = 'v1');
grant select on exp to authenticated;

-- Productos vendidos
create temp table r1 as select public.report_sales_by_product(pg_temp.id('co'), app.company_today(pg_temp.id('co')) - 1, app.company_today(pg_temp.id('co'))) as r;
grant select on r1 to authenticated;
select pg_temp.check((select jsonb_array_length(r->'rows') from r1) = 1, 'Un producto vendido (la venta anulada no cuenta)');
select pg_temp.check((select (r->'rows'->0->>'net_qty')::numeric from r1) = 2 and (select (r->'rows'->0->>'returned')::numeric from r1) = 1, 'Cantidad neta descuenta la devolución');
select pg_temp.check((select (r->'totals'->>'revenue')::numeric from r1) = (select revenue from exp), 'Venta neta sin IVA cuadra con los renglones');
select pg_temp.check((select (r->'totals'->>'total')::numeric from r1) = 20, 'Total con IVA neto de devolución = 20');
select pg_temp.check((select (r->'totals'->>'cost')::numeric from r1) = 4, 'Costo de lo vendido = 2 x 2');
select pg_temp.check((select (r->'totals'->>'profit')::numeric from r1) = (select revenue - 4 from exp), 'Utilidad = venta neta - costo');

-- Resumen por día, cajero y categoría cuadran con el total
select pg_temp.check((public.report_sales_summary(pg_temp.id('co'), app.company_today(pg_temp.id('co')), app.company_today(pg_temp.id('co')), null, 'day')->'totals'->>'revenue')::numeric
  = (select revenue from exp), 'Resumen diario cuadra');
select pg_temp.check((public.report_sales_summary(pg_temp.id('co'), app.company_today(pg_temp.id('co')), app.company_today(pg_temp.id('co')), null, 'user')->'rows'->0->>'label') = 'Dueño Reportes', 'Resumen por usuario muestra nombre');
select pg_temp.check((public.report_sales_summary(pg_temp.id('co'), app.company_today(pg_temp.id('co')), app.company_today(pg_temp.id('co')), null, 'category')->'rows'->0->>'label') = 'Sin categoría', 'Resumen por categoría');
select pg_temp.expect_error($$select public.report_sales_summary(pg_temp.id('co'), current_date, current_date, null, 'x; drop table')$$, 'agrupación inventada');
select pg_temp.expect_error($$select public.report_sales_by_product(pg_temp.id('co'), current_date, current_date - 1)$$, 'rango invertido');
select pg_temp.expect_error($$select public.report_sales_by_product(pg_temp.id('co'), current_date - 1000, current_date)$$, 'rango mayor a dos años');

-- Estado de resultados
create temp table r2 as select public.report_profit(pg_temp.id('co'), app.company_today(pg_temp.id('co')), app.company_today(pg_temp.id('co'))) as r;
grant select on r2 to authenticated;
select pg_temp.check((select (r->>'net_sales')::numeric from r2) = (select revenue from exp), 'Ventas netas en estado de resultados');
select pg_temp.check((select (r->>'gross_profit')::numeric from r2) = (select revenue - 4 from exp), 'Utilidad bruta');
select pg_temp.check((select (r->>'net_profit')::numeric from r2) = (select revenue - 4 + 3 - 5 from exp), 'Utilidad neta = bruta + ingresos - gastos');
select pg_temp.check((select r->'expenses_by_category'->0->>'category' from r2) = 'Agua', 'Gastos por categoría');
select pg_temp.check((select (r->'months'->0->>'net_profit')::numeric from r2) = (select (r->>'net_profit')::numeric from r2), 'Mensual cuadra con el total');

-- Inventario valorizado: 100 - 3 + 1 = 98 a costo 2
create temp table r3 as select public.report_inventory_value(pg_temp.id('co')) as r;
grant select on r3 to authenticated;
select pg_temp.check((select (r->'rows'->0->>'qty')::numeric from r3) = 98, 'Existencia valorizada');
select pg_temp.check((select (r->'totals'->>'cost_value')::numeric from r3) = 196 and (select (r->'totals'->>'retail_value')::numeric from r3) = 980, 'Valor a costo y a precio');

-- Supervisor: ve ventas pero no costos ni estado de resultados
select pg_temp.login('13000000-0000-0000-0000-000000000003');
select pg_temp.check((public.report_sales_by_product(pg_temp.id('co'), app.company_today(pg_temp.id('co')), app.company_today(pg_temp.id('co')))->'totals'->>'cost') is null, 'Supervisor no ve costos');
select pg_temp.check((public.report_sales_by_product(pg_temp.id('co'), app.company_today(pg_temp.id('co')), app.company_today(pg_temp.id('co')))->'rows'->0->>'profit') is null, 'Supervisor no ve utilidad por producto');
select pg_temp.check((public.report_inventory_value(pg_temp.id('co'))->'totals'->>'cost_value') is null, 'Supervisor no ve valor a costo');
select pg_temp.expect_error($$select public.report_profit(pg_temp.id('co'), current_date, current_date)$$, 'supervisor ve estado de resultados');

-- Cajero: sin reportes
select pg_temp.login('12000000-0000-0000-0000-000000000002');
select pg_temp.expect_error($$select public.report_sales_by_product(pg_temp.id('co'), current_date, current_date)$$, 'cajero ve productos vendidos');
select pg_temp.expect_error($$select public.report_sales_summary(pg_temp.id('co'), current_date, current_date)$$, 'cajero ve resumen de ventas');
select pg_temp.expect_error($$select public.report_inventory_value(pg_temp.id('co'))$$, 'cajero ve inventario valorizado');
select pg_temp.expect_error($$select app.report_sale_lines(pg_temp.id('co'), current_date, current_date, null)$$, 'llamar la función interna de reportes');

-- Respaldo
select pg_temp.login('15000000-0000-0000-0000-000000000005');
select pg_temp.expect_denied($$select public.backup_start(pg_temp.id('co'))$$, 'administrador de empresa genera respaldo');
select pg_temp.expect_error($$select public.backup_table(pg_temp.id('co'), 'sales')$$, 'administrador descarga tabla');
select pg_temp.login('11000000-0000-0000-0000-000000000001');
create temp table r4 as select public.backup_start(pg_temp.id('co')) as r;
grant select on r4 to authenticated;
select pg_temp.check((select (r->>'ok')::boolean from r4), 'Dueño inicia respaldo');
select pg_temp.check((select (e->>'rows')::int from r4, jsonb_array_elements(r->'tables') e where e->>'table' = 'sales') = 2, 'Respaldo cuenta las ventas');
select pg_temp.check(exists (select 1 from r4, jsonb_array_elements(r->'tables') e where e->>'table' = 'audit_logs'), 'Respaldo incluye bitácora');
select pg_temp.check(not exists (select 1 from r4, jsonb_array_elements(r->'tables') e where e->>'table' in ('permissions','profiles')), 'Respaldo excluye tablas globales');
select pg_temp.check(jsonb_array_length(public.backup_table(pg_temp.id('co'), 'sales')->'rows') = 2, 'Descarga de ventas');
select pg_temp.check(jsonb_array_length(public.backup_table(pg_temp.id('co'), 'sales', 1, 1)->'rows') = 1, 'Paginación del respaldo');
select pg_temp.check((public.backup_table(pg_temp.id('co'), 'companies')->'rows'->0->>'id')::uuid = pg_temp.id('co'), 'Respaldo de la empresa');
select pg_temp.expect_error($$select public.backup_table(pg_temp.id('co'), 'permissions')$$, 'respaldar tabla global');
select pg_temp.expect_error($$select public.backup_table(pg_temp.id('co'), 'sales where true; --')$$, 'inyección en nombre de tabla');
select pg_temp.expect_error($$select public.backup_table(pg_temp.id('co'), 'sales', 0, 100000)$$, 'página demasiado grande');
reset role;
select pg_temp.check((select count(*) from public.audit_logs where company_id = pg_temp.id('co') and action = 'respaldo_generado') = 1, 'Respaldo registrado en bitácora');
select pg_temp.check((select count(*) from public.audit_logs where company_id = pg_temp.id('co') and action = 'permiso_denegado' and module = 'sistema') = 1, 'Intento denegado de respaldo registrado');
set role authenticated;

-- Aislamiento entre empresas
select pg_temp.login('14000000-0000-0000-0000-000000000004');
select pg_temp.put('co2', public.create_company('Otra Ferretería'));
select pg_temp.expect_error($$select public.report_sales_by_product(pg_temp.id('co'), current_date, current_date)$$, 'otra empresa ve ventas ajenas');
select pg_temp.expect_error($$select public.report_profit(pg_temp.id('co'), current_date, current_date)$$, 'otra empresa ve utilidad ajena');
select pg_temp.expect_denied($$select public.backup_start(pg_temp.id('co'))$$, 'otra empresa respalda datos ajenos');
select pg_temp.expect_error($$select public.backup_table(pg_temp.id('co'), 'sales')$$, 'otra empresa descarga ventas ajenas');
select pg_temp.check((public.report_sales_by_product(pg_temp.id('co2'), current_date - 1, current_date)->'totals'->>'revenue')::numeric = 0, 'Empresa nueva sin ventas');

select 'PRUEBAS FASE 5 (REPORTES Y RESPALDO) PASARON' as resultado;
