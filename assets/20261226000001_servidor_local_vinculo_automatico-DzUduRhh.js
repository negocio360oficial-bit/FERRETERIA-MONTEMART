var e=`-- Programa único: la computadora principal se vincula con el usuario y la contraseña de la dueña,
-- sin código. El servidor de la tienda llama a esta función con la sesión del usuario (JWT),
-- así que el permiso se comprueba aquí con app.has_perm, igual que al generar un código.
-- Solo puede haber una computadora principal activa por empresa: si ya hay una, se avisa y
-- únicamente se reemplaza si quien vincula lo pide de forma expresa (p_reemplazar).

create or replace function public.sync_link_auto(p_company uuid, p_name text, p_reemplazar boolean default false)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_activo app.sync_nodes;
  v_link jsonb;
begin
  if auth.uid() is null then raise exception 'Sesión no válida' using errcode = '28000'; end if;
  if not app.has_perm(p_company, 'empresa.editar') then
    return app.deny(p_company, 'empresa', 'permiso_denegado',
      'Solo la dueña o un administrador puede configurar la computadora principal',
      jsonb_build_object('accion', 'sync_link_auto'));
  end if;
  if length(trim(coalesce(p_name, ''))) < 2 then raise exception 'Indique un nombre para la computadora' using errcode = '22023'; end if;

  -- Bloquea los nodos activos de la empresa para que dos vinculaciones simultáneas no dejen dos principales.
  perform 1 from public.companies where id = p_company for update;
  select * into v_activo from app.sync_nodes
   where company_id = p_company and status = 'activo'
   order by claimed_at desc nulls last limit 1;

  if found and not coalesce(p_reemplazar, false) then
    return jsonb_build_object('ok', false, 'code', 'ya_hay_principal',
      'message', 'Esta empresa ya tiene una computadora principal: ' || v_activo.name,
      'nombre', v_activo.name, 'ultimo_contacto', v_activo.last_seen_at);
  end if;

  if found then
    -- Reemplazo pedido: la principal anterior deja de poder sincronizar (igual que sync_node_revoke).
    update app.sync_nodes set status = 'revocado', revoked_at = now(), revoked_by = auth.uid(),
           token_hash = null, link_code_hash = null
     where company_id = p_company and status = 'activo';
    perform app.log(p_company, 'security', 'empresa', 'servidor_local_revocado', 'sync_nodes', v_activo.id::text,
      jsonb_build_object('nombre', v_activo.name, 'motivo', 'reemplazado por ' || trim(p_name)));
  end if;

  v_link := public.sync_link_create(p_company, p_name);
  if not coalesce((v_link->>'ok')::boolean, false) then return v_link; end if;
  return public.sync_link_claim(v_link->>'code');
end $$;

revoke all on function public.sync_link_auto(uuid, text, boolean) from public, anon;
grant execute on function public.sync_link_auto(uuid, text, boolean) to authenticated;
`;export{e as default};