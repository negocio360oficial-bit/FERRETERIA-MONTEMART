-- Servidor de la tienda (etapa 2): sincronización en ambos sentidos.
-- Captura de cambios, guardia de operaciones en la nube, envío y recepción
-- con token, separación entre empresas y bitácora inmutable.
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
grant all on k to authenticated, anon;
grant execute on all functions in schema pg_temp to authenticated, anon;

-- ------------------------------------------------------------ invariantes
select pg_temp.check(not exists (
    select 1 from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and c.relname <> 'permissions'
       and not exists (select 1 from pg_trigger t where t.tgrelid = c.oid and t.tgname = 'trg_sync_capture')),
  'Toda tabla de negocio anota sus cambios para sincronizar');
select pg_temp.check(not exists (
    select 1 from pg_trigger t join pg_class c on c.oid = t.tgrelid
     where c.relnamespace = 'public'::regnamespace and not t.tgisinternal and (t.tgtype & 1) = 1 and t.tgqual is null
       and t.tgname not like 'trg_sync\_%' and t.tgname <> 'trg_audit_no_update'),
  'Todas las reglas de fila se omiten solo al aplicar cambios sincronizados');
select pg_temp.check(exists (select 1 from pg_trigger where tgname = 'trg_audit_no_update' and tgqual is null),
  'La regla de bitácora inmutable no tiene excepción');

insert into auth.users(id, email, raw_user_meta_data, encrypted_password) values
 ('a1700000-0000-0000-0000-000000000001','duena.sync@test.local','{"full_name":"Dueña"}', '$2a$10$hashduena'),
 ('a1700000-0000-0000-0000-000000000002','vende.sync@test.local','{"full_name":"Vendedor"}', '$2a$10$hashvende'),
 ('a1700000-0000-0000-0000-000000000003','otra.sync@test.local','{"full_name":"Otra"}', '$2a$10$hashotra');
set role authenticated;
select pg_temp.login('a1700000-0000-0000-0000-000000000001');
select pg_temp.put('co', public.create_company('Tienda Sync')::text);
select public.add_member(pg_temp.get('co')::uuid, 'a1700000-0000-0000-0000-000000000002',
  (select id from public.roles where company_id = pg_temp.get('co')::uuid and code = 'vendedor'), true, '{}');
select pg_temp.login('a1700000-0000-0000-0000-000000000003');
select pg_temp.put('co2', public.create_company('Otra Sync')::text);
reset role;
select pg_temp.put('reg', (select id::text from public.registers where company_id = pg_temp.get('co')::uuid limit 1));
select pg_temp.put('cust2', (select id::text from public.customers where company_id = pg_temp.get('co2')::uuid limit 1));

select pg_temp.check(not exists (select 1 from app.sync_changes c where c.company_id = pg_temp.get('co')::uuid),
  'Sin servidor vinculado la nube no anota cambios');

-- ------------------------------------------------------------ vincular
set role authenticated;
select pg_temp.login('a1700000-0000-0000-0000-000000000001');
select pg_temp.put('code', public.sync_link_create(pg_temp.get('co')::uuid, 'Servidor sync')->>'code');
reset role;
set role anon;
select pg_temp.login(null);
select pg_temp.put('claim', public.sync_link_claim(pg_temp.get('code'))::text);
select pg_temp.put('token', pg_temp.get('claim')::jsonb->>'token');
select pg_temp.put('node', pg_temp.get('claim')::jsonb->>'node_id');
select pg_temp.check((pg_temp.get('claim')::jsonb->>'id_base')::bigint % 1000000000000 = 0
  and (pg_temp.get('claim')::jsonb->>'id_base')::bigint >= 1000000000000, 'Cada servidor recibe su propio rango de numeración');
select pg_temp.put('start', public.sync_start(pg_temp.get('token'))::text);
select pg_temp.check((pg_temp.get('start')::jsonb->>'cursor')::bigint >= 0, 'El servidor obtiene el punto de partida');
select pg_temp.expect_error($$select public.sync_pull('token-falso-token-falso-token-falso-token-falso', 0)$$, 'Un token falso no recibe cambios', '%no vinculado%');
select pg_temp.expect_error($$select public.sync_push('token-falso-token-falso-token-falso-token-falso', '[]')$$, 'Un token falso no envía cambios', '%no vinculado%');
reset role;

-- ------------------------------------------------- guardia en la nube
set role authenticated;
select pg_temp.login('a1700000-0000-0000-0000-000000000001');
select pg_temp.expect_error($$select public.open_cash_session(pg_temp.get('reg')::uuid, 100)$$,
  'Con servidor activo la nube no abre caja', '%servidor de la tienda%');
select pg_temp.check((public.sync_store_status(pg_temp.get('co')::uuid)->>'activo')::boolean, 'La nube sabe que la empresa usa servidor de tienda');
select pg_temp.login('a1700000-0000-0000-0000-000000000003');
select pg_temp.check(not (public.sync_store_status(pg_temp.get('co')::uuid)->>'activo')::boolean, 'Otra empresa no ve el estado');
select pg_temp.check(not (public.sync_store_status(pg_temp.get('co2')::uuid)->>'activo')::boolean, 'Otra empresa sigue sin servidor');
reset role;

-- ------------------------------------------------ cambios de la nube
update public.customers set phone = '8888-0001' where company_id = pg_temp.get('co')::uuid;
update public.customers set phone = '8888-0002' where company_id = pg_temp.get('co2')::uuid;
set role anon;
select pg_temp.put('pull', public.sync_pull(pg_temp.get('token'), (pg_temp.get('start')::jsonb->>'cursor')::bigint)::text);
reset role;
select pg_temp.check(exists (select 1 from jsonb_array_elements(pg_temp.get('pull')::jsonb->'changes') c
   where c->>'tabla' = 'customers' and c->'fila'->>'phone' = '8888-0001'), 'El servidor recibe el cambio de catálogo hecho en la nube');
select pg_temp.check(not exists (select 1 from jsonb_array_elements(pg_temp.get('pull')::jsonb->'changes') c
   where c->'fila'->>'company_id' = pg_temp.get('co2') or c->'fila'->>'phone' = '8888-0002'), 'No recibe cambios de otra empresa');
select pg_temp.check((select bool_and(c ? 'id' and c ? 'op' and c ? 'pk') from jsonb_array_elements(pg_temp.get('pull')::jsonb->'changes') c),
  'Cada cambio trae tabla, operación y llave');
set role anon;
select pg_temp.check(jsonb_array_length(public.sync_pull(pg_temp.get('token'), (pg_temp.get('pull')::jsonb->>'cursor')::bigint)->'changes') = 0,
  'Con el cursor nuevo no se repite nada');
reset role;

-- --------------------------------------------- cambios de la tienda
select pg_temp.put('n_audit', (select count(*)::text from public.audit_logs where company_id = pg_temp.get('co')::uuid));
select pg_temp.put('cust_new', gen_random_uuid()::text);
select pg_temp.put('push', jsonb_build_array(
   jsonb_build_object('id', 1, 'tabla', 'customers', 'op', 'I', 'pk', jsonb_build_object('id', pg_temp.get('cust_new')),
     'fila', jsonb_build_object('id', pg_temp.get('cust_new'), 'company_id', pg_temp.get('co'), 'name', 'Cliente de la tienda', 'credit_limit', 50)),
   jsonb_build_object('id', 2, 'tabla', 'audit_logs', 'op', 'I', 'pk', jsonb_build_object('id', 1000000000001),
     'fila', jsonb_build_object('id', 1000000000001, 'company_id', pg_temp.get('co'), 'event_type', 'operation', 'module', 'ventas',
       'action', 'venta_en_tienda', 'created_at', now())),
   jsonb_build_object('id', 3, 'tabla', 'customers', 'op', 'U', 'pk', jsonb_build_object('id', pg_temp.get('cust2')),
     'fila', jsonb_build_object('id', pg_temp.get('cust2'), 'company_id', pg_temp.get('co'), 'name', 'Robado')),
   jsonb_build_object('id', 4, 'tabla', 'customers', 'op', 'U', 'pk', jsonb_build_object('id', pg_temp.get('cust2')),
     'fila', jsonb_build_object('id', pg_temp.get('cust2'), 'company_id', pg_temp.get('co2'), 'name', 'Robado')),
   jsonb_build_object('id', 5, 'tabla', 'permissions', 'op', 'I', 'pk', '{"code":"x.y"}'::jsonb, 'fila', '{"code":"x.y"}'::jsonb),
   jsonb_build_object('id', 6, 'tabla', 'cash_movements', 'op', 'I', 'pk', '{"id":1000000000005}'::jsonb,
     'fila', jsonb_build_object('id', 1000000000005, 'company_id', pg_temp.get('co'), 'session_id', gen_random_uuid()))
  )::text);
set role anon;
select pg_temp.put('res', public.sync_push(pg_temp.get('token'), pg_temp.get('push')::jsonb)::text);
reset role;
select pg_temp.check(exists (select 1 from public.customers where id = pg_temp.get('cust_new')::uuid and name = 'Cliente de la tienda'
   and credit_limit = 50), 'Un cliente creado en la tienda llega a la nube');
select pg_temp.check(exists (select 1 from public.audit_logs where id = 1000000000001 and action = 'venta_en_tienda'),
  'La bitácora de la tienda llega a la nube con su número');
select pg_temp.check((select count(*) from public.audit_logs where company_id = pg_temp.get('co')::uuid) = pg_temp.get('n_audit')::int + 1,
  'Aplicar cambios no repite reglas ni duplica la bitácora');
select pg_temp.check((select name from public.customers where id = pg_temp.get('cust2')::uuid) <> 'Robado',
  'Un servidor no puede tocar filas de otra empresa');
select pg_temp.check((select array_agg((e->>'id')::int order by (e->>'id')::int) from jsonb_array_elements(pg_temp.get('res')::jsonb->'errores') e)
   = array[3, 4, 5, 6], 'Se informan los cambios rechazados (otra empresa, tabla del sistema, fila inválida)');
select pg_temp.check(not exists (select 1 from public.permissions where code = 'x.y'), 'No se pueden crear permisos desde un servidor');
-- La llave que viene aparte no cuenta: se toma de la fila. Un cambio mal formado se rechaza.
set role anon;
select pg_temp.put('res', public.sync_push(pg_temp.get('token'), jsonb_build_array(
   jsonb_build_object('id', 20, 'tabla', 'customers', 'op', 'U', 'pk', jsonb_build_object('id', pg_temp.get('cust_new')),
     'fila', jsonb_build_object('id', pg_temp.get('cust2'), 'company_id', pg_temp.get('co'), 'name', 'Robado')),
   jsonb_build_object('id', 21, 'tabla', '_auth_users', 'op', 'U', 'pk', 'texto',
     'fila', jsonb_build_object('id', 'a1700000-0000-0000-0000-000000000003', 'encrypted_password', 'x')),
   jsonb_build_object('id', 22, 'tabla', 'customers', 'op', 'D', 'pk', 'texto', 'fila', null),
   jsonb_build_object('id', 24, 'tabla', 'customers', 'op', 'D', 'pk', jsonb_build_object('id', pg_temp.get('cust_new')), 'fila', null),
   jsonb_build_object('id', 23, 'tabla', 'customers', 'op', 'X', 'pk', jsonb_build_object('id', pg_temp.get('cust_new')),
     'fila', jsonb_build_object('id', pg_temp.get('cust_new'), 'company_id', pg_temp.get('co'), 'name', 'Raro'))))::text);
reset role;
select pg_temp.check((select array_agg((e->>'id')::int order by (e->>'id')::int) from jsonb_array_elements(pg_temp.get('res')::jsonb->'errores') e)
   = array[20, 21, 22, 23, 24] and exists (select 1 from public.customers where id = pg_temp.get('cust_new')::uuid) and (select name from public.customers where id = pg_temp.get('cust2')::uuid) <> 'Robado'
   and (select encrypted_password from auth.users where id = 'a1700000-0000-0000-0000-000000000003') = '$2a$10$hashotra',
  'Un cambio con llave falsa, mal formado o que borra un registro comercial se rechaza');

-- Reenviar el mismo lote no duplica nada.
set role anon;
select public.sync_push(pg_temp.get('token'), pg_temp.get('push')::jsonb);
reset role;
select pg_temp.check((select count(*) from public.customers where id = pg_temp.get('cust_new')::uuid) = 1
  and (select count(*) from public.audit_logs where id = 1000000000001) = 1, 'Reenviar el mismo lote no duplica');

-- La bitácora sigue inmutable aunque llegue por sincronización.
set role anon;
select pg_temp.put('res', public.sync_push(pg_temp.get('token'), jsonb_build_array(
   jsonb_build_object('id', 7, 'tabla', 'audit_logs', 'op', 'U', 'pk', jsonb_build_object('id', 1000000000001),
     'fila', jsonb_build_object('id', 1000000000001, 'company_id', pg_temp.get('co'), 'event_type', 'operation', 'module', 'ventas', 'action', 'cambiada')),
   jsonb_build_object('id', 8, 'tabla', 'audit_logs', 'op', 'D', 'pk', jsonb_build_object('id', 1000000000001), 'fila', null)))::text);
reset role;
select pg_temp.check((select action from public.audit_logs where id = 1000000000001) = 'venta_en_tienda',
  'Un registro de bitácora no se cambia ni se borra por sincronización');
select pg_temp.expect_error($$update public.audit_logs set action = 'x' where id = 1000000000001$$, 'La bitácora sigue protegida');

-- Lo que envía el servidor no le regresa.
set role anon;
select pg_temp.check(not exists (select 1 from jsonb_array_elements(
   public.sync_pull(pg_temp.get('token'), (pg_temp.get('pull')::jsonb->>'cursor')::bigint)->'changes') c
   where c->'pk'->>'id' = pg_temp.get('cust_new')), 'Lo enviado por el servidor no le regresa');
reset role;
select pg_temp.check(exists (select 1 from app.sync_changes where origen = pg_temp.get('node')::uuid and pk->>'id' = pg_temp.get('cust_new')),
  'Queda anotado con su origen (para otros servidores de la empresa)');

-- ------------------------------------------------------------- cuentas
select pg_temp.put('newuser', gen_random_uuid()::text);
set role anon;
select pg_temp.put('res', public.sync_push(pg_temp.get('token'), jsonb_build_array(
   jsonb_build_object('id', 10, 'tabla', '_auth_users', 'op', 'I', 'pk', jsonb_build_object('id', pg_temp.get('newuser')),
     'fila', jsonb_build_object('id', pg_temp.get('newuser'), 'email', 'cajera.nueva@test.local', 'encrypted_password', '$2a$10$nueva',
       'raw_user_meta_data', '{"full_name":"Cajera nueva"}')),
   jsonb_build_object('id', 11, 'tabla', '_auth_users', 'op', 'U', 'pk', '{"id":"a1700000-0000-0000-0000-000000000002"}'::jsonb,
     'fila', '{"id":"a1700000-0000-0000-0000-000000000002","email":"vende.sync@test.local","encrypted_password":"$2a$10$cambiada","raw_user_meta_data":{"full_name":"Vendedor"}}'::jsonb),
   jsonb_build_object('id', 12, 'tabla', '_auth_users', 'op', 'U', 'pk', '{"id":"a1700000-0000-0000-0000-000000000003"}'::jsonb,
     'fila', '{"id":"a1700000-0000-0000-0000-000000000003","email":"otra.sync@test.local","encrypted_password":"$2a$10$robada"}'::jsonb)
  ))::text);
reset role;
select pg_temp.check(exists (select 1 from auth.users where id = pg_temp.get('newuser')::uuid and encrypted_password = '$2a$10$nueva'),
  'Un usuario creado en la tienda llega a la nube con su contraseña');
select pg_temp.check((select encrypted_password from auth.users where id = 'a1700000-0000-0000-0000-000000000002') = '$2a$10$cambiada',
  'Un cambio de contraseña en la tienda llega a la nube');
select pg_temp.check((select encrypted_password from auth.users where id = 'a1700000-0000-0000-0000-000000000003') = '$2a$10$hashotra',
  'Un servidor no cambia la contraseña de alguien de otra empresa');
-- Una cuenta creada y deshecha en la tienda se borra también en la nube; la de un miembro, nunca.
select pg_temp.put('suelta', gen_random_uuid()::text);
set role anon;
select public.sync_push(pg_temp.get('token'), jsonb_build_array(
   jsonb_build_object('id', 13, 'tabla', '_auth_users', 'op', 'I', 'pk', jsonb_build_object('id', pg_temp.get('suelta')),
     'fila', jsonb_build_object('id', pg_temp.get('suelta'), 'email', 'suelta@test.local', 'encrypted_password', '$2a$10$x'))));
reset role;
select pg_temp.check(exists (select 1 from auth.users where id = pg_temp.get('suelta')::uuid), 'La cuenta llega a la nube');
set role anon;
select pg_temp.put('res', public.sync_push(pg_temp.get('token'), jsonb_build_array(
   jsonb_build_object('id', 14, 'tabla', 'profiles', 'op', 'D', 'pk', jsonb_build_object('id', pg_temp.get('suelta')), 'fila', null),
   jsonb_build_object('id', 15, 'tabla', '_auth_users', 'op', 'D', 'pk', jsonb_build_object('id', pg_temp.get('suelta')), 'fila', null),
   jsonb_build_object('id', 16, 'tabla', '_auth_users', 'op', 'D', 'pk', '{"id":"a1700000-0000-0000-0000-000000000002"}'::jsonb, 'fila', null),
   jsonb_build_object('id', 17, 'tabla', 'profiles', 'op', 'D', 'pk', '{"id":"a1700000-0000-0000-0000-000000000002"}'::jsonb, 'fila', null)))::text);
reset role;
select pg_temp.check(not exists (select 1 from auth.users where id = pg_temp.get('suelta')::uuid)
   and jsonb_array_length(pg_temp.get('res')::jsonb->'errores') = 0, 'Una cuenta suelta deshecha en la tienda se borra en la nube');
select pg_temp.check(exists (select 1 from auth.users where id = 'a1700000-0000-0000-0000-000000000002')
   and exists (select 1 from public.profiles where id = 'a1700000-0000-0000-0000-000000000002'), 'La cuenta y el perfil de un miembro nunca se borran');

-- Cambio de contraseña hecho en la nube: le llega al servidor.
update auth.users set encrypted_password = '$2a$10$desdelanube' where id = 'a1700000-0000-0000-0000-000000000001';
set role anon;
select pg_temp.check(exists (select 1 from jsonb_array_elements(
   public.sync_pull(pg_temp.get('token'), (pg_temp.get('pull')::jsonb->>'cursor')::bigint)->'changes') c
   where c->>'tabla' = '_auth_users' and c->'fila'->>'encrypted_password' = '$2a$10$desdelanube'),
  'Un cambio de contraseña en la nube le llega al servidor');
select pg_temp.check(not exists (select 1 from jsonb_array_elements(
   public.sync_pull(pg_temp.get('token'), 0, 1000)->'changes') c
   where c->>'tabla' = '_auth_users' and c->'pk'->>'id' = 'a1700000-0000-0000-0000-000000000003'),
  'No recibe cuentas de otra empresa');
reset role;

-- ------------------------------------------------------ modo tienda
-- En la base de la tienda la guardia no aplica y todo cambio se anota.
begin;
set local app.sync_role = 'tienda';
update public.customers set phone = '7777-0001' where id = pg_temp.get('cust2')::uuid;
select pg_temp.check(exists (select 1 from app.sync_changes where tabla = 'customers' and fila->>'phone' = '7777-0001'),
  'En la tienda todo cambio queda anotado para enviar');
insert into auth.users(id, email) values ('a1700000-0000-0000-0000-0000000000aa', 'orden@test.local');
select pg_temp.check((select min(id) filter (where tabla = '_auth_users') < min(id) filter (where tabla = 'profiles')
   from app.sync_changes where pk->>'id' = 'a1700000-0000-0000-0000-0000000000aa'), 'La cuenta se anota antes que su perfil');
rollback;

-- ---------------------------------------------------------- revocar
set role authenticated;
select pg_temp.login('a1700000-0000-0000-0000-000000000001');
select public.sync_node_revoke(pg_temp.get('node')::uuid);
select pg_temp.check((public.open_cash_session(pg_temp.get('reg')::uuid, 100)->>'id') is not null,
  'Al revocar el servidor la nube vuelve a operar');
reset role;
set role anon;
select pg_temp.expect_error($$select public.sync_pull(pg_temp.get('token'), 0)$$, 'Un servidor revocado no recibe cambios', '%no vinculado%');
reset role;

do $$ begin raise notice 'PRUEBAS SERVIDOR LOCAL (SINCRONIZACIÓN) PASARON'; end $$;
