-- Servidor de la tienda: verificación de fotos que sube la tienda a la nube.
\set ON_ERROR_STOP 1

create or replace function pg_temp.login(p_user uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce(p_user::text, ''), false); end $$;
create or replace function pg_temp.check(p_ok boolean, p_label text) returns void language plpgsql as $$
begin
  if not coalesce(p_ok, false) then raise exception 'FALLO: %', p_label; end if;
  raise notice 'OK: %', p_label;
end $$;
create temp table k (name text primary key, v text);
create or replace function pg_temp.put(p text, v text) returns void language sql as $$
  insert into k values (p, v) on conflict (name) do update set v = excluded.v $$;
create or replace function pg_temp.get(p text) returns text language sql as $$ select v from k where name = p $$;
grant all on k to authenticated, anon, service_role;
grant execute on all functions in schema pg_temp to authenticated, anon, service_role;

insert into auth.users(id, email, raw_user_meta_data, encrypted_password) values
 ('a1900000-0000-0000-0000-000000000001','duena.fotos@test.local','{"full_name":"Dueña"}', '$2a$10$x');
set role authenticated;
select pg_temp.login('a1900000-0000-0000-0000-000000000001');
select pg_temp.put('co', public.create_company('Tienda Fotos')::text);
select pg_temp.put('co2', public.create_company('Otra Tienda Fotos')::text);
select pg_temp.put('code', public.sync_link_create(pg_temp.get('co')::uuid, 'Servidor fotos')->>'code');
reset role;
set role anon;
select pg_temp.login(null);
select pg_temp.put('token', public.sync_link_claim(pg_temp.get('code'))->>'token');
reset role;

-- Productos (uno con foto nueva, otra foto vieja del mismo producto, y otro que usa una foto «vieja»).
select pg_temp.put('p1', gen_random_uuid()::text);
select pg_temp.put('p2', gen_random_uuid()::text);
insert into public.products(id, company_id, code, name, unit_id, image_url)
select pg_temp.get('p1')::uuid, c, 'FOTO1', 'Producto con foto', (select id from public.product_units where company_id = c and code = 'UND'),
       c::text || '/' || pg_temp.get('p1') || '-nueva.webp'
  from (select pg_temp.get('co')::uuid c) x;
insert into public.products(id, company_id, code, name, unit_id, image_url)
select pg_temp.get('p2')::uuid, c, 'FOTO2', 'Otro producto', (select id from public.product_units where company_id = c and code = 'UND'),
       c::text || '/' || pg_temp.get('p1') || '-compartida.webp'
  from (select pg_temp.get('co')::uuid c) x;
insert into storage.objects(bucket_id, name, created_at) values
 ('product-images', pg_temp.get('co') || '/' || pg_temp.get('p1') || '-vieja.webp', now() - interval '2 hours'),
 ('product-images', pg_temp.get('co') || '/' || pg_temp.get('p1') || '-reciente.webp', now()),
 ('product-images', pg_temp.get('co') || '/' || pg_temp.get('p1') || '-compartida.webp', now() - interval '2 hours'),
 ('product-images', pg_temp.get('co') || '/' || pg_temp.get('p1') || '-nueva.webp', now() - interval '2 hours'),
 ('product-images', pg_temp.get('co2') || '/' || pg_temp.get('p1') || '-ajena.webp', now() - interval '2 hours');

-- Solo la función de la nube (service_role) puede consultar.
set role anon;
do $$ begin
  perform public.sync_image_check(pg_temp.get('token'), 'x');
  raise exception 'FALLO: anon pudo usar sync_image_check';
exception when insufficient_privilege then raise notice 'OK: Sin sesión no se puede usar la verificación de fotos';
end $$;
reset role;
set role authenticated;
select pg_temp.login('a1900000-0000-0000-0000-000000000001');
do $$ begin
  perform public.sync_image_check(pg_temp.get('token'), 'x');
  raise exception 'FALLO: authenticated pudo usar sync_image_check';
exception when insufficient_privilege then raise notice 'OK: Un usuario con sesión tampoco puede usarla (solo la función de la nube)';
end $$;
reset role;

set role service_role;
do $$ begin
  perform public.sync_image_check(repeat('z', 64), pg_temp.get('co') || '/' || pg_temp.get('p1') || '-nueva.webp');
  raise exception 'FALLO: token falso aceptado';
exception when insufficient_privilege then raise notice 'OK: Un token falso se rechaza';
end $$;
select pg_temp.check(public.sync_image_check(pg_temp.get('token'), pg_temp.get('co2') || '/' || pg_temp.get('p1') || '-ajena.webp')->>'motivo' = 'ruta',
  'No se acepta una foto en la carpeta de otra empresa');
select pg_temp.check(public.sync_image_check(pg_temp.get('token'), pg_temp.get('co') || '/../' || pg_temp.get('co2') || '/x.webp')->>'motivo' = 'ruta',
  'No se acepta una ruta con «..»');
select pg_temp.check(public.sync_image_check(pg_temp.get('token'), pg_temp.get('co') || '/' || pg_temp.get('p1') || '-nueva.exe')->>'motivo' = 'ruta',
  'Solo se aceptan imágenes (webp, jpg, png)');
select pg_temp.check(public.sync_image_check(pg_temp.get('token'), pg_temp.get('co') || '/' || pg_temp.get('p1') || '-suelta.webp')->>'motivo' = 'sin_uso',
  'No se acepta una foto que ningún producto usa');
select pg_temp.put('r', public.sync_image_check(pg_temp.get('token'), pg_temp.get('co') || '/' || pg_temp.get('p1') || '-nueva.webp')::text);
select pg_temp.check((pg_temp.get('r')::jsonb->>'ok')::boolean and pg_temp.get('r')::jsonb->>'producto' = pg_temp.get('p1'),
  'Se acepta la foto que usa un producto de la empresa');
select pg_temp.check(pg_temp.get('r')::jsonb->'obsoletas' = jsonb_build_array(pg_temp.get('co') || '/' || pg_temp.get('p1') || '-vieja.webp'),
  'Solo se borra la foto vieja del producto (no la reciente, ni la que usa otro producto, ni la de otra empresa)');
reset role;

-- Servidor revocado: ya no sube fotos.
update app.sync_nodes set status = 'revocado' where company_id = pg_temp.get('co')::uuid;
set role service_role;
do $$ begin
  perform public.sync_image_check(pg_temp.get('token'), pg_temp.get('co') || '/' || pg_temp.get('p1') || '-nueva.webp');
  raise exception 'FALLO: servidor revocado aceptado';
exception when insufficient_privilege then raise notice 'OK: Un servidor revocado ya no puede subir fotos';
end $$;
reset role;

do $$ begin raise notice 'PRUEBAS SERVIDOR LOCAL (FOTOS) PASARON'; end $$;
