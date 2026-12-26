var e=`-- =====================================================================
-- Paso al programa sin servidor (ARQUITECTURA §12, etapa 3). Al instalar el
-- programa nuevo en una computadora que tenía el servidor de la tienda
-- (versión 3), el instalador comprueba que no le quede nada por enviar a la
-- nube y entonces el servidor se RETIRA solo con su token: queda revocado,
-- suelta sus cajas y deja de bloquear las operaciones en la nube.
-- Solo puede retirarse a sí mismo (el token lo identifica) y solo un nodo
-- de tipo 'servidor'. Los datos que ya envió quedan en la nube; los de la
-- computadora se conservan en ella (ProgramData), nunca se borran.
-- =====================================================================

create or replace function public.sync_node_retirar(p_token text, p_motivo text default null)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_node app.sync_nodes;
begin
  v_node := app.sync_node_by_token(p_token);
  if v_node.id is null then
    return jsonb_build_object('ok', false, 'code', 'no_vinculado', 'message', 'Servidor no vinculado o ya retirado');
  end if;
  if v_node.tipo <> 'servidor' then
    return jsonb_build_object('ok', false, 'code', 'no_es_servidor', 'message', 'Esta computadora no tiene servidor de la tienda');
  end if;
  update app.sync_nodes set status = 'revocado', revoked_at = now(), revoked_by = null,
         token_hash = null, link_code_hash = null
   where id = v_node.id;
  perform app.sync_liberar_cajas(v_node.id);
  perform app.log(v_node.company_id, 'security', 'empresa', 'servidor_local_retirado', 'sync_nodes', v_node.id::text,
    jsonb_build_object('nombre', v_node.name, 'numero', v_node.numero,
                       'motivo', coalesce(nullif(left(trim(coalesce(p_motivo, '')), 200), ''), 'paso al programa sin servidor')));
  return jsonb_build_object('ok', true, 'nombre', v_node.name);
end $$;

revoke all on function public.sync_node_retirar(text, text) from public;
-- El servidor llama sin usuario (como sync_push): lo autoriza el token.
grant execute on function public.sync_node_retirar(text, text) to anon, authenticated;

-- La lista de computadoras dice de qué tipo es cada una (programa o servidor anterior).
select app.patch_function('public.sync_nodes_list(uuid)',
$x$'numero', n.numero,$x$,
$x$'numero', n.numero, 'tipo', n.tipo,$x$);

select app.sync_install_capture();
select app.sync_wrap_triggers();
`;export{e as default};