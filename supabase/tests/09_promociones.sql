-- Pruebas de la Fase 4 (módulo 5): promociones.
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
 ('91000000-0000-0000-0000-000000000001','dueno.promo@test.local','{"full_name":"Dueño"}'),
 ('92000000-0000-0000-0000-000000000002','cajero.promo@test.local','{"full_name":"Cajero"}'),
 ('94000000-0000-0000-0000-000000000004','otra.promo@test.local','{"full_name":"Otra"}');
set role authenticated;

select pg_temp.login('91000000-0000-0000-0000-000000000001');
select pg_temp.put('co', public.create_company('Promociones Pruebas'));
select pg_temp.put('efe', (select id from public.payment_methods where company_id = pg_temp.id('co') and code = 'EFE'));
select pg_temp.put('c1', (select id from public.registers where company_id = pg_temp.id('co') and code = 'CAJA1'));
select public.add_member(pg_temp.id('co'), '92000000-0000-0000-0000-000000000002', (select id from public.roles where company_id = pg_temp.id('co') and code = 'cajero'), true, null);
select pg_temp.put('cl', (public.save_product(pg_temp.id('co'), jsonb_build_object('code', 'CLAVO', 'name', 'Clavo 2"', 'is_service', true,
  'unit_id', (select id from public.product_units where company_id = pg_temp.id('co') and code = 'UND'),
  'prices', jsonb_build_array(jsonb_build_object('price_list_id', (select id from public.price_lists where company_id = pg_temp.id('co') and position = 1), 'price', 10))))->>'id')::uuid);
create or replace function pg_temp.price(p_qty numeric) returns numeric language sql as $$
  select ((public.preview_sale(pg_temp.id('co'), jsonb_build_array(jsonb_build_object('product_id', pg_temp.id('cl'), 'quantity', p_qty)), 1)->'lines'->0)->>'unit_price')::numeric $$;
grant execute on function pg_temp.price(numeric) to authenticated;
select pg_temp.check(pg_temp.price(1) = 10, 'Precio normal sin promoción');

-- Validaciones
select pg_temp.expect_error($$select public.save_promotion(pg_temp.id('co'), jsonb_build_object('product_id', pg_temp.id('cl'), 'name', 'Cara', 'promo_price', 12, 'starts_on', app.company_today(pg_temp.id('co')), 'ends_on', app.company_today(pg_temp.id('co')) + 5))$$, 'promoción más cara que la lista');
select pg_temp.expect_error($$select public.save_promotion(pg_temp.id('co'), jsonb_build_object('product_id', pg_temp.id('cl'), 'name', 'Fechas', 'promo_price', 8, 'starts_on', app.company_today(pg_temp.id('co')), 'ends_on', app.company_today(pg_temp.id('co')) - 1))$$, 'fechas invertidas');
select pg_temp.expect_error($$select public.save_promotion(pg_temp.id('co'), jsonb_build_object('product_id', pg_temp.id('cl'), 'name', 'Media', 'promo_price', 8, 'min_qty', 1.5, 'starts_on', app.company_today(pg_temp.id('co')), 'ends_on', app.company_today(pg_temp.id('co')) + 5))$$, 'cantidad mínima fraccionaria en unidades');
select pg_temp.expect_error($$insert into public.promotions(company_id, product_id, name, promo_price, starts_on, ends_on, created_by) values (pg_temp.id('co'), pg_temp.id('cl'), 'Directa', 1, current_date, current_date, auth.uid())$$, 'insertar promoción directo');

select pg_temp.put('p1', (public.save_promotion(pg_temp.id('co'), jsonb_build_object('product_id', pg_temp.id('cl'), 'name', 'Clavos de diciembre', 'promo_price', 9,
  'starts_on', app.company_today(pg_temp.id('co')), 'ends_on', app.company_today(pg_temp.id('co')) + 10))->>'id')::uuid);
select pg_temp.put('p2', (public.save_promotion(pg_temp.id('co'), jsonb_build_object('product_id', pg_temp.id('cl'), 'name', 'Mayoreo clavos', 'promo_price', 7, 'min_qty', 100,
  'price_list_position', 1, 'starts_on', app.company_today(pg_temp.id('co')), 'ends_on', app.company_today(pg_temp.id('co')) + 10))->>'id')::uuid);
select public.save_promotion(pg_temp.id('co'), jsonb_build_object('product_id', pg_temp.id('cl'), 'name', 'Futura', 'promo_price', 1,
  'starts_on', app.company_today(pg_temp.id('co')) + 20, 'ends_on', app.company_today(pg_temp.id('co')) + 30));
select pg_temp.check(pg_temp.price(1) = 9, 'Promoción vigente aplicada');
select pg_temp.check(pg_temp.price(100) = 7, 'Promoción por cantidad gana el precio menor');
select pg_temp.check((select count(*) from public.active_promotions(pg_temp.id('co'), array[pg_temp.id('cl')], 1)) = 2, 'POS recibe solo promociones vigentes');

-- Venta del cajero (sin permiso de cambiar precio) usa la promoción
select pg_temp.login('92000000-0000-0000-0000-000000000002');
select pg_temp.expect_denied($$select public.save_promotion(pg_temp.id('co'), jsonb_build_object('product_id', pg_temp.id('cl'), 'name', 'Del cajero', 'promo_price', 1, 'starts_on', app.company_today(pg_temp.id('co')), 'ends_on', app.company_today(pg_temp.id('co')) + 1))$$, 'cajero crea promoción');
select public.open_cash_session(pg_temp.id('c1'), 0);
select pg_temp.put('v1', (public.create_sale(pg_temp.id('co'), jsonb_build_object('lines', jsonb_build_array(jsonb_build_object('product_id', pg_temp.id('cl'), 'quantity', 2)),
  'payments', jsonb_build_array(jsonb_build_object('method_id', pg_temp.id('efe'), 'amount', 18))))->>'id')::uuid);
select pg_temp.check((select total from public.sales where id = pg_temp.id('v1')) = 18, 'Venta cobrada con precio promocional');
select pg_temp.expect_error($$select public.create_sale(pg_temp.id('co'), jsonb_build_object('lines', jsonb_build_array(jsonb_build_object('product_id', pg_temp.id('cl'), 'quantity', 1, 'unit_price', 10)), 'payments', jsonb_build_array(jsonb_build_object('method_id', pg_temp.id('efe'), 'amount', 10))))$$, 'cajero cobra precio distinto al promocional');

-- Desactivar
select pg_temp.login('91000000-0000-0000-0000-000000000001');
select public.save_promotion(pg_temp.id('co'), jsonb_build_object('id', pg_temp.id('p1'), 'product_id', pg_temp.id('cl'), 'name', 'Clavos de diciembre', 'promo_price', 9,
  'starts_on', app.company_today(pg_temp.id('co')), 'ends_on', app.company_today(pg_temp.id('co')) + 10, 'status', 'inactivo'));
select pg_temp.check(pg_temp.price(1) = 10, 'Promoción desactivada ya no aplica');
reset role;
select pg_temp.expect_error($$delete from public.promotions where id = pg_temp.id('p1')$$, 'borrar promoción');
select pg_temp.check(exists (select 1 from public.audit_logs where company_id = pg_temp.id('co') and action = 'promocion_modificada'), 'Cambio de promoción en bitácora');
set role authenticated;

-- Aislamiento
select pg_temp.login('94000000-0000-0000-0000-000000000004');
select pg_temp.put('co2', public.create_company('Otra Promo'));
select pg_temp.check((select count(*) from public.promotions) = 0, 'Otra empresa no ve promociones');
select pg_temp.expect_denied($$select public.save_promotion(pg_temp.id('co'), jsonb_build_object('product_id', pg_temp.id('cl'), 'name', 'Ajena', 'promo_price', 1, 'starts_on', app.company_today(pg_temp.id('co')), 'ends_on', app.company_today(pg_temp.id('co')) + 1))$$, 'otra empresa crea promoción');
select pg_temp.expect_error($$select * from public.active_promotions(pg_temp.id('co'), array[pg_temp.id('cl')], 1)$$, 'otra empresa consulta promociones');

\echo 'TODAS LAS PRUEBAS DE PROMOCIONES PASARON'
