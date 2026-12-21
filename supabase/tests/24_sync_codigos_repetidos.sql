-- Varias computadoras (etapa 4): el mismo código creado sin conexión en dos computadoras
-- se resuelve solo y de la misma forma en todas las bases (gana el id menor), con aviso.
\set ON_ERROR_STOP 1

create or replace function pg_temp.login(p_user uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce(p_user::text, ''), false); end $$;
create or replace function pg_temp.check(p_ok boolean, p_label text) returns void language plpgsql as $$
begin
  if not coalesce(p_ok, false) then raise exception 'FALLO: %', p_label; end if;
  raise notice 'OK: %', p_label;
end $$;
create or replace function pg_temp.expect_error(p_sql text, p_label text, p_like text default '%') returns void language plpgsql as $$
begin
  begin execute p_sql; exception when others then
    if sqlerrm not like p_like then raise exception 'FALLO: % (error inesperado: %)', p_label, sqlerrm; end if;
    raise notice 'OK (bloqueado): % -> %', p_label, sqlerrm; return;
  end;
  raise exception 'FALLO: se permitió %', p_label;
end $$;
create temp table k (name text primary key, v text);
create or replace function pg_temp.put(p text, v text) returns void language sql as $$
  insert into k values (p, v) on conflict (name) do update set v = excluded.v $$;
create or replace function pg_temp.get(p text) returns text language sql as $$ select v from k where name = p $$;

insert into auth.users(id, email, raw_user_meta_data, encrypted_password) values
 ('d2400000-0000-0000-0000-000000000101','duena.codigos@test.local','{"full_name":"Dueña"}', '$2a$10$x'),
 ('d2400000-0000-0000-0000-000000000102','cajera.codigos@test.local','{"full_name":"Cajera"}', '$2a$10$x');
grant all on k to authenticated, anon;
grant execute on all functions in schema pg_temp to authenticated, anon;
set role authenticated;
select pg_temp.login('d2400000-0000-0000-0000-000000000101');
select pg_temp.put('co', public.create_company('Tienda Códigos')::text);
reset role;
select public.add_member(pg_temp.get('co')::uuid, 'd2400000-0000-0000-0000-000000000102',
  (select id from public.roles where company_id = pg_temp.get('co')::uuid and code = 'cajero'), true, null)
  from (select pg_temp.login('d2400000-0000-0000-0000-000000000101')) x;
select pg_temp.put('unit', (select id::text from public.product_units where company_id = pg_temp.get('co')::uuid and code = 'UND'));
select pg_temp.put('wh', (select w.id::text from public.warehouses w join public.branches b on b.id = w.branch_id
  where b.company_id = pg_temp.get('co')::uuid and w.is_default));

-- Dos productos «TAL» creados sin conexión, uno en cada computadora (ids fijos: el «...a1» es menor).
create or replace function pg_temp.prod(p_id text, p_name text) returns jsonb language sql as $$
  select jsonb_build_object('id', p_id, 'company_id', pg_temp.get('co'), 'code', 'TAL', 'name', p_name,
    'unit_id', pg_temp.get('unit'), 'status', 'activo') $$;
create or replace function pg_temp.mov(p_id text, p_prod text, p_qty numeric) returns jsonb language sql as $$
  select jsonb_build_object('id', p_id::bigint, 'company_id', pg_temp.get('co'), 'warehouse_id', pg_temp.get('wh'), 'branch_id', (select branch_id from public.warehouses where id = pg_temp.get('wh')::uuid),
    'product_id', p_prod, 'movement_type', 'entrada', 'quantity', p_qty, 'qty_before', 0, 'qty_after', p_qty, 'unit_cost', 1, 'created_at', now()) $$;
create or replace function pg_temp.aplicar(t text, r jsonb) returns void language plpgsql as $$
begin
  perform set_config('app.sync_apply', 'on', true);
  perform app.sync_apply_change(t, 'I', null, r);
  perform set_config('app.sync_apply', '', true);
end $$;
create or replace function pg_temp.huella() returns text language sql as $$
  select string_agg(id || '=' || code, ',' order by id) from public.products where company_id = pg_temp.get('co')::uuid and code like 'TAL%' $$;

grant all on k to authenticated, anon;
grant execute on all functions in schema pg_temp to authenticated, anon;

-- Orden 1: llega primero el de id MAYOR, después el menor (el que ya estaba pierde el código).
begin;
select pg_temp.aplicar('products', pg_temp.prod('d2400000-0000-0000-0000-0000000000b2', 'Tal de la computadora 2'));
select pg_temp.aplicar('inventory_movements', pg_temp.mov('924000000002', 'd2400000-0000-0000-0000-0000000000b2', 5));
select pg_temp.aplicar('products', pg_temp.prod('d2400000-0000-0000-0000-0000000000a1', 'Tal de la computadora 1'));
select pg_temp.aplicar('inventory_movements', pg_temp.mov('924000000001', 'd2400000-0000-0000-0000-0000000000a1', 3));
select pg_temp.put('h1', pg_temp.huella());
select pg_temp.check((select code from public.products where id = 'd2400000-0000-0000-0000-0000000000a1') = 'TAL'
  and (select code from public.products where id = 'd2400000-0000-0000-0000-0000000000b2') = 'TAL-D240',
  'El mismo código creado en dos computadoras no traba la sincronización: el id menor se queda con «TAL», el otro pasa a «TAL-D240»');
select pg_temp.check((select quantity from public.inventory_stock where product_id = 'd2400000-0000-0000-0000-0000000000b2') = 5
  and (select quantity from public.inventory_stock where product_id = 'd2400000-0000-0000-0000-0000000000a1') = 3,
  'Lo que depende de cada producto (sus movimientos) también llega');
select pg_temp.check(exists (select 1 from app.sync_avisos where tipo = 'codigo_repetido' and tabla = 'products'
  and ref_id = 'd2400000-0000-0000-0000-0000000000b2' and detalle ->> 'antes' = 'TAL' and detalle ->> 'ahora' = 'TAL-D240'),
  'Queda un aviso de código repetido para revisarlo');
-- Si el producto que perdió el código se vuelve a editar en su computadora (que aún no se enteró), sigue sin chocar.
select pg_temp.aplicar('products', pg_temp.prod('d2400000-0000-0000-0000-0000000000b2', 'Tal de la computadora 2 (precio nuevo)'));
select pg_temp.check((select code from public.products where id = 'd2400000-0000-0000-0000-0000000000b2') = 'TAL-D240'
  and pg_temp.huella() = pg_temp.get('h1'), 'Un cambio posterior del que perdió el código vuelve a quedar igual');
rollback;

-- Orden 2: al revés. Debe quedar exactamente igual.
begin;
select pg_temp.put('h1', (select 'd2400000-0000-0000-0000-0000000000a1=TAL,d2400000-0000-0000-0000-0000000000b2=TAL-D240'));
select pg_temp.aplicar('products', pg_temp.prod('d2400000-0000-0000-0000-0000000000a1', 'Tal de la computadora 1'));
select pg_temp.aplicar('products', pg_temp.prod('d2400000-0000-0000-0000-0000000000b2', 'Tal de la computadora 2'));
select pg_temp.check(pg_temp.huella() = pg_temp.get('h1'), 'En cualquier orden que lleguen, todas las bases quedan con los mismos códigos');

-- Cliente predeterminado marcado en dos computadoras: queda uno solo (el de id menor).
select pg_temp.aplicar('customers', (select to_jsonb(c) || jsonb_build_object('id', 'd2400000-0000-0000-0000-0000000000f1', 'code', 'CF2', 'is_default', true)
  from public.customers c where company_id = pg_temp.get('co')::uuid and is_default));
select pg_temp.check((select count(*) from public.customers where company_id = pg_temp.get('co')::uuid and is_default) = 1
  and (select is_default from public.customers where id = 'd2400000-0000-0000-0000-0000000000f1') =
      ('d2400000-0000-0000-0000-0000000000f1' < (select min(id::text) from public.customers where company_id = pg_temp.get('co')::uuid and id <> 'd2400000-0000-0000-0000-0000000000f1')),
  'Si dos computadoras marcan un cliente predeterminado distinto, queda uno solo');

-- Avisos visibles: con texto claro; solo quien administra la empresa los ve.
set role authenticated;
select pg_temp.login('d2400000-0000-0000-0000-000000000101');
select pg_temp.check(public.sync_avisos_list(pg_temp.get('co')::uuid) @> '[{"tipo": "codigo_repetido"}]'
  and (select bool_or(x ->> 'texto' like '%código de producto «TAL»%«TAL-D240»%') from jsonb_array_elements(public.sync_avisos_list(pg_temp.get('co')::uuid)) x),
  'La dueña ve el aviso con un texto que explica qué pasó');
select pg_temp.login('d2400000-0000-0000-0000-000000000102');
select pg_temp.check(public.sync_avisos_list(pg_temp.get('co')::uuid) = '[]'::jsonb, 'Una cajera no ve los avisos');
reset role;
select pg_temp.put('aviso', (select id::text from app.sync_avisos where tipo = 'codigo_repetido' and ref_id = 'd2400000-0000-0000-0000-0000000000b2'));
set role authenticated;
select pg_temp.check((public.sync_aviso_revisado(pg_temp.get('aviso')::bigint) ->> 'ok')::boolean is false, 'Una cajera no puede dar por revisado un aviso');
select pg_temp.login('d2400000-0000-0000-0000-000000000101');
select pg_temp.check((public.sync_aviso_revisado(pg_temp.get('aviso')::bigint) ->> 'ok')::boolean, 'La dueña da por revisado el aviso del código');
reset role;
select pg_temp.check(not exists (select 1 from app.sync_avisos where id = pg_temp.get('aviso')::bigint)
  and exists (select 1 from public.audit_logs where action = 'aviso_revisado' and entity_id = pg_temp.get('aviso')),
  'El aviso revisado se quita y queda en la bitácora');
rollback;

do $$ begin raise notice 'PRUEBAS DE CÓDIGOS REPETIDOS PASARON'; end $$;
