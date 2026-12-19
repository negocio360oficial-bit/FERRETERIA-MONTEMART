-- Servidor local de la tienda: vinculación con código de un solo uso y copia
-- inicial SOLO de los datos de su empresa (incluye cuentas de los miembros).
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
create temp table k (name text primary key, v text);
create or replace function pg_temp.put(p text, v text) returns void language sql as $$
  insert into k values (p, v) on conflict (name) do update set v = excluded.v $$;
create or replace function pg_temp.get(p text) returns text language sql as $$ select v from k where name = p $$;
grant all on k to authenticated, anon;
grant execute on all functions in schema pg_temp to authenticated, anon;

insert into auth.users(id, email, raw_user_meta_data, encrypted_password) values
 ('a1600000-0000-0000-0000-000000000001','duena.srv@test.local','{"full_name":"Dueña"}', '$2a$10$hashdueña'),
 ('a1600000-0000-0000-0000-000000000002','vende.srv@test.local','{"full_name":"Vendedor"}', '$2a$10$hashvende'),
 ('a1600000-0000-0000-0000-000000000003','otra.srv@test.local','{"full_name":"Otra empresa"}', '$2a$10$hashotra');
set role authenticated;

select pg_temp.login('a1600000-0000-0000-0000-000000000001');
select pg_temp.put('co', public.create_company('Tienda Servidor')::text);
select public.add_member(pg_temp.get('co')::uuid, 'a1600000-0000-0000-0000-000000000002',
  (select id from public.roles where company_id = pg_temp.get('co')::uuid and code = 'vendedor'), true, '{}');
select pg_temp.login('a1600000-0000-0000-0000-000000000003');
select pg_temp.put('co2', public.create_company('Otra Empresa')::text);

-- Sin permiso: el vendedor no puede generar el código (queda en la bitácora).
select pg_temp.login('a1600000-0000-0000-0000-000000000002');
select pg_temp.check(not (public.sync_link_create(pg_temp.get('co')::uuid, 'Caja tienda')->>'ok')::boolean,
  'Un vendedor no puede vincular el servidor');
-- La dueña de otra empresa tampoco.
select pg_temp.login('a1600000-0000-0000-0000-000000000003');
select pg_temp.check(not (public.sync_link_create(pg_temp.get('co')::uuid, 'Intruso')->>'ok')::boolean,
  'Otra empresa no puede vincular un servidor ajeno');

select pg_temp.login('a1600000-0000-0000-0000-000000000001');
select pg_temp.put('code', public.sync_link_create(pg_temp.get('co')::uuid, 'Servidor tienda')->>'code');
select pg_temp.check(pg_temp.get('code') ~ '^[A-Z2-9]{5}-[A-Z2-9]{5}$', 'El código tiene el formato XXXXX-XXXXX');

-- El servidor local canjea el código sin usuario.
reset role;
set role anon;
select pg_temp.login(null);
select pg_temp.expect_error($$select public.sync_link_claim('AAAAA-AAAAA')$$, 'Un código inventado no sirve');
select pg_temp.put('token', public.sync_link_claim(lower(pg_temp.get('code')))->>'token');
select pg_temp.check(length(pg_temp.get('token')) >= 64, 'El código se canjea por un token');
select pg_temp.expect_error($$select public.sync_link_claim(pg_temp.get('code'))$$, 'El código no sirve dos veces');

-- Exportación: solo su empresa.
select pg_temp.check((public.sync_export(pg_temp.get('token'))->'tables') ? 'sales', 'La lista de tablas incluye ventas');
select pg_temp.check((public.sync_export(pg_temp.get('token'))->'tables') ? '_auth_users', 'La lista incluye las cuentas');
select pg_temp.check(jsonb_array_length(public.sync_export(pg_temp.get('token'), 'companies')->'rows') = 1
  and public.sync_export(pg_temp.get('token'), 'companies')->'rows'->0->>'name' = 'Tienda Servidor', 'Solo exporta su empresa');
select pg_temp.check((select bool_and(r->>'company_id' = pg_temp.get('co'))
   from jsonb_array_elements(public.sync_export(pg_temp.get('token'), 'roles', 0, 2000)->'rows') r), 'Los roles son solo de su empresa');
select pg_temp.check(jsonb_array_length(public.sync_export(pg_temp.get('token'), 'company_members')->'rows') = 2, 'Exporta sus 2 miembros');
select pg_temp.check((select count(*) = 2 and bool_and(r->>'encrypted_password' like '$2a$%') and bool_and(r->>'email' <> 'otra.srv@test.local')
   from jsonb_array_elements(public.sync_export(pg_temp.get('token'), '_auth_users')->'rows') r),
  'Exporta las cuentas de sus miembros (con hash) y no las de otra empresa');
select pg_temp.check(jsonb_array_length(public.sync_export(pg_temp.get('token'), 'roles', 0, 3)->'rows') = 3
  and (public.sync_export(pg_temp.get('token'), 'roles', 0, 3)->'rows'->0) <> (public.sync_export(pg_temp.get('token'), 'roles', 3, 3)->'rows'->0),
  'La exportación se pagina');
select pg_temp.check((select count(*) from jsonb_array_elements(public.sync_export(pg_temp.get('token'), 'role_permissions', 0, 2000)->'rows') r
   where (r->>'role_id')::uuid not in (select (x->>'id')::uuid from jsonb_array_elements(public.sync_export(pg_temp.get('token'), 'roles', 0, 2000)->'rows') x)) = 0,
  'Los permisos por rol son solo de sus roles');
select pg_temp.expect_error($$select public.sync_export('token-falso-token-falso-token-falso-token-falso', 'sales')$$, 'Un token falso no exporta');
select pg_temp.expect_error($$select public.sync_export(pg_temp.get('token'), 'pg_authid')$$, 'Solo tablas del sistema');

-- Revocar: el token deja de servir.
reset role;
set role authenticated;
select pg_temp.login('a1600000-0000-0000-0000-000000000001');
select pg_temp.check(jsonb_array_length(public.sync_nodes_list(pg_temp.get('co')::uuid)) = 1, 'La dueña ve su servidor vinculado');
select pg_temp.login('a1600000-0000-0000-0000-000000000002');
select pg_temp.login('a1600000-0000-0000-0000-000000000001');
select pg_temp.put('node', public.sync_nodes_list(pg_temp.get('co')::uuid)->0->>'id');
select pg_temp.login('a1600000-0000-0000-0000-000000000002');
select pg_temp.check(not (public.sync_node_revoke(pg_temp.get('node')::uuid)->>'ok')::boolean, 'Un vendedor no puede revocar el servidor');
select pg_temp.login('a1600000-0000-0000-0000-000000000001');
select pg_temp.check((public.sync_node_revoke(pg_temp.get('node')::uuid)->>'ok')::boolean, 'La dueña revoca el servidor');
reset role;
set role anon;
select pg_temp.expect_error($$select public.sync_export(pg_temp.get('token'), 'sales')$$, 'El token revocado ya no exporta');
reset role;
select pg_temp.check((select count(*) from public.audit_logs where action in ('servidor_local_codigo','servidor_local_vinculado','servidor_local_revocado')) = 3,
  'Código, vinculación y revocación quedan en la bitácora');
select pg_temp.check((select count(*) from public.audit_logs where action = 'permiso_denegado' and data->>'accion' in ('sync_link_create','sync_node_revoke')) >= 3,
  'Los intentos sin permiso quedan en la bitácora');
select 'PRUEBAS SERVIDOR LOCAL (VINCULO) PASARON';
