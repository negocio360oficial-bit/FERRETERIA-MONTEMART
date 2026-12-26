var e=`-- =====================================================================
-- Cierre general del sistema por el superadministrador.
-- Mientras el sistema está cerrado, ningún usuario que no sea superadministrador
-- tiene acceso: app.is_member devuelve falso, así que RLS, permisos y RPC lo
-- rechazan en el servidor (no depende de ocultar pantallas).
-- =====================================================================
alter table public.company_settings
  add column system_locked boolean not null default false,
  add column locked_at timestamptz,
  add column locked_by uuid,
  add column lock_message text check (lock_message is null or length(lock_message) <= 200);

create or replace function app.is_member(p_company uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.company_members m
    join public.companies c on c.id = m.company_id and c.status = 'activo'
    join public.roles r on r.id = m.role_id
    left join public.company_settings s on s.company_id = m.company_id
    where m.company_id = p_company and m.user_id = auth.uid() and m.status = 'activo'
      and (not coalesce(s.system_locked, false) or r.code = 'superadmin')
  )
$$;

-- Acceso a sucursal también respeta el cierre del sistema.
create or replace function app.can_access_branch(p_branch uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.branches b
    join public.company_members m on m.company_id = b.company_id and m.user_id = auth.uid() and m.status = 'activo'
    where b.id = p_branch
      and app.is_member(b.company_id)
      and (
        m.all_branches
        or app.has_perm(b.company_id, 'sucursales.todas')
        or exists (select 1 from public.user_branch_access a where a.member_id = m.id and a.branch_id = b.id)
      )
  )
$$;

-- Solo el superadministrador puede abrir o cerrar el sistema (también por escritura directa).
create or replace function app.protect_system_lock() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (new.system_locked, new.locked_at, new.locked_by, new.lock_message) is distinct from (old.system_locked, old.locked_at, old.locked_by, old.lock_message)
     and auth.uid() is not null and not app.is_superadmin(new.company_id) then
    raise exception 'Solo el superadministrador puede abrir o cerrar el sistema' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger trg_company_settings_lock before update on public.company_settings
  for each row execute function app.protect_system_lock();

create or replace function public.set_system_lock(p_company uuid, p_locked boolean, p_message text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not app.is_superadmin(p_company) then
    return app.deny(p_company, 'seguridad', 'permiso_denegado', 'Solo el superadministrador puede abrir o cerrar el sistema', jsonb_build_object('cerrar', p_locked));
  end if;
  update public.company_settings
     set system_locked = coalesce(p_locked, false),
         locked_at = case when p_locked then now() end,
         locked_by = case when p_locked then auth.uid() end,
         lock_message = case when p_locked then nullif(trim(p_message), '') end
   where company_id = p_company;
  perform app.log(p_company, 'config', 'seguridad', case when p_locked then 'sistema_cerrado' else 'sistema_abierto' end,
    'company_settings', p_company::text, jsonb_build_object('mensaje', p_message), null);
  return jsonb_build_object('ok', true, 'locked', coalesce(p_locked, false));
end $$;
revoke all on function public.set_system_lock(uuid, boolean, text) from public, anon;
grant execute on function public.set_system_lock(uuid, boolean, text) to authenticated;

-- my_context informa si el sistema está cerrado (para mostrar la pantalla de aviso).
create or replace function public.my_context() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'company_id', c.id,
    'company_name', c.name,
    'member_id', m.id,
    'role_code', r.code,
    'role_name', r.name,
    'default_branch_id', m.default_branch_id,
    'locked', coalesce(s.system_locked, false),
    'lock_message', s.lock_message,
    'branches', case when coalesce(s.system_locked, false) and r.code <> 'superadmin' then '[]'::jsonb else coalesce((
      select jsonb_agg(jsonb_build_object('id', b.id, 'code', b.code, 'name', b.name, 'is_main', b.is_main) order by b.is_main desc, b.name)
      from public.branches b
      where b.company_id = c.id and b.status = 'activo' and app.can_access_branch(b.id)
    ), '[]'::jsonb) end
  ) order by c.name), '[]'::jsonb)
  from public.company_members m
  join public.companies c on c.id = m.company_id and c.status = 'activo'
  join public.roles r on r.id = m.role_id
  left join public.company_settings s on s.company_id = c.id
  where m.user_id = auth.uid() and m.status = 'activo'
$$;
`;export{e as default};