-- Varias computadoras (etapa 2): cada computadora con su serie de documentos, sus
-- números de turno y sus cajas. Se simula ser la computadora 2 o la 3 escribiendo
-- su identidad en app.sync_local (en la nube esa tabla está vacía).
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
create or replace function pg_temp.soy(p_num int) returns void language sql as $$
  delete from app.sync_local;
  insert into app.sync_local(clave, valor)
  select x.c, x.v from (values ('numero', p_num::text), ('nodo_id', 'd2300000-0000-0000-0000-00000000000' || p_num), ('nodo_nombre', 'PC-' || p_num)) x(c, v)
   where p_num is not null $$;
grant all on k to authenticated, anon;
grant execute on all functions in schema pg_temp to authenticated, anon;

select pg_temp.check(not exists (
    select 1 from pg_proc p where p.pronamespace in ('public'::regnamespace, 'app'::regnamespace)
       and p.proname <> 'open_cash_session'
       and p.prosrc like $q$%user_id = auth.uid() and status = 'abierto'%$q$
       and p.prosrc not like $q$%user_id = auth.uid() and status = 'abierto' and app.turno_de_aqui(sync_node_id, register_id)%$q$),
  'Toda operación de caja usa los turnos abiertos en ESTA computadora');
select pg_temp.check(not exists (select 1 from pg_indexes where indexname in ('ux_session_register_open', 'ux_session_user_open')),
  'Un turno repetido que llega de otra computadora no puede trabar la sincronización');
select pg_temp.check(not exists (select 1 from app.sync_local), 'En la nube la computadora no tiene número');

insert into auth.users(id, email, raw_user_meta_data, encrypted_password) values
 ('d2300000-0000-0000-0000-000000000101','duena.varias@test.local','{"full_name":"Dueña"}', '$2a$10$x');
set role authenticated;
select pg_temp.login('d2300000-0000-0000-0000-000000000101');
select pg_temp.put('co', public.create_company('Tienda Varias')::text);
reset role;
select pg_temp.put('br', (select id::text from public.branches where company_id = pg_temp.get('co')::uuid limit 1));
select pg_temp.put('r1', (select id::text from public.registers where company_id = pg_temp.get('co')::uuid order by code limit 1));
insert into public.registers(company_id, branch_id, code, name) values (pg_temp.get('co')::uuid, pg_temp.get('br')::uuid, 'CAJAX', 'Caja extra');
select pg_temp.put('r2', (select id::text from public.registers where company_id = pg_temp.get('co')::uuid and code = 'CAJAX'));

begin;
-- ------------------------------------------------------------ computadora 2
select pg_temp.soy(2);
set role authenticated;
select pg_temp.login('d2300000-0000-0000-0000-000000000101');
select pg_temp.check(public.my_cash_session(pg_temp.get('co')::uuid) is null, 'Sin turno abierto');
select pg_temp.put('s1', public.open_cash_session(pg_temp.get('r1')::uuid, 100)::text);
reset role;
select pg_temp.check((pg_temp.get('s1')::jsonb->>'number')::int = 20001, 'La computadora 2 numera sus turnos desde 20001');
select pg_temp.check((select sync_node_id::text = 'd2300000-0000-0000-0000-000000000002' and sync_node_name = 'PC-2'
  from public.registers where id = pg_temp.get('r1')::uuid), 'La caja queda asignada a la computadora donde se abrió el turno');
select pg_temp.check((select sync_node_id::text = 'd2300000-0000-0000-0000-000000000002' and sync_node_name = 'PC-2'
  from public.cash_sessions where id = (pg_temp.get('s1')::jsonb->>'id')::uuid), 'El turno recuerda la computadora donde se abrió');
select pg_temp.check(app.next_document_number(pg_temp.get('br')::uuid, 'ticket') = 'TA2-000001'
  and app.next_document_number(pg_temp.get('br')::uuid, 'ticket') = 'TA2-000002',
  'La computadora 2 numera sus tickets con su propia serie (TA2-…)');
select pg_temp.check((select prefix = 'T' and padding = 6 from public.document_sequences
  where branch_id = pg_temp.get('br')::uuid and doc_type = 'ticket' and series = 'A2'), 'La serie propia copia prefijo y relleno de la serie A');
set role authenticated;
select pg_temp.login('d2300000-0000-0000-0000-000000000101');
select pg_temp.check(public.my_cash_session(pg_temp.get('co')::uuid)->>'id' = pg_temp.get('s1')::jsonb->>'id'
  and public.my_cash_session(pg_temp.get('co')::uuid)->'registers'->>'code' is not null, 'El punto de venta encuentra el turno de esta computadora');
reset role;

-- ------------------------------------------------------------ computadora 3
select pg_temp.soy(3);
select pg_temp.check(app.next_document_number(pg_temp.get('br')::uuid, 'ticket') = 'TA3-000001',
  'La computadora 3 tiene su propia serie: nunca repite un número de la 2');
set role authenticated;
select pg_temp.login('d2300000-0000-0000-0000-000000000101');
select pg_temp.check(public.my_cash_session(pg_temp.get('co')::uuid) is null,
  'En la computadora 3 no se usa el turno de una caja de la computadora 2');
select pg_temp.expect_error($$select public.open_cash_session(pg_temp.get('r1')::uuid, 50)$$,
  'Abrir en la computadora 3 una caja asignada a la 2', '%asignada a la computadora «PC-2»%');
select pg_temp.expect_error($$select public.open_cash_session(pg_temp.get('r2')::uuid, 50)$$,
  'Abrir otro turno teniendo uno abierto en otra computadora', '%ya tiene un turno abierto%');
reset role;

-- Llega (sin conexión) un turno del mismo cajero abierto en la computadora 3: entra y queda aviso.
select pg_temp.soy(null);
select set_config('app.sync_apply', 'on', true);
select app.sync_apply_change('cash_sessions', 'I', null,
  (select to_jsonb(s) || jsonb_build_object('id', 'd2300000-0000-0000-0000-0000000000a3', 'register_id', pg_temp.get('r2'), 'number', 30001,
       'sync_node_id', 'd2300000-0000-0000-0000-000000000003', 'sync_node_name', 'PC-3')
     from public.cash_sessions s where id = (pg_temp.get('s1')::jsonb->>'id')::uuid));
select set_config('app.sync_apply', '', true);
select pg_temp.check((select count(*) from public.cash_sessions where company_id = pg_temp.get('co')::uuid and status = 'abierto') = 2
  and exists (select 1 from app.sync_avisos where tipo = 'turno_duplicado' and ref_id = 'd2300000-0000-0000-0000-000000000101'),
  'Un turno repetido hecho sin conexión llega igual y queda con aviso para revisar');
select pg_temp.soy(2);
set role authenticated;
select pg_temp.login('d2300000-0000-0000-0000-000000000101');
select pg_temp.check(public.my_cash_session(pg_temp.get('co')::uuid)->>'id' = pg_temp.get('s1')::jsonb->>'id',
  'Cada computadora sigue con su propio turno (la 2 no toma el de la 3)');
reset role;
select pg_temp.soy(null);

-- Dos computadoras abren la MISMA caja a la vez sin conexión: llega un turno de la 3 en la caja 1,
-- abierto antes que el de la 2. La caja queda de la computadora del turno más antiguo, con aviso.
select set_config('app.sync_apply', 'on', true);
select app.sync_apply_change('cash_sessions', 'I', null,
  (select to_jsonb(s) || jsonb_build_object('id', 'd2300000-0000-0000-0000-0000000000b3', 'number', 30002,
     'user_id', 'd2300000-0000-0000-0000-000000000101', 'opened_at', s.opened_at - interval '1 minute',
     'sync_node_id', 'd2300000-0000-0000-0000-000000000003', 'sync_node_name', 'PC-3')
     from public.cash_sessions s where id = (pg_temp.get('s1')::jsonb->>'id')::uuid));
select set_config('app.sync_apply', '', true);
select pg_temp.check((select sync_node_name = 'PC-3' from public.registers where id = pg_temp.get('r1')::uuid)
  and exists (select 1 from app.sync_avisos where tipo = 'caja_duplicada' and ref_id = pg_temp.get('r1')),
  'Caja abierta a la vez en dos computadoras: queda de la del turno más antiguo (igual en todas) y con aviso');
select set_config('app.sync_apply', 'on', true);
select app.sync_apply_change('registers', 'U', null,
  (select to_jsonb(r) || jsonb_build_object('sync_node_id', 'd2300000-0000-0000-0000-000000000002', 'sync_node_name', 'PC-2')
     from public.registers r where id = pg_temp.get('r1')::uuid));
select set_config('app.sync_apply', '', true);
select pg_temp.check((select sync_node_name = 'PC-3' from public.registers where id = pg_temp.get('r1')::uuid),
  'Aunque llegue después la asignación de la otra computadora, la caja sigue con la del turno más antiguo');

-- ------------------------------------------------------------ nube y revocación
select pg_temp.check(app.next_document_number(pg_temp.get('br')::uuid, 'ticket') like 'TA-%' and app.next_session_number(pg_temp.get('co')::uuid) < 10000,
  'En la nube se sigue usando la serie A y turnos menores de 10000');
select app.sync_liberar_cajas('d2300000-0000-0000-0000-000000000003');
select pg_temp.check((select sync_node_id is null and sync_node_name is null from public.registers where id = pg_temp.get('r1')::uuid),
  'Al revocar o reemplazar una computadora sus cajas quedan libres');
rollback;

select pg_temp.check(not exists (select 1 from app.sync_local), 'La prueba no deja identidad de computadora en la base');
do $$ begin raise notice 'PRUEBAS DE VARIAS COMPUTADORAS PASARON'; end $$;
