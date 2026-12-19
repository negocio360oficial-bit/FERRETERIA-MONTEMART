-- Servidor de la tienda (etapa 3): recuperación después de restaurar un respaldo.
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
grant all on k to authenticated, anon;
grant execute on all functions in schema pg_temp to authenticated, anon;

insert into auth.users(id, email, raw_user_meta_data, encrypted_password) values
 ('a1800000-0000-0000-0000-000000000001','duena.recup@test.local','{"full_name":"Dueña"}', '$2a$10$x');
set role authenticated;
select pg_temp.login('a1800000-0000-0000-0000-000000000001');
select pg_temp.put('co', public.create_company('Tienda Recuperación')::text);
select pg_temp.put('code', public.sync_link_create(pg_temp.get('co')::uuid, 'Servidor recup')->>'code');
reset role;
set role anon;
select pg_temp.login(null);
select pg_temp.put('token', public.sync_link_claim(pg_temp.get('code'))->>'token');
select pg_temp.put('cursor', public.sync_start(pg_temp.get('token'))->>'cursor');
select pg_temp.check((public.sync_node_status(pg_temp.get('token'))->>'push_local_id')::bigint = 0, 'Al inicio la nube no ha recibido nada del servidor');

-- La tienda envía los cambios 41 y 42.
select pg_temp.put('c1', gen_random_uuid()::text);
select pg_temp.put('c2', gen_random_uuid()::text);
select public.sync_push(pg_temp.get('token'), jsonb_build_array(
  jsonb_build_object('id', 41, 'tabla', 'customers', 'op', 'I', 'pk', jsonb_build_object('id', pg_temp.get('c1')),
    'fila', jsonb_build_object('id', pg_temp.get('c1'), 'company_id', pg_temp.get('co'), 'name', 'Cliente antes del respaldo')),
  jsonb_build_object('id', 42, 'tabla', 'customers', 'op', 'I', 'pk', jsonb_build_object('id', pg_temp.get('c2')),
    'fila', jsonb_build_object('id', pg_temp.get('c2'), 'company_id', pg_temp.get('co'), 'name', 'Cliente después del respaldo'))));
select pg_temp.check((public.sync_node_status(pg_temp.get('token'))->>'push_local_id')::bigint = 42, 'La nube recuerda el último cambio recibido del servidor');
-- Un lote con número menor no lo hace retroceder.
select public.sync_push(pg_temp.get('token'), jsonb_build_array(
  jsonb_build_object('id', 7, 'tabla', 'customers', 'op', 'U', 'pk', jsonb_build_object('id', pg_temp.get('c1')),
    'fila', jsonb_build_object('id', pg_temp.get('c1'), 'company_id', pg_temp.get('co'), 'name', 'Cliente antes del respaldo'))));
select pg_temp.check((public.sync_node_status(pg_temp.get('token'))->>'push_local_id')::bigint = 42, 'El número recordado nunca retrocede');

-- Normalmente lo enviado no regresa; en recuperación sí.
select pg_temp.check(not exists (select 1 from jsonb_array_elements(public.sync_pull(pg_temp.get('token'), pg_temp.get('cursor')::bigint)->'changes') c
   where c->'pk'->>'id' = pg_temp.get('c2')), 'Sin recuperación lo enviado no regresa');
select pg_temp.check(exists (select 1 from jsonb_array_elements(public.sync_pull(pg_temp.get('token'), pg_temp.get('cursor')::bigint, 500, true)->'changes') c
   where c->'pk'->>'id' = pg_temp.get('c2') and c->'fila'->>'name' = 'Cliente después del respaldo'), 'En recuperación la tienda vuelve a recibir lo que había enviado');
select pg_temp.check(not exists (select 1 from jsonb_array_elements(public.sync_pull(pg_temp.get('token'), 0, 1000, true)->'changes') c
   where c->'fila'->>'company_id' is not null and c->'fila'->>'company_id' <> pg_temp.get('co')), 'La recuperación tampoco trae datos de otra empresa');
reset role;
select pg_temp.check(not exists (select 1 from pg_proc where proname = 'sync_pull' and pronargs = 3), 'No queda la versión anterior de sync_pull');
do $$ begin raise notice 'PRUEBAS SERVIDOR LOCAL (RECUPERACIÓN) PASARON'; end $$;
