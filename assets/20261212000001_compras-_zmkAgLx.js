var e=`-- =====================================================================
-- FASE 4 · MÓDULO 2: COMPRAS, CUENTAS POR PAGAR Y PAGOS A PROVEEDORES
--
-- Reglas:
--   * La orden de compra (OC) no mueve inventario.
--   * La compra (recepción con factura del proveedor) genera entradas de tipo
--     «compra» con app.apply_movement, crea lotes y actualiza el costo promedio.
--     Puede recibir total o parcialmente una OC.
--   * Toda compra crea una cuenta por pagar; si es de contado se registra el
--     pago en el mismo momento. Saldo = importe − pagos vigentes.
--   * Los pagos en efectivo tomados de la caja salen del turno abierto.
--   * Nada se borra: compras y pagos se anulan con motivo.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Numeración: nuevos tipos de documento de la fase 4
-- ---------------------------------------------------------------------
alter table public.document_sequences drop constraint document_sequences_doc_type_check;
alter table public.document_sequences add constraint document_sequences_doc_type_check
  check (doc_type in ('ticket','factura','cotizacion','devolucion','nota_credito','recibo','compra','orden_compra',
                      'traslado','ajuste','inventario_fisico','entrada','salida','pago_proveedor','gasto','ingreso','apartado'));

create or replace function app.seed_branch_sequences() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.document_sequences(company_id, branch_id, doc_type, series, prefix)
  select new.company_id, new.id, t.doc_type, 'A', t.prefix
  from (values ('ticket','T'),('factura','F'),('cotizacion','C'),('devolucion','D'),('nota_credito','NC'),
               ('recibo','R'),('compra','CP'),('orden_compra','OC'),('traslado','TR'),('ajuste','AJ'),('inventario_fisico','IF'),
               ('entrada','EN'),('salida','SA'),('pago_proveedor','PP'),('gasto','G'),('ingreso','I'),('apartado','AP')) t(doc_type, prefix)
  on conflict do nothing;
  return new;
end $$;

insert into public.document_sequences(company_id, branch_id, doc_type, series, prefix)
select b.company_id, b.id, t.doc_type, 'A', t.prefix
from public.branches b cross join (values ('pago_proveedor','PP'),('gasto','G'),('ingreso','I'),('apartado','AP')) t(doc_type, prefix)
on conflict do nothing;

-- Permiso nuevo: anular pagos a proveedores
insert into public.permissions(code, module, description, sort_order)
values ('cxp.anular', 'compras', 'Anular pagos a proveedores', 308)
on conflict do nothing;
update app.role_templates set perms = array_append(perms, 'cxp.anular')
 where code in ('admin_empresa', 'admin_sucursal') and not ('cxp.anular' = any(perms));
insert into public.role_permissions(role_id, permission_code)
select r.id, 'cxp.anular' from public.roles r where r.code in ('superadmin', 'admin_empresa', 'admin_sucursal')
on conflict do nothing;

-- ---------------------------------------------------------------------
-- Tablas
-- ---------------------------------------------------------------------
create table public.purchase_orders (
  id            uuid primary key default gen_random_uuid(),
  company_id    uuid not null references public.companies(id) on delete restrict,
  branch_id     uuid not null references public.branches(id) on delete restrict,
  warehouse_id  uuid not null references public.warehouses(id) on delete restrict,
  supplier_id   uuid not null references public.suppliers(id) on delete restrict,
  number        text not null,
  status        text not null default 'emitida' check (status in ('emitida','parcial','recibida','cancelada')),
  expected_date date,
  notes         text check (notes is null or length(notes) <= 500),
  total         numeric(14,2) not null default 0,
  user_id       uuid not null,
  client_request_id uuid unique,
  created_at    timestamptz not null default now(),
  cancelled_by  uuid,
  cancelled_at  timestamptz,
  cancel_reason text,
  unique (branch_id, number)
);
create index ix_po_company on public.purchase_orders(company_id, created_at desc);

create table public.purchase_order_items (
  id           uuid primary key default gen_random_uuid(),
  order_id     uuid not null references public.purchase_orders(id) on delete restrict,
  company_id   uuid not null references public.companies(id) on delete restrict,
  line_no      smallint not null,
  product_id   uuid not null references public.products(id) on delete restrict,
  quantity     numeric(14,3) not null check (quantity > 0),
  unit_cost    numeric(14,4) not null check (unit_cost >= 0),
  received_qty numeric(14,3) not null default 0 check (received_qty >= 0),
  unique (order_id, product_id)
);

create table public.purchases (
  id               uuid primary key default gen_random_uuid(),
  company_id       uuid not null references public.companies(id) on delete restrict,
  branch_id        uuid not null references public.branches(id) on delete restrict,
  warehouse_id     uuid not null references public.warehouses(id) on delete restrict,
  supplier_id      uuid not null references public.suppliers(id) on delete restrict,
  order_id         uuid references public.purchase_orders(id) on delete restrict,
  number           text not null,
  supplier_invoice text check (supplier_invoice is null or length(supplier_invoice) <= 40),
  invoice_date     date not null,
  payment_type     text not null check (payment_type in ('contado','credito')),
  subtotal         numeric(14,2) not null,
  discount         numeric(14,2) not null default 0 check (discount >= 0),
  tax_total        numeric(14,2) not null default 0 check (tax_total >= 0),
  total            numeric(14,2) not null check (total > 0),
  notes            text check (notes is null or length(notes) <= 500),
  status           text not null default 'aplicada' check (status in ('aplicada','anulada')),
  user_id          uuid not null,
  client_request_id uuid unique,
  created_at       timestamptz not null default now(),
  voided_by        uuid,
  voided_at        timestamptz,
  void_reason      text,
  unique (branch_id, number),
  check (subtotal - discount + tax_total = total)
);
create index ix_purchases_company on public.purchases(company_id, created_at desc);
create index ix_purchases_supplier on public.purchases(supplier_id, created_at desc);
create unique index ux_purchases_supplier_invoice on public.purchases(supplier_id, upper(supplier_invoice))
  where supplier_invoice is not null and status = 'aplicada';

create table public.purchase_items (
  id            uuid primary key default gen_random_uuid(),
  purchase_id   uuid not null references public.purchases(id) on delete restrict,
  company_id    uuid not null references public.companies(id) on delete restrict,
  line_no       smallint not null,
  product_id    uuid not null references public.products(id) on delete restrict,
  order_item_id uuid references public.purchase_order_items(id),
  quantity      numeric(14,3) not null check (quantity > 0),
  unit_cost     numeric(14,4) not null check (unit_cost >= 0),
  line_total    numeric(14,2) not null,
  lot_number    text,
  exp_date      date,
  unique (purchase_id, line_no)
);
create index ix_purchase_items_product on public.purchase_items(product_id);

create table public.accounts_payable (
  id           uuid primary key default gen_random_uuid(),
  company_id   uuid not null references public.companies(id) on delete restrict,
  branch_id    uuid not null references public.branches(id) on delete restrict,
  supplier_id  uuid not null references public.suppliers(id) on delete restrict,
  purchase_id  uuid not null unique references public.purchases(id) on delete restrict,
  number       text not null,
  amount       numeric(14,2) not null check (amount > 0),
  balance      numeric(14,2) not null,
  due_date     date not null,
  status       text not null default 'pendiente' check (status in ('pendiente','pagada','anulada')),
  paid_at      timestamptz,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  check (balance >= 0 and balance <= amount),
  check ((status = 'pendiente') = (balance > 0) or status = 'anulada')
);
create index ix_ap_supplier on public.accounts_payable(supplier_id, status, due_date);
create index ix_ap_company_due on public.accounts_payable(company_id, status, due_date);

create table public.supplier_payments (
  id                uuid primary key default gen_random_uuid(),
  company_id        uuid not null references public.companies(id) on delete restrict,
  branch_id         uuid not null references public.branches(id) on delete restrict,
  supplier_id       uuid not null references public.suppliers(id) on delete restrict,
  session_id        uuid references public.cash_sessions(id) on delete restrict,
  method_id         uuid not null references public.payment_methods(id),
  kind              text not null check (kind <> 'credito'),
  number            text not null,
  amount            numeric(14,2) not null check (amount > 0),
  reference         text,
  notes             text check (notes is null or length(notes) <= 300),
  status            text not null default 'aplicado' check (status in ('aplicado','anulado')),
  user_id           uuid not null,
  client_request_id uuid unique,
  created_at        timestamptz not null default now(),
  voided_by         uuid,
  voided_at         timestamptz,
  void_reason       text,
  unique (branch_id, number),
  check (session_id is null or kind = 'efectivo')
);
create index ix_spay_supplier on public.supplier_payments(supplier_id, created_at desc);
create index ix_spay_session on public.supplier_payments(session_id);
create index ix_spay_company on public.supplier_payments(company_id, created_at desc);

create table public.supplier_payment_allocations (
  payment_id  uuid not null references public.supplier_payments(id) on delete restrict,
  payable_id  uuid not null references public.accounts_payable(id) on delete restrict,
  company_id  uuid not null references public.companies(id) on delete restrict,
  amount      numeric(14,2) not null check (amount > 0),
  primary key (payment_id, payable_id)
);
create index ix_salloc_payable on public.supplier_payment_allocations(payable_id);

-- ---------------------------------------------------------------------
-- Integridad e inmutabilidad
-- ---------------------------------------------------------------------
create or replace function app.protect_status_only() returns trigger
language plpgsql set search_path = '' as $$
-- Solo permite cambiar las columnas listadas en TG_ARGV; nunca borrar.
declare v_keys text[] := tg_argv;
begin
  if tg_op = 'DELETE' then raise exception 'Los registros de % no se eliminan', tg_table_name using errcode = '42501'; end if;
  if (to_jsonb(new) - v_keys) <> (to_jsonb(old) - v_keys) then
    raise exception 'Registro de % inmutable', tg_table_name using errcode = '42501';
  end if;
  return new;
end $$;

create trigger trg_po_protect before update or delete on public.purchase_orders for each row
  execute function app.protect_status_only('status','cancelled_by','cancelled_at','cancel_reason');
create trigger trg_po_items_protect before update or delete on public.purchase_order_items for each row
  execute function app.protect_status_only('received_qty');
create trigger trg_purchases_protect before update or delete on public.purchases for each row
  execute function app.protect_status_only('status','voided_by','voided_at','void_reason');
create trigger trg_purchase_items_immutable before update or delete on public.purchase_items for each row execute function app.immutable_row();
create trigger trg_ap_protect before update or delete on public.accounts_payable for each row
  execute function app.protect_status_only('balance','status','paid_at','updated_at');
create trigger trg_spay_protect before update or delete on public.supplier_payments for each row
  execute function app.protect_status_only('status','voided_by','voided_at','void_reason');
create trigger trg_salloc_immutable before update or delete on public.supplier_payment_allocations for each row execute function app.immutable_row();

-- ---------------------------------------------------------------------
-- Pago a proveedor (interno; lo usan la compra de contado y la RPC pública)
-- ---------------------------------------------------------------------
create or replace function app.pay_supplier(p_company uuid, p_supplier uuid, p_branch uuid, p_pay jsonb, p_only_payable uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_method   public.payment_methods;
  v_amount   numeric := round(coalesce((p_pay->>'amount')::numeric, 0), 2);
  v_from_reg boolean := coalesce((p_pay->>'from_register')::boolean, false);
  v_s        public.cash_sessions;
  v_open     numeric;
  v_left     numeric;
  v_apply    numeric;
  v_ap       public.accounts_payable;
  v_id       uuid;
  v_number   text;
begin
  select * into v_method from public.payment_methods where id = app.try_uuid(p_pay->>'method_id') and company_id = p_company and status = 'activo';
  if not found or v_method.kind = 'credito' then raise exception 'Forma de pago no válida' using errcode = '22023'; end if;
  if v_method.requires_reference and coalesce(trim(p_pay->>'reference'), '') = '' then
    raise exception 'Indique la referencia del pago con %', v_method.name using errcode = '22023';
  end if;
  if v_amount <= 0 then raise exception 'Monto del pago no válido' using errcode = '22023'; end if;

  if v_from_reg then
    if v_method.kind <> 'efectivo' then raise exception 'Solo el efectivo puede salir de la caja' using errcode = '22023'; end if;
    select * into v_s from public.cash_sessions where company_id = p_company and user_id = auth.uid() and status = 'abierto' for update;
    if not found then raise exception 'Abra un turno de caja para pagar con efectivo de la caja' using errcode = 'P0001'; end if;
    if v_s.branch_id <> p_branch then raise exception 'El turno abierto es de otra sucursal' using errcode = '22023'; end if;
    if v_amount > (app.session_summary(v_s.id)->>'expected_cash')::numeric then
      raise exception 'No hay suficiente efectivo en caja para pagar C$ %', v_amount using errcode = 'P0001';
    end if;
  end if;

  select coalesce(sum(balance), 0) into v_open from public.accounts_payable
   where supplier_id = p_supplier and status = 'pendiente' and (p_only_payable is null or id = p_only_payable);
  if v_amount > v_open then
    raise exception 'El pago (C$ %) supera el saldo pendiente (C$ %)', v_amount, v_open using errcode = '22023';
  end if;

  v_number := app.next_document_number(p_branch, 'pago_proveedor');
  insert into public.supplier_payments(company_id, branch_id, supplier_id, session_id, method_id, kind, number, amount, reference, notes, user_id, client_request_id)
  values (p_company, p_branch, p_supplier, v_s.id, v_method.id, v_method.kind, v_number, v_amount,
          nullif(trim(p_pay->>'reference'), ''), nullif(trim(p_pay->>'notes'), ''), auth.uid(), app.try_uuid(p_pay->>'client_request_id'))
  returning id into v_id;

  v_left := v_amount;
  for v_ap in select * from public.accounts_payable
               where supplier_id = p_supplier and status = 'pendiente' and (p_only_payable is null or id = p_only_payable)
               order by due_date, created_at, id for update loop
    exit when v_left <= 0;
    v_apply := least(v_left, v_ap.balance);
    insert into public.supplier_payment_allocations(payment_id, payable_id, company_id, amount) values (v_id, v_ap.id, p_company, v_apply);
    update public.accounts_payable
       set balance = balance - v_apply, updated_at = now(),
           status = case when balance - v_apply = 0 then 'pagada' else 'pendiente' end,
           paid_at = case when balance - v_apply = 0 then now() end
     where id = v_ap.id;
    v_left := v_left - v_apply;
  end loop;

  perform app.log(p_company, 'operation', 'cxp', 'pago_proveedor', 'supplier_payments', v_id::text,
    jsonb_build_object('numero', v_number, 'monto', v_amount, 'forma_pago', v_method.name, 'de_caja', v_from_reg), p_branch);
  return jsonb_build_object('ok', true, 'id', v_id, 'number', v_number, 'amount', v_amount);
end $$;
revoke all on function app.pay_supplier(uuid, uuid, uuid, jsonb, uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- RPC: órdenes de compra
-- p_po: {warehouse_id, supplier_id, expected_date?, notes?, lines:[{product_id, quantity, unit_cost}], client_request_id?}
-- ---------------------------------------------------------------------
create or replace function public.save_purchase_order(p_company uuid, p_po jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_req    uuid := app.try_uuid(p_po->>'client_request_id');
  v_wh     public.warehouses;
  v_sup    public.suppliers;
  v_id     uuid;
  v_number text;
  v_line   record;
  v_n      int := 0;
  v_total  numeric := 0;
begin
  if not app.has_perm(p_company, 'compras.crear') then
    return app.deny(p_company, 'compras', 'permiso_denegado', 'No tiene permiso para crear órdenes de compra', '{}'::jsonb);
  end if;
  if v_req is not null and exists (select 1 from public.purchase_orders where client_request_id = v_req) then
    return (select jsonb_build_object('ok', true, 'id', id, 'number', number, 'duplicate', true) from public.purchase_orders where client_request_id = v_req);
  end if;
  select * into v_wh from public.warehouses where id = app.try_uuid(p_po->>'warehouse_id') and company_id = p_company and status = 'activo';
  if not found then raise exception 'Bodega no válida' using errcode = '22023'; end if;
  if not app.can_access_branch(v_wh.branch_id) then
    return app.deny(p_company, 'compras', 'acceso_sucursal_denegado', 'No tiene acceso a la sucursal', '{}'::jsonb);
  end if;
  select * into v_sup from public.suppliers where id = app.try_uuid(p_po->>'supplier_id') and company_id = p_company and status = 'activo';
  if not found then raise exception 'Proveedor no válido' using errcode = '22023'; end if;
  if coalesce(jsonb_typeof(p_po->'lines'), '') <> 'array' or jsonb_array_length(p_po->'lines') = 0 then
    raise exception 'La orden no tiene productos' using errcode = '22023';
  end if;
  if jsonb_array_length(p_po->'lines') > 500 then raise exception 'Máximo 500 productos' using errcode = '22023'; end if;

  select coalesce(sum(round(x.quantity * x.unit_cost, 2)), 0) into v_total
    from jsonb_to_recordset(p_po->'lines') as x(quantity numeric, unit_cost numeric);
  v_number := app.next_document_number(v_wh.branch_id, 'orden_compra');
  insert into public.purchase_orders(company_id, branch_id, warehouse_id, supplier_id, number, expected_date, notes, total, user_id, client_request_id)
  values (p_company, v_wh.branch_id, v_wh.id, v_sup.id, v_number, (p_po->>'expected_date')::date, nullif(trim(p_po->>'notes'), ''), v_total, auth.uid(), v_req)
  returning id into v_id;
  for v_line in select * from jsonb_to_recordset(p_po->'lines') as x(product_id uuid, quantity numeric, unit_cost numeric) loop
    if not exists (select 1 from public.products where id = v_line.product_id and company_id = p_company and not is_kit and not is_service) then
      raise exception 'Producto no válido para compra' using errcode = '22023';
    end if;
    if v_line.quantity is null or v_line.quantity <= 0 or v_line.unit_cost is null or v_line.unit_cost < 0 then
      raise exception 'Cantidad o costo no válido' using errcode = '22023';
    end if;
    v_n := v_n + 1;
    insert into public.purchase_order_items(order_id, company_id, line_no, product_id, quantity, unit_cost)
    values (v_id, p_company, v_n, v_line.product_id, v_line.quantity, round(v_line.unit_cost, 4));
  end loop;
  return jsonb_build_object('ok', true, 'id', v_id, 'number', v_number, 'total', v_total);
end $$;

create or replace function public.cancel_purchase_order(p_order uuid, p_reason text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_po public.purchase_orders;
begin
  select * into v_po from public.purchase_orders where id = p_order for update;
  if not found then raise exception 'Orden no encontrada' using errcode = 'P0002'; end if;
  if not (app.has_perm(v_po.company_id, 'compras.anular') or app.has_perm(v_po.company_id, 'compras.crear')) or not app.can_access_branch(v_po.branch_id) then
    return app.deny(v_po.company_id, 'compras', 'permiso_denegado', 'No tiene permiso para cancelar órdenes de compra', jsonb_build_object('orden', v_po.number));
  end if;
  if v_po.status not in ('emitida','parcial') then raise exception 'La orden ya está %', v_po.status using errcode = '22023'; end if;
  if coalesce(length(trim(p_reason)), 0) < 5 then raise exception 'Indique el motivo' using errcode = '22023'; end if;
  update public.purchase_orders set status = 'cancelada', cancelled_by = auth.uid(), cancelled_at = now(), cancel_reason = trim(p_reason) where id = p_order;
  perform app.log(v_po.company_id, 'operation', 'compras', 'orden_cancelada', 'purchase_orders', p_order::text,
    jsonb_build_object('numero', v_po.number, 'motivo', p_reason), v_po.branch_id);
  return jsonb_build_object('ok', true);
end $$;

-- ---------------------------------------------------------------------
-- RPC: compra / recepción de mercancía
-- p_pu: {warehouse_id, supplier_id, order_id?, supplier_invoice?, invoice_date?, payment_type ('contado'|'credito'),
--        due_date? (crédito), discount?, tax_total?, notes?, payment?: {method_id, reference?, from_register?} (contado),
--        lines:[{product_id, quantity, unit_cost, lot_number?, exp_date?, order_item_id?}], client_request_id?}
-- ---------------------------------------------------------------------
create or replace function public.create_purchase(p_company uuid, p_pu jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_req      uuid := app.try_uuid(p_pu->>'client_request_id');
  v_wh       public.warehouses;
  v_sup      public.suppliers;
  v_po       public.purchase_orders;
  v_type     text := coalesce(p_pu->>'payment_type', 'contado');
  v_disc     numeric := round(coalesce((p_pu->>'discount')::numeric, 0), 2);
  v_tax      numeric := round(coalesce((p_pu->>'tax_total')::numeric, 0), 2);
  v_sub      numeric := 0;
  v_total    numeric;
  v_line     record;
  v_prod     record;
  v_oi       public.purchase_order_items;
  v_id       uuid;
  v_item_id  uuid;
  v_number   text;
  v_lot      uuid;
  v_n        int := 0;
  v_due      date;
  v_pay      jsonb;
  v_ap_id    uuid;
begin
  if not app.has_perm(p_company, 'compras.recibir') then
    return app.deny(p_company, 'compras', 'permiso_denegado', 'No tiene permiso para registrar compras', '{}'::jsonb);
  end if;
  if v_req is not null and exists (select 1 from public.purchases where client_request_id = v_req) then
    return (select jsonb_build_object('ok', true, 'id', id, 'number', number, 'duplicate', true) from public.purchases where client_request_id = v_req);
  end if;
  select * into v_wh from public.warehouses where id = app.try_uuid(p_pu->>'warehouse_id') and company_id = p_company and status = 'activo';
  if not found then raise exception 'Bodega no válida' using errcode = '22023'; end if;
  if not app.can_access_branch(v_wh.branch_id) then
    return app.deny(p_company, 'compras', 'acceso_sucursal_denegado', 'No tiene acceso a la sucursal', '{}'::jsonb);
  end if;
  select * into v_sup from public.suppliers where id = app.try_uuid(p_pu->>'supplier_id') and company_id = p_company;
  if not found then raise exception 'Proveedor no válido' using errcode = '22023'; end if;
  if v_type not in ('contado','credito') then raise exception 'Tipo de pago no válido' using errcode = '22023'; end if;
  if v_type = 'contado' then
    v_pay := p_pu->'payment';
    if coalesce(jsonb_typeof(v_pay), '') <> 'object' then raise exception 'Indique la forma de pago de la compra de contado' using errcode = '22023'; end if;
  end if;
  if coalesce(jsonb_typeof(p_pu->'lines'), '') <> 'array' or jsonb_array_length(p_pu->'lines') = 0 then
    raise exception 'La compra no tiene productos' using errcode = '22023';
  end if;
  if jsonb_array_length(p_pu->'lines') > 500 then raise exception 'Máximo 500 productos' using errcode = '22023'; end if;
  if (select count(*) from (select distinct x->>'product_id' from jsonb_array_elements(p_pu->'lines') x) d) <> jsonb_array_length(p_pu->'lines') then
    raise exception 'Hay productos repetidos en la compra' using errcode = '22023';
  end if;
  if nullif(trim(p_pu->>'supplier_invoice'), '') is not null and exists (
      select 1 from public.purchases where supplier_id = v_sup.id and upper(supplier_invoice) = upper(trim(p_pu->>'supplier_invoice')) and status = 'aplicada') then
    raise exception 'La factura % de este proveedor ya fue registrada', trim(p_pu->>'supplier_invoice') using errcode = '23505';
  end if;
  if app.try_uuid(p_pu->>'order_id') is not null then
    select * into v_po from public.purchase_orders where id = app.try_uuid(p_pu->>'order_id') and company_id = p_company for update;
    if not found or v_po.status not in ('emitida','parcial') then raise exception 'La orden de compra no está pendiente' using errcode = '22023'; end if;
    if v_po.supplier_id <> v_sup.id then raise exception 'La orden es de otro proveedor' using errcode = '22023'; end if;
  end if;

  select coalesce(sum(round(x.quantity * x.unit_cost, 2)), 0) into v_sub
    from jsonb_to_recordset(p_pu->'lines') as x(quantity numeric, unit_cost numeric);
  v_total := v_sub - v_disc + v_tax;
  if v_total <= 0 then raise exception 'El total de la compra debe ser mayor que cero' using errcode = '22023'; end if;

  v_number := app.next_document_number(v_wh.branch_id, 'compra');
  insert into public.purchases(company_id, branch_id, warehouse_id, supplier_id, order_id, number, supplier_invoice, invoice_date,
    payment_type, subtotal, discount, tax_total, total, notes, user_id, client_request_id)
  values (p_company, v_wh.branch_id, v_wh.id, v_sup.id, v_po.id, v_number, nullif(trim(p_pu->>'supplier_invoice'), ''),
    coalesce((p_pu->>'invoice_date')::date, app.company_today(p_company)), v_type, v_sub, v_disc, v_tax, v_total,
    nullif(trim(p_pu->>'notes'), ''), auth.uid(), v_req)
  returning id into v_id;

  for v_line in
    select * from jsonb_to_recordset(p_pu->'lines')
      as x(product_id uuid, quantity numeric, unit_cost numeric, lot_number text, exp_date date, order_item_id uuid)
    order by product_id
  loop
    select p.id, p.code, p.status, p.is_kit, p.is_service, p.tracks_lots, u.allow_decimals into v_prod
      from public.products p join public.product_units u on u.id = p.unit_id
     where p.id = v_line.product_id and p.company_id = p_company;
    if not found then raise exception 'Producto no válido' using errcode = '22023'; end if;
    if v_prod.is_kit or v_prod.is_service then raise exception 'El producto % no maneja existencias', v_prod.code using errcode = '22023'; end if;
    if v_line.quantity is null or v_line.quantity <= 0 then raise exception 'Cantidad no válida para %', v_prod.code using errcode = '22023'; end if;
    if not v_prod.allow_decimals and v_line.quantity <> trunc(v_line.quantity) then
      raise exception 'La unidad de % no admite decimales', v_prod.code using errcode = '22023';
    end if;
    if v_line.unit_cost is null or v_line.unit_cost < 0 then raise exception 'Costo no válido para %', v_prod.code using errcode = '22023'; end if;
    if v_prod.tracks_lots and coalesce(trim(v_line.lot_number), '') = '' then
      raise exception 'Indique el lote de %', v_prod.code using errcode = '22023';
    end if;

    if v_po.id is not null then
      select * into v_oi from public.purchase_order_items where order_id = v_po.id and product_id = v_prod.id for update;
      if found then
        update public.purchase_order_items set received_qty = received_qty + v_line.quantity where id = v_oi.id;
      else
        v_oi := null;
      end if;
    end if;

    v_n := v_n + 1;
    insert into public.purchase_items(purchase_id, company_id, line_no, product_id, order_item_id, quantity, unit_cost, line_total, lot_number, exp_date)
    values (v_id, p_company, v_n, v_prod.id, v_oi.id, v_line.quantity, round(v_line.unit_cost, 4), round(v_line.quantity * v_line.unit_cost, 2),
            nullif(upper(trim(v_line.lot_number)), ''), v_line.exp_date)
    returning id into v_item_id;

    v_lot := null;
    if v_prod.tracks_lots then
      v_lot := app.get_or_create_lot(p_company, v_wh.id, v_prod.id, v_line.lot_number, v_line.exp_date, null, v_sup.id);
    end if;
    perform app.update_avg_cost(p_company, v_prod.id, v_line.quantity, round(v_line.unit_cost, 4));
    perform app.apply_movement(p_company, v_wh.id, v_prod.id, v_line.quantity, 'compra', round(v_line.unit_cost, 4), v_lot,
                               'purchase_item', v_item_id, v_number, null);
  end loop;

  if v_po.id is not null then
    update public.purchase_orders
       set status = case when exists (select 1 from public.purchase_order_items where order_id = v_po.id and received_qty < quantity) then 'parcial' else 'recibida' end
     where id = v_po.id;
  end if;

  v_due := case when v_type = 'credito'
                then coalesce((p_pu->>'due_date')::date, coalesce((p_pu->>'invoice_date')::date, app.company_today(p_company)) + v_sup.payment_terms_days)
                else app.company_today(p_company) end;
  insert into public.accounts_payable(company_id, branch_id, supplier_id, purchase_id, number, amount, balance, due_date)
  values (p_company, v_wh.branch_id, v_sup.id, v_id, coalesce(nullif(trim(p_pu->>'supplier_invoice'), ''), v_number), v_total, v_total, v_due)
  returning id into v_ap_id;

  if v_type = 'contado' then
    perform app.pay_supplier(p_company, v_sup.id, v_wh.branch_id,
      v_pay || jsonb_build_object('amount', v_total, 'notes', 'Pago de contado de la compra ' || v_number, 'client_request_id', null), v_ap_id);
  end if;

  perform app.log(p_company, 'operation', 'compras', 'compra_registrada', 'purchases', v_id::text,
    jsonb_build_object('numero', v_number, 'proveedor', v_sup.trade_name, 'total', v_total, 'tipo', v_type, 'factura', p_pu->>'supplier_invoice'), v_wh.branch_id);
  return jsonb_build_object('ok', true, 'id', v_id, 'number', v_number, 'total', v_total);
end $$;

-- Anulación: solo sin pagos vigentes (salvo el pago de contado, que se anula junto) y con existencia suficiente.
create or replace function public.void_purchase(p_purchase uuid, p_reason text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_pu  public.purchases;
  v_ap  public.accounts_payable;
  v_sp  record;
  v_mov record;
  v_it  record;
begin
  select * into v_pu from public.purchases where id = p_purchase for update;
  if not found then raise exception 'Compra no encontrada' using errcode = 'P0002'; end if;
  if not app.has_perm(v_pu.company_id, 'compras.anular') or not app.can_access_branch(v_pu.branch_id) then
    return app.deny(v_pu.company_id, 'compras', 'permiso_denegado', 'No tiene permiso para anular compras', jsonb_build_object('compra', v_pu.number));
  end if;
  if v_pu.status = 'anulada' then raise exception 'La compra ya está anulada' using errcode = '22023'; end if;
  if coalesce(length(trim(p_reason)), 0) < 5 then raise exception 'Indique el motivo de la anulación' using errcode = '22023'; end if;
  select * into v_ap from public.accounts_payable where purchase_id = p_purchase for update;

  -- Pagos vigentes: solo se permite el pago de contado de la propia compra, que se anula con ella.
  for v_sp in select p.* from public.supplier_payments p
                join public.supplier_payment_allocations a on a.payment_id = p.id
               where a.payable_id = v_ap.id and p.status = 'aplicado' loop
    if v_pu.payment_type <> 'contado' or (select count(*) from public.supplier_payment_allocations where payment_id = v_sp.id) > 1 then
      raise exception 'La compra tiene pagos registrados (%): anule primero los pagos', v_sp.number using errcode = '22023';
    end if;
    if v_sp.session_id is not null and not exists (select 1 from public.cash_sessions where id = v_sp.session_id and status = 'abierto') then
      raise exception 'El pago de contado salió de un turno de caja ya cerrado; registre una devolución al proveedor' using errcode = '22023';
    end if;
    update public.supplier_payments set status = 'anulado', voided_by = auth.uid(), voided_at = now(), void_reason = 'Anulación de la compra ' || v_pu.number
     where id = v_sp.id;
  end loop;
  update public.accounts_payable set status = 'anulada', updated_at = now() where id = v_ap.id;

  for v_mov in
    select m.warehouse_id, m.product_id, m.lot_id, m.quantity, m.unit_cost from public.inventory_movements m
     where m.ref_type = 'purchase_item' and m.ref_id in (select id from public.purchase_items where purchase_id = p_purchase)
     order by m.product_id, m.id
  loop
    perform app.apply_movement(v_pu.company_id, v_mov.warehouse_id, v_mov.product_id, -v_mov.quantity, 'anulacion', v_mov.unit_cost,
      v_mov.lot_id, 'purchase', p_purchase, v_pu.number, 'Anulación: ' || trim(p_reason));
  end loop;

  if v_pu.order_id is not null then
    for v_it in select order_item_id, quantity from public.purchase_items where purchase_id = p_purchase and order_item_id is not null loop
      update public.purchase_order_items set received_qty = received_qty - v_it.quantity where id = v_it.order_item_id;
    end loop;
    update public.purchase_orders
       set status = case when not exists (select 1 from public.purchase_order_items where order_id = v_pu.order_id and received_qty > 0) then 'emitida' else 'parcial' end
     where id = v_pu.order_id and status in ('parcial','recibida');
  end if;

  update public.purchases set status = 'anulada', voided_by = auth.uid(), voided_at = now(), void_reason = trim(p_reason) where id = p_purchase;
  perform app.log(v_pu.company_id, 'operation', 'compras', 'compra_anulada', 'purchases', p_purchase::text,
    jsonb_build_object('numero', v_pu.number, 'total', v_pu.total, 'motivo', p_reason), v_pu.branch_id);
  return jsonb_build_object('ok', true);
end $$;

-- ---------------------------------------------------------------------
-- RPC: pagos a proveedores
-- p_pay: {supplier_id, branch_id, method_id, amount, reference?, notes?, from_register?, payable_id?, client_request_id?}
-- ---------------------------------------------------------------------
create or replace function public.register_supplier_payment(p_company uuid, p_pay jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_req    uuid := app.try_uuid(p_pay->>'client_request_id');
  v_sup    public.suppliers;
  v_branch uuid := app.try_uuid(p_pay->>'branch_id');
begin
  if not app.has_perm(p_company, 'cxp.abonar') then
    return app.deny(p_company, 'cxp', 'permiso_denegado', 'No tiene permiso para registrar pagos a proveedores', '{}'::jsonb);
  end if;
  if v_req is not null and exists (select 1 from public.supplier_payments where client_request_id = v_req) then
    return (select jsonb_build_object('ok', true, 'id', id, 'number', number, 'amount', amount, 'duplicate', true) from public.supplier_payments where client_request_id = v_req);
  end if;
  select * into v_sup from public.suppliers where id = app.try_uuid(p_pay->>'supplier_id') and company_id = p_company for update;
  if not found then raise exception 'Proveedor no válido' using errcode = '22023'; end if;
  if v_branch is null or not exists (select 1 from public.branches where id = v_branch and company_id = p_company) then
    raise exception 'Indique la sucursal' using errcode = '22023';
  end if;
  if not app.can_access_branch(v_branch) then
    return app.deny(p_company, 'cxp', 'acceso_sucursal_denegado', 'No tiene acceso a la sucursal', '{}'::jsonb);
  end if;
  if app.try_uuid(p_pay->>'payable_id') is not null
     and not exists (select 1 from public.accounts_payable where id = app.try_uuid(p_pay->>'payable_id') and supplier_id = v_sup.id and status = 'pendiente') then
    raise exception 'Cuenta por pagar no válida' using errcode = '22023';
  end if;
  return app.pay_supplier(p_company, v_sup.id, v_branch, p_pay, app.try_uuid(p_pay->>'payable_id'));
end $$;

create or replace function public.void_supplier_payment(p_payment uuid, p_reason text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_p     public.supplier_payments;
  v_alloc record;
begin
  select * into v_p from public.supplier_payments where id = p_payment for update;
  if not found then raise exception 'Pago no encontrado' using errcode = 'P0002'; end if;
  if not app.has_perm(v_p.company_id, 'cxp.anular') or not app.can_access_branch(v_p.branch_id) then
    return app.deny(v_p.company_id, 'cxp', 'permiso_denegado', 'No tiene permiso para anular pagos a proveedores', jsonb_build_object('pago', v_p.number));
  end if;
  if v_p.status = 'anulado' then raise exception 'El pago ya está anulado' using errcode = '22023'; end if;
  if coalesce(length(trim(p_reason)), 0) < 5 then raise exception 'Indique el motivo de la anulación' using errcode = '22023'; end if;
  if v_p.session_id is not null and not exists (select 1 from public.cash_sessions where id = v_p.session_id and status = 'abierto') then
    raise exception 'El turno de caja de este pago ya se cerró; no se puede anular' using errcode = '22023';
  end if;
  for v_alloc in select payable_id, amount from public.supplier_payment_allocations where payment_id = p_payment order by payable_id loop
    update public.accounts_payable
       set balance = balance + v_alloc.amount, status = 'pendiente', paid_at = null, updated_at = now()
     where id = v_alloc.payable_id and status <> 'anulada';
  end loop;
  update public.supplier_payments set status = 'anulado', voided_by = auth.uid(), voided_at = now(), void_reason = trim(p_reason) where id = p_payment;
  perform app.log(v_p.company_id, 'operation', 'cxp', 'pago_proveedor_anulado', 'supplier_payments', p_payment::text,
    jsonb_build_object('numero', v_p.number, 'monto', v_p.amount, 'motivo', p_reason), v_p.branch_id);
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.payables_overview(p_company uuid, p_only_overdue boolean default false) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_today date := app.company_today(p_company);
begin
  if not app.has_perm(p_company, 'cxp.ver') then raise exception 'No tiene permiso para ver cuentas por pagar' using errcode = '42501'; end if;
  return coalesce((
    select jsonb_agg(row_to_json(t) order by t.overdue desc, t.balance desc, t.name)
    from (
      select s.id, s.code, s.trade_name as name, s.phone, s.payment_terms_days,
             coalesce(sum(ap.balance), 0) as balance,
             coalesce(sum(ap.balance) filter (where ap.due_date < v_today), 0) as overdue,
             coalesce(sum(ap.balance) filter (where ap.due_date between v_today and v_today + 7), 0) as due_7,
             count(ap.id) as open_count, min(ap.due_date) as oldest_due
        from public.suppliers s
        join public.accounts_payable ap on ap.supplier_id = s.id and ap.status = 'pendiente' and app.can_access_branch(ap.branch_id)
       where s.company_id = p_company
       group by s.id
      having not p_only_overdue or coalesce(sum(ap.balance) filter (where ap.due_date < v_today), 0) > 0
    ) t), '[]'::jsonb);
end $$;

-- ---------------------------------------------------------------------
-- Corte: pagos a proveedores con efectivo de la caja
-- ---------------------------------------------------------------------
select app.patch_function('app.session_summary(uuid)',
$x$  v_abonos   record;
begin$x$,
$x$  v_abonos   record;
  v_prov     numeric;
begin$x$);
select app.patch_function('app.session_summary(uuid)',
$x$    'abonos_count', v_abonos.n,$x$,
$x$    'pagos_proveedores', v_prov,
    'abonos_count', v_abonos.n,$x$);
select app.patch_function('app.session_summary(uuid)',
$x$  return jsonb_build_object(
    'pagos_proveedores', v_prov,$x$,
$x$  select coalesce(sum(amount), 0) into v_prov from public.supplier_payments where session_id = p_session and status = 'aplicado';
  return jsonb_build_object(
    'pagos_proveedores', v_prov,$x$);
select app.patch_function('app.session_summary(uuid)',
$x$- v_refunds + v_abonos.cash,$x$,
$x$- v_refunds + v_abonos.cash - v_prov,$x$);

-- ---------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------
alter table public.purchase_orders              enable row level security;
alter table public.purchase_order_items         enable row level security;
alter table public.purchases                    enable row level security;
alter table public.purchase_items               enable row level security;
alter table public.accounts_payable             enable row level security;
alter table public.supplier_payments            enable row level security;
alter table public.supplier_payment_allocations enable row level security;
revoke all on public.purchase_orders, public.purchase_order_items, public.purchases, public.purchase_items,
  public.accounts_payable, public.supplier_payments, public.supplier_payment_allocations from anon;
revoke insert, update, delete, truncate on public.purchase_orders, public.purchase_order_items, public.purchases, public.purchase_items,
  public.accounts_payable, public.supplier_payments, public.supplier_payment_allocations from authenticated;

create policy po_select on public.purchase_orders for select to authenticated
  using (app.has_perm(company_id, 'compras.ver') and app.can_access_branch(branch_id));
create policy po_items_select on public.purchase_order_items for select to authenticated
  using (exists (select 1 from public.purchase_orders o where o.id = order_id));
create policy purchases_select on public.purchases for select to authenticated
  using ((app.has_perm(company_id, 'compras.ver') or app.has_perm(company_id, 'cxp.ver')) and app.can_access_branch(branch_id));
create policy purchase_items_select on public.purchase_items for select to authenticated
  using (exists (select 1 from public.purchases p where p.id = purchase_id));
create policy ap_select on public.accounts_payable for select to authenticated
  using (app.has_perm(company_id, 'cxp.ver') and app.can_access_branch(branch_id));
create policy spay_select on public.supplier_payments for select to authenticated
  using ((app.has_perm(company_id, 'cxp.ver') or (session_id is not null and app.can_see_session(session_id))) and app.can_access_branch(branch_id));
create policy salloc_select on public.supplier_payment_allocations for select to authenticated
  using (exists (select 1 from public.supplier_payments p where p.id = payment_id));

revoke all on function public.save_purchase_order(uuid, jsonb), public.cancel_purchase_order(uuid, text),
  public.create_purchase(uuid, jsonb), public.void_purchase(uuid, text), public.register_supplier_payment(uuid, jsonb),
  public.void_supplier_payment(uuid, text), public.payables_overview(uuid, boolean) from public, anon;
grant execute on function public.save_purchase_order(uuid, jsonb), public.cancel_purchase_order(uuid, text),
  public.create_purchase(uuid, jsonb), public.void_purchase(uuid, text), public.register_supplier_payment(uuid, jsonb),
  public.void_supplier_payment(uuid, text), public.payables_overview(uuid, boolean) to authenticated;
`;export{e as default};