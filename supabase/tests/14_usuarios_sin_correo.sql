-- Usuarios sin correo: solo un administrador autorizado puede cambiar la contraseña de otro usuario.
\set ON_ERROR_STOP 1

create or replace function pg_temp.login(p_user uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce(p_user::text, ''), false); end $$;
create or replace function pg_temp.check(p_ok boolean, p_label text) returns void language plpgsql as $$
begin
  if not coalesce(p_ok, false) then raise exception 'FALLO: %', p_label; end if;
  raise notice 'OK: %', p_label;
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
-- Los miembros se guardan en k (como superusuario): bajo RLS un usuario no ve los de otra empresa.
create or replace function pg_temp.member(p_co text, p_user text) returns uuid language sql as $$
  select id from k where name = 'm:' || p_co || ':' || p_user $$;
create or replace function pg_temp.role(p_co text, p_code text) returns uuid language sql as $$
  select id from public.roles where company_id = pg_temp.id(p_co) and code = p_code $$;
grant all on k to authenticated;
grant execute on all functions in schema pg_temp to authenticated;

insert into k values
 ('dueno', '33000000-0000-0000-0000-000000000001'), ('admin', '33000000-0000-0000-0000-000000000002'),
 ('cajera', '33000000-0000-0000-0000-000000000003'), ('super2', '33000000-0000-0000-0000-000000000004'),
 ('doble', '33000000-0000-0000-0000-000000000005'), ('otro', '33000000-0000-0000-0000-000000000006');
insert into auth.users(id, email, raw_user_meta_data) values
 ('33000000-0000-0000-0000-000000000001', 'dueno.pw@test.local', '{"full_name":"Dueño"}'),
 ('33000000-0000-0000-0000-000000000002', 'admin.pw@test.local', '{"full_name":"Administradora"}'),
 ('33000000-0000-0000-0000-000000000003', 'maria@usuarios.montemart.invalid', '{"full_name":"María"}'),
 ('33000000-0000-0000-0000-000000000004', 'super2.pw@test.local', '{"full_name":"Socio"}'),
 ('33000000-0000-0000-0000-000000000005', 'doble.pw@test.local', '{"full_name":"En dos empresas"}'),
 ('33000000-0000-0000-0000-000000000006', 'otro.pw@test.local', '{"full_name":"Dueño de otra empresa"}');

set role authenticated;
select pg_temp.login(pg_temp.id('dueno'));
insert into k select 'co', public.create_company('Ferretería Contraseñas');
insert into k select 'br', id from public.branches where company_id = pg_temp.id('co');
select public.add_member(pg_temp.id('co'), pg_temp.id('admin'), pg_temp.role('co', 'admin_empresa'), true, null);
select public.add_member(pg_temp.id('co'), pg_temp.id('cajera'), pg_temp.role('co', 'cajero'), false, array[pg_temp.id('br')]);
select public.add_member(pg_temp.id('co'), pg_temp.id('super2'), pg_temp.role('co', 'superadmin'), true, null);
select public.add_member(pg_temp.id('co'), pg_temp.id('doble'), pg_temp.role('co', 'cajero'), false, array[pg_temp.id('br')]);
select pg_temp.login(pg_temp.id('otro'));
insert into k select 'co2', public.create_company('Otra Ferretería');
select public.add_member(pg_temp.id('co2'), pg_temp.id('doble'), pg_temp.role('co2', 'cajero'), true, null);

reset role;
insert into k select 'm:' || case when m.company_id = pg_temp.id('co') then 'co' else 'co2' end || ':' || u.name, m.id
  from public.company_members m join k u on u.id = m.user_id where m.company_id in (pg_temp.id('co'), pg_temp.id('co2'));
set role authenticated;

-- Permitido: la administradora le cambia la contraseña a la cajera sin correo.
select pg_temp.login(pg_temp.id('admin'));
select pg_temp.check((public.authorize_password_change(pg_temp.member('co', 'cajera'))->>'user_id')::uuid = pg_temp.id('cajera'),
  'La administradora puede cambiar la contraseña de la cajera (devuelve su cuenta)');

-- Denegados
select pg_temp.login(pg_temp.id('cajera'));
select pg_temp.expect_denied(format('select public.authorize_password_change(%L)', pg_temp.member('co', 'admin')), 'La cajera cambia la contraseña de la administradora');
select pg_temp.login(pg_temp.id('admin'));
select pg_temp.expect_denied(format('select public.authorize_password_change(%L)', pg_temp.member('co', 'admin')), 'Cambiar la propia contraseña desde Usuarios');
select pg_temp.expect_denied(format('select public.authorize_password_change(%L)', pg_temp.member('co', 'dueno')), 'Administradora cambia la contraseña del Superadministrador');
select pg_temp.login(pg_temp.id('dueno'));
select pg_temp.expect_denied(format('select public.authorize_password_change(%L)', pg_temp.member('co', 'doble')), 'Cuenta que también pertenece a otra empresa');
select pg_temp.login(pg_temp.id('otro'));
select pg_temp.expect_denied(format('select public.authorize_password_change(%L)', pg_temp.member('co', 'cajera')), 'Dueño de otra empresa cambia la contraseña de la cajera');
select pg_temp.login(null);
select pg_temp.expect_denied(format('select public.authorize_password_change(%L)', pg_temp.member('co', 'cajera')), 'Sin sesión');

-- Superadministrador puede cambiar la de otro superadministrador.
select pg_temp.login(pg_temp.id('dueno'));
select pg_temp.check((public.authorize_password_change(pg_temp.member('co', 'super2'))->>'ok')::boolean, 'Superadministrador cambia la contraseña de otro Superadministrador');

-- Bitácora
reset role;
select pg_temp.check((select count(*) from public.audit_logs where company_id = pg_temp.id('co') and action = 'contrasena_cambiada') = 2,
  'Cada cambio autorizado queda en la bitácora (2)');
select pg_temp.check((select count(*) from public.audit_logs where company_id = pg_temp.id('co') and event_type = 'security'
  and action in ('permiso_denegado', 'intento_cambiar_contrasena_propia', 'intento_escalar_privilegios', 'cuenta_de_otra_empresa')) >= 4,
  'Los intentos denegados quedan registrados como eventos de seguridad');
select pg_temp.check(not has_function_privilege('anon', 'public.authorize_password_change(uuid)', 'execute'), 'Sin acceso anónimo a la función');
