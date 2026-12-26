var e=`-- =====================================================================
-- Servidor de la tienda (etapa 3): recuperación después de restaurar un
-- respaldo en la tienda.
--
-- Si la tienda restaura un respaldo, pierde lo que hizo después de esa copia
-- en su propia base, pero la nube ya lo recibió. Para recuperarlo:
--   * La nube recuerda el último cambio recibido de cada servidor
--     (sync_nodes.push_local_id): la tienda no reenvía lo que ya llegó.
--   * sync_pull(..., p_propios => true) devuelve también los cambios que
--     envió el propio servidor, para volver a aplicarlos en la tienda.
--   * La nube guarda los cambios 15 días (lo mismo que los respaldos de la
--     tienda) antes de borrarlos.
-- No crea tablas ni disparadores en public.
-- =====================================================================

alter table app.sync_nodes add column push_local_id bigint not null default 0;

drop function public.sync_pull(text, bigint, int);
create function public.sync_pull(p_token text, p_after bigint, p_limit int default 500, p_propios boolean default false)
returns jsonb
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
           where c.id > v_after
             and (coalesce(p_propios, false) or c.origen is distinct from v_node.id)
             and (c.company_id = v_node.company_id
                  or (c.company_id is null and c.tabla in ('_auth_users', 'profiles')
                      and (c.pk ->> 'id')::uuid in (select m.user_id from public.company_members m where m.company_id = v_node.company_id)))
           order by c.id limit v_lim) x;
  if v_n < v_lim then
    v_cursor := greatest(v_after, coalesce((select max(id) from app.sync_changes), 0));
  end if;
  update app.sync_nodes set last_seen_at = now(), last_pull_at = now(), pull_cursor = greatest(pull_cursor, v_after)
   where id = v_node.id;
  -- Limpieza: lo que ya recibieron todos los servidores activos, después de 15 días
  -- (cubre los respaldos de la tienda, que se guardan 14 días).
  if random() < 0.05 then
    delete from app.sync_changes c
     where c.capturado < now() - interval '15 days'
       and c.id <= coalesce((select min(n.pull_cursor) from app.sync_nodes n where n.status = 'activo'), c.id);
  end if;
  return jsonb_build_object('ok', true, 'changes', v_rows, 'cursor', v_cursor, 'more', v_n >= v_lim);
end $$;

-- Igual que antes, y además recuerda el último cambio recibido del servidor.
create or replace function public.sync_push(p_token text, p_changes jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_node app.sync_nodes := app.sync_node_by_token(p_token);
  v_c jsonb;
  v_pk jsonb;
  v_err text;
  v_errors jsonb := '[]'::jsonb;
  v_ok int := 0;
  v_max bigint := 0;
begin
  if v_node.id is null then raise exception 'Servidor no vinculado o revocado' using errcode = '42501'; end if;
  if jsonb_typeof(p_changes) <> 'array' or jsonb_array_length(p_changes) > 1000 then
    raise exception 'Lote de cambios no válido' using errcode = '22023';
  end if;
  perform set_config('app.sync_apply', 'on', true);
  perform set_config('app.sync_origin', v_node.id::text, true);
  for v_c in select * from jsonb_array_elements(p_changes) loop
    if jsonb_typeof(v_c -> 'id') = 'number' then
      v_max := greatest(v_max, (v_c ->> 'id')::bigint);
    end if;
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
  update app.sync_nodes set last_seen_at = now(), last_push_at = now(), push_local_id = greatest(push_local_id, v_max)
   where id = v_node.id;
  return jsonb_build_object('ok', true, 'aplicados', v_ok, 'errores', v_errors);
end $$;

-- Lo que la nube sabe del servidor (para recuperarse de un respaldo).
create or replace function public.sync_node_status(p_token text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_node app.sync_nodes := app.sync_node_by_token(p_token);
begin
  if v_node.id is null then raise exception 'Servidor no vinculado o revocado' using errcode = '42501'; end if;
  update app.sync_nodes set last_seen_at = now() where id = v_node.id;
  return jsonb_build_object('ok', true, 'push_local_id', v_node.push_local_id, 'server_time', now());
end $$;

revoke all on function public.sync_pull(text, bigint, int, boolean), public.sync_node_status(text) from public, anon;
grant execute on function public.sync_pull(text, bigint, int, boolean), public.sync_node_status(text) to anon, authenticated;
`;export{e as default};