var e=`-- Entradas y salidas de efectivo sin repetir: como las ventas y los abonos,
-- cada movimiento lleva la llave de la pantalla que lo pidió (client_request_id).
-- Si la misma petición llega dos veces (Enter repetido, reintento tras un corte),
-- la segunda devuelve el movimiento ya registrado en vez de sumarlo otra vez.
-- Dependencias revisadas: ninguna otra función llama a add_cash_movement; la app
-- la llama por nombre (PostgREST) y los argumentos nuevos tienen valor por omisión.

alter table public.cash_movements add column if not exists client_request_id uuid unique;

drop function public.add_cash_movement(uuid, text, numeric, text, text);
create function public.add_cash_movement(p_session uuid, p_type text, p_amount numeric, p_reason text,
                                         p_currency text default 'NIO', p_request uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $f$
declare
  v_s public.cash_sessions;
  v_m public.cash_movements;
  v_expected numeric;
  v_cur text := upper(coalesce(p_currency, 'NIO'));
begin
  -- El turno bloqueado ordena dos peticiones iguales: la segunda ya ve la primera.
  select * into v_s from public.cash_sessions where id = p_session for update;
  if not found then raise exception 'Turno no encontrado' using errcode = 'P0002'; end if;
  if not app.has_perm(v_s.company_id, 'caja.movimientos') or not app.can_access_branch(v_s.branch_id)
     or (v_s.user_id <> auth.uid() and not app.has_perm(v_s.company_id, 'caja.cerrar_ajena')) then
    return app.deny(v_s.company_id, 'caja', 'permiso_denegado', 'No tiene permiso para registrar entradas o salidas de efectivo', jsonb_build_object('turno', v_s.number));
  end if;
  if p_request is not null then
    select * into v_m from public.cash_movements where client_request_id = p_request;
    if found then
      if v_m.session_id <> p_session then
        raise exception 'La petición ya se usó en otro turno' using errcode = '22023';
      end if;
      return jsonb_build_object('ok', true, 'id', v_m.id, 'duplicate', true);
    end if;
  end if;
  if v_s.status <> 'abierto' then raise exception 'El turno está cerrado' using errcode = '22023'; end if;
  if p_type not in ('entrada','salida') then raise exception 'Tipo no válido' using errcode = '22023'; end if;
  if v_cur not in ('NIO','USD') then raise exception 'Moneda no válida' using errcode = '22023'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'Monto no válido' using errcode = '22023'; end if;
  if coalesce(length(trim(p_reason)), 0) < 3 then raise exception 'Indique el motivo' using errcode = '22023'; end if;
  if p_type = 'salida' then
    v_expected := (app.session_summary(p_session)->>(case v_cur when 'USD' then 'expected_usd' else 'expected_cash' end))::numeric;
    if round(p_amount, 2) > v_expected then
      raise exception 'No hay suficiente efectivo en caja (disponible % %)', case v_cur when 'USD' then 'US$' else 'C$' end, v_expected using errcode = 'P0001';
    end if;
  end if;
  insert into public.cash_movements(company_id, branch_id, session_id, type, amount, reason, user_id, currency, client_request_id)
  values (v_s.company_id, v_s.branch_id, p_session, p_type, round(p_amount, 2), trim(p_reason), auth.uid(), v_cur, p_request)
  returning * into v_m;
  perform app.log(v_s.company_id, 'operation', 'caja', 'efectivo_' || p_type, 'cash_sessions', p_session::text,
    jsonb_build_object('turno', v_s.number, 'monto', p_amount, 'moneda', v_cur, 'motivo', p_reason), v_s.branch_id);
  return jsonb_build_object('ok', true, 'id', v_m.id);
end $f$;
revoke all on function public.add_cash_movement(uuid, text, numeric, text, text, uuid) from public, anon;
grant execute on function public.add_cash_movement(uuid, text, numeric, text, text, uuid) to authenticated;

select app.sync_install_capture();
select app.sync_wrap_triggers();
`;export{e as default};