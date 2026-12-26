var e=`-- =====================================================================
-- Servidor local de la tienda (etapa 1): vinculación y copia inicial.
--
-- Una computadora de la ferretería lleva el sistema completo (PostgreSQL +
-- las mismas migraciones) para trabajar sin internet. Para llenarla:
--   1. Un administrador genera en la nube un CÓDIGO de vinculación de un
--      solo uso (30 minutos): public.sync_link_create.
--   2. El servidor local lo canjea por un TOKEN propio: public.sync_link_claim.
--      En la nube solo se guarda el hash SHA-256 del código y del token.
--   3. Con el token descarga los datos de SU empresa tabla por tabla:
--      public.sync_export. Incluye las cuentas de usuario (correo y hash de
--      contraseña) de los miembros, para poder entrar sin internet con la
--      misma contraseña.
-- Revocar el servidor (public.sync_node_revoke) invalida el token al instante.
-- Las tablas viven en el esquema "app" (no expuesto por la API).
-- =====================================================================

create table app.sync_nodes (
  id               uuid primary key default gen_random_uuid(),
  company_id       uuid not null references public.companies(id) on delete cascade,
  name             text not null check (length(trim(name)) between 2 and 60),
  status           text not null default 'pendiente' check (status in ('pendiente', 'activo', 'revocado')),
  link_code_hash   text,
  link_expires_at  timestamptz,
  token_hash       text unique,
  created_by       uuid references auth.users(id),
  created_at       timestamptz not null default now(),
  claimed_at       timestamptz,
  last_seen_at     timestamptz,
  revoked_at       timestamptz,
  revoked_by       uuid references auth.users(id)
);
create index ix_sync_nodes_company on app.sync_nodes(company_id);
revoke all on app.sync_nodes from public, anon, authenticated;

create or replace function app.sha256_hex(p text) returns text
language sql immutable set search_path = '' as $$
  select encode(sha256(convert_to(p, 'UTF8')), 'hex')
$$;

-- Nodo activo a partir del token (null si no vale).
create or replace function app.sync_node_by_token(p_token text) returns app.sync_nodes
language sql stable security definer set search_path = '' as $$
  select n.* from app.sync_nodes n
   where n.status = 'activo' and n.token_hash = app.sha256_hex(coalesce(p_token, ''))
     and length(coalesce(p_token, '')) >= 40
$$;
revoke all on function app.sync_node_by_token(text) from public, anon, authenticated;

-- 1) Generar código de vinculación (administrador de la empresa).
create or replace function public.sync_link_create(p_company uuid, p_name text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_alpha constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_raw text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  v_code text := '';
  v_node uuid;
  i int;
begin
  if auth.uid() is null then raise exception 'Sesión no válida' using errcode = '28000'; end if;
  if not app.has_perm(p_company, 'empresa.editar') then
    return app.deny(p_company, 'empresa', 'permiso_denegado', 'No tiene permiso para vincular el servidor de la tienda',
      jsonb_build_object('accion', 'sync_link_create'));
  end if;
  if length(trim(coalesce(p_name, ''))) < 2 then raise exception 'Indique un nombre para el servidor' using errcode = '22023'; end if;
  -- 10 caracteres de un alfabeto de 32 (sin 0/O/1/I), a partir de bits aleatorios de gen_random_uuid.
  for i in 1..10 loop
    v_code := v_code || substr(v_alpha, (('x' || substr(v_raw, i * 2 + 1, 2))::bit(8)::int % 32) + 1, 1);
  end loop;
  -- Los códigos pendientes anteriores de la empresa dejan de valer.
  update app.sync_nodes set status = 'revocado', revoked_at = now(), revoked_by = auth.uid(), link_code_hash = null
   where company_id = p_company and status = 'pendiente';
  insert into app.sync_nodes(company_id, name, link_code_hash, link_expires_at, created_by)
  values (p_company, trim(p_name), app.sha256_hex(v_code), now() + interval '30 minutes', auth.uid())
  returning id into v_node;
  perform app.log(p_company, 'security', 'empresa', 'servidor_local_codigo', 'sync_nodes', v_node::text,
    jsonb_build_object('nombre', trim(p_name)));
  return jsonb_build_object('ok', true, 'node_id', v_node, 'code', substr(v_code, 1, 5) || '-' || substr(v_code, 6, 5),
    'expires_at', now() + interval '30 minutes');
end $$;

-- 2) Canjear el código por el token (lo llama el servidor local, sin usuario).
create or replace function public.sync_link_claim(p_code text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_code text := upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
  v_node app.sync_nodes;
  v_token text := replace(gen_random_uuid()::text || gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  v_company public.companies;
begin
  if length(v_code) <> 10 then raise exception 'Código de vinculación no válido' using errcode = '22023'; end if;
  select * into v_node from app.sync_nodes
   where status = 'pendiente' and link_code_hash = app.sha256_hex(v_code) and link_expires_at > now()
   for update;
  if not found then raise exception 'Código de vinculación no válido o vencido' using errcode = '22023'; end if;
  update app.sync_nodes set status = 'activo', token_hash = app.sha256_hex(v_token), link_code_hash = null,
         claimed_at = now(), last_seen_at = now()
   where id = v_node.id;
  select * into v_company from public.companies where id = v_node.company_id;
  perform app.log(v_node.company_id, 'security', 'empresa', 'servidor_local_vinculado', 'sync_nodes', v_node.id::text,
    jsonb_build_object('nombre', v_node.name));
  return jsonb_build_object('ok', true, 'token', v_token, 'node_id', v_node.id,
    'company_id', v_node.company_id, 'company_name', v_company.name, 'node_name', v_node.name);
end $$;

-- 3) Exportar los datos de la empresa del nodo.
--    p_table null => lista de tablas a pedir (más '_auth_users').
create or replace function public.sync_export(p_token text, p_table text default null, p_offset int default 0, p_limit int default 500)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_node app.sync_nodes := app.sync_node_by_token(p_token);
  v_where text;
  v_order text;
  v_rows jsonb;
  v_tables jsonb;
  v_lim int := least(greatest(coalesce(p_limit, 500), 1), 2000);
  v_off int := greatest(coalesce(p_offset, 0), 0);
begin
  if v_node.id is null then raise exception 'Servidor no vinculado o revocado' using errcode = '42501'; end if;
  update app.sync_nodes set last_seen_at = now() where id = v_node.id;

  if p_table is null then
    select jsonb_agg(c.relname order by c.relname) into v_tables
      from pg_class c
     where c.relnamespace = 'public'::regnamespace and c.relkind = 'r';
    return jsonb_build_object('ok', true, 'company_id', v_node.company_id, 'server_time', now(),
      'tables', v_tables || '["_auth_users"]'::jsonb);
  end if;

  if p_table = '_auth_users' then
    select coalesce(jsonb_agg(to_jsonb(x) order by x.id), '[]'::jsonb) into v_rows from (
      select u.id, u.email, u.encrypted_password, u.raw_user_meta_data, u.banned_until, u.created_at
        from auth.users u
       where u.id in (select m.user_id from public.company_members m where m.company_id = v_node.company_id)
       order by u.id offset v_off limit v_lim) x;
    return jsonb_build_object('ok', true, 'rows', v_rows);
  end if;

  if not exists (select 1 from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and c.relname = p_table) then
    raise exception 'Tabla no válida' using errcode = '22023';
  end if;

  v_where := case
    when p_table = 'companies' then 'id = $1'
    when p_table = 'permissions' then 'true'
    when p_table = 'profiles' then 'id in (select m.user_id from public.company_members m where m.company_id = $1)'
    when p_table = 'role_permissions' then 'role_id in (select r.id from public.roles r where r.company_id = $1)'
    when p_table = 'user_branch_access' then 'member_id in (select m.id from public.company_members m where m.company_id = $1)'
    when exists (select 1 from pg_attribute a where a.attrelid = format('public.%I', p_table)::regclass
                  and a.attname = 'company_id' and not a.attisdropped) then 'company_id = $1'
  end;
  if v_where is null then raise exception 'Tabla sin filtro de empresa: %', p_table using errcode = '22023'; end if;

  select string_agg(format('t.%I', a.attname), ', ' order by array_position(i.indkey::int2[], a.attnum)) into v_order
    from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any(i.indkey)
   where i.indrelid = format('public.%I', p_table)::regclass and i.indisprimary;

  execute format('select coalesce(jsonb_agg(to_jsonb(t)), ''[]''::jsonb) from (select t.* from public.%I t where %s order by %s offset %s limit %s) t',
                 p_table, v_where, coalesce(v_order, 't.ctid'), v_off, v_lim)
    into v_rows using v_node.company_id;
  return jsonb_build_object('ok', true, 'rows', v_rows);
end $$;

-- Lista y revocación (administrador).
create or replace function public.sync_nodes_list(p_company uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.has_perm(p_company, 'empresa.editar') then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', n.id, 'name', n.name, 'status', n.status,
      'created_at', n.created_at, 'claimed_at', n.claimed_at, 'last_seen_at', n.last_seen_at,
      'link_expires_at', n.link_expires_at) order by n.created_at desc)
    from app.sync_nodes n where n.company_id = p_company and n.status <> 'revocado'), '[]'::jsonb);
end $$;

create or replace function public.sync_node_revoke(p_node uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_node app.sync_nodes;
begin
  select * into v_node from app.sync_nodes where id = p_node;
  if not found then raise exception 'Servidor no encontrado' using errcode = 'P0002'; end if;
  if not app.has_perm(v_node.company_id, 'empresa.editar') then
    return app.deny(v_node.company_id, 'empresa', 'permiso_denegado', 'No tiene permiso para revocar el servidor de la tienda',
      jsonb_build_object('accion', 'sync_node_revoke'));
  end if;
  update app.sync_nodes set status = 'revocado', revoked_at = now(), revoked_by = auth.uid(),
         token_hash = null, link_code_hash = null
   where id = p_node;
  perform app.log(v_node.company_id, 'security', 'empresa', 'servidor_local_revocado', 'sync_nodes', p_node::text,
    jsonb_build_object('nombre', v_node.name));
  return jsonb_build_object('ok', true);
end $$;

revoke all on function public.sync_link_create(uuid, text), public.sync_link_claim(text),
  public.sync_export(text, text, int, int), public.sync_nodes_list(uuid), public.sync_node_revoke(uuid) from public, anon;
grant execute on function public.sync_link_create(uuid, text), public.sync_nodes_list(uuid), public.sync_node_revoke(uuid) to authenticated;
-- El servidor local llama sin usuario: lo autoriza el código o el token, no el rol.
grant execute on function public.sync_link_claim(text), public.sync_export(text, text, int, int) to anon, authenticated;
`;export{e as default};