-- Pruebas: cierre general del sistema por el superadministrador.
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
create temp table k (name text primary key, id uuid);
grant all on k to authenticated;
grant execute on all functions in schema pg_temp to authenticated;

insert into auth.users(id, email, raw_user_meta_data) values
 ('b1000000-0000-0000-0000-000000000001','dueno.lock@test.local','{"full_name":"Dueño"}'),
 ('b2000000-0000-0000-0000-000000000002','cajero.lock@test.local','{"full_name":"Cajero"}');
set role authenticated;
select pg_temp.login('b1000000-0000-0000-0000-000000000001');
insert into k values ('co', public.create_company('Bloqueo Pruebas'));
select public.add_member((select id from k where name='co'), 'b2000000-0000-0000-0000-000000000002',
  (select id from public.roles where company_id = (select id from k where name='co') and code = 'supervisor'), true, null);

select pg_temp.login('b2000000-0000-0000-0000-000000000002');
select pg_temp.check((select count(*) from public.branches where company_id = (select id from k where name='co')) = 1, 'Con sistema abierto el supervisor ve datos');
select pg_temp.check((public.set_system_lock((select id from k where name='co'), true)->>'ok')::boolean = false, 'Supervisor no puede cerrar el sistema');
update public.company_settings set system_locked = true where company_id = (select id from k where name='co');
select pg_temp.check((select count(*) from public.branches where company_id = (select id from k where name='co')) = 1, 'Escritura directa no cierra el sistema');

select pg_temp.login('b1000000-0000-0000-0000-000000000001');
select pg_temp.check((public.set_system_lock((select id from k where name='co'), true, 'Cierre de jornada')->>'ok')::boolean, 'Superadministrador cierra el sistema');
select pg_temp.check((select count(*) from public.branches where company_id = (select id from k where name='co')) = 1, 'Superadministrador sigue con acceso');

select pg_temp.login('b2000000-0000-0000-0000-000000000002');
select pg_temp.check((select count(*) from public.branches where company_id = (select id from k where name='co')) = 0, 'Sistema cerrado: el supervisor no ve datos');
select pg_temp.check(not app.has_perm((select id from k where name='co'), 'pos.vender'), 'Sistema cerrado: sin permisos en el servidor');
select pg_temp.check((public.my_context()->0->>'locked')::boolean and jsonb_array_length(public.my_context()->0->'branches') = 0, 'my_context avisa del cierre');
select pg_temp.expect_error($$select public.open_sessions_overview((select id from k where name='co'))$$, 'consultar panel con sistema cerrado');

select pg_temp.login('b1000000-0000-0000-0000-000000000001');
select public.set_system_lock((select id from k where name='co'), false);
select pg_temp.login('b2000000-0000-0000-0000-000000000002');
select pg_temp.check((select count(*) from public.branches where company_id = (select id from k where name='co')) = 1, 'Al abrir el sistema el supervisor recupera el acceso');
reset role;
select 'TODAS LAS PRUEBAS DE BLOQUEO PASARON' as resultado;
