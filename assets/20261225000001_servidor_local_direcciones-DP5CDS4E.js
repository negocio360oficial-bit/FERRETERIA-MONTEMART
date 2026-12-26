var e=`-- =====================================================================
-- Servidor de la tienda: las cajas lo encuentran solas.
--
-- El servidor informa a la nube sus direcciones en la red del local
-- (sync_report_urls, con su token). La nube se las da a los miembros de la
-- empresa (sync_store_status), y la aplicación en la nube las recuerda para,
-- sin internet, llevar la caja al servidor de la tienda.
-- Solo se aceptan direcciones http de redes privadas (10.x, 172.16-31.x,
-- 192.168.x) con puerto: nunca un sitio de internet.
-- No crea tablas ni disparadores en public.
-- =====================================================================

alter table app.sync_nodes add column lan_urls text[] not null default '{}';

create or replace function app.lan_url_ok(p_url text) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(p_url ~ '^http://(10\\.[0-9]{1,3}|172\\.(1[6-9]|2[0-9]|3[01])|192\\.168)\\.[0-9]{1,3}\\.[0-9]{1,3}:[0-9]{2,5}$', false)
$$;

create or replace function public.sync_report_urls(p_token text, p_urls text[]) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_node app.sync_nodes := app.sync_node_by_token(p_token);
  v_urls text[];
begin
  if v_node.id is null then raise exception 'Servidor no vinculado o revocado' using errcode = '42501'; end if;
  select coalesce(array_agg(u order by o), '{}') into v_urls
    from (select u, min(o) o from unnest(coalesce(p_urls, '{}')) with ordinality x(u, o)
           where app.lan_url_ok(u) group by u order by min(o) limit 4) y;
  update app.sync_nodes set lan_urls = v_urls, last_seen_at = now() where id = v_node.id;
  return jsonb_build_object('ok', true, 'direcciones', to_jsonb(v_urls));
end $$;

create or replace function public.sync_store_status(p_company uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when not app.is_member(p_company) then jsonb_build_object('activo', false)
    else coalesce((select jsonb_build_object('activo', true, 'nombre', n.name, 'ultimo_contacto', n.last_seen_at,
                                             'direcciones', to_jsonb(n.lan_urls))
                     from app.sync_nodes n where n.company_id = p_company and n.status = 'activo'
                    order by n.last_seen_at desc nulls last limit 1),
                  jsonb_build_object('activo', false)) end
$$;

revoke all on function app.lan_url_ok(text) from public, anon, authenticated;
revoke all on function public.sync_report_urls(text, text[]) from public, anon;
grant execute on function public.sync_report_urls(text, text[]) to anon, authenticated;
revoke all on function public.sync_store_status(uuid) from public, anon;
grant execute on function public.sync_store_status(uuid) to authenticated;
`;export{e as default};