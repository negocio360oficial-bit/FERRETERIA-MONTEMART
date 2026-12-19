-- Funciones internas del servidor local (se ejecutan después de las migraciones,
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

-- Mismas reglas que las políticas de storage de la nube.
create or replace function local_srv.puede_editar_imagen(p_user uuid, p_name text) returns table(allowed boolean)
language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', p_user::text, true);
  return query select coalesce(app.has_perm(app.try_uuid(split_part(p_name, '/', 1)), 'productos.editar'), false);
  perform set_config('request.jwt.claim.sub', '', true);
end $$;
revoke all on all functions in schema local_srv from public, anon, authenticated;
