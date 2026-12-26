-- Programa sin servidor (copia local) y retiro del servidor de la tienda (ARQUITECTURA §12).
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
 ('d2550000-0000-0000-0000-000000000001','duena.prog@test.local','{"full_name":"Dueña"}', '$2a$10$clave-cifrada'),
 ('d2550000-0000-0000-0000-000000000002','cajera.prog@test.local','{"full_name":"Cajera"}', '$2a$10$otra');
set role authenticated;
select pg_temp.login('d2550000-0000-0000-0000-000000000001');
select pg_temp.put('co', public.create_company('Tienda Programa')::text);
select public.add_member(pg_temp.get('co')::uuid, 'd2550000-0000-0000-0000-000000000002',
  (select id from public.roles where company_id = pg_temp.get('co')::uuid and code = 'vendedor'), true, '{}');

-- Un servidor de la tienda (versión 3) y una computadora con el programa nuevo.
select pg_temp.put('srv', public.sync_link_auto(pg_temp.get('co')::uuid, 'PC-SERVIDOR')::text);
select pg_temp.put('prog', public.sync_link_programa(pg_temp.get('co')::uuid, 'PC-PROGRAMA')::text);
select pg_temp.check((pg_temp.get('prog')::jsonb->>'ok')::boolean and (pg_temp.get('prog')::jsonb->>'numero')::int = 2,
  'La dueña vincula una computadora con el programa nuevo (número 2)');
select pg_temp.login('d2550000-0000-0000-0000-000000000002');
select pg_temp.check((public.sync_link_programa(pg_temp.get('co')::uuid, 'PC-CAJERA')->>'ok')::boolean = false,
  'Una cajera no puede activar el trabajo sin internet en una computadora');
reset role;
select pg_temp.check((select tipo from app.sync_nodes where id = (pg_temp.get('prog')::jsonb->>'node_id')::uuid) = 'programa'
  and (select tipo from app.sync_nodes where id = (pg_temp.get('srv')::jsonb->>'node_id')::uuid) = 'servidor',
  'La nube distingue el programa (copia local) del servidor de la tienda');

-- Contraseñas cifradas: al servidor sí (las necesitaba), al programa nunca.
set role anon;
select pg_temp.login(null);
select pg_temp.put('st_p', public.sync_start(pg_temp.get('prog')::jsonb->>'token')::text);
select pg_temp.put('st_s', public.sync_start(pg_temp.get('srv')::jsonb->>'token')::text);
select pg_temp.put('ex_p', public.sync_export(pg_temp.get('prog')::jsonb->>'token', '_auth_users', 0, 1000)::text);
select pg_temp.put('ex_s', public.sync_export(pg_temp.get('srv')::jsonb->>'token', '_auth_users', 0, 1000)::text);
reset role;
select pg_temp.check(not exists (
    select 1 from jsonb_array_elements(coalesce(pg_temp.get('ex_p')::jsonb->'rows', pg_temp.get('ex_p')::jsonb->'filas', pg_temp.get('ex_p')::jsonb)) f
     where f->>'encrypted_password' is not null)
  and pg_temp.get('ex_p') like '%duena.prog@test.local%',
  'La copia del programa recibe los usuarios sin sus contraseñas cifradas');
select pg_temp.check(pg_temp.get('ex_s') like '%$2a$10$clave-cifrada%', 'El servidor de la tienda las sigue recibiendo');

-- Un cambio de contraseña llega al programa sin la contraseña cifrada.
update auth.users set encrypted_password = '$2a$10$nueva-clave' where id = 'd2550000-0000-0000-0000-000000000002';
update public.profiles set full_name = 'Cajera Nueva' where id = 'd2550000-0000-0000-0000-000000000002';
set role anon;
select pg_temp.put('pull_p', public.sync_pull(pg_temp.get('prog')::jsonb->>'token', (pg_temp.get('st_p')::jsonb->>'cursor')::bigint, 500, false)::text);
reset role;
select pg_temp.check(pg_temp.get('pull_p') not like '%nueva-clave%', 'Los cambios de usuarios llegan al programa sin la contraseña cifrada');

-- Con un servidor de la tienda activo, la nube bloquea las operaciones de la tienda.
select pg_temp.check((select count(*) from public.document_sequences where company_id = pg_temp.get('co')::uuid) > 0,
  'La empresa tiene numeración de documentos (para probar la guardia)');
do $$ begin
  update public.document_sequences set series = series where company_id = pg_temp.get('co')::uuid;
  raise exception 'FALLO: la nube aceptó la operación con el servidor de la tienda activo';
exception when insufficient_privilege then raise notice 'OK: Con el servidor de la tienda activo la nube bloquea la operación';
end $$;

-- Retiro: solo con su propio token y solo un servidor.
set role anon;
select pg_temp.login(null);
select pg_temp.check((public.sync_node_retirar('x' || repeat('0', 63))->>'ok')::boolean = false,
  'Un token inventado no retira nada');
select pg_temp.check(public.sync_node_retirar(pg_temp.get('prog')::jsonb->>'token')->>'code' = 'no_es_servidor',
  'El programa (copia local) no se retira por este camino');
select pg_temp.check((public.sync_node_retirar(pg_temp.get('srv')::jsonb->>'token', 'prueba')->>'ok')::boolean,
  'El servidor se retira con su token');
select pg_temp.check(public.sync_node_retirar(pg_temp.get('srv')::jsonb->>'token')->>'code' = 'no_vinculado',
  'Retirarlo de nuevo no hace nada');
do $$ begin
  perform public.sync_start(pg_temp.get('srv')::jsonb->>'token');
  raise exception 'FALLO: el token del servidor retirado sigue sirviendo';
exception when insufficient_privilege then raise notice 'OK: El token del servidor retirado ya no sirve';
end $$;
reset role;
select pg_temp.check((select status from app.sync_nodes where id = (pg_temp.get('srv')::jsonb->>'node_id')::uuid) = 'revocado'
  and (select status from app.sync_nodes where id = (pg_temp.get('prog')::jsonb->>'node_id')::uuid) = 'activo',
  'Queda revocado solo el servidor; el programa sigue');
select pg_temp.check(exists (select 1 from public.audit_logs where company_id = pg_temp.get('co')::uuid
   and action = 'servidor_local_retirado' and data->>'nombre' = 'PC-SERVIDOR' and data->>'motivo' = 'prueba'),
  'El retiro queda en la bitácora');

-- Sin servidor de la tienda (solo el programa) la nube sigue abierta.
set role authenticated;
select pg_temp.login('d2550000-0000-0000-0000-000000000001');
select pg_temp.check((public.sync_store_status(pg_temp.get('co')::uuid)->>'activo')::boolean = false,
  'Con solo computadoras con programa, la nube no avisa de servidor de tienda');
reset role;
update public.document_sequences set series = series where company_id = pg_temp.get('co')::uuid;
select pg_temp.check(true, 'Con solo computadoras con programa, la nube acepta las operaciones de la tienda');

do $$ begin raise notice 'PRUEBAS PROGRAMA SIN SERVIDOR Y RETIRO PASARON'; end $$;
