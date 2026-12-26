var e=`-- =====================================================================
-- Servidor de la tienda: fotos de productos entre la tienda y la nube.
--
-- Bajar (nube → tienda): el depósito product-images es público; la tienda
-- descarga las fotos que le faltan, sin nada nuevo en la base.
-- Subir (tienda → nube): la función «sync-imagen» (Edge Function) recibe la
-- foto con el token del servidor y solo la guarda si sync_image_check dice
-- que el token es de un servidor activo, que la ruta es de su empresa y que
-- un producto de esa empresa usa esa foto. La clave service_role queda solo
-- en la función. sync_image_check NO es accesible para anon ni authenticated.
-- También devuelve las fotos viejas del mismo producto que ya nadie usa
-- (más de 1 hora), para borrarlas del depósito.
-- No crea tablas ni disparadores.
-- =====================================================================

create or replace function public.sync_image_check(p_token text, p_path text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_node app.sync_nodes := app.sync_node_by_token(p_token);
  v_prod uuid;
  v_obs jsonb;
begin
  if v_node.id is null then raise exception 'Servidor no vinculado o revocado' using errcode = '42501'; end if;
  if p_path is null or p_path !~ ('^' || v_node.company_id::text || '/[A-Za-z0-9_-]{1,80}\\.(webp|jpg|jpeg|png)$') then
    return jsonb_build_object('ok', false, 'motivo', 'ruta', 'message', 'Ruta de imagen no válida para esta empresa');
  end if;
  select p.id into v_prod from public.products p
   where p.company_id = v_node.company_id and p.image_url = p_path
   order by p.id limit 1;
  if v_prod is null then
    return jsonb_build_object('ok', false, 'motivo', 'sin_uso', 'message', 'Ningún producto usa esa imagen en la nube');
  end if;
  update app.sync_nodes set last_seen_at = now() where id = v_node.id;
  select coalesce(jsonb_agg(o.name order by o.name), '[]'::jsonb) into v_obs
    from storage.objects o
   where o.bucket_id = 'product-images'
     and o.name like v_node.company_id::text || '/' || v_prod::text || '-%'
     and o.name <> p_path
     and o.created_at < now() - interval '1 hour'
     and not exists (select 1 from public.products p where p.image_url = o.name);
  return jsonb_build_object('ok', true, 'producto', v_prod, 'obsoletas', v_obs);
end $$;
revoke all on function public.sync_image_check(text, text) from public, anon, authenticated;
grant execute on function public.sync_image_check(text, text) to service_role;
`;export{e as default};