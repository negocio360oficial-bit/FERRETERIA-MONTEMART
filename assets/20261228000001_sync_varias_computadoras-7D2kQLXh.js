var e=`-- =====================================================================
-- Varias computadoras sin internet (etapa 2): varias computadoras de la
-- misma empresa activas a la vez, cada una con lo suyo para no chocar.
--
--  * Cada computadora vinculada recibe un número dentro de su empresa
--    (sync_nodes.numero: 1, 2, 3…). La computadora lo guarda en
--    app.sync_local (tabla que solo tiene datos en la computadora; en la
--    nube está vacía y todo sigue igual que antes).
--  * Numeración propia: en la computadora N, la serie «A» de un documento se
--    vuelve «A<N>» (ticket TA1-000001, TA2-000001…). La serie se crea sola
--    copiando prefijo, relleno y si es fiscal. Así dos computadoras nunca dan
--    el mismo número aunque trabajen sin conexión.
--  * Turnos: la computadora N numera sus turnos desde N×10000+1.
--  * Cada turno guarda la computadora donde se abrió (cash_sessions.sync_node_id)
--    y solo se trabaja allí (app.turno_de_aqui): si un cajero quedara con turnos
--    abiertos en dos computadoras, cada una sigue con el suyo.
--  * Cada caja (registers) queda asignada a la computadora donde se abrió su
--    primer turno (sync_node_id); en otra computadora no se puede abrir.
--    Si dos computadoras la abren a la vez sin conexión, la asignación es la del
--    turno abierto más antiguo (la misma en todas: se recalcula al juntar) y
--    queda el aviso caja_duplicada. Revocar o reemplazar una computadora libera sus cajas.
--  * Ediciones a la vez de la misma fila en dos computadoras: gana la última que
--    llegó a la nube, en TODAS (sync_pull entrega solo la última versión de cada fila).
--  * Los índices únicos de «un turno abierto por caja / por cajero» pasan a comprobarse en la función (con la empresa bloqueada),
--    porque al juntar lo hecho sin conexión no deben impedir que llegue un
--    turno: si se repite, queda un aviso (turno_duplicado / caja_duplicada).
--  * Vincular con usuario y contraseña ya no reemplaza a las demás: agrega la
--    computadora. Solo pregunta si ya hay una activa con el MISMO nombre
--    (la misma computadora reinstalada).
-- =====================================================================

-- ------------------------------------------------ número de cada computadora
alter table app.sync_nodes add column if not exists numero int;
with x as (
  select id, row_number() over (partition by company_id order by claimed_at nulls last, created_at, id) as n
    from app.sync_nodes where id_base is not null
)
update app.sync_nodes s set numero = x.n from x where x.id = s.id and s.numero is null;
create unique index if not exists ux_sync_nodes_numero on app.sync_nodes(company_id, numero) where numero is not null;

-- Identidad de ESTA computadora (vacía en la nube). Claves: numero, nodo_id, nodo_nombre.
create table if not exists app.sync_local (
  clave text primary key,
  valor text not null
);
revoke all on app.sync_local from public, anon, authenticated;

create or replace function app.sync_local_valor(p_clave text) returns text
language sql stable security definer set search_path = '' as $$
  select valor from app.sync_local where clave = p_clave
$$;
revoke all on function app.sync_local_valor(text) from public, anon, authenticated;

-- ------------------------------------------------ cajas asignadas a una computadora
alter table public.registers add column if not exists sync_node_id uuid;
alter table public.registers add column if not exists sync_node_name text;

-- ¿El turno de esta caja se trabaja en ESTA computadora? (en la nube, siempre sí)
create or replace function app.sesion_de_aqui(p_register uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select app.sync_local_valor('nodo_id') is null
      or coalesce((select r.sync_node_id::text from public.registers r where r.id = p_register), app.sync_local_valor('nodo_id'))
         = app.sync_local_valor('nodo_id')
$$;
grant execute on function app.sesion_de_aqui(uuid) to authenticated;

-- Cada turno recuerda en qué computadora se abrió.
alter table public.cash_sessions add column if not exists sync_node_id uuid;
alter table public.cash_sessions add column if not exists sync_node_name text;
create or replace function app.trg_turno_computadora() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.sync_node_id is null and app.sync_local_valor('nodo_id') is not null then
    new.sync_node_id := app.sync_local_valor('nodo_id')::uuid;
    new.sync_node_name := app.sync_local_valor('nodo_nombre');
  end if;
  return new;
end $$;
drop trigger if exists trg_turno_computadora on public.cash_sessions;
create trigger trg_turno_computadora before insert on public.cash_sessions
  for each row execute function app.trg_turno_computadora();

-- ¿Este turno se trabaja en ESTA computadora? El de otra computadora, no; los
-- turnos viejos (sin computadora) siguen la regla de su caja.
create or replace function app.turno_de_aqui(p_node uuid, p_register uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select case when p_node is null then app.sesion_de_aqui(p_register)
              else app.sync_local_valor('nodo_id') is null or p_node::text = app.sync_local_valor('nodo_id') end
$$;
grant execute on function app.turno_de_aqui(uuid, uuid) to authenticated;

-- ------------------------------------------------ numeración por computadora
create or replace function app.next_document_number(p_branch uuid, p_doc_type text, p_series text default 'A')
returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_seq    public.document_sequences;
  v_base   public.document_sequences;
  v_nodo   text := app.sync_local_valor('numero');
  v_series text := p_series;
begin
  if v_nodo is not null then
    v_series := left(p_series, 10 - length(v_nodo)) || v_nodo;
    perform 1 from public.document_sequences where branch_id = p_branch and doc_type = p_doc_type and series = v_series;
    if not found then
      select * into v_base from public.document_sequences
       where branch_id = p_branch and doc_type = p_doc_type and series = p_series and status = 'activo';
      if not found then
        raise exception 'No hay numeración configurada para % serie % en la sucursal', p_doc_type, p_series using errcode = 'P0002';
      end if;
      insert into public.document_sequences(company_id, branch_id, doc_type, series, prefix, padding, is_fiscal)
      values (v_base.company_id, p_branch, p_doc_type, v_series, v_base.prefix, v_base.padding, v_base.is_fiscal)
      on conflict (branch_id, doc_type, series) do nothing;
    end if;
  end if;
  select * into v_seq from public.document_sequences
   where branch_id = p_branch and doc_type = p_doc_type and series = v_series and status = 'activo'
   for update;
  if not found then
    raise exception 'No hay numeración configurada para % serie % en la sucursal', p_doc_type, v_series using errcode = 'P0002';
  end if;
  update public.document_sequences set next_number = next_number + 1 where id = v_seq.id;
  return v_seq.prefix || v_seq.series || '-' || lpad(v_seq.next_number::text, v_seq.padding, '0');
end $$;
revoke all on function app.next_document_number(uuid, text, text) from public;

-- Número del próximo turno: la computadora N usa N×10000+1…; la nube, menos de 10000.
create or replace function app.next_session_number(p_company uuid) returns int
language plpgsql stable security definer set search_path = '' as $$
declare v_n int := app.sync_local_valor('numero')::int;
begin
  if v_n is null then
    return coalesce((select max(number) from public.cash_sessions where company_id = p_company and number < 10000), 0) + 1;
  end if;
  return coalesce((select max(number) from public.cash_sessions
                    where company_id = p_company and number > v_n * 10000 and number < (v_n + 1) * 10000), v_n * 10000) + 1;
end $$;
revoke all on function app.next_session_number(uuid) from public, anon, authenticated;

select app.patch_function('public.open_cash_session(uuid, numeric, uuid, numeric)',
$x$  select coalesce(max(number), 0) + 1 into v_number from public.cash_sessions where company_id = v_r.company_id;$x$,
$x$  v_number := app.next_session_number(v_r.company_id);$x$);

select app.patch_function('public.open_cash_session(uuid, numeric, uuid, numeric)',
$x$  if v_r.status <> 'activo' then raise exception 'La caja está inactiva' using errcode = '22023'; end if;$x$,
$x$  if v_r.status <> 'activo' then raise exception 'La caja está inactiva' using errcode = '22023'; end if;
  -- Varias computadoras: cada caja se trabaja en una sola computadora.
  if app.sync_local_valor('nodo_id') is not null then
    if v_r.sync_node_id is not null and v_r.sync_node_id::text <> app.sync_local_valor('nodo_id') then
      raise exception 'La caja % está asignada a la computadora «%»: abra el turno allí o use otra caja', v_r.code, coalesce(v_r.sync_node_name, 'otra')
        using errcode = '22023';
    end if;
    if v_r.sync_node_id is null then
      update public.registers set sync_node_id = app.sync_local_valor('nodo_id')::uuid, sync_node_name = app.sync_local_valor('nodo_nombre')
       where id = v_r.id;
    end if;
  end if;$x$);

-- Cada computadora trabaja con SUS turnos (salvo al abrir: un cajero
-- con un turno abierto en otra computadora no abre otro).
do $$
declare
  r record;
  v_old constant text := $q$user_id = auth.uid() and status = 'abierto'$q$;
  v_new constant text := $q$user_id = auth.uid() and status = 'abierto' and app.turno_de_aqui(sync_node_id, register_id)$q$;
begin
  for r in select p.oid, p.oid::regprocedure::text as sig from pg_proc p
            where p.pronamespace in ('public'::regnamespace, 'app'::regnamespace)
              and p.prosrc like '%' || v_old || '%' and p.proname <> 'open_cash_session' loop
    execute replace(pg_get_functiondef(r.oid), v_old, v_new);
  end loop;
end $$;

-- El turno abierto del usuario en esta computadora (para el punto de venta).
create or replace function public.my_cash_session(p_company uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select to_jsonb(s) || jsonb_build_object('registers', jsonb_build_object('code', r.code, 'name', r.name))
    from public.cash_sessions s join public.registers r on r.id = s.register_id
   where s.company_id = p_company and s.user_id = auth.uid() and s.status = 'abierto' and app.turno_de_aqui(s.sync_node_id, s.register_id)
   order by s.opened_at desc
   limit 1
$$;
revoke all on function public.my_cash_session(uuid) from public, anon;
grant execute on function public.my_cash_session(uuid) to authenticated;

-- Las reglas «un turno abierto por caja / por cajero» ya las comprueba open_cash_session
-- con la empresa bloqueada; los índices impedirían recibir lo hecho sin conexión.
drop index if exists public.ux_session_register_open;
drop index if exists public.ux_session_user_open;
create index if not exists ix_sessions_register_open on public.cash_sessions(register_id) where status = 'abierto';
create index if not exists ix_sessions_user_open on public.cash_sessions(company_id, user_id) where status = 'abierto';

create or replace function app.recalc_turnos(p_company uuid, p_user uuid, p_register uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_n int;
begin
  select count(*) into v_n from public.cash_sessions where company_id = p_company and user_id = p_user and status = 'abierto';
  perform app.sync_aviso(p_company, 'turno_duplicado', 'cash_sessions', p_user::text, v_n > 1,
    jsonb_build_object('usuario', p_user, 'turnos_abiertos', v_n));
  select count(*) into v_n from public.cash_sessions where register_id = p_register and status = 'abierto';
  perform app.sync_aviso(p_company, 'caja_duplicada', 'registers', p_register::text, v_n > 1,
    jsonb_build_object('caja', p_register, 'turnos_abiertos', v_n));
  -- La caja es de la computadora de su turno abierto más antiguo (igual en todas).
  update public.registers r set sync_node_id = s.sync_node_id, sync_node_name = s.sync_node_name
    from (select sync_node_id, sync_node_name from public.cash_sessions
           where register_id = p_register and status = 'abierto' and sync_node_id is not null
           order by opened_at, id limit 1) s
   where r.id = p_register and r.sync_node_id is distinct from s.sync_node_id;
end $$;

-- Igual que en la etapa 1, más el aviso de turnos repetidos.
create or replace function app.sync_recalc(p_table text, p_row jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  case p_table
    when 'inventory_movements' then
      perform app.recalc_stock((p_row ->> 'warehouse_id')::uuid, (p_row ->> 'product_id')::uuid);
      if p_row ->> 'lot_id' is not null then perform app.recalc_lot((p_row ->> 'lot_id')::uuid); end if;
    when 'inventory_stock' then
      perform app.recalc_stock((p_row ->> 'warehouse_id')::uuid, (p_row ->> 'product_id')::uuid);
    when 'product_lots' then
      perform app.recalc_lot((p_row ->> 'id')::uuid);
    when 'accounts_receivable' then
      perform app.recalc_receivable((p_row ->> 'id')::uuid);
    when 'payment_allocations' then
      perform app.recalc_receivable((p_row ->> 'receivable_id')::uuid);
    when 'customer_payments' then
      for r in select receivable_id from public.payment_allocations where payment_id = (p_row ->> 'id')::uuid loop
        perform app.recalc_receivable(r.receivable_id);
      end loop;
    when 'sale_returns' then
      for r in select id from public.accounts_receivable where sale_id = (p_row ->> 'sale_id')::uuid loop
        perform app.recalc_receivable(r.id);
      end loop;
    when 'accounts_payable' then
      perform app.recalc_payable((p_row ->> 'id')::uuid);
    when 'supplier_payment_allocations' then
      perform app.recalc_payable((p_row ->> 'payable_id')::uuid);
    when 'supplier_payments' then
      for r in select payable_id from public.supplier_payment_allocations where payment_id = (p_row ->> 'id')::uuid loop
        perform app.recalc_payable(r.payable_id);
      end loop;
    when 'sale_items' then
      perform app.recalc_returned((p_row ->> 'id')::uuid);
    when 'sale_return_items' then
      perform app.recalc_returned((p_row ->> 'sale_item_id')::uuid);
    when 'purchase_order_items' then
      perform app.recalc_received((p_row ->> 'id')::uuid);
    when 'purchase_items' then
      if p_row ->> 'order_item_id' is not null then perform app.recalc_received((p_row ->> 'order_item_id')::uuid); end if;
    when 'purchases' then
      for r in select distinct order_item_id from public.purchase_items
                where purchase_id = (p_row ->> 'id')::uuid and order_item_id is not null loop
        perform app.recalc_received(r.order_item_id);
      end loop;
    when 'registers' then
      for r in select distinct user_id from public.cash_sessions where register_id = (p_row ->> 'id')::uuid and status = 'abierto' loop
        perform app.recalc_turnos((p_row ->> 'company_id')::uuid, r.user_id, (p_row ->> 'id')::uuid);
      end loop;
    when 'cash_sessions' then
      perform app.recalc_turnos((p_row ->> 'company_id')::uuid, (p_row ->> 'user_id')::uuid, (p_row ->> 'register_id')::uuid);
    else null;
  end case;
end $$;

-- ------------------------------------------------ vincular varias computadoras
-- Libera las cajas de una computadora que deja de estar activa.
create or replace function app.sync_liberar_cajas(p_node uuid) returns void
language sql security definer set search_path = '' as $$
  update public.registers set sync_node_id = null, sync_node_name = null where sync_node_id = p_node
$$;
revoke all on function app.sync_liberar_cajas(uuid) from public, anon, authenticated;

select app.patch_function('public.sync_node_revoke(uuid)',
$x$   where id = p_node;$x$,
$x$   where id = p_node;
  perform app.sync_liberar_cajas(p_node);$x$);

create or replace function public.sync_link_claim(p_code text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_code text := upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
  v_node app.sync_nodes;
  v_token text := replace(gen_random_uuid()::text || gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  v_company public.companies;
  v_base bigint;
  v_num int;
begin
  if length(v_code) <> 10 then raise exception 'Código de vinculación no válido' using errcode = '22023'; end if;
  select * into v_node from app.sync_nodes
   where status = 'pendiente' and link_code_hash = app.sha256_hex(v_code) and link_expires_at > now()
   for update;
  if not found then raise exception 'Código de vinculación no válido o vencido' using errcode = '22023'; end if;
  -- Número de la computadora dentro de su empresa (nunca se reutiliza).
  perform 1 from public.companies where id = v_node.company_id for update;
  v_num := coalesce((select max(numero) from app.sync_nodes where company_id = v_node.company_id), 0) + 1;
  v_base := nextval('app.sync_node_base_seq') * 1000000000000;
  update app.sync_nodes set status = 'activo', token_hash = app.sha256_hex(v_token), link_code_hash = null,
         claimed_at = now(), last_seen_at = now(), id_base = v_base, numero = v_num
   where id = v_node.id;
  select * into v_company from public.companies where id = v_node.company_id;
  perform app.log(v_node.company_id, 'security', 'empresa', 'servidor_local_vinculado', 'sync_nodes', v_node.id::text,
    jsonb_build_object('nombre', v_node.name, 'numero', v_num));
  return jsonb_build_object('ok', true, 'token', v_token, 'node_id', v_node.id,
    'company_id', v_node.company_id, 'company_name', v_company.name, 'node_name', v_node.name, 'id_base', v_base, 'numero', v_num);
end $$;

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
  return jsonb_build_object('ok', true, 'cursor', v_cursor, 'id_base', coalesce(v_node.id_base, 1000000000000), 'numero', v_node.numero);
end $$;

create or replace function public.sync_node_status(p_token text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_node app.sync_nodes := app.sync_node_by_token(p_token);
begin
  if v_node.id is null then raise exception 'Servidor no vinculado o revocado' using errcode = '42501'; end if;
  update app.sync_nodes set last_seen_at = now() where id = v_node.id;
  return jsonb_build_object('ok', true, 'push_local_id', v_node.push_local_id, 'server_time', now(),
    'numero', v_node.numero, 'node_id', v_node.id, 'node_name', v_node.name);
end $$;

create or replace function public.sync_link_auto(p_company uuid, p_name text, p_reemplazar boolean default false)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_mismo app.sync_nodes;
  v_link jsonb;
begin
  if auth.uid() is null then raise exception 'Sesión no válida' using errcode = '28000'; end if;
  if not app.has_perm(p_company, 'empresa.editar') then
    return app.deny(p_company, 'empresa', 'permiso_denegado',
      'Solo la dueña o un administrador puede configurar las computadoras de la tienda',
      jsonb_build_object('accion', 'sync_link_auto'));
  end if;
  if length(trim(coalesce(p_name, ''))) < 2 then raise exception 'Indique un nombre para la computadora' using errcode = '22023'; end if;

  perform 1 from public.companies where id = p_company for update;
  -- Varias computadoras pueden estar activas. Solo se pregunta si ya hay una activa con el
  -- mismo nombre: es esta misma computadora reinstalada (o otra con el mismo nombre).
  select * into v_mismo from app.sync_nodes
   where company_id = p_company and status = 'activo' and lower(trim(name)) = lower(trim(p_name))
   order by claimed_at desc nulls last limit 1;

  if found and not coalesce(p_reemplazar, false) then
    return jsonb_build_object('ok', false, 'code', 'ya_hay_principal',
      'message', 'Ya hay una computadora vinculada con el nombre «' || v_mismo.name || '». Si es esta misma computadora (reinstalada), reemplácela.',
      'nombre', v_mismo.name, 'ultimo_contacto', v_mismo.last_seen_at);
  end if;

  if found then
    update app.sync_nodes set status = 'revocado', revoked_at = now(), revoked_by = auth.uid(),
           token_hash = null, link_code_hash = null
     where id = v_mismo.id;
    perform app.sync_liberar_cajas(v_mismo.id);
    perform app.log(p_company, 'security', 'empresa', 'servidor_local_revocado', 'sync_nodes', v_mismo.id::text,
      jsonb_build_object('nombre', v_mismo.name, 'motivo', 'reemplazado (misma computadora reinstalada)'));
  end if;

  v_link := public.sync_link_create(p_company, p_name);
  if not coalesce((v_link->>'ok')::boolean, false) then return v_link; end if;
  return public.sync_link_claim(v_link->>'code');
end $$;

revoke all on function public.sync_link_auto(uuid, text, boolean) from public, anon;
grant execute on function public.sync_link_auto(uuid, text, boolean) to authenticated;


-- ------------------------------------------------ última versión de cada fila
-- Si dos computadoras cambian la misma fila sin conexión, la nube se queda con la
-- que llegó último. Para que las computadoras queden iguales que la nube, a cada una
-- se le entrega solo el cambio más reciente de cada fila: si el último es suyo, se
-- queda con lo suyo; si no, recibe el último.
create index if not exists ix_sync_changes_fila on app.sync_changes(tabla, pk, id);

create or replace function public.sync_pull(p_token text, p_after bigint, p_limit int default 500, p_propios boolean default false)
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
             and not exists (select 1 from app.sync_changes d where d.tabla = c.tabla and d.pk = c.pk and d.id > c.id)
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

select app.sync_install_capture();
select app.sync_wrap_triggers();
`;export{e as default};