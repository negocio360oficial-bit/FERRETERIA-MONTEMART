var e=`-- =====================================================================
-- Servidor de la tienda (etapa 2): sincronización en ambos sentidos.
--
-- Reglas:
--   * La TIENDA manda en las operaciones (ventas, caja, inventario, crédito,
--     compras, apartados, finanzas, cotizaciones, numeración). Mientras la
--     empresa tiene un servidor de tienda ACTIVO, la nube no acepta esas
--     operaciones (disparador trg_sync_guard): se hacen en la tienda y llegan
--     a la nube por la sincronización.
--   * Catálogo, clientes, proveedores, configuración, usuarios y roles se
--     pueden cambiar en los dos lados. Si la misma fila cambió en ambos
--     antes de sincronizar, gana la tienda (y la tienda anota el conflicto).
--   * Cada cambio de fila queda en app.sync_changes (disparador
--     trg_sync_capture). En la nube solo se anota si la empresa tiene un
--     servidor activo; en la tienda (app.sync_role = 'tienda') siempre.
--   * Al aplicar cambios que llegan del otro lado (app.sync_apply = 'on')
--     no se vuelven a ejecutar las reglas de negocio (ya se ejecutaron donde
--     se hizo la operación): todos los disparadores de fila llevan
--     "WHEN (app.sync_normal())". Excepción: la bitácora sigue sin poder
--     modificarse ni borrarse (trg_audit_no_update / trg_audit_no_truncate).
--   * Una migración que cree tablas o disparadores nuevos debe terminar con
--       select app.sync_install_capture(); select app.sync_wrap_triggers();
--     (la prueba 17 lo comprueba).
-- =====================================================================

-- Rango de identificadores numéricos de cada servidor (no chocan entre sí ni con la nube).
create sequence app.sync_node_base_seq start 1;
alter table app.sync_nodes
  add column id_base bigint,
  add column pull_cursor bigint not null default 0,
  add column last_push_at timestamptz,
  add column last_pull_at timestamptz;

create table app.sync_changes (
  id         bigint generated always as identity primary key,
  tabla      text not null,
  op         char(1) not null check (op in ('I', 'U', 'D')),
  pk         jsonb not null,
  fila       jsonb,
  company_id uuid,
  origen     uuid,                 -- servidor que envió el cambio (null = hecho aquí)
  capturado  timestamptz not null default clock_timestamp()
);
create index ix_sync_changes_company on app.sync_changes(company_id, id);
create index ix_sync_changes_capturado on app.sync_changes(capturado);
revoke all on app.sync_changes from public, anon, authenticated;

-- true salvo mientras se aplican cambios recibidos del otro lado.
create or replace function app.sync_normal() returns boolean
language sql stable set search_path = '' as $$
  select coalesce(current_setting('app.sync_apply', true), '') <> 'on'
$$;
grant execute on function app.sync_normal() to public;

-- Lectura consistente de app.sync_changes: quien anota un cambio toma el
-- candado compartido; quien lee toma el exclusivo y así espera a que terminen
-- las transacciones en curso (ningún cambio con número menor aparece después).
create or replace function app.sync_read_lock() returns void
language sql volatile set search_path = '' as $$
  select pg_advisory_xact_lock(7310001)
$$;

-- ---------------------------------------------------------------- captura
create or replace function app.sync_capture() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_row jsonb := to_jsonb(case when tg_op = 'DELETE' then old else new end);
  v_pk jsonb;
  v_company uuid;
  v_origen uuid;
begin
  if tg_op = 'UPDATE' and to_jsonb(old) = v_row then return null; end if;
  if coalesce(current_setting('app.sync_apply', true), '') = 'on' then
    -- En la tienda lo recibido de la nube no se reenvía. En la nube sí se
    -- anota (con su origen) para los demás servidores de la empresa.
    if coalesce(current_setting('app.sync_role', true), '') = 'tienda' then return null; end if;
    v_origen := nullif(current_setting('app.sync_origin', true), '')::uuid;
  end if;
  select jsonb_object_agg(k, v_row -> k) into v_pk from unnest(tg_argv) k;
  v_company := case tg_table_name
    when 'companies' then (v_row ->> 'id')::uuid
    when 'role_permissions' then (select r.company_id from public.roles r where r.id = (v_row ->> 'role_id')::uuid)
    when 'user_branch_access' then (select m.company_id from public.company_members m where m.id = (v_row ->> 'member_id')::uuid)
    when 'profiles' then null
    else (v_row ->> 'company_id')::uuid end;
  if coalesce(current_setting('app.sync_role', true), '') <> 'tienda' then
    if v_company is null then
      if tg_table_name <> 'profiles' or not exists (select 1 from app.sync_nodes n where n.status = 'activo') then return null; end if;
    elsif not exists (select 1 from app.sync_nodes n where n.company_id = v_company and n.status = 'activo') then
      return null;
    end if;
  end if;
  perform pg_advisory_xact_lock_shared(7310001);
  insert into app.sync_changes(tabla, op, pk, fila, company_id, origen)
  values (tg_table_name, left(tg_op, 1), v_pk, case when tg_op = 'DELETE' then null else v_row end, v_company, v_origen);
  return null;
end $$;

-- Cuentas de usuario: solo lo necesario para entrar (nunca tokens ni sesiones).
-- Se llama aa_… para ejecutarse ANTES que on_auth_user_created: la cuenta
-- queda anotada antes que su perfil.
create or replace function app.sync_capture_auth() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_row jsonb; v_id uuid := coalesce(new.id, old.id);
begin
  if tg_op = 'UPDATE' and new.email is not distinct from old.email
     and new.encrypted_password is not distinct from old.encrypted_password
     and new.raw_user_meta_data is not distinct from old.raw_user_meta_data
     and new.banned_until is not distinct from old.banned_until then
    return null;
  end if;
  if coalesce(current_setting('app.sync_apply', true), '') = 'on'
     and coalesce(current_setting('app.sync_role', true), '') = 'tienda' then
    return null;
  end if;
  if coalesce(current_setting('app.sync_role', true), '') <> 'tienda'
     and not exists (select 1 from app.sync_nodes n where n.status = 'activo') then
    return null;
  end if;
  if tg_op <> 'DELETE' then
    v_row := jsonb_build_object('id', new.id, 'email', new.email, 'encrypted_password', new.encrypted_password,
      'raw_user_meta_data', new.raw_user_meta_data, 'banned_until', new.banned_until);
  end if;
  perform pg_advisory_xact_lock_shared(7310001);
  insert into app.sync_changes(tabla, op, pk, fila, company_id, origen)
  values ('_auth_users', left(tg_op, 1), jsonb_build_object('id', v_id), v_row, null,
    case when coalesce(current_setting('app.sync_apply', true), '') = 'on'
         then nullif(current_setting('app.sync_origin', true), '')::uuid end);
  return null;
end $$;

-- Pone el disparador de captura en cada tabla de public (idempotente).
create or replace function app.sync_install_capture() returns int
language plpgsql set search_path = '' as $$
declare r record; v_pk text; n int := 0;
begin
  for r in
    select c.oid, c.relname from pg_class c
     where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and c.relname <> 'permissions'
       and not exists (select 1 from pg_trigger t where t.tgrelid = c.oid and t.tgname = 'trg_sync_capture')
  loop
    select string_agg(quote_literal(a.attname), ', ' order by array_position(i.indkey::int2[], a.attnum)) into v_pk
      from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any(i.indkey)
     where i.indrelid = r.oid and i.indisprimary;
    if v_pk is null then raise exception 'La tabla public.% no tiene llave primaria: no se puede sincronizar', r.relname; end if;
    execute format('create trigger trg_sync_capture after insert or update or delete on public.%I for each row execute function app.sync_capture(%s)',
                   r.relname, v_pk);
    n := n + 1;
  end loop;
  if not exists (select 1 from pg_trigger where tgrelid = 'auth.users'::regclass and tgname = 'aa_trg_sync_capture_auth') then
    create trigger aa_trg_sync_capture_auth after insert or update or delete on auth.users
      for each row execute function app.sync_capture_auth();
  end if;
  return n;
end $$;

-- Agrega "WHEN (app.sync_normal())" a los disparadores de fila (idempotente).
create or replace function app.sync_wrap_triggers() returns int
language plpgsql set search_path = '' as $$
declare r record; v_def text; n int := 0;
begin
  for r in
    select t.oid, t.tgname, c.relname from pg_trigger t join pg_class c on c.oid = t.tgrelid
     where c.relnamespace = 'public'::regnamespace and not t.tgisinternal
       and (t.tgtype & 1) = 1                     -- de fila
       and t.tgqual is null                       -- aún sin WHEN
       and t.tgname not like 'trg_sync\\_%'
       and t.tgname <> 'trg_audit_no_update'      -- la bitácora sigue inmutable
  loop
    v_def := pg_get_triggerdef(r.oid);
    if position(' EXECUTE FUNCTION ' in v_def) = 0 then continue; end if;
    v_def := replace(v_def, ' EXECUTE FUNCTION ', ' WHEN (app.sync_normal()) EXECUTE FUNCTION ');
    execute format('drop trigger %I on public.%I', r.tgname, r.relname);
    execute v_def;
    n := n + 1;
  end loop;
  return n;
end $$;

-- ------------------------------------------------- guardia de operaciones
-- Mientras la empresa tiene servidor de tienda activo, estas tablas solo
-- cambian en la tienda (o al aplicar lo que la tienda envía).
create or replace function app.sync_store_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_company uuid := (to_jsonb(coalesce(new, old)) ->> 'company_id')::uuid;
begin
  if coalesce(current_setting('app.sync_apply', true), '') = 'on'
     or coalesce(current_setting('app.sync_role', true), '') = 'tienda' then
    return coalesce(new, old);
  end if;
  if v_company is not null and exists (select 1 from app.sync_nodes n where n.company_id = v_company and n.status = 'activo') then
    raise exception 'Esta empresa trabaja con el servidor de la tienda: haga esta operación en la tienda (o revoque el servidor en Configuración)'
      using errcode = '42501';
  end if;
  return coalesce(new, old);
end $$;

do $$
declare t text;
begin
  foreach t in array array[
    'sales', 'sale_returns', 'cash_sessions', 'cash_movements',
    'inventory_movements', 'inventory_stock', 'inventory_documents', 'inventory_sessions', 'product_lots',
    'accounts_receivable', 'customer_payments', 'accounts_payable', 'supplier_payments',
    'purchases', 'purchase_orders', 'layaways', 'layaway_payments', 'finance_entries', 'quotations',
    'document_sequences', 'offline_sales', 'suspended_sales']
  loop
    if not exists (select 1 from pg_attribute a where a.attrelid = format('public.%I', t)::regclass
                    and a.attname = 'company_id' and not a.attisdropped) then
      raise exception 'La tabla % no tiene company_id: revise la guardia del servidor de la tienda', t;
    end if;
    execute format('create trigger trg_sync_guard before insert or update or delete on public.%I for each row execute function app.sync_store_guard()', t);
  end loop;
end $$;

-- ---------------------------------------------------- aplicar un cambio
create or replace function app.sync_apply_auth_user(p_row jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_full jsonb;
  v_cols text;
  v_set text;
begin
  -- Campos que GoTrue (Supabase Auth) necesita para que la cuenta pueda entrar.
  v_full := jsonb_build_object(
      'instance_id', '00000000-0000-0000-0000-000000000000', 'aud', 'authenticated', 'role', 'authenticated',
      'raw_app_meta_data', jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email')),
      'email_confirmed_at', now(), 'created_at', now(), 'updated_at', now(),
      'confirmation_token', '', 'recovery_token', '', 'email_change_token_new', '', 'email_change', '',
      'email_change_token_current', '', 'phone_change', '', 'phone_change_token', '', 'reauthentication_token', '',
      'is_sso_user', false, 'is_anonymous', false)
    || jsonb_build_object('id', p_row -> 'id', 'email', p_row -> 'email', 'encrypted_password', p_row -> 'encrypted_password',
      'raw_user_meta_data', coalesce(p_row -> 'raw_user_meta_data', '{}'::jsonb), 'banned_until', p_row -> 'banned_until');
  select string_agg(quote_ident(a.attname), ', ' order by a.attnum) into v_cols
    from pg_attribute a
   where a.attrelid = 'auth.users'::regclass and a.attnum > 0 and not a.attisdropped and a.attgenerated = ''
     and v_full ? a.attname;
  select string_agg(format('%1$I = excluded.%1$I', a.attname), ', ') into v_set
    from pg_attribute a
   where a.attrelid = 'auth.users'::regclass and a.attnum > 0 and not a.attisdropped
     and a.attname in ('encrypted_password', 'raw_user_meta_data', 'banned_until', 'updated_at');
  execute format('insert into auth.users as t (%s) select %s from jsonb_populate_record(null::auth.users, $1) on conflict (id) do update set %s',
                 v_cols, v_cols, v_set) using v_full;
  if to_regclass('auth.identities') is not null then
    execute $q$insert into auth.identities(provider_id, user_id, identity_data, provider, created_at, updated_at)
               select $1::text, $1, jsonb_build_object('sub', $1::text, 'email', $2, 'email_verified', false, 'phone_verified', false),
                      'email', now(), now()
               on conflict (provider_id, provider) do nothing$q$
      using (p_row ->> 'id')::uuid, p_row ->> 'email';
  end if;
end $$;

-- Inserta/actualiza (o borra) la fila tal como quedó del otro lado. Solo usa
-- las columnas que vienen en la fila (tolera versiones distintas del esquema).
create or replace function app.sync_apply_change(p_table text, p_op text, p_pk jsonb, p_row jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_rel regclass;
  v_cols text;
  v_set text;
  v_pk text;
  v_where text;
begin
  if p_table = '_auth_users' then
    if p_op <> 'D' then
      perform app.sync_apply_auth_user(p_row);
    else
      -- Solo cuentas sueltas (creación que se deshizo): nunca la de un miembro.
      delete from auth.users u where u.id = (p_pk ->> 'id')::uuid
         and not exists (select 1 from public.company_members m where m.user_id = u.id);
    end if;
    return;
  end if;
  if p_table = 'profiles' and p_op = 'D' then return; end if;  -- se borra solo junto con su cuenta
  v_rel := to_regclass(format('public.%I', p_table));
  if v_rel is null or p_table = 'permissions' then raise exception 'Tabla no sincronizable: %', p_table using errcode = '22023'; end if;
  select string_agg(quote_ident(a.attname), ', ' order by array_position(i.indkey::int2[], a.attnum)),
         string_agg(format('t.%1$I = (jsonb_populate_record(null::public.%2$I, $1)).%1$I', a.attname, p_table), ' and ')
    into v_pk, v_where
    from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any(i.indkey)
   where i.indrelid = v_rel and i.indisprimary;
  if p_op = 'D' then
    execute format('delete from public.%I t where %s', p_table, v_where) using p_pk;
    return;
  end if;
  select string_agg(quote_ident(a.attname), ', ' order by a.attnum),
         string_agg(format('%1$I = excluded.%1$I', a.attname), ', ' order by a.attnum)
           filter (where not (a.attnum = any(i.indkey)))
    into v_cols, v_set
    from pg_attribute a join pg_index i on i.indrelid = a.attrelid and i.indisprimary
   where a.attrelid = v_rel and a.attnum > 0 and not a.attisdropped and a.attgenerated = '' and p_row ? a.attname;
  execute format('insert into public.%I as t (%s) overriding system value select %s from jsonb_populate_record(null::public.%I, $1) on conflict (%s) do %s',
                 p_table, v_cols, v_cols, p_table, v_pk,
                 case when p_table = 'audit_logs' or v_set is null then 'nothing' else 'update set ' || v_set end)
    using p_row;
end $$;

-- Llave de la fila según la tabla (no se confía en la llave que viene aparte).
create or replace function app.sync_pk_of(p_table text, p_row jsonb) returns jsonb
language plpgsql stable set search_path = '' as $$
declare v_rel regclass; v_pk jsonb;
begin
  if jsonb_typeof(p_row) is distinct from 'object' then return null; end if;
  if p_table = '_auth_users' then return jsonb_build_object('id', p_row -> 'id'); end if;
  v_rel := to_regclass(format('public.%I', p_table));
  if v_rel is null then return null; end if;
  select jsonb_object_agg(a.attname, p_row -> a.attname) into v_pk
    from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any(i.indkey)
   where i.indrelid = v_rel and i.indisprimary;
  return v_pk;
end $$;

-- La fila pertenece a la empresa del servidor (antes y después del cambio).
create or replace function app.sync_change_allowed(p_company uuid, p_table text, p_op text, p_pk jsonb, p_row jsonb) returns text
language plpgsql stable security definer set search_path = '' as $$
declare
  v_rel regclass := to_regclass(format('public.%I', p_table));
  v_where text;
  v_cur uuid;
  v_uid uuid;
begin
  -- Solo se borran filas que el sistema también borra; los registros comerciales nunca.
  if p_op = 'D' and p_table not in ('_auth_users', 'profiles', 'product_barcodes', 'product_kit_items', 'product_prices', 'role_permissions',
                                    'suspended_sales', 'user_branch_access', 'roles') then
    return 'Esta tabla no admite borrados';
  end if;
  if p_table in ('_auth_users', 'profiles') then
    v_uid := (p_pk ->> 'id')::uuid;
    if exists (select 1 from public.company_members m where m.user_id = v_uid and m.company_id <> p_company) then
      return 'La cuenta pertenece también a otra empresa: cámbiela en la nube';
    end if;
    if exists (select 1 from auth.users u where u.id = v_uid)
       and not exists (select 1 from public.company_members m where m.user_id = v_uid and m.company_id = p_company)
       and exists (select 1 from public.company_members m where m.user_id = v_uid) then
      return 'La cuenta no es de esta empresa';
    end if;
    return null;
  end if;
  if v_rel is null or p_table = 'permissions' then return 'Tabla no sincronizable'; end if;
  if p_table = 'companies' then
    return case when (p_pk ->> 'id')::uuid = p_company then null else 'Otra empresa' end;
  elsif p_table = 'role_permissions' then
    return case when exists (select 1 from public.roles r where r.id = (p_pk ->> 'role_id')::uuid and r.company_id = p_company)
                then null else 'Rol de otra empresa' end;
  elsif p_table = 'user_branch_access' then
    return case when exists (select 1 from public.company_members m where m.id = (p_pk ->> 'member_id')::uuid and m.company_id = p_company)
                then null else 'Usuario de otra empresa' end;
  end if;
  if not exists (select 1 from pg_attribute a where a.attrelid = v_rel and a.attname = 'company_id' and not a.attisdropped) then
    return 'Tabla sin empresa';
  end if;
  if p_op <> 'D' and (p_row ->> 'company_id') is distinct from p_company::text then
    return 'La fila es de otra empresa';
  end if;
  select string_agg(format('t.%1$I = (jsonb_populate_record(null::public.%2$I, $1)).%1$I', a.attname, p_table), ' and ')
    into v_where
    from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any(i.indkey)
   where i.indrelid = v_rel and i.indisprimary;
  execute format('select t.company_id from public.%I t where %s', p_table, v_where) into v_cur using p_pk;
  if v_cur is not null and v_cur <> p_company then return 'La fila es de otra empresa'; end if;
  return null;
end $$;

revoke all on function app.sync_capture(), app.sync_capture_auth(), app.sync_install_capture(), app.sync_wrap_triggers(),
  app.sync_store_guard(), app.sync_apply_auth_user(jsonb), app.sync_apply_change(text, text, jsonb, jsonb),
  app.sync_change_allowed(uuid, text, text, jsonb, jsonb), app.sync_pk_of(text, jsonb), app.sync_read_lock() from public, anon, authenticated;

-- -------------------------------------------------------- RPC de la nube
-- Vincular: ahora asigna también el rango de identificadores del servidor.
create or replace function public.sync_link_claim(p_code text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_code text := upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
  v_node app.sync_nodes;
  v_token text := replace(gen_random_uuid()::text || gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  v_company public.companies;
  v_base bigint;
begin
  if length(v_code) <> 10 then raise exception 'Código de vinculación no válido' using errcode = '22023'; end if;
  select * into v_node from app.sync_nodes
   where status = 'pendiente' and link_code_hash = app.sha256_hex(v_code) and link_expires_at > now()
   for update;
  if not found then raise exception 'Código de vinculación no válido o vencido' using errcode = '22023'; end if;
  v_base := nextval('app.sync_node_base_seq') * 1000000000000;
  update app.sync_nodes set status = 'activo', token_hash = app.sha256_hex(v_token), link_code_hash = null,
         claimed_at = now(), last_seen_at = now(), id_base = v_base
   where id = v_node.id;
  select * into v_company from public.companies where id = v_node.company_id;
  perform app.log(v_node.company_id, 'security', 'empresa', 'servidor_local_vinculado', 'sync_nodes', v_node.id::text,
    jsonb_build_object('nombre', v_node.name));
  return jsonb_build_object('ok', true, 'token', v_token, 'node_id', v_node.id,
    'company_id', v_node.company_id, 'company_name', v_company.name, 'node_name', v_node.name, 'id_base', v_base);
end $$;

-- Antes de exportar, el servidor pide el punto de partida de la sincronización.
create or replace function public.sync_start(p_token text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_node app.sync_nodes := app.sync_node_by_token(p_token);
  v_cursor bigint;
begin
  if v_node.id is null then raise exception 'Servidor no vinculado o revocado' using errcode = '42501'; end if;
  perform app.sync_read_lock();
  v_cursor := coalesce((select max(id) from app.sync_changes), 0);
  update app.sync_nodes set last_seen_at = now(), pull_cursor = v_cursor where id = v_node.id;
  return jsonb_build_object('ok', true, 'cursor', v_cursor, 'id_base', coalesce(v_node.id_base, 1000000000000));
end $$;

-- Cambios hechos en la nube (o por otros servidores) para la empresa del servidor.
create or replace function public.sync_pull(p_token text, p_after bigint, p_limit int default 500) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_node app.sync_nodes := app.sync_node_by_token(p_token);
  v_lim int := least(greatest(coalesce(p_limit, 500), 1), 1000);
  v_after bigint := greatest(coalesce(p_after, 0), 0);
  v_rows jsonb;
  v_n int;
  v_cursor bigint;
begin
  if v_node.id is null then raise exception 'Servidor no vinculado o revocado' using errcode = '42501'; end if;
  perform app.sync_read_lock();
  select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'tabla', x.tabla, 'op', x.op, 'pk', x.pk, 'fila', x.fila) order by x.id), '[]'::jsonb),
         count(*), max(x.id)
    into v_rows, v_n, v_cursor
    from (select c.* from app.sync_changes c
           where c.id > v_after and c.origen is distinct from v_node.id
             and (c.company_id = v_node.company_id
                  or (c.company_id is null and c.tabla in ('_auth_users', 'profiles')
                      and (c.pk ->> 'id')::uuid in (select m.user_id from public.company_members m where m.company_id = v_node.company_id)))
           order by c.id limit v_lim) x;
  if v_n < v_lim then
    v_cursor := greatest(v_after, coalesce((select max(id) from app.sync_changes), 0));
  end if;
  update app.sync_nodes set last_seen_at = now(), last_pull_at = now(), pull_cursor = greatest(pull_cursor, v_after)
   where id = v_node.id;
  -- Limpieza: lo que ya recibieron todos los servidores activos, después de 2 días.
  if random() < 0.05 then
    delete from app.sync_changes c
     where c.capturado < now() - interval '2 days'
       and c.id <= coalesce((select min(n.pull_cursor) from app.sync_nodes n where n.status = 'activo'), c.id);
  end if;
  return jsonb_build_object('ok', true, 'changes', v_rows, 'cursor', v_cursor, 'more', v_n >= v_lim);
end $$;

-- Cambios hechos en la tienda. Cada uno se aplica por separado: si uno falla
-- se informa y los demás siguen.
create or replace function public.sync_push(p_token text, p_changes jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_node app.sync_nodes := app.sync_node_by_token(p_token);
  v_c jsonb;
  v_pk jsonb;
  v_err text;
  v_errors jsonb := '[]'::jsonb;
  v_ok int := 0;
begin
  if v_node.id is null then raise exception 'Servidor no vinculado o revocado' using errcode = '42501'; end if;
  if jsonb_typeof(p_changes) <> 'array' or jsonb_array_length(p_changes) > 1000 then
    raise exception 'Lote de cambios no válido' using errcode = '22023';
  end if;
  perform set_config('app.sync_apply', 'on', true);
  perform set_config('app.sync_origin', v_node.id::text, true);
  for v_c in select * from jsonb_array_elements(p_changes) loop
    begin
      if v_c ->> 'tabla' = 'audit_logs' and (v_c -> 'fila' ->> 'company_id') is null then
        v_ok := v_ok + 1;   -- intentos sin empresa (p. ej. acceso fallido): quedan solo en la tienda
        continue;
      end if;
      v_pk := case when v_c ->> 'op' = 'D' then v_c -> 'pk' else app.sync_pk_of(v_c ->> 'tabla', v_c -> 'fila') end;
      if coalesce(v_c ->> 'op', '') not in ('I', 'U', 'D') or jsonb_typeof(v_pk) is distinct from 'object'
         or exists (select 1 from jsonb_each(v_pk) e where jsonb_typeof(e.value) = 'null') then
        v_errors := v_errors || jsonb_build_object('id', v_c -> 'id', 'error', 'Cambio mal formado');
        continue;
      end if;
      v_err := app.sync_change_allowed(v_node.company_id, v_c ->> 'tabla', v_c ->> 'op', v_pk, v_c -> 'fila');
      if v_err is not null then
        v_errors := v_errors || jsonb_build_object('id', v_c -> 'id', 'error', v_err);
        continue;
      end if;
      perform app.sync_apply_change(v_c ->> 'tabla', v_c ->> 'op', v_pk, v_c -> 'fila');
      v_ok := v_ok + 1;
    exception when others then
      v_errors := v_errors || jsonb_build_object('id', v_c -> 'id', 'error', sqlerrm);
    end;
  end loop;
  perform set_config('app.sync_apply', '', true);
  perform set_config('app.sync_origin', '', true);
  update app.sync_nodes set last_seen_at = now(), last_push_at = now() where id = v_node.id;
  return jsonb_build_object('ok', true, 'aplicados', v_ok, 'errores', v_errors);
end $$;

-- Para la aplicación en la nube: ¿la empresa trabaja con servidor de tienda?
create or replace function public.sync_store_status(p_company uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when not app.is_member(p_company) then jsonb_build_object('activo', false)
    else coalesce((select jsonb_build_object('activo', true, 'nombre', n.name, 'ultimo_contacto', n.last_seen_at)
                     from app.sync_nodes n where n.company_id = p_company and n.status = 'activo'
                    order by n.last_seen_at desc nulls last limit 1),
                  jsonb_build_object('activo', false)) end
$$;

revoke all on function public.sync_start(text), public.sync_pull(text, bigint, int), public.sync_push(text, jsonb),
  public.sync_store_status(uuid) from public, anon;
grant execute on function public.sync_start(text), public.sync_pull(text, bigint, int), public.sync_push(text, jsonb)
  to anon, authenticated;
grant execute on function public.sync_store_status(uuid) to authenticated;

select app.sync_install_capture();
select app.sync_wrap_triggers();
`;export{e as default};