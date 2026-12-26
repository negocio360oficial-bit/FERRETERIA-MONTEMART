var e=`-- Funciones internas del servidor local (se ejecutan después de las migraciones,
-- en cada arranque). Esquema local_srv: no expuesto por la API.

-- Operaciones hechas en esta computadora (todas dejan rastro en la bitácora
-- con numeración local, que empieza en 1 000 000 000 000).
create or replace function local_srv.operaciones_locales() returns bigint
language sql stable as $$
  select count(*) from public.audit_logs where id >= 1000000000000
$$;

-- Lleva las secuencias de identificadores numéricos al rango local.
create or replace function local_srv.separar_secuencias(p_inicio bigint) returns void
language plpgsql as $$
declare r record; v_max bigint;
begin
  for r in
    select c.relname as tabla, a.attname as col, pg_get_serial_sequence(format('public.%I', c.relname), a.attname) as seq
      from pg_class c join pg_attribute a on a.attrelid = c.oid
     where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and a.attnum > 0 and not a.attisdropped
       and pg_get_serial_sequence(format('public.%I', c.relname), a.attname) is not null
  loop
    execute format('select max(%I) from public.%I', r.col, r.tabla) into v_max;
    perform setval(r.seq, greatest(coalesce(v_max, 0) + 1, p_inicio), false);
  end loop;
end $$;

-- Después de restaurar un respaldo y recuperar desde la nube: las filas
-- recuperadas tienen identificadores mayores que las secuencias restauradas.
-- Adelanta cada secuencia hasta el mayor identificador del rango de esta tienda.
create or replace function local_srv.adelantar_secuencias(p_inicio bigint) returns void
language plpgsql as $$
declare r record; v_max bigint; v_actual bigint;
begin
  for r in
    select c.relname as tabla, a.attname as col, pg_get_serial_sequence(format('public.%I', c.relname), a.attname) as seq
      from pg_class c join pg_attribute a on a.attrelid = c.oid
     where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and a.attnum > 0 and not a.attisdropped
       and pg_get_serial_sequence(format('public.%I', c.relname), a.attname) is not null
  loop
    execute format('select max(%I) from public.%I where %I >= $1 and %I < $1 + 1000000000000', r.col, r.tabla, r.col, r.col)
      into v_max using p_inicio;
    execute format('select case when is_called then last_value else last_value - 1 end from %s', r.seq) into v_actual;
    if v_max is not null and v_max > v_actual then
      perform setval(r.seq, v_max + 1, false);
    end if;
  end loop;
end $$;

-- Mismas reglas que las políticas de storage de la nube.
create or replace function local_srv.puede_editar_imagen(p_user uuid, p_name text) returns table(allowed boolean)
language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', p_user::text, true);
  return query select coalesce(app.has_perm(app.try_uuid(split_part(p_name, '/', 1)), 'productos.editar'), false);
  perform set_config('request.jwt.claim.sub', '', true);
end $$;
revoke all on all functions in schema local_srv from public, anon, authenticated;

-- ------------------------------------------------ sincronización (etapa 2)
-- Esta base es la de la TIENDA: todo cambio se anota para enviarlo y la
-- guardia de operaciones no aplica (ver migración servidor_local_sync).
do $$ begin
  execute format('alter database %I set app.sync_role = %L', current_database(), 'tienda');
end $$;

create table if not exists local_srv.sync_estado (
  id             int primary key default 1 check (id = 1),
  pull_cursor    bigint not null default 0,      -- último cambio de la nube recibido
  push_cursor    bigint not null default 0,      -- último cambio de la tienda enviado
  ultimo_ok      timestamptz,
  ultimo_intento timestamptz,
  ultimo_error   text
);
insert into local_srv.sync_estado(id) values (1) on conflict do nothing;
-- Después de restaurar un respaldo: recuperar desde la nube lo enviado después de él.
alter table local_srv.sync_estado add column if not exists recuperar boolean not null default false;
alter table local_srv.sync_estado add column if not exists recuperar_hasta bigint;
create table if not exists local_srv.sync_conflictos (
  id bigserial primary key, tabla text not null, pk jsonb not null, fila_nube jsonb,
  detectado timestamptz not null default now());
create table if not exists local_srv.sync_errores (
  id bigserial primary key, direccion text not null, cambio_id bigint, tabla text, pk jsonb, error text,
  ocurrido timestamptz not null default now());

-- Fotos de productos ya igualadas con la nube (ver imagenes.go).
create table if not exists local_srv.imagenes_nube (
  path text primary key,
  estado text not null check (estado in ('ok', 'error', 'omitida')),
  error text,
  intentos int not null default 0,
  reintentar timestamptz not null default now(),
  actualizado timestamptz not null default now());

-- Operaciones hechas en la tienda que aún no llegan a la nube.
create or replace function local_srv.operaciones_locales() returns bigint
language sql stable as $$
  select count(*) from app.sync_changes where id > (select push_cursor from local_srv.sync_estado)
$$;

-- Aplica cambios recibidos de la nube. Si la misma fila cambió en la tienda
-- y aún no se envió, gana la tienda (se anota el conflicto). Las filas de
-- saldos (existencias, lotes, cuentas, devuelto, recibido) no compiten: se
-- aplican y se vuelven a calcular con los movimientos (app.sync_recalc).
create or replace function local_srv.sync_aplicar_nube(p_changes jsonb) returns jsonb
language plpgsql as $$
declare
  c jsonb;
  v_push bigint := (select push_cursor from local_srv.sync_estado);
  n_ok int := 0; n_conf int := 0; n_err int := 0;
begin
  perform set_config('app.sync_apply', 'on', true);
  for c in select * from jsonb_array_elements(p_changes) loop
    if not app.sync_es_derivada(c ->> 'tabla') and exists (select 1 from app.sync_changes s where s.id > v_push and s.tabla = c ->> 'tabla' and s.pk = c -> 'pk') then
      insert into local_srv.sync_conflictos(tabla, pk, fila_nube) values (c ->> 'tabla', c -> 'pk', c -> 'fila');
      n_conf := n_conf + 1;
      continue;
    end if;
    begin
      perform app.sync_apply_change(c ->> 'tabla', c ->> 'op', c -> 'pk', c -> 'fila');
      n_ok := n_ok + 1;
    exception when others then
      insert into local_srv.sync_errores(direccion, cambio_id, tabla, pk, error)
      values ('nube a tienda', (c ->> 'id')::bigint, c ->> 'tabla', c -> 'pk', sqlerrm);
      n_err := n_err + 1;
    end;
  end loop;
  perform set_config('app.sync_apply', '', true);
  return jsonb_build_object('aplicados', n_ok, 'conflictos', n_conf, 'errores', n_err);
end $$;

-- Las tablas o disparadores que traiga una versión nueva también se sincronizan.
select app.sync_install_capture();
select app.sync_wrap_triggers();
revoke all on all functions in schema local_srv from public, anon, authenticated;
revoke all on all tables in schema local_srv from public, anon, authenticated;
`;export{e as default};