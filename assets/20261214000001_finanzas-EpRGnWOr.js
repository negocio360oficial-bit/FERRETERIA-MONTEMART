var e=`-- =====================================================================
-- FASE 4 · MÓDULO 4: FINANZAS (gastos, ingresos generales, flujo de efectivo)
--
-- Reglas:
--   * Gastos e ingresos se registran solo por RPC, con categoría, forma de pago
--     y número consecutivo por sucursal (G… / I…).
--   * «De caja» (solo efectivo): el movimiento entra o sale del turno abierto
--     del usuario y se refleja en el corte. Un gasto de caja no puede superar
--     el efectivo disponible.
--   * Nada se borra: se anula con motivo (si salió de caja, el turno debe
--     seguir abierto).
--   * Flujo de efectivo: entradas y salidas reales de dinero por día y forma
--     de pago (ventas de contado, abonos, apartados, ingresos; pagos a
--     proveedores, gastos y devoluciones).
-- =====================================================================

-- ---------------------------------------------------------------------
-- Categorías
-- ---------------------------------------------------------------------
create table public.finance_categories (
  id         uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete restrict,
  kind       text not null check (kind in ('gasto','ingreso')),
  name       text not null check (length(trim(name)) between 2 and 80),
  status     text not null default 'activo' check (status in ('activo','inactivo')),
  created_at timestamptz not null default now()
);
create unique index ux_finance_categories on public.finance_categories(company_id, kind, upper(name));

create or replace function app.seed_finance_categories(p_company uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.finance_categories(company_id, kind, name)
  select p_company, x.kind, x.name from (values
    ('gasto', 'Alquiler'), ('gasto', 'Energía eléctrica'), ('gasto', 'Agua'), ('gasto', 'Teléfono e internet'),
    ('gasto', 'Salarios'), ('gasto', 'Transporte y fletes'), ('gasto', 'Combustible'), ('gasto', 'Mantenimiento'),
    ('gasto', 'Papelería y limpieza'), ('gasto', 'Impuestos y tasas'), ('gasto', 'Comisiones bancarias'), ('gasto', 'Otros gastos'),
    ('ingreso', 'Aporte del propietario'), ('ingreso', 'Préstamo recibido'), ('ingreso', 'Intereses'),
    ('ingreso', 'Venta de activos'), ('ingreso', 'Otros ingresos')) x(kind, name)
  on conflict do nothing;
end $$;
revoke all on function app.seed_finance_categories(uuid) from public, anon, authenticated;
select app.seed_finance_categories(id) from public.companies;

-- Las empresas nuevas reciben las categorías al crearse.
create or replace function app.trg_company_finance_categories() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform app.seed_finance_categories(new.id);
  return new;
end $$;
create trigger trg_companies_finance_categories after insert on public.companies
  for each row execute function app.trg_company_finance_categories();

create trigger trg_finance_categories_protect before delete on public.finance_categories
  for each row execute function app.immutable_row();

-- ---------------------------------------------------------------------
-- Movimientos financieros
-- ---------------------------------------------------------------------
create table public.finance_entries (
  id                uuid primary key default gen_random_uuid(),
  company_id        uuid not null references public.companies(id) on delete restrict,
  branch_id         uuid not null references public.branches(id) on delete restrict,
  kind              text not null check (kind in ('gasto','ingreso')),
  number            text not null,
  category_id       uuid not null references public.finance_categories(id),
  entry_date        date not null,
  description       text not null check (length(trim(description)) between 3 and 300),
  counterpart       text check (counterpart is null or length(counterpart) <= 120),
  supplier_id       uuid references public.suppliers(id),
  method_id         uuid not null references public.payment_methods(id),
  method_kind       text not null check (method_kind not in ('credito','anticipo')),
  amount            numeric(14,2) not null check (amount > 0),
  reference         text,
  session_id        uuid references public.cash_sessions(id),
  status            text not null default 'aplicado' check (status in ('aplicado','anulado')),
  user_id           uuid not null,
  client_request_id uuid unique,
  created_at        timestamptz not null default now(),
  voided_at         timestamptz,
  voided_by         uuid,
  void_reason       text,
  unique (branch_id, number),
  check (session_id is null or method_kind = 'efectivo')
);
create index ix_fin_company on public.finance_entries(company_id, kind, entry_date desc);
create index ix_fin_session on public.finance_entries(session_id) where session_id is not null;

create trigger trg_finance_entries_protect before update or delete on public.finance_entries for each row
  execute function app.protect_status_only('status','voided_at','voided_by','void_reason');

-- ---------------------------------------------------------------------
-- RPC: categorías
-- p: {id?, kind, name, status?}
-- ---------------------------------------------------------------------
create or replace function public.save_finance_category(p_company uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_kind text := p->>'kind';
  v_id   uuid := app.try_uuid(p->>'id');
  v_name text := trim(coalesce(p->>'name', ''));
  v_st   text := coalesce(p->>'status', 'activo');
begin
  if v_kind not in ('gasto','ingreso') then raise exception 'Tipo de categoría no válido' using errcode = '22023'; end if;
  if not app.has_perm(p_company, case v_kind when 'gasto' then 'gastos.registrar' else 'ingresos.registrar' end) then
    return app.deny(p_company, 'finanzas', 'permiso_denegado', 'No tiene permiso para administrar categorías', jsonb_build_object('tipo', v_kind));
  end if;
  if length(v_name) < 2 or length(v_name) > 80 then raise exception 'Nombre de categoría no válido' using errcode = '22023'; end if;
  if v_st not in ('activo','inactivo') then raise exception 'Estado no válido' using errcode = '22023'; end if;
  if exists (select 1 from public.finance_categories where company_id = p_company and kind = v_kind and upper(name) = upper(v_name)
              and (v_id is null or id <> v_id)) then
    raise exception 'Ya existe la categoría «%»', v_name using errcode = '23505';
  end if;
  if v_id is null then
    insert into public.finance_categories(company_id, kind, name, status) values (p_company, v_kind, v_name, v_st) returning id into v_id;
  else
    update public.finance_categories set name = v_name, status = v_st where id = v_id and company_id = p_company and kind = v_kind;
    if not found then raise exception 'Categoría no encontrada' using errcode = 'P0002'; end if;
  end if;
  perform app.log(p_company, 'operation', 'finanzas', 'categoria_guardada', 'finance_categories', v_id::text,
    jsonb_build_object('tipo', v_kind, 'nombre', v_name, 'estado', v_st), null);
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

-- ---------------------------------------------------------------------
-- RPC: registrar gasto / ingreso
-- p: {kind, category_id, amount, method_id, description, entry_date?, counterpart?, supplier_id?,
--     reference?, from_register?, branch_id? (si no es de caja), client_request_id?}
-- ---------------------------------------------------------------------
create or replace function public.register_finance_entry(p_company uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_req      uuid := app.try_uuid(p->>'client_request_id');
  v_kind     text := p->>'kind';
  v_amount   numeric := round(coalesce((p->>'amount')::numeric, 0), 2);
  v_from_reg boolean := coalesce((p->>'from_register')::boolean, false);
  v_date     date := coalesce((p->>'entry_date')::date, app.company_today(p_company));
  v_method   public.payment_methods;
  v_cat      public.finance_categories;
  v_s        public.cash_sessions;
  v_branch   uuid;
  v_sup      uuid := app.try_uuid(p->>'supplier_id');
  v_id       uuid;
  v_number   text;
begin
  if auth.uid() is null then raise exception 'Sesión no válida' using errcode = '28000'; end if;
  if v_kind not in ('gasto','ingreso') then raise exception 'Tipo de movimiento no válido' using errcode = '22023'; end if;
  if not app.has_perm(p_company, case v_kind when 'gasto' then 'gastos.registrar' else 'ingresos.registrar' end) then
    return app.deny(p_company, 'finanzas', 'permiso_denegado',
      case v_kind when 'gasto' then 'No tiene permiso para registrar gastos' else 'No tiene permiso para registrar ingresos' end,
      jsonb_build_object('monto', v_amount));
  end if;
  if v_req is not null and exists (select 1 from public.finance_entries where client_request_id = v_req) then
    return (select jsonb_build_object('ok', true, 'id', id, 'number', number, 'duplicate', true) from public.finance_entries where client_request_id = v_req);
  end if;
  select * into v_cat from public.finance_categories where id = app.try_uuid(p->>'category_id') and company_id = p_company and kind = v_kind and status = 'activo';
  if not found then raise exception 'Seleccione la categoría' using errcode = '22023'; end if;
  select * into v_method from public.payment_methods where id = app.try_uuid(p->>'method_id') and company_id = p_company and status = 'activo';
  if not found or v_method.kind in ('credito','anticipo') then raise exception 'Forma de pago no válida' using errcode = '22023'; end if;
  if v_method.requires_reference and coalesce(trim(p->>'reference'), '') = '' then
    raise exception 'Indique la referencia del pago con %', v_method.name using errcode = '22023';
  end if;
  if v_amount <= 0 then raise exception 'Monto no válido' using errcode = '22023'; end if;
  if coalesce(length(trim(p->>'description')), 0) < 3 then raise exception 'Indique la descripción' using errcode = '22023'; end if;
  if v_date > app.company_today(p_company) then raise exception 'La fecha no puede ser futura' using errcode = '22023'; end if;
  if v_date < app.company_today(p_company) - 365 then raise exception 'La fecha es demasiado antigua' using errcode = '22023'; end if;
  if v_sup is not null and not exists (select 1 from public.suppliers where id = v_sup and company_id = p_company) then
    raise exception 'Proveedor no válido' using errcode = '22023';
  end if;

  if v_from_reg then
    if v_method.kind <> 'efectivo' then raise exception 'Solo el efectivo puede entrar o salir de la caja' using errcode = '22023'; end if;
    select * into v_s from public.cash_sessions where company_id = p_company and user_id = auth.uid() and status = 'abierto' for update;
    if not found then raise exception 'Abra un turno de caja para registrar el movimiento en caja' using errcode = 'P0001'; end if;
    if v_date <> app.company_today(p_company) then raise exception 'Un movimiento de caja se registra con la fecha de hoy' using errcode = '22023'; end if;
    if v_kind = 'gasto' and v_amount > (app.session_summary(v_s.id)->>'expected_cash')::numeric then
      raise exception 'No hay suficiente efectivo en caja para pagar C$ %', v_amount using errcode = 'P0001';
    end if;
    v_branch := v_s.branch_id;
  else
    v_branch := coalesce(app.try_uuid(p->>'branch_id'),
      (select branch_id from public.cash_sessions where company_id = p_company and user_id = auth.uid() and status = 'abierto'),
      (select id from public.branches where company_id = p_company and is_main));
    if not exists (select 1 from public.branches where id = v_branch and company_id = p_company) then
      raise exception 'Sucursal no válida' using errcode = '22023';
    end if;
  end if;
  if not app.can_access_branch(v_branch) then
    return app.deny(p_company, 'finanzas', 'acceso_sucursal_denegado', 'No tiene acceso a la sucursal', jsonb_build_object('sucursal', v_branch));
  end if;

  v_number := app.next_document_number(v_branch, v_kind);
  insert into public.finance_entries(company_id, branch_id, kind, number, category_id, entry_date, description, counterpart, supplier_id,
    method_id, method_kind, amount, reference, session_id, user_id, client_request_id)
  values (p_company, v_branch, v_kind, v_number, v_cat.id, v_date, trim(p->>'description'), nullif(trim(p->>'counterpart'), ''), v_sup,
    v_method.id, v_method.kind, v_amount, nullif(trim(p->>'reference'), ''), v_s.id, auth.uid(), v_req)
  returning id into v_id;
  perform app.log(p_company, 'operation', 'finanzas', v_kind || '_registrado', 'finance_entries', v_id::text,
    jsonb_build_object('numero', v_number, 'categoria', v_cat.name, 'monto', v_amount, 'forma_pago', v_method.name, 'de_caja', v_from_reg), v_branch);
  return jsonb_build_object('ok', true, 'id', v_id, 'number', v_number, 'amount', v_amount);
end $$;

create or replace function public.void_finance_entry(p_entry uuid, p_reason text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_e public.finance_entries;
begin
  select * into v_e from public.finance_entries where id = p_entry for update;
  if not found then raise exception 'Movimiento no encontrado' using errcode = 'P0002'; end if;
  if not app.has_perm(v_e.company_id, 'finanzas.anular') or not app.can_access_branch(v_e.branch_id) then
    return app.deny(v_e.company_id, 'finanzas', 'permiso_denegado', 'No tiene permiso para anular movimientos financieros', jsonb_build_object('numero', v_e.number));
  end if;
  if v_e.status = 'anulado' then raise exception 'El movimiento ya está anulado' using errcode = '22023'; end if;
  if coalesce(length(trim(p_reason)), 0) < 5 then raise exception 'Indique el motivo de la anulación' using errcode = '22023'; end if;
  if v_e.session_id is not null then
    if not exists (select 1 from public.cash_sessions where id = v_e.session_id and status = 'abierto') then
      raise exception 'El turno de caja de este movimiento ya se cerró; no se puede anular' using errcode = '22023';
    end if;
    -- Anular un ingreso de caja retira ese efectivo: debe estar disponible.
    if v_e.kind = 'ingreso' and v_e.amount > (app.session_summary(v_e.session_id)->>'expected_cash')::numeric then
      raise exception 'No hay suficiente efectivo en caja para anular el ingreso' using errcode = 'P0001';
    end if;
  end if;
  update public.finance_entries set status = 'anulado', voided_at = now(), voided_by = auth.uid(), void_reason = trim(p_reason) where id = p_entry;
  perform app.log(v_e.company_id, 'operation', 'finanzas', v_e.kind || '_anulado', 'finance_entries', p_entry::text,
    jsonb_build_object('numero', v_e.number, 'monto', v_e.amount, 'motivo', p_reason), v_e.branch_id);
  return jsonb_build_object('ok', true);
end $$;

-- ---------------------------------------------------------------------
-- RPC: flujo de efectivo (fechas en la zona horaria de la empresa)
-- ---------------------------------------------------------------------
create or replace function public.cash_flow(p_company uuid, p_from date, p_to date, p_branch uuid default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_tz text := coalesce((select timezone from public.company_settings where company_id = p_company), 'America/Managua');
  v_rows jsonb;
begin
  if not (app.has_perm(p_company, 'finanzas.ver') or app.has_perm(p_company, 'reportes.financieros')) then
    raise exception 'No tiene permiso para ver el flujo de efectivo' using errcode = '42501';
  end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 366 then
    raise exception 'Rango de fechas no válido (máximo un año)' using errcode = '22023';
  end if;
  if p_branch is not null and not app.can_access_branch(p_branch) then raise exception 'Sin acceso a la sucursal' using errcode = '42501'; end if;

  with mov as (
    -- Ventas de contado (sin crédito ni anticipos; el efectivo neto del vuelto)
    select (s.created_at at time zone v_tz)::date as d, 'entrada' as dir, 'ventas' as concept, sp.kind as method,
           sum(sp.amount) - case when sp.kind = 'efectivo' then s.change_amount else 0 end as amount
      from public.sale_payments sp join public.sales s on s.id = sp.sale_id
     where s.company_id = p_company and s.status = 'completada' and sp.kind not in ('credito','anticipo')
       and app.can_access_branch(s.branch_id) and (p_branch is null or s.branch_id = p_branch)
       and (s.created_at at time zone v_tz)::date between p_from and p_to
     group by s.id, s.created_at, s.change_amount, sp.kind
    union all
    select (created_at at time zone v_tz)::date, 'entrada', 'abonos', kind, amount from public.customer_payments
     where company_id = p_company and status = 'aplicado' and app.can_access_branch(branch_id) and (p_branch is null or branch_id = p_branch)
       and (created_at at time zone v_tz)::date between p_from and p_to
    union all
    select (created_at at time zone v_tz)::date, 'entrada', 'apartados', kind, amount from public.layaway_payments
     where company_id = p_company and app.can_access_branch(branch_id) and (p_branch is null or branch_id = p_branch)
       and (created_at at time zone v_tz)::date between p_from and p_to
    union all
    select entry_date, case kind when 'ingreso' then 'entrada' else 'salida' end, case kind when 'ingreso' then 'ingresos' else 'gastos' end,
           method_kind, amount from public.finance_entries
     where company_id = p_company and status = 'aplicado' and app.can_access_branch(branch_id) and (p_branch is null or branch_id = p_branch)
       and entry_date between p_from and p_to
    union all
    select (created_at at time zone v_tz)::date, 'salida', 'pagos_proveedores', kind, amount from public.supplier_payments
     where company_id = p_company and status = 'aplicado' and app.can_access_branch(branch_id) and (p_branch is null or branch_id = p_branch)
       and (created_at at time zone v_tz)::date between p_from and p_to
    union all
    select (created_at at time zone v_tz)::date, 'salida', 'devoluciones', 'efectivo', amount from public.cash_movements
     where company_id = p_company and type = 'devolucion' and app.can_access_branch(branch_id) and (p_branch is null or branch_id = p_branch)
       and (created_at at time zone v_tz)::date between p_from and p_to
  )
  select jsonb_build_object(
    'from', p_from, 'to', p_to,
    'inflow', coalesce(sum(amount) filter (where dir = 'entrada'), 0),
    'outflow', coalesce(sum(amount) filter (where dir = 'salida'), 0),
    'net', coalesce(sum(case dir when 'entrada' then amount else -amount end), 0),
    'by_concept', coalesce((select jsonb_object_agg(concept, t) from (select concept, sum(amount) t from mov group by concept) c), '{}'::jsonb),
    'by_method', coalesce((select jsonb_agg(jsonb_build_object('kind', method, 'inflow', i, 'outflow', o) order by method)
                   from (select method, coalesce(sum(amount) filter (where dir = 'entrada'), 0) i, coalesce(sum(amount) filter (where dir = 'salida'), 0) o
                           from mov group by method) m), '[]'::jsonb),
    'days', coalesce((select jsonb_agg(jsonb_build_object('date', d, 'inflow', i, 'outflow', o) order by d)
               from (select d, coalesce(sum(amount) filter (where dir = 'entrada'), 0) i, coalesce(sum(amount) filter (where dir = 'salida'), 0) o
                       from mov group by d) x), '[]'::jsonb),
    'expenses_by_category', coalesce((select jsonb_agg(jsonb_build_object('category', c.name, 'amount', t) order by t desc)
               from (select category_id, sum(amount) t from public.finance_entries
                      where company_id = p_company and kind = 'gasto' and status = 'aplicado' and app.can_access_branch(branch_id)
                        and (p_branch is null or branch_id = p_branch) and entry_date between p_from and p_to group by category_id) e
               join public.finance_categories c on c.id = e.category_id), '[]'::jsonb)
  ) into v_rows from mov;
  return v_rows;
end $$;

-- ---------------------------------------------------------------------
-- Corte de caja y turnos abiertos
-- ---------------------------------------------------------------------
select app.patch_function('app.session_summary(uuid)',
$x$  v_apart    record;
begin$x$,
$x$  v_apart    record;
  v_fin      record;
begin$x$);
select app.patch_function('app.session_summary(uuid)',
$x$  return jsonb_build_object(
    'apartados_count',$x$,
$x$  select coalesce(sum(amount) filter (where kind = 'gasto'), 0) as gastos, coalesce(sum(amount) filter (where kind = 'ingreso'), 0) as ingresos
    into v_fin from public.finance_entries where session_id = p_session and status = 'aplicado';
  return jsonb_build_object(
    'gastos_caja', v_fin.gastos, 'ingresos_caja', v_fin.ingresos,
    'apartados_count',$x$);
select app.patch_function('app.session_summary(uuid)',
$x$- v_prov + v_apart.cash,$x$,
$x$- v_prov + v_apart.cash - v_fin.gastos + v_fin.ingresos,$x$);

select app.patch_function('public.open_sessions_overview(uuid, uuid)',
$x$    'opening', coalesce($x$,
$x$    'pagos_proveedores', coalesce((select sum(amount) from public.supplier_payments where session_id = any(v_ids) and status = 'aplicado'), 0),
    'apartados', coalesce((select sum(amount) from public.layaway_payments where session_id = any(v_ids)), 0),
    'apartados_cash', coalesce((select sum(amount) from public.layaway_payments where session_id = any(v_ids) and kind = 'efectivo'), 0),
    'gastos_caja', coalesce((select sum(amount) from public.finance_entries where session_id = any(v_ids) and status = 'aplicado' and kind = 'gasto'), 0),
    'ingresos_caja', coalesce((select sum(amount) from public.finance_entries where session_id = any(v_ids) and status = 'aplicado' and kind = 'ingreso'), 0),
    'opening', coalesce($x$);

-- ---------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------
alter table public.finance_categories enable row level security;
alter table public.finance_entries    enable row level security;
revoke all on public.finance_categories, public.finance_entries from anon;
revoke insert, update, delete, truncate on public.finance_categories, public.finance_entries from authenticated;
create policy fcat_select on public.finance_categories for select to authenticated using (app.is_member(company_id));
create policy fin_select on public.finance_entries for select to authenticated
  using (app.can_access_branch(branch_id) and (app.has_perm(company_id, 'finanzas.ver') or app.has_perm(company_id, 'reportes.financieros')
         or (kind = 'gasto' and app.has_perm(company_id, 'gastos.registrar')) or (kind = 'ingreso' and app.has_perm(company_id, 'ingresos.registrar'))
         or (session_id is not null and app.can_see_session(session_id))));

revoke all on function public.save_finance_category(uuid, jsonb), public.register_finance_entry(uuid, jsonb),
  public.void_finance_entry(uuid, text), public.cash_flow(uuid, date, date, uuid) from public, anon;
grant execute on function public.save_finance_category(uuid, jsonb), public.register_finance_entry(uuid, jsonb),
  public.void_finance_entry(uuid, text), public.cash_flow(uuid, date, date, uuid) to authenticated;
`;export{e as default};