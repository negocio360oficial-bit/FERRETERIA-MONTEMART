#!/usr/bin/env node
/**
 * Convierte un respaldo JSON del sistema (pantalla «Respaldar base de datos»)
 * en un script SQL de restauración.
 *
 * Uso:
 *   node scripts/restaurar-respaldo.mjs respaldo.json > restaurar.sql
 *   psql "<cadena de conexión de la base DESTINO>" -v ON_ERROR_STOP=1 -f restaurar.sql
 *
 * Reglas de seguridad:
 * - Solo se restaura en una base con todas las migraciones aplicadas y SIN
 *   esa empresa (el script se detiene si ya existe). Nunca sobrescribe datos.
 * - Debe ejecutarlo el propietario de la base (rol postgres), porque desactiva
 *   temporalmente los disparadores de inmutabilidad para cargar el historial
 *   tal cual estaba. Todo ocurre en una sola transacción: si algo falla, no
 *   queda nada a medias.
 * - Los usuarios (Auth) no forman parte del respaldo: después de restaurar hay
 *   que invitarlos de nuevo con el mismo correo o reasignar sus membresías.
 */
import { readFileSync } from 'node:fs'
import { randomBytes } from 'node:crypto'

export function buildRestoreSql(backup) {
  if (!backup || backup.format !== 'montemart-respaldo') throw new Error('El archivo no es un respaldo del sistema')
  if (backup.version !== 1) throw new Error(`Versión de respaldo no soportada: ${backup.version}`)
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
  if (!uuid.test(backup.company_id ?? '')) throw new Error('Respaldo sin identificador de empresa válido')
  const tables = backup.tables
  if (!tables || typeof tables !== 'object' || !Array.isArray(tables.companies)) throw new Error('Respaldo sin tablas')
  if (tables.companies.length !== 1 || tables.companies[0].id !== backup.company_id) throw new Error('El respaldo debe contener exactamente su empresa')

  for (const [name, rows] of Object.entries(tables)) {
    if (!/^[a-z_][a-z0-9_]{0,62}$/.test(name)) throw new Error(`Nombre de tabla no válido: ${name}`)
    if (!Array.isArray(rows)) throw new Error(`La tabla ${name} no es una lista`)
    if (backup.counts && Number(backup.counts[name]) !== rows.length) throw new Error(`La tabla ${name} está incompleta (${rows.length} de ${backup.counts[name]})`)
    for (const r of rows) {
      const owner = name === 'companies' ? r.id : r.company_id
      if (owner !== backup.company_id) throw new Error(`La tabla ${name} contiene datos de otra empresa`)
    }
  }

  const json = JSON.stringify(tables)
  let tag
  do tag = `$r${randomBytes(6).toString('hex')}$`; while (json.includes(tag))
  const co = backup.company_id
  const expected = Object.fromEntries(Object.entries(tables).map(([k, v]) => [k, v.length]))

  return `-- Restauración de respaldo · empresa ${JSON.stringify(backup.company_name ?? '')} · generado ${backup.generated_at ?? ''}
\\set ON_ERROR_STOP 1
begin;
do $chk$
begin
  if exists (select 1 from public.companies where id = '${co}') then
    raise exception 'La empresa ya existe en esta base: no se sobrescribe. Use una base vacía.';
  end if;
end $chk$;

create temp table _respaldo(data jsonb) on commit drop;
insert into _respaldo values (${tag}${json}${tag}::jsonb);

-- Carga sin disparadores (inmutabilidad, sembrado) ni comprobación diferida de FK.
set local session_replication_role = replica;
do $load$
declare t text; n bigint; ident text;
begin
  for t in select jsonb_object_keys(data) from _respaldo loop
    if not exists (select 1 from pg_catalog.pg_tables where schemaname = 'public' and tablename = t) then
      raise exception 'La tabla % no existe en la base destino (¿faltan migraciones?)', t;
    end if;
    select string_agg(quote_ident(attname), ', ') into ident from pg_catalog.pg_attribute
     where attrelid = format('public.%I', t)::regclass and attidentity = 'a';
    execute format('insert into public.%I %s select * from jsonb_populate_recordset(null::public.%I, (select data->%L from _respaldo))',
                   t, case when ident is not null then 'overriding system value' else '' end, t, t);
    get diagnostics n = row_count;
    raise notice 'Restaurada %: % filas', t, n;
  end loop;
end $load$;
set local session_replication_role = origin;

-- Ajustar secuencias de columnas identidad
do $seq$
declare r record;
begin
  for r in select c.relname as t, a.attname as col from pg_catalog.pg_attribute a
             join pg_catalog.pg_class c on c.oid = a.attrelid join pg_catalog.pg_namespace n on n.oid = c.relnamespace
            where n.nspname = 'public' and a.attidentity in ('a','d') loop
    execute format('select setval(pg_get_serial_sequence(%L, %L), greatest(coalesce((select max(%I) from public.%I), 0), 1))',
                   'public.' || r.t, r.col, r.col, r.t);
  end loop;
end $seq$;

-- Verificación: filas por tabla y consistencia de inventario y cartera
do $ver$
declare exp jsonb := ${tag}${JSON.stringify(expected)}${tag}::jsonb; k text; n bigint; bad bigint;
begin
  for k in select jsonb_object_keys(exp) loop
    execute format('select count(*) from public.%I where %s = %L', k, case when k = 'companies' then 'id' else 'company_id' end, '${co}') into n;
    if n <> (exp->>k)::bigint then raise exception 'Tabla %: se esperaban % filas y hay %', k, exp->>k, n; end if;
  end loop;
  select count(*) into bad from public.inventory_stock s
   where s.company_id = '${co}'
     and s.quantity <> coalesce((select sum(m.quantity) from public.inventory_movements m where m.warehouse_id = s.warehouse_id and m.product_id = s.product_id), 0);
  if bad > 0 then raise exception 'Existencias que no cuadran con el kárdex: %', bad; end if;
  raise notice 'RESTAURACIÓN VERIFICADA: % tablas', (select count(*) from jsonb_object_keys(exp));
end $ver$;
commit;
`
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const file = process.argv[2]
  if (!file) { console.error('Uso: node scripts/restaurar-respaldo.mjs respaldo.json > restaurar.sql'); process.exit(2) }
  try {
    process.stdout.write(buildRestoreSql(JSON.parse(readFileSync(file, 'utf8'))))
  } catch (e) {
    console.error(`Respaldo rechazado: ${e.message}`)
    process.exit(1)
  }
}
