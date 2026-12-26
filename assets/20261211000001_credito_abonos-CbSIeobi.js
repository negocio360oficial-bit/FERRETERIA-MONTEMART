var e=`-- =====================================================================
-- FASE 4 · MÓDULO 1: VENTAS A CRÉDITO, CUENTAS POR COBRAR Y ABONOS
--
-- Reglas:
--   * Una venta con forma de pago «crédito» crea UNA cuenta por cobrar
--     (accounts_receivable) por el importe a crédito.
--   * Requiere pos.venta_credito, un cliente distinto de «Público en general»
--     y no exceder el límite (salvo pos.credito_exceder_limite).
--   * Saldo = importe − abonos aplicados − devoluciones aplicadas al crédito.
--     Solo lo modifican las RPC; nunca se borran cuentas, abonos ni aplicaciones.
--   * Los abonos en efectivo entran al turno de caja de quien los recibe y se
--     suman al efectivo esperado del corte.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Permiso nuevo: anular abonos
-- ---------------------------------------------------------------------
insert into public.permissions(code, module, description, sort_order)
values ('cxc.anular', 'clientes', 'Anular abonos de clientes', 705)
on conflict do nothing;

update app.role_templates set perms = array_append(perms, 'cxc.anular')
 where code in ('admin_empresa', 'admin_sucursal', 'supervisor') and not ('cxc.anular' = any(perms));

insert into public.role_permissions(role_id, permission_code)
select r.id, 'cxc.anular' from public.roles r
 where r.code in ('superadmin', 'admin_empresa', 'admin_sucursal', 'supervisor')
on conflict do nothing;

-- ---------------------------------------------------------------------
-- Forma de pago «Crédito» (empresas existentes y nuevas)
-- ---------------------------------------------------------------------
create or replace function app.seed_sales_catalogs(p_company uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.payment_methods(company_id, code, name, kind, requires_reference, position) values
    (p_company, 'EFE', 'Efectivo', 'efectivo', false, 1),
    (p_company, 'TC', 'Tarjeta de crédito', 'tarjeta_credito', true, 2),
    (p_company, 'TD', 'Tarjeta de débito', 'tarjeta_debito', true, 3),
    (p_company, 'TRF', 'Transferencia', 'transferencia', true, 4),
    (p_company, 'CHQ', 'Cheque', 'cheque', true, 5),
    (p_company, 'CRE', 'Crédito', 'credito', false, 6)
  on conflict do nothing;
  if not exists (select 1 from public.customers where company_id = p_company and is_default) then
    insert into public.customers(company_id, code, name, tax_id, is_default) values (p_company, 'PUBLICO', 'PÚBLICO EN GENERAL', null, true);
  end if;
end $$;
revoke all on function app.seed_sales_catalogs(uuid) from public;
select app.seed_sales_catalogs(id) from public.companies;

-- Fecha de hoy en la zona horaria de la empresa.
create or replace function app.company_today(p_company uuid) returns date
language sql stable security definer set search_path = '' as $$
  select (now() at time zone coalesce((select timezone from public.company_settings where company_id = p_company), 'America/Managua'))::date
$$;
revoke all on function app.company_today(uuid) from public, anon;
grant execute on function app.company_today(uuid) to authenticated;

-- ---------------------------------------------------------------------
-- Tablas
-- ---------------------------------------------------------------------
create table public.accounts_receivable (
  id           uuid primary key default gen_random_uuid(),
  company_id   uuid not null references public.companies(id) on delete restrict,
  branch_id    uuid not null references public.branches(id) on delete restrict,
  customer_id  uuid not null references public.customers(id) on delete restrict,
  sale_id      uuid not null unique references public.sales(id) on delete restrict,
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
create index ix_ar_customer on public.accounts_receivable(customer_id, status, due_date);
create index ix_ar_company_due on public.accounts_receivable(company_id, status, due_date);

create table public.customer_payments (
  id                uuid primary key default gen_random_uuid(),
  company_id        uuid not null references public.companies(id) on delete restrict,
  branch_id         uuid not null references public.branches(id) on delete restrict,
  customer_id       uuid not null references public.customers(id) on delete restrict,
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
  check (kind <> 'efectivo' or session_id is not null)
);
create index ix_cpay_customer on public.customer_payments(customer_id, created_at desc);
create index ix_cpay_session on public.customer_payments(session_id);
create index ix_cpay_company on public.customer_payments(company_id, created_at desc);

create table public.payment_allocations (
  payment_id     uuid not null references public.customer_payments(id) on delete restrict,
  receivable_id  uuid not null references public.accounts_receivable(id) on delete restrict,
  company_id     uuid not null references public.companies(id) on delete restrict,
  amount         numeric(14,2) not null check (amount > 0),
  primary key (payment_id, receivable_id)
);
create index ix_alloc_receivable on public.payment_allocations(receivable_id);

-- Devoluciones de ventas a crédito: parte del importe reduce la deuda en vez de salir en efectivo.
alter table public.sale_returns add column credit_applied numeric(14,2) not null default 0 check (credit_applied >= 0);

-- ---------------------------------------------------------------------
-- Integridad e inmutabilidad
-- ---------------------------------------------------------------------
create or replace function app.protect_receivable() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then raise exception 'Las cuentas por cobrar no se eliminan' using errcode = '42501'; end if;
  if old.status = 'anulada'
     or (to_jsonb(new) - array['balance','status','paid_at','updated_at']) <> (to_jsonb(old) - array['balance','status','paid_at','updated_at']) then
    raise exception 'Cuenta por cobrar inmutable' using errcode = '42501';
  end if;
  new.updated_at := now();
  return new;
end $$;
create trigger trg_ar_protect before update or delete on public.accounts_receivable for each row execute function app.protect_receivable();

create or replace function app.protect_customer_payment() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then raise exception 'Los abonos no se eliminan: anúlelos' using errcode = '42501'; end if;
  if old.status = 'anulado' or new.status <> 'anulado'
     or (to_jsonb(new) - array['status','voided_by','voided_at','void_reason']) <> (to_jsonb(old) - array['status','voided_by','voided_at','void_reason']) then
    raise exception 'Abono inmutable' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger trg_cpay_protect before update or delete on public.customer_payments for each row execute function app.protect_customer_payment();
create trigger trg_alloc_immutable before update or delete on public.payment_allocations for each row execute function app.immutable_row();

-- La devolución fija importe y parte aplicada al crédito una sola vez.
create or replace function app.protect_sale_return() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then raise exception 'Las devoluciones no se pueden eliminar' using errcode = '42501'; end if;
  if old.refund_amount <> 0
     or (to_jsonb(new) - array['refund_amount','credit_applied']) <> (to_jsonb(old) - array['refund_amount','credit_applied']) then
    raise exception 'Las devoluciones no se pueden modificar' using errcode = '42501';
  end if;
  return new;
end $$;

-- ---------------------------------------------------------------------
-- Ventas: habilitar crédito (se modifica la función existente de forma verificada)
-- ---------------------------------------------------------------------
create or replace function app.patch_function(p_sig text, p_old text, p_new text) returns void
language plpgsql set search_path = '' as $$
declare v_src text := pg_get_functiondef(p_sig::regprocedure);
begin
  if position(p_old in v_src) = 0 then raise exception '%: no se encontró el fragmento a reemplazar: %', p_sig, left(p_old, 80); end if;
  if position(p_old in substr(v_src, position(p_old in v_src) + 1)) > 0 then raise exception '%: fragmento ambiguo: %', p_sig, left(p_old, 80); end if;
  execute replace(v_src, p_old, p_new);
end $$;
revoke all on function app.patch_function(text, text, text) from public, anon, authenticated;

select app.patch_function('public.create_sale(uuid, jsonb)',
$x$  v_comp      record;
begin$x$,
$x$  v_comp      record;
  v_credit    numeric := 0;
  v_open_bal  numeric;
begin$x$);

select app.patch_function('public.create_sale(uuid, jsonb)',
$x$    if v_method.kind = 'credito' then
      raise exception 'Las ventas a crédito se habilitan con el módulo de clientes y crédito' using errcode = '22023';
    end if;$x$,
$x$    if v_method.kind = 'credito' then
      v_credit := v_credit + round(coalesce(v_pay.amount, 0), 2);
    end if;$x$);

select app.patch_function('public.create_sale(uuid, jsonb)',
$x$  v_number := app.next_document_number(v_s.branch_id, v_doc_type);$x$,
$x$  -- Crédito: permiso, cliente identificado y límite (bloqueando al cliente para evitar carreras).
  if v_credit > 0 then
    if not app.has_perm(p_company, 'pos.venta_credito') then
      return app.deny(p_company, 'pos', 'permiso_denegado', 'No tiene permiso para vender a crédito', jsonb_build_object('cliente', v_cust.name, 'credito', v_credit));
    end if;
    if v_cust.is_default then raise exception 'Seleccione el cliente para vender a crédito' using errcode = '22023'; end if;
    perform 1 from public.customers where id = v_cust.id for update;
    select coalesce(sum(balance), 0) into v_open_bal from public.accounts_receivable where customer_id = v_cust.id and status = 'pendiente';
    if v_open_bal + v_credit > v_cust.credit_limit and not app.has_perm(p_company, 'pos.credito_exceder_limite') then
      return app.deny(p_company, 'pos', 'limite_credito_excedido',
        format('El crédito excede el límite del cliente (límite C$ %s, saldo C$ %s, disponible C$ %s)', v_cust.credit_limit, v_open_bal, greatest(v_cust.credit_limit - v_open_bal, 0)),
        jsonb_build_object('cliente', v_cust.name, 'credito', v_credit, 'saldo', v_open_bal, 'limite', v_cust.credit_limit));
    end if;
  end if;

  v_number := app.next_document_number(v_s.branch_id, v_doc_type);$x$);

select app.patch_function('public.create_sale(uuid, jsonb)',
$x$  select id into v_wh from public.warehouses where branch_id = v_s.branch_id and is_default and status = 'activo';$x$,
$x$  if v_credit > 0 then
    insert into public.accounts_receivable(company_id, branch_id, customer_id, sale_id, number, amount, balance, due_date)
    values (p_company, v_s.branch_id, v_cust.id, v_sale_id, v_number, v_credit, v_credit, app.company_today(p_company) + v_cust.credit_days);
  end if;

  select id into v_wh from public.warehouses where branch_id = v_s.branch_id and is_default and status = 'activo';$x$);

select app.patch_function('public.create_sale(uuid, jsonb)',
$x$jsonb_build_object('numero', v_number, 'total', v_total, 'turno', v_s.number), v_s.branch_id);
  return jsonb_build_object('ok', true, 'id', v_sale_id, 'number', v_number, 'total', v_total, 'change', v_change);$x$,
$x$jsonb_build_object('numero', v_number, 'total', v_total, 'turno', v_s.number, 'credito', v_credit), v_s.branch_id);
  return jsonb_build_object('ok', true, 'id', v_sale_id, 'number', v_number, 'total', v_total, 'change', v_change, 'credit', v_credit);$x$);

-- Anular una venta a crédito: solo si no tiene abonos vigentes; la cuenta queda anulada.
select app.patch_function('public.void_sale(uuid, text)',
$x$  for v_mov in
    select m.warehouse_id, m.product_id, m.lot_id, m.quantity, m.unit_cost from public.inventory_movements m$x$,
$x$  if exists (select 1 from public.accounts_receivable ar
               join public.payment_allocations pa on pa.receivable_id = ar.id
               join public.customer_payments cp on cp.id = pa.payment_id and cp.status = 'aplicado'
              where ar.sale_id = p_sale) then
    raise exception 'La venta tiene abonos registrados: anule primero los abonos' using errcode = '22023';
  end if;
  update public.accounts_receivable set status = 'anulada' where sale_id = p_sale and status <> 'anulada';

  for v_mov in
    select m.warehouse_id, m.product_id, m.lot_id, m.quantity, m.unit_cost from public.inventory_movements m$x$);

-- Devolución de una venta a crédito: primero reduce la deuda; solo el resto sale en efectivo.
select app.patch_function('public.create_sale_return(jsonb)',
$x$  v_existing public.sale_returns;
begin$x$,
$x$  v_existing public.sale_returns;
  v_ar       public.accounts_receivable;
  v_credit   numeric := 0;
begin$x$);

select app.patch_function('public.create_sale_return(jsonb)',
$x$  if v_total > (app.session_summary(v_s.id)->>'expected_cash')::numeric then
    raise exception 'No hay suficiente efectivo en caja para reembolsar % (registre una entrada de efectivo)', v_total using errcode = 'P0001';
  end if;
  update public.sale_returns set refund_amount = v_total where id = v_ret_id;

  insert into public.cash_movements(company_id, branch_id, session_id, type, amount, reason, ref_id, user_id)
  values (v_sale.company_id, v_sale.branch_id, v_s.id, 'devolucion', v_total, 'Devolución ' || v_number || ' de ' || v_sale.number, v_ret_id, auth.uid());$x$,
$x$  select * into v_ar from public.accounts_receivable where sale_id = v_sale.id and status = 'pendiente' for update;
  if found then
    v_credit := least(v_total, v_ar.balance);
    update public.accounts_receivable
       set balance = balance - v_credit,
           status = case when balance - v_credit = 0 then 'pagada' else 'pendiente' end,
           paid_at = case when balance - v_credit = 0 then now() end
     where id = v_ar.id;
  end if;
  if v_total - v_credit > (app.session_summary(v_s.id)->>'expected_cash')::numeric then
    raise exception 'No hay suficiente efectivo en caja para reembolsar % (registre una entrada de efectivo)', v_total - v_credit using errcode = 'P0001';
  end if;
  update public.sale_returns set refund_amount = v_total, credit_applied = v_credit where id = v_ret_id;

  if v_total - v_credit > 0 then
    insert into public.cash_movements(company_id, branch_id, session_id, type, amount, reason, ref_id, user_id)
    values (v_sale.company_id, v_sale.branch_id, v_s.id, 'devolucion', v_total - v_credit, 'Devolución ' || v_number || ' de ' || v_sale.number, v_ret_id, auth.uid());
  end if;$x$);

select app.patch_function('public.create_sale_return(jsonb)',
$x$'reembolso', v_total, 'reingreso', v_restock), v_sale.branch_id);
  return jsonb_build_object('ok', true, 'id', v_ret_id, 'number', v_number, 'refund', v_total);$x$,
$x$'reembolso', v_total - v_credit, 'aplicado_credito', v_credit, 'reingreso', v_restock), v_sale.branch_id);
  return jsonb_build_object('ok', true, 'id', v_ret_id, 'number', v_number, 'refund', v_total - v_credit, 'credit_applied', v_credit);$x$);

-- ---------------------------------------------------------------------
-- Corte de caja: los abonos en efectivo entran al efectivo esperado
-- ---------------------------------------------------------------------
select app.patch_function('app.session_summary(uuid)',
$x$  v_returns  record;
begin$x$,
$x$  v_returns  record;
  v_abonos   record;
begin$x$);

select app.patch_function('app.session_summary(uuid)',
$x$  return jsonb_build_object(
    'opening_amount', v_s.opening_amount, 'methods', v_methods,$x$,
$x$  select count(*) as n, coalesce(sum(amount), 0) as total, coalesce(sum(amount) filter (where kind = 'efectivo'), 0) as cash
    into v_abonos from public.customer_payments where session_id = p_session and status = 'aplicado';
  return jsonb_build_object(
    'abonos_count', v_abonos.n, 'abonos_total', v_abonos.total, 'abonos_cash', v_abonos.cash,
    'opening_amount', v_s.opening_amount, 'methods', v_methods,$x$);

select app.patch_function('app.session_summary(uuid)',
$x$'expected_cash', v_s.opening_amount + v_cash - v_change + v_in - v_out - v_refunds,$x$,
$x$'expected_cash', v_s.opening_amount + v_cash - v_change + v_in - v_out - v_refunds + v_abonos.cash,$x$);

select app.patch_function('public.open_sessions_overview(uuid, uuid)',
$x$    'opening', coalesce($x$,
$x$    'abonos', coalesce((select sum(amount) from public.customer_payments where session_id = any(v_ids) and status = 'aplicado'), 0),
    'abonos_cash', coalesce((select sum(amount) from public.customer_payments where session_id = any(v_ids) and status = 'aplicado' and kind = 'efectivo'), 0),
    'opening', coalesce($x$);

-- ---------------------------------------------------------------------
-- RPC: abonos
-- p_pay: {customer_id, method_id, amount, reference?, notes?, branch_id? (si no hay turno),
--         allocations?: [{receivable_id, amount}], client_request_id?}
-- Sin «allocations» se aplica a las cuentas más antiguas primero.
-- ---------------------------------------------------------------------
create or replace function public.register_customer_payment(p_company uuid, p_pay jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_req      uuid := app.try_uuid(p_pay->>'client_request_id');
  v_existing public.customer_payments;
  v_cust     public.customers;
  v_method   public.payment_methods;
  v_amount   numeric := round(coalesce((p_pay->>'amount')::numeric, 0), 2);
  v_s        public.cash_sessions;
  v_branch   uuid;
  v_open     numeric;
  v_left     numeric;
  v_apply    numeric;
  v_ar       public.accounts_receivable;
  v_alloc    record;
  v_id       uuid;
  v_number   text;
begin
  if auth.uid() is null then raise exception 'Sesión no válida' using errcode = '28000'; end if;
  if not app.has_perm(p_company, 'cxc.abonar') then
    return app.deny(p_company, 'cxc', 'permiso_denegado', 'No tiene permiso para registrar abonos', '{}'::jsonb);
  end if;
  if v_req is not null then
    select * into v_existing from public.customer_payments where client_request_id = v_req;
    if found then
      return jsonb_build_object('ok', true, 'id', v_existing.id, 'number', v_existing.number, 'amount', v_existing.amount, 'duplicate', true);
    end if;
  end if;

  select * into v_cust from public.customers
   where id = app.try_uuid(p_pay->>'customer_id') and company_id = p_company and not is_default for update;
  if not found then raise exception 'Cliente no válido' using errcode = '22023'; end if;
  select * into v_method from public.payment_methods where id = app.try_uuid(p_pay->>'method_id') and company_id = p_company and status = 'activo';
  if not found or v_method.kind = 'credito' then raise exception 'Forma de pago no válida para un abono' using errcode = '22023'; end if;
  if v_method.requires_reference and coalesce(trim(p_pay->>'reference'), '') = '' then
    raise exception 'Indique la referencia del pago con %', v_method.name using errcode = '22023';
  end if;
  if v_amount <= 0 then raise exception 'Monto del abono no válido' using errcode = '22023'; end if;

  select * into v_s from public.cash_sessions where company_id = p_company and user_id = auth.uid() and status = 'abierto';
  if v_s.id is null and v_method.kind = 'efectivo' then
    raise exception 'Abra un turno de caja para recibir abonos en efectivo' using errcode = 'P0001';
  end if;
  v_branch := coalesce(v_s.branch_id, app.try_uuid(p_pay->>'branch_id'));
  if v_branch is null or not exists (select 1 from public.branches where id = v_branch and company_id = p_company) then
    raise exception 'Indique la sucursal' using errcode = '22023';
  end if;
  if not app.can_access_branch(v_branch) then
    return app.deny(p_company, 'cxc', 'acceso_sucursal_denegado', 'No tiene acceso a la sucursal', '{}'::jsonb);
  end if;

  select coalesce(sum(balance), 0) into v_open from public.accounts_receivable where customer_id = v_cust.id and status = 'pendiente';
  if v_amount > v_open then
    raise exception 'El abono (C$ %) supera el saldo pendiente del cliente (C$ %)', v_amount, v_open using errcode = '22023';
  end if;

  v_number := app.next_document_number(v_branch, 'recibo');
  insert into public.customer_payments(company_id, branch_id, customer_id, session_id, method_id, kind, number, amount, reference, notes, user_id, client_request_id)
  values (p_company, v_branch, v_cust.id, v_s.id, v_method.id, v_method.kind, v_number, v_amount,
          nullif(trim(p_pay->>'reference'), ''), nullif(trim(p_pay->>'notes'), ''), auth.uid(), v_req)
  returning id into v_id;

  v_left := v_amount;
  if coalesce(jsonb_typeof(p_pay->'allocations'), '') = 'array' and jsonb_array_length(p_pay->'allocations') > 0 then
    for v_alloc in select x.receivable_id, round(x.amount, 2) as amount
                     from jsonb_to_recordset(p_pay->'allocations') as x(receivable_id uuid, amount numeric) order by x.receivable_id loop
      select * into v_ar from public.accounts_receivable
       where id = v_alloc.receivable_id and customer_id = v_cust.id and status = 'pendiente' for update;
      if not found then raise exception 'Cuenta por cobrar no válida' using errcode = '22023'; end if;
      if v_alloc.amount is null or v_alloc.amount <= 0 or v_alloc.amount > v_ar.balance then
        raise exception 'Importe no válido para la cuenta % (saldo C$ %)', v_ar.number, v_ar.balance using errcode = '22023';
      end if;
      insert into public.payment_allocations(payment_id, receivable_id, company_id, amount) values (v_id, v_ar.id, p_company, v_alloc.amount);
      update public.accounts_receivable
         set balance = balance - v_alloc.amount,
             status = case when balance - v_alloc.amount = 0 then 'pagada' else 'pendiente' end,
             paid_at = case when balance - v_alloc.amount = 0 then now() end
       where id = v_ar.id;
      v_left := v_left - v_alloc.amount;
    end loop;
    if v_left <> 0 then raise exception 'La suma aplicada a las cuentas no coincide con el abono' using errcode = '22023'; end if;
  else
    for v_ar in select * from public.accounts_receivable
                 where customer_id = v_cust.id and status = 'pendiente' order by due_date, created_at, id for update loop
      exit when v_left <= 0;
      v_apply := least(v_left, v_ar.balance);
      insert into public.payment_allocations(payment_id, receivable_id, company_id, amount) values (v_id, v_ar.id, p_company, v_apply);
      update public.accounts_receivable
         set balance = balance - v_apply,
             status = case when balance - v_apply = 0 then 'pagada' else 'pendiente' end,
             paid_at = case when balance - v_apply = 0 then now() end
       where id = v_ar.id;
      v_left := v_left - v_apply;
    end loop;
  end if;

  perform app.log(p_company, 'operation', 'cxc', 'abono_registrado', 'customer_payments', v_id::text,
    jsonb_build_object('numero', v_number, 'cliente', v_cust.name, 'monto', v_amount, 'forma_pago', v_method.name), v_branch);
  return jsonb_build_object('ok', true, 'id', v_id, 'number', v_number, 'amount', v_amount, 'balance', v_open - v_amount);
end $$;

create or replace function public.void_customer_payment(p_payment uuid, p_reason text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_p     public.customer_payments;
  v_alloc record;
begin
  select * into v_p from public.customer_payments where id = p_payment for update;
  if not found then raise exception 'Abono no encontrado' using errcode = 'P0002'; end if;
  if not app.has_perm(v_p.company_id, 'cxc.anular') or not app.can_access_branch(v_p.branch_id) then
    return app.deny(v_p.company_id, 'cxc', 'permiso_denegado', 'No tiene permiso para anular abonos', jsonb_build_object('abono', v_p.number));
  end if;
  if v_p.status = 'anulado' then raise exception 'El abono ya está anulado' using errcode = '22023'; end if;
  if coalesce(length(trim(p_reason)), 0) < 5 then raise exception 'Indique el motivo de la anulación' using errcode = '22023'; end if;
  if v_p.session_id is not null and not exists (select 1 from public.cash_sessions where id = v_p.session_id and status = 'abierto') then
    raise exception 'El turno de caja de este abono ya se cerró; no se puede anular' using errcode = '22023';
  end if;
  for v_alloc in select receivable_id, amount from public.payment_allocations where payment_id = p_payment order by receivable_id loop
    update public.accounts_receivable
       set balance = balance + v_alloc.amount, status = 'pendiente', paid_at = null
     where id = v_alloc.receivable_id and status <> 'anulada';
  end loop;
  update public.customer_payments set status = 'anulado', voided_by = auth.uid(), voided_at = now(), void_reason = trim(p_reason) where id = p_payment;
  perform app.log(v_p.company_id, 'operation', 'cxc', 'abono_anulado', 'customer_payments', p_payment::text,
    jsonb_build_object('numero', v_p.number, 'monto', v_p.amount, 'motivo', p_reason), v_p.branch_id);
  return jsonb_build_object('ok', true);
end $$;

-- Crédito de un cliente (para el punto de venta y el estado de cuenta).
create or replace function public.customer_credit(p_customer uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_c     public.customers;
  v_today date;
  v_r     record;
begin
  select * into v_c from public.customers where id = p_customer;
  if not found or not (app.has_perm(v_c.company_id, 'cxc.ver') or app.has_perm(v_c.company_id, 'pos.venta_credito')) then
    raise exception 'Sin acceso' using errcode = '42501';
  end if;
  v_today := app.company_today(v_c.company_id);
  select coalesce(sum(balance), 0) as balance, coalesce(sum(balance) filter (where due_date < v_today), 0) as overdue,
         count(*) as open_count, min(due_date) as oldest_due
    into v_r from public.accounts_receivable where customer_id = p_customer and status = 'pendiente';
  return jsonb_build_object('credit_limit', v_c.credit_limit, 'credit_days', v_c.credit_days, 'balance', v_r.balance,
    'available', greatest(v_c.credit_limit - v_r.balance, 0), 'overdue', v_r.overdue, 'open_count', v_r.open_count, 'oldest_due', v_r.oldest_due);
end $$;

-- Cartera: clientes con saldo o con crédito autorizado, con antigüedad de saldos.
create or replace function public.receivables_overview(p_company uuid, p_only_overdue boolean default false) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_today date := app.company_today(p_company);
begin
  if not app.has_perm(p_company, 'cxc.ver') then raise exception 'No tiene permiso para ver cuentas por cobrar' using errcode = '42501'; end if;
  return coalesce((
    select jsonb_agg(row_to_json(t) order by t.overdue desc, t.balance desc, t.name)
    from (
      select c.id, c.code, c.name, c.phone, c.credit_limit, c.credit_days,
             coalesce(sum(ar.balance), 0) as balance,
             coalesce(sum(ar.balance) filter (where ar.due_date < v_today), 0) as overdue,
             coalesce(sum(ar.balance) filter (where ar.due_date >= v_today), 0) as current,
             coalesce(sum(ar.balance) filter (where v_today - ar.due_date between 1 and 30), 0) as d1_30,
             coalesce(sum(ar.balance) filter (where v_today - ar.due_date between 31 and 60), 0) as d31_60,
             coalesce(sum(ar.balance) filter (where v_today - ar.due_date between 61 and 90), 0) as d61_90,
             coalesce(sum(ar.balance) filter (where v_today - ar.due_date > 90), 0) as d90,
             count(ar.id) as open_count, min(ar.due_date) as oldest_due,
             (select max(cp.created_at) from public.customer_payments cp where cp.customer_id = c.id and cp.status = 'aplicado') as last_payment
        from public.customers c
        left join public.accounts_receivable ar on ar.customer_id = c.id and ar.status = 'pendiente' and app.can_access_branch(ar.branch_id)
       where c.company_id = p_company and not c.is_default and (c.credit_limit > 0 or ar.id is not null)
       group by c.id
      having not p_only_overdue or coalesce(sum(ar.balance) filter (where ar.due_date < v_today), 0) > 0
    ) t), '[]'::jsonb);
end $$;

-- ---------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------
alter table public.accounts_receivable enable row level security;
alter table public.customer_payments   enable row level security;
alter table public.payment_allocations enable row level security;
revoke all on public.accounts_receivable, public.customer_payments, public.payment_allocations from anon;

create policy ar_select on public.accounts_receivable for select to authenticated
  using (app.has_perm(company_id, 'cxc.ver') and app.can_access_branch(branch_id));
create policy cpay_select on public.customer_payments for select to authenticated
  using (app.has_perm(company_id, 'cxc.ver') and app.can_access_branch(branch_id));
create policy alloc_select on public.payment_allocations for select to authenticated
  using (exists (select 1 from public.customer_payments p where p.id = payment_id));

-- Escritura solo por RPC; TRUNCATE nunca (ignora RLS).
revoke insert, update, delete, truncate on public.accounts_receivable, public.customer_payments, public.payment_allocations from authenticated;
do $$
declare t text;
begin
  for t in select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r' loop
    execute format('revoke truncate on public.%I from authenticated, anon', t);
  end loop;
end $$;

revoke all on function public.register_customer_payment(uuid, jsonb), public.void_customer_payment(uuid, text),
  public.customer_credit(uuid), public.receivables_overview(uuid, boolean) from public, anon;
grant execute on function public.register_customer_payment(uuid, jsonb), public.void_customer_payment(uuid, text),
  public.customer_credit(uuid), public.receivables_overview(uuid, boolean) to authenticated;
`;export{e as default};