-- Programa único: la computadora principal se vincula con usuario y contraseña (sin código).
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
 ('d2600000-0000-0000-0000-000000000001','duena.auto@test.local','{"full_name":"Dueña"}', '$2a$10$x'),
 ('d2600000-0000-0000-0000-000000000002','cajera.auto@test.local','{"full_name":"Cajera"}', '$2a$10$x'),
 ('d2600000-0000-0000-0000-000000000003','ajeno.auto@test.local','{"full_name":"Ajeno"}', '$2a$10$x');
set role authenticated;
select pg_temp.login('d2600000-0000-0000-0000-000000000001');
select pg_temp.put('co', public.create_company('Tienda Automática')::text);
select public.add_member(pg_temp.get('co')::uuid, 'd2600000-0000-0000-0000-000000000002',
  (select id from public.roles where company_id = pg_temp.get('co')::uuid and code = 'vendedor'), true, '{}');

-- Una cajera no puede convertir su computadora en la principal.
select pg_temp.login('d2600000-0000-0000-0000-000000000002');
select pg_temp.check((public.sync_link_auto(pg_temp.get('co')::uuid, 'CAJA-1')->>'ok')::boolean = false,
  'Una cajera no puede configurar la computadora principal');
-- Alguien de otra empresa tampoco.
select pg_temp.login('d2600000-0000-0000-0000-000000000003');
select pg_temp.check((public.sync_link_auto(pg_temp.get('co')::uuid, 'INTRUSO')->>'ok')::boolean = false,
  'Quien no es de la empresa no puede vincular una computadora');
reset role;
select pg_temp.check((select count(*) from app.sync_nodes where company_id = pg_temp.get('co')::uuid) = 0,
  'Los intentos denegados no crean servidores');
select pg_temp.check((select count(*) from public.audit_logs where company_id = pg_temp.get('co')::uuid
   and action = 'permiso_denegado' and data->>'accion' = 'sync_link_auto') = 2,
  'Los intentos denegados quedan en la bitácora');

set role authenticated;
select pg_temp.login('d2600000-0000-0000-0000-000000000001');
select pg_temp.put('r1', public.sync_link_auto(pg_temp.get('co')::uuid, 'PC-PRINCIPAL')::text);
select pg_temp.check((pg_temp.get('r1')::jsonb->>'ok')::boolean and length(pg_temp.get('r1')::jsonb->>'token') >= 64
  and pg_temp.get('r1')::jsonb->>'company_id' = pg_temp.get('co') and (pg_temp.get('r1')::jsonb->>'id_base')::bigint >= 1000000000000,
  'La dueña vincula la principal con su usuario y recibe el token del servidor');

select pg_temp.put('r2', public.sync_link_auto(pg_temp.get('co')::uuid, 'OTRA-PC')::text);
select pg_temp.check((pg_temp.get('r2')::jsonb->>'ok')::boolean and (pg_temp.get('r2')::jsonb->>'numero')::int = 2
  and (pg_temp.get('r1')::jsonb->>'numero')::int = 1
  and (pg_temp.get('r2')::jsonb->>'id_base')::bigint <> (pg_temp.get('r1')::jsonb->>'id_base')::bigint,
  'Varias computadoras: otra computadora se suma con su número (2) y su propio rango de identificadores');
reset role;
select pg_temp.check((select count(*) from app.sync_nodes where company_id = pg_temp.get('co')::uuid and status = 'activo') = 2,
  'Las dos computadoras quedan activas a la vez');
set role anon;
select pg_temp.login(null);
select pg_temp.check((public.sync_start(pg_temp.get('r1')::jsonb->>'token')->>'numero')::int = 1
  and (public.sync_node_status(pg_temp.get('r2')::jsonb->>'token')->>'numero')::int = 2, 'Cada computadora sabe su número');
reset role;

set role authenticated;
select pg_temp.login('d2600000-0000-0000-0000-000000000001');
select pg_temp.put('r2b', public.sync_link_auto(pg_temp.get('co')::uuid, 'pc-principal')::text);
select pg_temp.check(pg_temp.get('r2b')::jsonb->>'code' = 'ya_hay_principal' and pg_temp.get('r2b')::jsonb->>'nombre' = 'PC-PRINCIPAL',
  'Si ya hay una computadora activa con el mismo nombre, se avisa y no se reemplaza sin pedirlo');
select pg_temp.put('r3', public.sync_link_auto(pg_temp.get('co')::uuid, 'PC-PRINCIPAL', true)::text);
select pg_temp.check((pg_temp.get('r3')::jsonb->>'ok')::boolean and (pg_temp.get('r3')::jsonb->>'numero')::int = 3
  and (pg_temp.get('r3')::jsonb->>'id_base')::bigint <> (pg_temp.get('r1')::jsonb->>'id_base')::bigint,
  'Con reemplazo expreso (misma computadora reinstalada) queda vinculada con número y rango nuevos');
reset role;
select pg_temp.check((select count(*) from app.sync_nodes where company_id = pg_temp.get('co')::uuid and status = 'activo') = 2
  and (select status from app.sync_nodes where id = (pg_temp.get('r1')::jsonb->>'node_id')::uuid) = 'revocado'
  and (select status from app.sync_nodes where id = (pg_temp.get('r2')::jsonb->>'node_id')::uuid) = 'activo',
  'Solo la configuración anterior de esa computadora queda revocada; las demás siguen');
select pg_temp.check(exists (select 1 from public.audit_logs where company_id = pg_temp.get('co')::uuid
   and action = 'servidor_local_revocado' and data->>'motivo' like 'reemplazado%'), 'El reemplazo queda en la bitácora');
set role anon;
select pg_temp.login(null);
do $$ begin
  perform public.sync_start(pg_temp.get('r1')::jsonb->>'token');
  raise exception 'FALLO: el token anterior sigue sirviendo';
exception when insufficient_privilege then raise notice 'OK: El token de la principal reemplazada ya no sirve';
end $$;
do $$ begin
  perform public.sync_link_auto(pg_temp.get('co')::uuid, 'ANON');
  raise exception 'FALLO: anon pudo vincular';
exception when insufficient_privilege then raise notice 'OK: Sin sesión no se puede vincular';
end $$;
reset role;

do $$ begin raise notice 'PRUEBAS SERVIDOR LOCAL (VÍNCULO AUTOMÁTICO) PASARON'; end $$;
