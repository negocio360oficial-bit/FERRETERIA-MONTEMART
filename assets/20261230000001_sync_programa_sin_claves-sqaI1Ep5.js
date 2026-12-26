var e=`-- =====================================================================
-- Copia local dentro del programa (ARQUITECTURA §12). Las computadoras que
-- trabajan con el programa nuevo (sin servidor de la tienda) se vinculan con
-- sync_link_programa y quedan con tipo 'programa'. A esas NUNCA se les envían
-- las contraseñas cifradas de los usuarios (ni en la copia inicial ni en los
-- cambios): para entrar sin internet usan solo la contraseña de quien ya entró
-- en esa computadora, que el programa guarda aparte.
-- Los servidores de la tienda (tipo 'servidor', versión 3) siguen igual.
-- =====================================================================

alter table app.sync_nodes add column if not exists tipo text not null default 'servidor';
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'ck_sync_nodes_tipo') then
    alter table app.sync_nodes add constraint ck_sync_nodes_tipo check (tipo in ('servidor', 'programa'));
  end if;
end $$;

create or replace function public.sync_link_programa(p_company uuid, p_name text, p_reemplazar boolean default false)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v jsonb;
begin
  -- Mismos permisos y reglas que sync_link_auto (dueña o administrador; misma computadora reinstalada).
  v := public.sync_link_auto(p_company, p_name, p_reemplazar);
  if coalesce((v ->> 'ok')::boolean, false) and v ? 'node_id' then
    update app.sync_nodes set tipo = 'programa' where id = (v ->> 'node_id')::uuid;
  end if;
  return v;
end $$;
revoke all on function public.sync_link_programa(uuid, text, boolean) from public, anon;
grant execute on function public.sync_link_programa(uuid, text, boolean) to authenticated;

select app.patch_function('public.sync_export(text, text, integer, integer)',
$x$select u.id, u.email, u.encrypted_password, u.raw_user_meta_data$x$,
$x$select u.id, u.email, case when v_node.tipo = 'programa' then null else u.encrypted_password end as encrypted_password, u.raw_user_meta_data$x$);

select app.patch_function('public.sync_pull(text, bigint, integer, boolean)',
$x$jsonb_build_object('id', x.id, 'tabla', x.tabla, 'op', x.op, 'pk', x.pk, 'fila', x.fila)$x$,
$x$jsonb_build_object('id', x.id, 'tabla', x.tabla, 'op', x.op, 'pk', x.pk,
           'fila', case when x.tabla = '_auth_users' and v_node.tipo = 'programa' then x.fila - 'encrypted_password' else x.fila end)$x$);

-- ------------------------------------------------- la nube sigue abierta con los programas
-- Un servidor de tienda (versión 3) hace que la empresa opere en la tienda y bloquea esas
-- operaciones en la nube. Una computadora con programa (copia local) no: la nube sigue siendo
-- la base madre y se puede trabajar en ella igual (celulares, otras computadoras).
create or replace function app.sync_store_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_company uuid := (to_jsonb(coalesce(new, old)) ->> 'company_id')::uuid;
begin
  if coalesce(current_setting('app.sync_apply', true), '') = 'on'
     or coalesce(current_setting('app.sync_role', true), '') = 'tienda' then
    return coalesce(new, old);
  end if;
  if v_company is not null and exists (select 1 from app.sync_nodes n
       where n.company_id = v_company and n.status = 'activo' and n.tipo = 'servidor') then
    raise exception 'Esta empresa trabaja con el servidor de la tienda: haga esta operación en la tienda (o revoque el servidor en Configuración)'
      using errcode = '42501';
  end if;
  return coalesce(new, old);
end $$;

create or replace function public.sync_store_status(p_company uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when not app.is_member(p_company) then jsonb_build_object('activo', false)
    else coalesce((select jsonb_build_object('activo', true, 'nombre', n.name, 'ultimo_contacto', n.last_seen_at,
                                             'direcciones', to_jsonb(n.lan_urls))
                     from app.sync_nodes n where n.company_id = p_company and n.status = 'activo' and n.tipo = 'servidor'
                    order by n.last_seen_at desc nulls last limit 1),
                  jsonb_build_object('activo', false)) end
$$;
revoke all on function public.sync_store_status(uuid) from public, anon;
grant execute on function public.sync_store_status(uuid) to authenticated;


select app.sync_install_capture();
select app.sync_wrap_triggers();
`;export{e as default};