var e=`-- =====================================================================
-- FASE 4 · MÓDULO 3: APARTADOS
--
-- Reglas:
--   * El apartado reserva la mercancía: sale del inventario con un movimiento
--     «apartado» (no se puede vender a otro cliente).
--   * Requiere cliente identificado, turno abierto y un anticipo > 0.
--   * Los anticipos y abonos entran al turno de caja de quien los recibe.
--   * Al completar el pago se liquida: se crea la venta (forma de pago
--     «Anticipo de apartado», que no vuelve a contar efectivo) y la mercancía
--     pasa de «apartado» a «venta» en el kárdex.
--   * Cancelar devuelve la mercancía; el reembolso (total o parcial) sale del
--     turno de quien cancela. Nada se borra.
-- =====================================================================

-- Forma de pago interna «Anticipo de apartado» (no se ofrece en caja).
alter table public.payment_methods drop constraint payment_methods_kind_check;
alter table public.payment_methods add constraint payment_methods_kind_check
  check (kind in ('efectivo','tarjeta_credito','tarjeta_debito','transferencia','cheque','credito','otro','anticipo'));

create or replace function app.seed_sales_catalogs(p_company uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.payment_methods(company_id, code, name, kind, requires_reference, position) values
    (p_company, 'EFE', 'Efectivo', 'efectivo', false, 1),
    (p_company, 'TC', 'Tarjeta de crédito', 'tarjeta_credito', true, 2),
    (p_company, 'TD', 'Tarjeta de débito', 'tarjeta_debito', true, 3),
    (p_company, 'TRF', 'Transferencia', 'transferencia', true, 4),
    (p_company, 'CHQ', 'Cheque', 'cheque', true, 5),
    (p_company, 'CRE', 'Crédito', 'credito', false, 6),
    (p_company, 'ANT', 'Anticipo de apartado', 'anticipo', false, 7)
  on conflict do nothing;
  if not exists (select 1 from public.customers where company_id = p_company and is_default) then
    insert into public.customers(company_id, code, name, tax_id, is_default) values (p_company, 'PUBLICO', 'PÚBLICO EN GENERAL', null, true);
  end if;
end $$;
revoke all on function app.seed_sales_catalogs(uuid) from public;
select app.seed_sales_catalogs(id) from public.companies;

-- La forma de pago de anticipo solo la usa el sistema.
create or replace function app.protect_payment_method() returns trigger
language plpgsql set search_path = '' as $$
begin
  -- Solo escrituras directas del usuario (no las de funciones del sistema, que corren como propietario).
  if current_user in ('authenticated', 'anon') and (new.kind = 'anticipo' or (tg_op = 'UPDATE' and old.kind = 'anticipo')) then
    raise exception 'La forma de pago «Anticipo de apartado» es del sistema' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger trg_payment_methods_protect before insert or update on public.payment_methods
  for each row execute function app.protect_payment_method();

-- Movimientos de inventario de apartados.
alter table public.inventory_movements drop constraint inventory_movements_movement_type_check;
alter table public.inventory_movements add constraint inventory_movements_movement_type_check
  check (movement_type in ('entrada','salida','ajuste','traslado_salida','traslado_entrada','venta','devolucion_venta',
                           'compra','devolucion_compra','anulacion','apartado','apartado_cancelado'));

-- Permisos
insert into public.permissions(code, module, description, sort_order) values
  ('apartados.crear', 'pos', 'Crear apartados y recibir abonos', 412),
  ('apartados.cancelar', 'pos', 'Cancelar apartados', 413)
on conflict do nothing;
update app.role_templates set perms = array_append(perms, 'apartados.crear')
 where code in ('admin_empresa', 'admin_sucursal', 'supervisor', 'cajero') and not ('apartados.crear' = any(perms));
update app.role_templates set perms = array_append(perms, 'apartados.cancelar')
 where code in ('admin_empresa', 'admin_sucursal', 'supervisor') and not ('apartados.cancelar' = any(perms));
insert into public.role_permissions(role_id, permission_code)
select r.id, p.code from public.roles r
  join (values ('apartados.crear', array['superadmin','admin_empresa','admin_sucursal','supervisor','cajero']),
               ('apartados.cancelar', array['superadmin','admin_empresa','admin_sucursal','supervisor'])) p(code, roles)
    on r.code = any(p.roles)
on conflict do nothing;

-- ---------------------------------------------------------------------
-- Tablas
-- ---------------------------------------------------------------------
create table public.layaways (
  id                  uuid primary key default gen_random_uuid(),
  company_id          uuid not null references public.companies(id) on delete restrict,
  branch_id           uuid not null references public.branches(id) on delete restrict,
  warehouse_id        uuid not null references public.warehouses(id) on delete restrict,
  customer_id         uuid not null references public.customers(id) on delete restrict,
  number              text not null,
  customer_name       text not null,
  price_list_position smallint not null default 1,
  subtotal            numeric(14,2) not null,
  discount_total      numeric(14,2) not null default 0,
  tax_total           numeric(14,2) not null default 0,
  total               numeric(14,2) not null check (total > 0),
  cost_total          numeric(14,2) not null default 0,
  due_date            date not null,
  notes               text check (notes is null or length(notes) <= 300),
  status              text not null default 'vigente' check (status in ('vigente','liquidado','cancelado')),
  user_id             uuid not null,
  client_request_id   uuid unique,
  sale_id             uuid references public.sales(id),
  created_at          timestamptz not null default now(),
  closed_at           timestamptz,
  closed_by           uuid,
  cancel_reason       text,
  refund_amount       numeric(14,2),
  unique (branch_id, number),
  check (subtotal + tax_total = total)
);
create index ix_layaways_company on public.layaways(company_id, status, created_at desc);
create index ix_layaways_customer on public.layaways(customer_id);

create table public.layaway_items (
  id              uuid primary key default gen_random_uuid(),
  layaway_id      uuid not null references public.layaways(id) on delete restrict,
  company_id      uuid not null references public.companies(id) on delete restrict,
  line_no         smallint not null,
  product_id      uuid not null references public.products(id) on delete restrict,
  code            text,
  description     text not null,
  unit_code       text,
  quantity        numeric(14,3) not null check (quantity > 0),
  list_price      numeric(14,2) not null,
  unit_price      numeric(14,2) not null,
  discount_pct    numeric(6,3) not null default 0,
  discount_amount numeric(14,2) not null default 0,
  tax_rate        numeric(6,3) not null default 0,
  line_subtotal   numeric(14,2) not null,
  tax_amount      numeric(14,2) not null default 0,
  line_total      numeric(14,2) not null,
  unit_cost       numeric(14,4) not null default 0,
  unique (layaway_id, line_no)
);

create table public.layaway_payments (
  id                uuid primary key default gen_random_uuid(),
  layaway_id        uuid not null references public.layaways(id) on delete restrict,
  company_id        uuid not null references public.companies(id) on delete restrict,
  branch_id         uuid not null references public.branches(id) on delete restrict,
  session_id        uuid not null references public.cash_sessions(id) on delete restrict,
  method_id         uuid not null references public.payment_methods(id),
  kind              text not null check (kind not in ('credito','anticipo')),
  number            text not null,
  amount            numeric(14,2) not null check (amount > 0),
  reference         text,
  user_id           uuid not null,
  client_request_id uuid unique,
  created_at        timestamptz not null default now(),
  unique (branch_id, number)
);
create index ix_lpay_layaway on public.layaway_payments(layaway_id);
create index ix_lpay_session on public.layaway_payments(session_id);

create trigger trg_layaways_protect before update or delete on public.layaways for each row
  execute function app.protect_status_only('status','sale_id','closed_at','closed_by','cancel_reason','refund_amount');
create trigger trg_layaway_items_immutable before update or delete on public.layaway_items for each row execute function app.immutable_row();
create trigger trg_layaway_payments_immutable before update or delete on public.layaway_payments for each row execute function app.immutable_row();

-- Ventas, abonos y pagos a proveedores no aceptan la forma de pago interna.
select app.patch_function('public.create_sale(uuid, jsonb)',
$x$    if v_method.kind = 'credito' then
      v_credit := v_credit + round(coalesce(v_pay.amount, 0), 2);
    end if;$x$,
$x$    if v_method.kind = 'anticipo' then raise exception 'Forma de pago no válida' using errcode = '22023'; end if;
    if v_method.kind = 'credito' then
      v_credit := v_credit + round(coalesce(v_pay.amount, 0), 2);
    end if;$x$);
select app.patch_function('public.register_customer_payment(uuid, jsonb)',
$x$if not found or v_method.kind = 'credito' then$x$,
$x$if not found or v_method.kind in ('credito','anticipo') then$x$);
select app.patch_function('app.pay_supplier(uuid, uuid, uuid, jsonb, uuid)',
$x$if not found or v_method.kind = 'credito' then$x$,
$x$if not found or v_method.kind in ('credito','anticipo') then$x$);

-- Una venta que liquidó un apartado no se anula (se usa devolución).
select app.patch_function('public.void_sale(uuid, text)',
$x$  if exists (select 1 from public.accounts_receivable ar$x$,
$x$  if exists (select 1 from public.sale_payments where sale_id = p_sale and kind = 'anticipo') then
    raise exception 'La venta liquidó un apartado: registre una devolución' using errcode = '22023';
  end if;
  if exists (select 1 from public.accounts_receivable ar$x$);

-- ---------------------------------------------------------------------
-- Internos
-- ---------------------------------------------------------------------
create or replace function app.layaway_paid(p_layaway uuid) returns numeric
language sql stable security definer set search_path = '' as $$
  select coalesce(sum(amount), 0) from public.layaway_payments where layaway_id = p_layaway
$$;

-- Registra pagos del apartado en el turno; valida formas de pago y referencia.
create or replace function app.add_layaway_payments(p_l public.layaways, p_s public.cash_sessions, p_payments jsonb, p_req uuid) returns numeric
language plpgsql security definer set search_path = '' as $$
declare
  v_pay    record;
  v_method public.payment_methods;
  v_sum    numeric := 0;
  v_first  boolean := true;
begin
  if coalesce(jsonb_typeof(p_payments), '') <> 'array' or jsonb_array_length(p_payments) = 0 then
    raise exception 'Indique el pago' using errcode = '22023';
  end if;
  for v_pay in select * from jsonb_to_recordset(p_payments) as x(method_id uuid, amount numeric, reference text) loop
    select * into v_method from public.payment_methods where id = v_pay.method_id and company_id = p_l.company_id and status = 'activo';
    if not found or v_method.kind in ('credito','anticipo') then raise exception 'Forma de pago no válida' using errcode = '22023'; end if;
    if v_pay.amount is null or round(v_pay.amount, 2) <= 0 then raise exception 'Monto de pago no válido' using errcode = '22023'; end if;
    if v_method.requires_reference and coalesce(trim(v_pay.reference), '') = '' then
      raise exception 'Indique la referencia del pago con %', v_method.name using errcode = '22023';
    end if;
    insert into public.layaway_payments(layaway_id, company_id, branch_id, session_id, method_id, kind, number, amount, reference, user_id, client_request_id)
    values (p_l.id, p_l.company_id, p_s.branch_id, p_s.id, v_method.id, v_method.kind, app.next_document_number(p_s.branch_id, 'recibo'),
            round(v_pay.amount, 2), nullif(trim(v_pay.reference), ''), auth.uid(), case when v_first then p_req end);
    v_first := false;
    v_sum := v_sum + round(v_pay.amount, 2);
  end loop;
  return v_sum;
end $$;

-- Liquida: crea la venta y pasa la mercancía de «apartado» a «venta».
create or replace function app.liquidate_layaway(p_l public.layaways, p_s public.cash_sessions) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_number  text := app.next_document_number(p_s.branch_id, 'ticket');
  v_sale_id uuid;
  v_ant     uuid;
  v_it      public.layaway_items;
  v_item_id uuid;
  v_mov     record;
begin
  select id into v_ant from public.payment_methods where company_id = p_l.company_id and kind = 'anticipo' order by position limit 1;
  insert into public.sales(company_id, branch_id, register_id, session_id, customer_id, user_id, doc_type, number, price_list_position,
    customer_name, customer_tax_id, subtotal, discount_total, tax_total, total, cost_total, paid_total, change_amount, notes)
  select p_l.company_id, p_s.branch_id, p_s.register_id, p_s.id, p_l.customer_id, auth.uid(), 'ticket', v_number, p_l.price_list_position,
    p_l.customer_name, c.tax_id, p_l.subtotal, p_l.discount_total, p_l.tax_total, p_l.total, p_l.cost_total, p_l.total, 0,
    'Liquidación del apartado ' || p_l.number
    from public.customers c where c.id = p_l.customer_id
  returning id into v_sale_id;
  insert into public.sale_payments(sale_id, company_id, method_id, kind, amount, reference)
  values (v_sale_id, p_l.company_id, v_ant, 'anticipo', p_l.total, p_l.number);

  for v_it in select * from public.layaway_items where layaway_id = p_l.id order by line_no loop
    insert into public.sale_items(sale_id, company_id, line_no, product_id, code, description, unit_code, quantity, list_price, unit_price,
      discount_pct, discount_amount, tax_rate, line_subtotal, tax_amount, line_total, unit_cost, is_generic)
    values (v_sale_id, p_l.company_id, v_it.line_no, v_it.product_id, v_it.code, v_it.description, v_it.unit_code, v_it.quantity, v_it.list_price,
      v_it.unit_price, v_it.discount_pct, v_it.discount_amount, v_it.tax_rate, v_it.line_subtotal, v_it.tax_amount, v_it.line_total, v_it.unit_cost, false)
    returning id into v_item_id;
    for v_mov in select warehouse_id, product_id, lot_id, quantity, unit_cost from public.inventory_movements
                  where ref_type = 'layaway_item' and ref_id = v_it.id and movement_type = 'apartado' order by product_id, id loop
      perform app.apply_movement(p_l.company_id, v_mov.warehouse_id, v_mov.product_id, -v_mov.quantity, 'apartado_cancelado', v_mov.unit_cost,
        v_mov.lot_id, 'layaway', p_l.id, p_l.number, 'Liquidación');
      perform app.apply_movement(p_l.company_id, v_mov.warehouse_id, v_mov.product_id, v_mov.quantity, 'venta', v_mov.unit_cost,
        v_mov.lot_id, 'sale_item', v_item_id, v_number, null);
    end loop;
  end loop;

  update public.layaways set status = 'liquidado', sale_id = v_sale_id, closed_at = now(), closed_by = auth.uid() where id = p_l.id;
  perform app.log(p_l.company_id, 'operation', 'ventas', 'apartado_liquidado', 'layaways', p_l.id::text,
    jsonb_build_object('apartado', p_l.number, 'venta', v_number, 'total', p_l.total), p_s.branch_id);
  return v_sale_id;
end $$;
revoke all on function app.layaway_paid(uuid), app.add_layaway_payments(public.layaways, public.cash_sessions, jsonb, uuid),
  app.liquidate_layaway(public.layaways, public.cash_sessions) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- RPC
-- p: {customer_id, price_list_position?, due_days? (1–180, def. 30), notes?, lines:[{product_id, quantity, discount_pct?, unit_price?}],
--     payments:[{method_id, amount, reference?}], client_request_id?}
-- ---------------------------------------------------------------------
create or replace function public.create_layaway(p_company uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_req     uuid := app.try_uuid(p->>'client_request_id');
  v_s       public.cash_sessions;
  v_cust    public.customers;
  v_list    int;
  v_calc    jsonb;
  v_total   numeric;
  v_wh      uuid;
  v_l       public.layaways;
  v_line    jsonb;
  v_item_id uuid;
  v_prod    record;
  v_comp    record;
  v_days    int := coalesce((p->>'due_days')::int, 30);
  v_paid    numeric;
  v_sale    uuid;
begin
  if auth.uid() is null then raise exception 'Sesión no válida' using errcode = '28000'; end if;
  if not app.has_perm(p_company, 'apartados.crear') then
    return app.deny(p_company, 'pos', 'permiso_denegado', 'No tiene permiso para crear apartados', '{}'::jsonb);
  end if;
  if v_req is not null and exists (select 1 from public.layaway_payments where client_request_id = v_req) then
    return (select jsonb_build_object('ok', true, 'id', l.id, 'number', l.number, 'duplicate', true)
              from public.layaway_payments lp join public.layaways l on l.id = lp.layaway_id where lp.client_request_id = v_req);
  end if;
  select * into v_s from public.cash_sessions where company_id = p_company and user_id = auth.uid() and status = 'abierto' for update;
  if not found then raise exception 'Abra un turno de caja para recibir el anticipo' using errcode = 'P0001'; end if;
  if not app.can_access_branch(v_s.branch_id) then
    return app.deny(p_company, 'pos', 'acceso_sucursal_denegado', 'No tiene acceso a la sucursal del turno', '{}'::jsonb);
  end if;
  select * into v_cust from public.customers where id = app.try_uuid(p->>'customer_id') and company_id = p_company and status = 'activo';
  if not found or v_cust.is_default then raise exception 'Seleccione el cliente del apartado' using errcode = '22023'; end if;
  if v_days < 1 or v_days > 180 then raise exception 'Plazo del apartado no válido (1 a 180 días)' using errcode = '22023'; end if;
  if exists (select 1 from jsonb_array_elements(p->'lines') x where x ? 'generic') then
    raise exception 'Los artículos genéricos no se pueden apartar' using errcode = '22023';
  end if;
  v_list := coalesce((p->>'price_list_position')::int, v_cust.price_list_position);
  if v_list <> v_cust.price_list_position and not app.has_perm(p_company, 'pos.cambiar_precio') then
    raise exception 'No tiene permiso para usar otra lista de precios' using errcode = '42501';
  end if;
  v_calc := app.price_lines(p_company, p->'lines', v_list, true);
  v_total := (v_calc->>'total')::numeric;
  select id into v_wh from public.warehouses where branch_id = v_s.branch_id and is_default and status = 'activo';
  if v_wh is null then raise exception 'La sucursal no tiene bodega principal activa' using errcode = 'P0001'; end if;

  insert into public.layaways(company_id, branch_id, warehouse_id, customer_id, number, customer_name, price_list_position, subtotal,
    discount_total, tax_total, total, cost_total, due_date, notes, user_id)
  values (p_company, v_s.branch_id, v_wh, v_cust.id, app.next_document_number(v_s.branch_id, 'apartado'), v_cust.name, v_list,
    (v_calc->>'subtotal')::numeric, (v_calc->>'discount_total')::numeric, (v_calc->>'tax_total')::numeric, v_total,
    (v_calc->>'cost_total')::numeric, app.company_today(p_company) + v_days, nullif(trim(p->>'notes'), ''), auth.uid())
  returning * into v_l;

  for v_line in select l from jsonb_array_elements(v_calc->'lines') l order by l->>'product_id', (l->>'line_no')::int loop
    insert into public.layaway_items(layaway_id, company_id, line_no, product_id, code, description, unit_code, quantity, list_price, unit_price,
      discount_pct, discount_amount, tax_rate, line_subtotal, tax_amount, line_total, unit_cost)
    values (v_l.id, p_company, (v_line->>'line_no')::int, (v_line->>'product_id')::uuid, v_line->>'code', v_line->>'description',
      v_line->>'unit_code', (v_line->>'quantity')::numeric, (v_line->>'list_price')::numeric, (v_line->>'unit_price')::numeric,
      (v_line->>'discount_pct')::numeric, (v_line->>'discount_amount')::numeric, (v_line->>'tax_rate')::numeric,
      (v_line->>'line_subtotal')::numeric, (v_line->>'tax_amount')::numeric, (v_line->>'line_total')::numeric, (v_line->>'unit_cost')::numeric)
    returning id into v_item_id;
    select is_kit, is_service into v_prod from public.products where id = (v_line->>'product_id')::uuid;
    if v_prod.is_service then continue; end if;
    if v_prod.is_kit then
      for v_comp in select component_id, quantity from public.product_kit_items where kit_id = (v_line->>'product_id')::uuid order by component_id loop
        perform app.apply_movement(p_company, v_wh, v_comp.component_id, -(v_comp.quantity * (v_line->>'quantity')::numeric), 'apartado',
          null, null, 'layaway_item', v_item_id, v_l.number, null);
      end loop;
    else
      perform app.apply_movement(p_company, v_wh, (v_line->>'product_id')::uuid, -((v_line->>'quantity')::numeric), 'apartado',
        null, null, 'layaway_item', v_item_id, v_l.number, null);
    end if;
  end loop;

  v_paid := app.add_layaway_payments(v_l, v_s, p->'payments', v_req);
  if v_paid > v_total then raise exception 'El anticipo supera el total del apartado' using errcode = '22023'; end if;
  perform app.log(p_company, 'operation', 'ventas', 'apartado_creado', 'layaways', v_l.id::text,
    jsonb_build_object('numero', v_l.number, 'cliente', v_cust.name, 'total', v_total, 'anticipo', v_paid), v_s.branch_id);
  if v_paid = v_total then v_sale := app.liquidate_layaway(v_l, v_s); end if;
  return jsonb_build_object('ok', true, 'id', v_l.id, 'number', v_l.number, 'total', v_total, 'paid', v_paid, 'balance', v_total - v_paid, 'sale_id', v_sale);
end $$;

-- Abono a un apartado; al completar el pago se liquida y devuelve la venta.
create or replace function public.pay_layaway(p_layaway uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_req  uuid := app.try_uuid(p->>'client_request_id');
  v_l    public.layaways;
  v_s    public.cash_sessions;
  v_paid numeric;
  v_new  numeric;
  v_sale uuid;
begin
  if v_req is not null and exists (select 1 from public.layaway_payments where client_request_id = v_req) then
    return jsonb_build_object('ok', true, 'duplicate', true);
  end if;
  select * into v_l from public.layaways where id = p_layaway for update;
  if not found then raise exception 'Apartado no encontrado' using errcode = 'P0002'; end if;
  if not app.has_perm(v_l.company_id, 'apartados.crear') or not app.can_access_branch(v_l.branch_id) then
    return app.deny(v_l.company_id, 'pos', 'permiso_denegado', 'No tiene permiso para recibir abonos de apartados', jsonb_build_object('apartado', v_l.number));
  end if;
  if v_l.status <> 'vigente' then raise exception 'El apartado está %', v_l.status using errcode = '22023'; end if;
  select * into v_s from public.cash_sessions where company_id = v_l.company_id and user_id = auth.uid() and status = 'abierto' for update;
  if not found then raise exception 'Abra un turno de caja para recibir el abono' using errcode = 'P0001'; end if;
  if v_s.branch_id <> v_l.branch_id then raise exception 'El apartado es de otra sucursal' using errcode = '22023'; end if;
  v_paid := app.layaway_paid(v_l.id);
  v_new := app.add_layaway_payments(v_l, v_s, p->'payments', v_req);
  if v_paid + v_new > v_l.total then
    raise exception 'El abono supera el saldo del apartado (C$ %)', v_l.total - v_paid using errcode = '22023';
  end if;
  perform app.log(v_l.company_id, 'operation', 'ventas', 'apartado_abono', 'layaways', v_l.id::text,
    jsonb_build_object('apartado', v_l.number, 'monto', v_new), v_l.branch_id);
  if v_paid + v_new = v_l.total then v_sale := app.liquidate_layaway(v_l, v_s); end if;
  return jsonb_build_object('ok', true, 'paid', v_paid + v_new, 'balance', v_l.total - v_paid - v_new, 'sale_id', v_sale);
end $$;

-- Cancelación: la mercancía regresa; p_refund (0 … pagado) se devuelve en efectivo del turno.
create or replace function public.cancel_layaway(p_layaway uuid, p_reason text, p_refund numeric default 0) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_l      public.layaways;
  v_s      public.cash_sessions;
  v_paid   numeric;
  v_refund numeric := round(coalesce(p_refund, 0), 2);
  v_mov    record;
begin
  select * into v_l from public.layaways where id = p_layaway for update;
  if not found then raise exception 'Apartado no encontrado' using errcode = 'P0002'; end if;
  if not app.has_perm(v_l.company_id, 'apartados.cancelar') or not app.can_access_branch(v_l.branch_id) then
    return app.deny(v_l.company_id, 'pos', 'permiso_denegado', 'No tiene permiso para cancelar apartados', jsonb_build_object('apartado', v_l.number));
  end if;
  if v_l.status <> 'vigente' then raise exception 'El apartado está %', v_l.status using errcode = '22023'; end if;
  if coalesce(length(trim(p_reason)), 0) < 5 then raise exception 'Indique el motivo de la cancelación' using errcode = '22023'; end if;
  v_paid := app.layaway_paid(v_l.id);
  if v_refund < 0 or v_refund > v_paid then raise exception 'El reembolso debe estar entre 0 y lo pagado (C$ %)', v_paid using errcode = '22023'; end if;
  if v_refund > 0 then
    select * into v_s from public.cash_sessions where company_id = v_l.company_id and user_id = auth.uid() and status = 'abierto' for update;
    if not found then raise exception 'Abra un turno de caja para devolver el dinero' using errcode = 'P0001'; end if;
    if v_s.branch_id <> v_l.branch_id then raise exception 'El apartado es de otra sucursal' using errcode = '22023'; end if;
    if v_refund > (app.session_summary(v_s.id)->>'expected_cash')::numeric then
      raise exception 'No hay suficiente efectivo en caja para reembolsar C$ %', v_refund using errcode = 'P0001';
    end if;
    insert into public.cash_movements(company_id, branch_id, session_id, type, amount, reason, ref_id, user_id)
    values (v_l.company_id, v_l.branch_id, v_s.id, 'devolucion', v_refund, 'Cancelación del apartado ' || v_l.number, v_l.id, auth.uid());
  end if;
  for v_mov in select m.warehouse_id, m.product_id, m.lot_id, m.quantity, m.unit_cost from public.inventory_movements m
                 join public.layaway_items i on i.id = m.ref_id
                where m.ref_type = 'layaway_item' and m.movement_type = 'apartado' and i.layaway_id = v_l.id
                order by m.product_id, m.id loop
    perform app.apply_movement(v_l.company_id, v_mov.warehouse_id, v_mov.product_id, -v_mov.quantity, 'apartado_cancelado', v_mov.unit_cost,
      v_mov.lot_id, 'layaway', v_l.id, v_l.number, 'Cancelación: ' || trim(p_reason));
  end loop;
  update public.layaways set status = 'cancelado', closed_at = now(), closed_by = auth.uid(), cancel_reason = trim(p_reason), refund_amount = v_refund
   where id = v_l.id;
  perform app.log(v_l.company_id, 'operation', 'ventas', 'apartado_cancelado', 'layaways', v_l.id::text,
    jsonb_build_object('apartado', v_l.number, 'pagado', v_paid, 'reembolso', v_refund, 'motivo', p_reason), v_l.branch_id);
  return jsonb_build_object('ok', true, 'refund', v_refund, 'retained', v_paid - v_refund);
end $$;

-- ---------------------------------------------------------------------
-- Corte: anticipos y abonos de apartados en efectivo
-- ---------------------------------------------------------------------
select app.patch_function('app.session_summary(uuid)',
$x$  v_prov     numeric;
begin$x$,
$x$  v_prov     numeric;
  v_apart    record;
begin$x$);
select app.patch_function('app.session_summary(uuid)',
$x$  return jsonb_build_object(
    'pagos_proveedores', v_prov,$x$,
$x$  select count(*) as n, coalesce(sum(amount), 0) as total, coalesce(sum(amount) filter (where kind = 'efectivo'), 0) as cash
    into v_apart from public.layaway_payments where session_id = p_session;
  return jsonb_build_object(
    'apartados_count', v_apart.n, 'apartados_total', v_apart.total, 'apartados_cash', v_apart.cash,
    'pagos_proveedores', v_prov,$x$);
select app.patch_function('app.session_summary(uuid)',
$x$+ v_abonos.cash - v_prov,$x$,
$x$+ v_abonos.cash - v_prov + v_apart.cash,$x$);

-- ---------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------
alter table public.layaways         enable row level security;
alter table public.layaway_items    enable row level security;
alter table public.layaway_payments enable row level security;
revoke all on public.layaways, public.layaway_items, public.layaway_payments from anon;
revoke insert, update, delete, truncate on public.layaways, public.layaway_items, public.layaway_payments from authenticated;
create policy layaways_select on public.layaways for select to authenticated
  using ((app.has_perm(company_id, 'apartados.crear') or app.has_perm(company_id, 'ventas.ver_todas')) and app.can_access_branch(branch_id));
create policy layaway_items_select on public.layaway_items for select to authenticated
  using (exists (select 1 from public.layaways l where l.id = layaway_id));
create policy layaway_payments_select on public.layaway_payments for select to authenticated
  using (exists (select 1 from public.layaways l where l.id = layaway_id));

revoke all on function public.create_layaway(uuid, jsonb), public.pay_layaway(uuid, jsonb), public.cancel_layaway(uuid, text, numeric) from public, anon;
grant execute on function public.create_layaway(uuid, jsonb), public.pay_layaway(uuid, jsonb), public.cancel_layaway(uuid, text, numeric) to authenticated;
`;export{e as default};