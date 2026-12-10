-- Pruebas de seguridad de la Fase 1 (aislamiento por empresa, sucursal y permisos).
-- Ejecutar sobre una base local con 00_supabase_stub.sql + migraciones.
-- Cada bloque falla con una excepción si una regla de seguridad no se cumple.
\set ON_ERROR_STOP 1

create or replace function pg_temp.login(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', coalesce(p_user::text, ''), false);
end $$;

create or replace function pg_temp.expect_error(p_sql text, p_label text) returns void language plpgsql as $$
begin
  begin
    execute p_sql;
  exception when others then
    raise notice 'OK (bloqueado): % -> %', p_label, sqlerrm;
    return;
  end;
  raise exception 'FALLO: se permitió %', p_label;
end $$;

create or replace function pg_temp.expect_denied(p_sql text, p_label text) returns void language plpgsql as $$
declare r jsonb;
begin
  begin
    execute p_sql into r;
  exception when others then
    raise notice 'OK (bloqueado): % -> %', p_label, sqlerrm;
    return;
  end;
  if coalesce((r->>'ok')::boolean, true) then raise exception 'FALLO: se permitió %', p_label; end if;
  raise notice 'OK (denegado y registrado): % -> %', p_label, r->>'message';
end $$;

create or replace function pg_temp.check(p_ok boolean, p_label text) returns void language plpgsql as $$
begin
  if not coalesce(p_ok, false) then raise exception 'FALLO: %', p_label; end if;
  raise notice 'OK: %', p_label;
end $$;

grant execute on all functions in schema pg_temp to authenticated;

-- Usuarios de prueba
insert into auth.users(id, email, raw_user_meta_data) values
 ('a0000000-0000-0000-0000-000000000001','duena.a@test.local','{"full_name":"Dueña A"}'),
 ('b0000000-0000-0000-0000-000000000002','dueno.b@test.local','{"full_name":"Dueño B"}'),
 ('c0000000-0000-0000-0000-000000000003','cajero.a@test.local','{"full_name":"Cajero A"}'),
 ('d0000000-0000-0000-0000-000000000004','admin.a@test.local','{"full_name":"Admin A"}');

set role authenticated;

-- Anónimo no puede crear empresas
select pg_temp.login(null);
select pg_temp.expect_error($$select public.create_company('X')$$, 'crear empresa sin sesión');

-- Dueña A y Dueño B crean sus empresas
select pg_temp.login('a0000000-0000-0000-0000-000000000001');
create temp table ids as select public.create_company('Ferretería A','Ferretería A S.A.','J0310000000001') as company_a;
grant all on ids to authenticated;
insert into public.branches(company_id, code, name) select company_a, 'NORTE', 'Sucursal Norte' from ids;
select pg_temp.check((select count(*) from public.branches) = 2, 'Dueña A ve sus 2 sucursales');
select pg_temp.check((select count(*) from public.roles) = 10, 'Se crearon 10 roles');
select pg_temp.check((select count(*) from public.document_sequences) = 34, 'Numeración creada para 2 sucursales (17 tipos)');
select pg_temp.check(array_length(public.my_permissions((select company_a from ids)), 1) = (select count(*) from public.permissions), 'Superadmin tiene todos los permisos');

alter table ids add column cajero_role_a uuid;
update ids set cajero_role_a = (select id from public.roles where code = 'cajero');
select pg_temp.login('b0000000-0000-0000-0000-000000000002');
alter table ids add column company_b uuid;
update ids set company_b = public.create_company('Ferretería B');

-- Candado 2: aislamiento entre empresas
select pg_temp.check((select count(*) from public.companies) = 1, 'B solo ve su empresa');
select pg_temp.check((select count(*) from public.branches where company_id = (select company_a from ids)) = 0, 'B no ve sucursales de A');
select pg_temp.check((select count(*) from public.audit_logs where company_id = (select company_a from ids)) = 0, 'B no ve bitácora de A');
select pg_temp.check((select count(*) from public.roles where company_id = (select company_a from ids)) = 0, 'B no ve roles de A');
select pg_temp.check((select count(*) from public.profiles) = 1, 'B solo ve su propio perfil');
select pg_temp.check(cardinality(public.my_permissions((select company_a from ids))) = 0, 'B no tiene permisos en A');
update public.companies set name = 'Hackeada' where id = (select company_a from ids);
select pg_temp.expect_error($$insert into public.branches(company_id, code, name) select company_a, 'X', 'Intrusa' from ids$$, 'B crea sucursal en A');
select pg_temp.expect_denied($$select public.set_role_permissions((select cajero_role_a from ids), '{}')$$, 'B modifica permisos de un rol de A');

-- Alta de cajero y administrador en A (lo hace la Edge Function con service_role)
reset role;
insert into public.company_members(company_id, user_id, role_id, all_branches)
select i.company_a, 'c0000000-0000-0000-0000-000000000003', r.id, false
from ids i join public.roles r on r.company_id = i.company_a and r.code = 'cajero';
insert into public.user_branch_access(member_id, branch_id)
select m.id, b.id from public.company_members m join public.branches b on b.company_id = m.company_id and b.code = 'NORTE'
where m.user_id = 'c0000000-0000-0000-0000-000000000003';
insert into public.company_members(company_id, user_id, role_id, all_branches)
select i.company_a, 'd0000000-0000-0000-0000-000000000004', r.id, true
from ids i join public.roles r on r.company_id = i.company_a and r.code = 'admin_empresa';
select pg_temp.check((select name from public.companies c join ids on c.id = ids.company_a) = 'Ferretería A', 'El UPDATE de B sobre A no tuvo efecto');
set role authenticated;

-- Candado 3: sucursales + restricciones de cajero
select pg_temp.login('c0000000-0000-0000-0000-000000000003');
select pg_temp.check((select count(*) from public.branches) = 1, 'Cajero solo ve su sucursal');
select pg_temp.check((select code from public.branches) = 'NORTE', 'Cajero ve la sucursal Norte');
select pg_temp.check((select count(*) from public.registers) = 0, 'Cajero no ve la caja de Matriz');
select pg_temp.check((select count(*) from public.audit_logs) = 0, 'Cajero no ve la bitácora');
select pg_temp.check((select count(*) from public.company_members) = 1, 'Cajero solo ve su membresía');
update public.companies set name = 'Cambio cajero';
update public.company_settings set allow_negative_stock = true;
select pg_temp.expect_error($$insert into public.branches(company_id, code, name) select company_a, 'SUR', 'Sur' from ids$$, 'cajero crea sucursal');
select pg_temp.expect_denied($$select public.set_role_permissions((select id from public.roles where code='cajero'), array['empresa.editar'])$$, 'cajero se otorga permisos');
select pg_temp.expect_denied($$select public.update_member((select id from public.company_members limit 1), (select id from public.roles where code='superadmin'), 'activo', true, null)$$, 'cajero se cambia su propio rol');
select pg_temp.expect_error($$insert into public.company_members(company_id, user_id, role_id) select company_a, auth.uid(), (select id from public.roles where code='superadmin') from ids$$, 'cajero inserta membresía');
select pg_temp.expect_error($$delete from public.audit_logs$$, 'cajero borra bitácora');
select pg_temp.expect_error($$insert into public.audit_logs(event_type, module, action) values ('auth','x','y')$$, 'cajero inserta en bitácora');

-- Administrador de empresa: no puede escalar a superadmin ni otorgar lo que no tiene
select pg_temp.login('d0000000-0000-0000-0000-000000000004');
select pg_temp.check((select count(*) from public.branches) = 2, 'Admin de empresa ve todas las sucursales');
select pg_temp.expect_denied($$select public.update_member((select id from public.company_members where user_id='c0000000-0000-0000-0000-000000000003'), (select id from public.roles where code='superadmin'), 'activo', true, null)$$, 'admin asigna superadmin');
select pg_temp.expect_denied($$select public.set_role_permissions((select id from public.roles where code='cajero'), array['respaldo.ejecutar'])$$, 'admin otorga permiso que no posee');
select pg_temp.expect_error($$update public.roles set code = 'otro' where code = 'cajero'$$, 'cambiar código de rol del sistema');
select public.set_role_permissions((select id from public.roles where code='cajero'), array['pos.vender','caja.abrir','caja.cerrar','productos.ver']);
select pg_temp.check((select count(*) from public.role_permissions rp join public.roles r on r.id=rp.role_id where r.code='cajero') = 4, 'Admin ajusta permisos del cajero');
select public.update_member((select id from public.company_members where user_id='c0000000-0000-0000-0000-000000000003'),
  (select id from public.roles where code='vendedor'), 'activo', false, array[(select id from public.branches where code='NORTE')]);
select pg_temp.check((select count(*) from public.audit_logs where action in ('permisos_rol_modificados','acceso_modificado')) = 2, 'Cambios de permisos quedan en bitácora');
select pg_temp.check((select count(*) from public.audit_logs where action = 'intento_escalar_privilegios') = 2, 'Intentos de escalar privilegios quedan en bitácora');
reset role;
select pg_temp.check((select count(*) from public.audit_logs where event_type = 'security' and action in ('permiso_denegado','intento_modificar_acceso_propio') and user_id = 'c0000000-0000-0000-0000-000000000003') = 2, 'Los 2 intentos del cajero quedan en bitácora');
select pg_temp.check((select count(*) from public.audit_logs where event_type = 'security' and user_id = 'b0000000-0000-0000-0000-000000000002' and company_id = (select company_a from ids)) = 1, 'Intento de B sobre A queda en la bitácora de A');
set role authenticated;

-- Alta de miembros y listado
reset role;
insert into auth.users(id, email) values ('e0000000-0000-0000-0000-000000000005','nuevo@test.local');
set role authenticated;
select pg_temp.expect_denied($$select public.add_member((select company_a from ids), 'e0000000-0000-0000-0000-000000000005', (select id from public.roles where code='superadmin'), true, null)$$, 'admin crea superadmin');
select pg_temp.check((public.add_member((select company_a from ids), 'e0000000-0000-0000-0000-000000000005', (select id from public.roles where code='cajero'), false, array[(select id from public.branches where code='NORTE')])->>'ok')::boolean, 'Admin agrega un cajero');
select pg_temp.check((select count(*) from public.list_members((select company_a from ids))) = 4, 'Listado de usuarios de A');
select pg_temp.login('c0000000-0000-0000-0000-000000000003');
select pg_temp.expect_error($$select * from public.list_members((select company_a from ids))$$, 'vendedor lista usuarios');
select pg_temp.expect_denied($$select public.add_member((select company_a from ids), 'b0000000-0000-0000-0000-000000000002', (select id from public.roles where code='vendedor'), true, null)$$, 'vendedor agrega usuario');
select pg_temp.login('b0000000-0000-0000-0000-000000000002');
select pg_temp.expect_error($$select * from public.list_members((select company_a from ids))$$, 'B lista usuarios de A');

-- Numeración de documentos
reset role;
select pg_temp.check(app.next_document_number((select id from public.branches where code='NORTE'), 'ticket') = 'TA-000001', 'Primer ticket TA-000001');
select pg_temp.check(app.next_document_number((select id from public.branches where code='NORTE'), 'ticket') = 'TA-000002', 'Segundo ticket TA-000002');

select pg_temp.expect_error($$update public.document_sequences set next_number = 1 where doc_type = 'ticket' and branch_id = (select id from public.branches where code='NORTE')$$, 'retroceder numeración');

-- La bitácora es inmutable incluso para el dueño de la base
select pg_temp.expect_error($$update public.audit_logs set action = 'x'$$, 'modificar bitácora como postgres');
select pg_temp.expect_error($$delete from public.audit_logs$$, 'borrar bitácora como postgres');

select 'TODAS LAS PRUEBAS DE FASE 1 PASARON' as resultado;
