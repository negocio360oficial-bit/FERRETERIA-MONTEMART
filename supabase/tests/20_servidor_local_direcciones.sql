-- Servidor de la tienda: direcciones en la red del local para que las cajas lo encuentren.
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
 ('d2500000-0000-0000-0000-000000000001','duena.dir@test.local','{"full_name":"Dueña"}', '$2a$10$x'),
 ('d2500000-0000-0000-0000-000000000002','ajeno.dir@test.local','{"full_name":"Ajeno"}', '$2a$10$x');
set role authenticated;
select pg_temp.login('d2500000-0000-0000-0000-000000000001');
select pg_temp.put('co', public.create_company('Tienda Direcciones')::text);
select pg_temp.check(public.sync_store_status(pg_temp.get('co')::uuid) = '{"activo": false}'::jsonb, 'Sin servidor, la nube indica que no hay servidor de la tienda');
select pg_temp.put('code', public.sync_link_create(pg_temp.get('co')::uuid, 'Servidor dir')->>'code');
reset role;
set role anon;
select pg_temp.login(null);
select pg_temp.put('token', public.sync_link_claim(pg_temp.get('code'))->>'token');

do $$ begin
  perform public.sync_report_urls(repeat('z', 64), array['http://192.168.1.10:8080']);
  raise exception 'FALLO: token falso aceptado';
exception when insufficient_privilege then raise notice 'OK: Un token falso no puede informar direcciones';
end $$;
select pg_temp.check(public.sync_report_urls(pg_temp.get('token'), array[
    'http://192.168.1.10:8080', 'https://192.168.1.10:8080', 'http://evil.example.com:8080', 'http://8.8.8.8:8080',
    'http://172.32.0.1:8080', 'http://192.168.1.10:8080/x', 'http://10.0.0.5:8080', 'http://192.168.1.10:8080',
    'http://172.20.1.2:8080', 'http://192.168.0.2:8080', 'http://192.168.0.3:8080'])->'direcciones'
  = '["http://192.168.1.10:8080", "http://10.0.0.5:8080", "http://172.20.1.2:8080", "http://192.168.0.2:8080"]'::jsonb,
  'Solo se guardan direcciones http de la red local (sin repetir, máximo 4, en orden)');
reset role;

set role authenticated;
select pg_temp.login('d2500000-0000-0000-0000-000000000001');
select pg_temp.check(public.sync_store_status(pg_temp.get('co')::uuid)->'direcciones'->>0 = 'http://192.168.1.10:8080',
  'La nube da la dirección del servidor a los miembros de la empresa');
select pg_temp.login('d2500000-0000-0000-0000-000000000002');
select pg_temp.check(public.sync_store_status(pg_temp.get('co')::uuid) = '{"activo": false}'::jsonb,
  'Quien no es de la empresa no ve las direcciones');
reset role;
set role anon;
do $$ begin
  perform public.sync_store_status(pg_temp.get('co')::uuid);
  raise exception 'FALLO: anon pudo consultar';
exception when insufficient_privilege then raise notice 'OK: Sin sesión no se consulta el estado del servidor';
end $$;
reset role;

do $$ begin raise notice 'PRUEBAS SERVIDOR LOCAL (DIRECCIONES) PASARON'; end $$;
