var e=`-- Ventas sin conexión (modo de contingencia del punto de venta).
--
-- Cuando se cae el internet, cada computadora con un turno abierto sigue vendiendo
-- de contado con la última copia del catálogo (precios, IVA, tipo de cambio y
-- existencias) y guarda las ventas en el navegador. Al volver la conexión las envía
-- aquí, en orden, con public.sync_offline_sale:
--
--   * Toda venta enviada se guarda primero en public.offline_sales (bandeja de
--     entrada, sin borrado ni edición directa). Así nunca se pierde, aunque no se
--     pueda registrar (p. ej., el turno ya estaba cerrado): queda «con problema»
--     para que la revise un supervisor.
--   * Idempotencia: el identificador lo genera la computadora (offline_id); reenviar
--     la misma venta devuelve el resultado guardado y no la duplica.
--   * Número: la venta recibe su número definitivo de la serie normal y conserva el
--     provisional (p. ej., SC-CAJA1-0001) y la hora real de la venta.
--   * Precio: se respeta lo que se cobró; si difiere del precio vigente, queda un
--     aviso. Sin descuentos, cambios de precio ni artículos genéricos.
--   * Existencias (decisión del cliente): si dos computadoras vendieron las últimas
--     unidades, la venta se acepta porque la mercancía ya salió; la existencia
--     queda en 0 y se registra un aviso de faltante. Es la única excepción a «no
--     vender sin existencia» y solo aplica a ventas hechas sin conexión.
--   * Solo contado: efectivo, tarjeta, transferencia, cheque y dólares (con el tipo
--     de cambio que tenía la computadora). Nunca crédito ni anticipos.

alter table public.sales
  add column offline_id     uuid unique,
  add column offline_number text;
comment on column public.sales.offline_id is 'Venta hecha sin conexión: identificador generado por la computadora (ver offline_sales).';
comment on column public.sales.offline_number is 'Número provisional impreso sin conexión (p. ej., SC-CAJA1-0001).';

create table public.offline_sales (
  id             uuid primary key,                       -- generado por la computadora
  company_id     uuid not null references public.companies(id) on delete restrict,
  branch_id      uuid not null references public.branches(id) on delete restrict,
  register_id    uuid not null references public.registers(id) on delete restrict,
  session_id     uuid not null references public.cash_sessions(id) on delete restrict,
  user_id        uuid not null,
  offline_number text not null,
  sold_at        timestamptz not null,
  payload        jsonb not null,
  status         text not null default 'con_problema' check (status in ('registrada','con_problema')),
  sale_id        uuid references public.sales(id) on delete restrict,
  error          text,
  warnings       jsonb not null default '[]'::jsonb,
  attempts       int not null default 0,
  received_at    timestamptz not null default now(),
  reviewed_at    timestamptz,
  reviewed_by    uuid,
  review_note    text,
  unique (company_id, offline_number)
);
create index ix_offline_sales_pending on public.offline_sales(company_id) where reviewed_at is null;
alter table public.offline_sales enable row level security;
create policy offline_sales_select on public.offline_sales for select to authenticated
  using (app.can_see_sale(company_id, branch_id, user_id));
revoke insert, update, delete, truncate on public.offline_sales from anon, authenticated;

-- Sin borrado y solo los cambios de estado que hacen las funciones de abajo.
create or replace function app.protect_offline_sale() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then raise exception 'Las ventas sin conexión no se pueden eliminar' using errcode = '42501'; end if;
  if new.id <> old.id or new.company_id <> old.company_id or new.payload <> old.payload or new.offline_number <> old.offline_number
     or new.user_id <> old.user_id or new.session_id <> old.session_id or new.sold_at <> old.sold_at then
    raise exception 'Los datos de una venta sin conexión no se pueden modificar' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger trg_offline_sales_protect before update or delete on public.offline_sales
  for each row execute function app.protect_offline_sale();

-- Registra en firme una venta de la bandeja. Lanza error si no se puede (la
-- llamada la envuelve en un subbloque y guarda el problema).
create or replace function app.register_offline_sale(p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_o       public.offline_sales;
  v_s       public.cash_sessions;
  v_cust    public.customers;
  v_set     public.company_settings;
  v_reg     public.registers;
  v_lines   jsonb := '[]'::jsonb;
  v_plain   jsonb := '[]'::jsonb;
  v_l       jsonb;
  v_calc    jsonb;
  v_cur     jsonb;
  v_total   numeric;
  v_warn    jsonb := '[]'::jsonb;
  v_pay     record;
  v_method  public.payment_methods;
  v_amount  numeric;
  v_fa      numeric;
  v_rate    numeric;
  v_paid    numeric := 0;
  v_cash    numeric := 0;
  v_noncash numeric := 0;
  v_change  numeric;
  v_pays    jsonb := '[]'::jsonb;
  v_number  text;
  v_sale_id uuid;
  v_wh      uuid;
  v_item_id uuid;
  v_prod    record;
  v_need    record;
  v_stock   numeric;
  v_take    numeric;
  v_sold_at timestamptz;
  i         int;
begin
  select * into v_o from public.offline_sales where id = p_id for update;
  if not found then raise exception 'Venta sin conexión no encontrada' using errcode = 'P0002'; end if;
  if v_o.status = 'registrada' then
    return jsonb_build_object('sale_id', v_o.sale_id, 'warnings', v_o.warnings);
  end if;

  select * into v_s from public.cash_sessions where id = v_o.session_id for update;
  if v_s.status <> 'abierto' then
    raise exception 'El turno % ya estaba cerrado cuando llegó la venta', v_s.number using errcode = 'P0001';
  end if;
  select * into v_reg from public.registers where id = v_s.register_id;
  select * into v_set from public.company_settings where company_id = v_o.company_id;
  select * into v_cust from public.customers where company_id = v_o.company_id and is_default;
  if v_cust.id is null then raise exception 'La empresa no tiene cliente «Público en general»' using errcode = 'P0001'; end if;

  -- Renglones: solo productos del catálogo, con el precio que se cobró.
  if coalesce(jsonb_typeof(v_o.payload->'lines'), '') <> 'array' or jsonb_array_length(v_o.payload->'lines') = 0 then
    raise exception 'La venta no tiene productos' using errcode = '22023';
  end if;
  for v_l in select * from jsonb_array_elements(v_o.payload->'lines') loop
    if app.try_uuid(v_l->>'product_id') is null then raise exception 'Renglón sin producto' using errcode = '22023'; end if;
    v_plain := v_plain || jsonb_build_object('product_id', v_l->>'product_id', 'quantity', (v_l->>'quantity')::numeric);
    v_lines := v_lines || jsonb_build_object('product_id', v_l->>'product_id', 'quantity', (v_l->>'quantity')::numeric,
                                             'unit_price', (v_l->>'unit_price')::numeric);
  end loop;
  v_cur  := app.price_lines(v_o.company_id, v_plain, v_cust.price_list_position, false, (v_o.payload->>'apply_tax')::boolean);
  v_calc := app.price_lines(v_o.company_id, v_lines, v_cust.price_list_position, false, (v_o.payload->>'apply_tax')::boolean);
  v_total := (v_calc->>'total')::numeric;
  for i in 0 .. jsonb_array_length(v_calc->'lines') - 1 loop
    if (v_calc->'lines'->i->>'unit_price')::numeric is distinct from (v_cur->'lines'->i->>'unit_price')::numeric then
      v_warn := v_warn || jsonb_build_object('tipo', 'precio', 'codigo', v_calc->'lines'->i->>'code', 'producto', v_calc->'lines'->i->>'description',
        'cobrado', (v_calc->'lines'->i->>'unit_price')::numeric, 'vigente', (v_cur->'lines'->i->>'unit_price')::numeric);
    end if;
  end loop;

  -- Pagos de contado. Los dólares se convierten con el tipo de cambio que tenía la computadora.
  if coalesce(jsonb_typeof(v_o.payload->'payments'), '') <> 'array' or jsonb_array_length(v_o.payload->'payments') = 0 then
    raise exception 'Indique la forma de pago' using errcode = '22023';
  end if;
  for v_pay in select * from jsonb_to_recordset(v_o.payload->'payments') as x(method_id uuid, amount numeric, reference text, foreign_amount numeric) loop
    select * into v_method from public.payment_methods where id = v_pay.method_id and company_id = v_o.company_id;
    if not found then raise exception 'Forma de pago no válida' using errcode = '22023'; end if;
    if v_method.kind in ('credito', 'anticipo') then raise exception 'Sin conexión solo se vende de contado' using errcode = '22023'; end if;
    v_fa := null;
    v_amount := round(v_pay.amount, 2);
    if v_method.currency = 'USD' then
      v_rate := (v_o.payload->>'usd_rate')::numeric;
      if v_rate is null or v_rate < 1 or v_rate > 1000 then raise exception 'Tipo de cambio no válido' using errcode = '22023'; end if;
      if v_set.usd_rate is not null and abs(v_rate - v_set.usd_rate) > 0.0001 then
        v_warn := v_warn || jsonb_build_object('tipo', 'tipo_cambio', 'usado', v_rate, 'vigente', v_set.usd_rate);
      end if;
      v_fa := round(v_pay.foreign_amount, 2);
      if v_fa is null or v_fa <= 0 then raise exception 'Indique los dólares recibidos' using errcode = '22023'; end if;
      v_amount := round(v_fa * v_rate, 2);
    end if;
    if v_amount is null or v_amount <= 0 then raise exception 'Monto de pago no válido' using errcode = '22023'; end if;
    v_paid := v_paid + v_amount;
    if v_method.kind = 'efectivo' then v_cash := v_cash + v_amount; else v_noncash := v_noncash + v_amount; end if;
    v_pays := v_pays || jsonb_build_object('method_id', v_method.id, 'kind', v_method.kind, 'amount', v_amount,
      'reference', nullif(trim(v_pay.reference), ''), 'currency', v_method.currency, 'foreign_amount', v_fa,
      'exchange_rate', case when v_fa is not null then v_rate end);
  end loop;
  if v_noncash > v_total then raise exception 'Los pagos que no son en efectivo superan el total' using errcode = '22023'; end if;
  if v_paid < v_total then raise exception 'Falta por cobrar %', v_total - v_paid using errcode = '22023'; end if;
  v_change := v_paid - v_total;
  if v_change > v_cash then raise exception 'Solo se puede dar cambio de pagos en efectivo' using errcode = '22023'; end if;

  -- Hora real de la venta, dentro del turno y nunca en el futuro.
  v_sold_at := least(greatest(v_o.sold_at, v_s.opened_at), now());

  v_number := app.next_document_number(v_s.branch_id, 'ticket');
  insert into public.sales(company_id, branch_id, register_id, session_id, customer_id, user_id, doc_type, number, price_list_position,
    customer_name, customer_tax_id, subtotal, discount_total, tax_total, total, cost_total, paid_total, change_amount, notes,
    created_at, offline_id, offline_number)
  values (v_o.company_id, v_s.branch_id, v_s.register_id, v_s.id, v_cust.id, v_o.user_id, 'ticket', v_number, v_cust.price_list_position,
    v_cust.name, v_cust.tax_id, (v_calc->>'subtotal')::numeric, (v_calc->>'discount_total')::numeric, (v_calc->>'tax_total')::numeric,
    v_total, (v_calc->>'cost_total')::numeric, v_paid, v_change, 'Venta sin conexión ' || v_o.offline_number,
    v_sold_at, v_o.id, v_o.offline_number)
  returning id into v_sale_id;

  insert into public.sale_payments(sale_id, company_id, method_id, kind, amount, reference, currency, foreign_amount, exchange_rate)
  select v_sale_id, v_o.company_id, x.method_id, x.kind, x.amount, x.reference, x.currency, x.foreign_amount, x.exchange_rate
    from jsonb_to_recordset(v_pays) as x(method_id uuid, kind text, amount numeric, reference text, currency text, foreign_amount numeric, exchange_rate numeric);

  select id into v_wh from public.warehouses where branch_id = v_s.branch_id and is_default and status = 'activo';
  if v_wh is null then raise exception 'La sucursal no tiene bodega principal activa' using errcode = 'P0001'; end if;

  for v_l in select l from jsonb_array_elements(v_calc->'lines') l order by l->>'product_id', (l->>'line_no')::int loop
    insert into public.sale_items(sale_id, company_id, line_no, product_id, code, description, unit_code, quantity, list_price, unit_price,
      discount_pct, discount_amount, tax_rate, line_subtotal, tax_amount, line_total, unit_cost, is_generic)
    values (v_sale_id, v_o.company_id, (v_l->>'line_no')::int, app.try_uuid(v_l->>'product_id'), v_l->>'code', v_l->>'description',
      v_l->>'unit_code', (v_l->>'quantity')::numeric, (v_l->>'list_price')::numeric, (v_l->>'unit_price')::numeric,
      (v_l->>'discount_pct')::numeric, (v_l->>'discount_amount')::numeric, (v_l->>'tax_rate')::numeric,
      (v_l->>'line_subtotal')::numeric, (v_l->>'tax_amount')::numeric, (v_l->>'line_total')::numeric,
      (v_l->>'unit_cost')::numeric, false)
    returning id into v_item_id;

    select is_kit, is_service into v_prod from public.products where id = (v_l->>'product_id')::uuid;
    if v_prod.is_service then continue; end if;
    -- Lo que sale de la bodega: el producto o los componentes del kit.
    for v_need in
      select (v_l->>'product_id')::uuid as product_id, (v_l->>'quantity')::numeric as qty where not v_prod.is_kit
      union all
      select k.component_id, k.quantity * (v_l->>'quantity')::numeric from public.product_kit_items k
       where v_prod.is_kit and k.kit_id = (v_l->>'product_id')::uuid
      order by 1
    loop
      v_stock := null;
      select quantity into v_stock from public.inventory_stock where warehouse_id = v_wh and product_id = v_need.product_id for update;
      v_stock := coalesce(v_stock, 0);
      v_take := case when coalesce(v_set.allow_negative_stock, false) then v_need.qty else least(v_need.qty, greatest(v_stock, 0)) end;
      if v_take < v_need.qty then
        v_warn := v_warn || jsonb_build_object('tipo', 'faltante', 'producto_id', v_need.product_id,
          'codigo', (select code from public.products where id = v_need.product_id),
          'producto', (select name from public.products where id = v_need.product_id),
          'vendido', v_need.qty, 'existencia', greatest(v_stock, 0), 'faltante', v_need.qty - v_take);
      end if;
      if v_take > 0 then
        perform app.apply_movement(v_o.company_id, v_wh, v_need.product_id, -v_take, 'venta',
          null, null, 'sale_item', v_item_id, v_number, case when v_take < v_need.qty then 'Venta sin conexión con faltante' end);
      end if;
    end loop;
  end loop;

  perform app.log(v_o.company_id, 'operation', 'ventas', 'venta_sin_conexion_registrada', 'sales', v_sale_id::text,
    jsonb_build_object('numero', v_number, 'provisional', v_o.offline_number, 'total', v_total, 'turno', v_s.number,
                       'vendida', v_sold_at, 'avisos', jsonb_array_length(v_warn)), v_s.branch_id);
  return jsonb_build_object('sale_id', v_sale_id, 'number', v_number, 'total', v_total, 'warnings', v_warn);
end $$;
revoke all on function app.register_offline_sale(uuid) from public, anon, authenticated;

-- Intenta registrar y guarda el resultado (registrada o con problema) en la bandeja.
create or replace function app.try_register_offline_sale(p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_res jsonb;
  v_o   public.offline_sales;
begin
  begin
    v_res := app.register_offline_sale(p_id);
    update public.offline_sales set status = 'registrada', sale_id = (v_res->>'sale_id')::uuid, warnings = v_res->'warnings',
           error = null, attempts = attempts + 1 where id = p_id;
  exception when others then
    update public.offline_sales set status = 'con_problema', error = sqlerrm, attempts = attempts + 1 where id = p_id;
  end;
  select * into v_o from public.offline_sales where id = p_id;
  return jsonb_build_object('ok', true, 'id', v_o.id, 'status', v_o.status, 'sale_id', v_o.sale_id,
    'number', (select number from public.sales where id = v_o.sale_id), 'error', v_o.error, 'warnings', v_o.warnings);
end $$;
revoke all on function app.try_register_offline_sale(uuid) from public, anon, authenticated;

-- Recibe una venta hecha sin conexión por el cajero dueño del turno.
create or replace function public.sync_offline_sale(p_company uuid, p_sale jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_id     uuid := app.try_uuid(p_sale->>'offline_id');
  v_s      public.cash_sessions;
  v_num    text := trim(coalesce(p_sale->>'offline_number', ''));
  v_sold   timestamptz;
  v_res    jsonb;
begin
  if auth.uid() is null then raise exception 'Sesión no válida' using errcode = '28000'; end if;
  if not app.has_perm(p_company, 'pos.vender') then
    return app.deny(p_company, 'pos', 'permiso_denegado', 'No tiene permiso para vender', jsonb_build_object('sin_conexion', v_num));
  end if;
  if v_id is null or v_num !~ '^SC-[A-Za-z0-9_-]{1,40}-[0-9]{1,8}$' then
    raise exception 'Venta sin conexión no válida' using errcode = '22023';
  end if;
  if exists (select 1 from public.offline_sales where id = v_id) then
    if not exists (select 1 from public.offline_sales where id = v_id and company_id = p_company and user_id = auth.uid()) then
      raise exception 'Venta sin conexión no válida' using errcode = '22023';
    end if;
    v_res := app.try_register_offline_sale(v_id);   -- reenvío: devuelve lo guardado (o reintenta si tuvo problema)
    return v_res || jsonb_build_object('duplicate', true);
  end if;

  -- Solo el dueño del turno puede enviar ventas de ese turno.
  select * into v_s from public.cash_sessions where id = app.try_uuid(p_sale->>'session_id');
  if not found or v_s.company_id <> p_company or v_s.user_id <> auth.uid() then
    return app.deny(p_company, 'pos', 'turno_ajeno', 'La venta sin conexión no pertenece a un turno suyo', jsonb_build_object('sin_conexion', v_num));
  end if;
  if not app.can_access_branch(v_s.branch_id) then
    return app.deny(p_company, 'pos', 'acceso_sucursal_denegado', 'No tiene acceso a la sucursal del turno', jsonb_build_object('sin_conexion', v_num));
  end if;
  v_sold := coalesce((p_sale->>'sold_at')::timestamptz, now());
  if v_sold > now() + interval '10 minutes' then v_sold := now(); end if;

  if exists (select 1 from public.offline_sales where company_id = p_company and offline_number = v_num) then
    raise exception 'El número provisional % ya fue usado por otra venta', v_num using errcode = '23505';
  end if;
  insert into public.offline_sales(id, company_id, branch_id, register_id, session_id, user_id, offline_number, sold_at, payload)
  values (v_id, p_company, v_s.branch_id, v_s.register_id, v_s.id, auth.uid(), v_num, v_sold, p_sale);
  return app.try_register_offline_sale(v_id);
end $$;
revoke all on function public.sync_offline_sale(uuid, jsonb) from public, anon;
grant execute on function public.sync_offline_sale(uuid, jsonb) to authenticated;

-- Un supervisor reintenta una venta con problema (p. ej., después de reactivar un producto).
create or replace function public.retry_offline_sale(p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_o public.offline_sales;
begin
  if auth.uid() is null then raise exception 'Sesión no válida' using errcode = '28000'; end if;
  select * into v_o from public.offline_sales where id = p_id;
  if not found then raise exception 'Venta sin conexión no encontrada' using errcode = 'P0002'; end if;
  if not app.has_perm(v_o.company_id, 'ventas.anular') then
    return app.deny(v_o.company_id, 'ventas', 'permiso_denegado', 'No tiene permiso para revisar ventas sin conexión', jsonb_build_object('sin_conexion', v_o.offline_number));
  end if;
  return app.try_register_offline_sale(p_id);
end $$;
revoke all on function public.retry_offline_sale(uuid) from public, anon;
grant execute on function public.retry_offline_sale(uuid) to authenticated;

-- Un supervisor marca como revisada una venta con avisos o con problema.
create or replace function public.review_offline_sale(p_id uuid, p_note text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_o public.offline_sales;
begin
  if auth.uid() is null then raise exception 'Sesión no válida' using errcode = '28000'; end if;
  select * into v_o from public.offline_sales where id = p_id for update;
  if not found then raise exception 'Venta sin conexión no encontrada' using errcode = 'P0002'; end if;
  if not app.has_perm(v_o.company_id, 'ventas.anular') then
    return app.deny(v_o.company_id, 'ventas', 'permiso_denegado', 'No tiene permiso para revisar ventas sin conexión', jsonb_build_object('sin_conexion', v_o.offline_number));
  end if;
  if v_o.reviewed_at is not null then raise exception 'Ya fue revisada' using errcode = '22023'; end if;
  if coalesce(length(trim(p_note)), 0) < 3 then raise exception 'Escriba qué se hizo (mínimo 3 letras)' using errcode = '22023'; end if;
  update public.offline_sales set reviewed_at = now(), reviewed_by = auth.uid(), review_note = trim(p_note) where id = p_id;
  perform app.log(v_o.company_id, 'operation', 'ventas', 'venta_sin_conexion_revisada', 'offline_sales', p_id::text,
    jsonb_build_object('provisional', v_o.offline_number, 'estado', v_o.status, 'nota', trim(p_note)), v_o.branch_id);
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.review_offline_sale(uuid, text) from public, anon;
grant execute on function public.review_offline_sale(uuid, text) to authenticated;

-- Copia de trabajo para vender sin conexión: catálogo con precio del cliente
-- «Público en general», IVA, existencias de la bodega principal de la sucursal,
-- promociones vigentes, formas de pago de contado y configuración.
create or replace function public.offline_snapshot(p_company uuid, p_branch uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_wh   uuid;
  v_cust public.customers;
  v_set  public.company_settings;
begin
  if auth.uid() is null then raise exception 'Sesión no válida' using errcode = '28000'; end if;
  if not app.has_perm(p_company, 'pos.vender') then raise exception 'Sin permiso' using errcode = '42501'; end if;
  if not app.can_access_branch(p_branch) then raise exception 'Sin acceso a la sucursal' using errcode = '42501'; end if;
  select w.id into v_wh from public.warehouses w where w.branch_id = p_branch and w.is_default;
  select * into v_cust from public.customers where company_id = p_company and is_default;
  select * into v_set from public.company_settings where company_id = p_company;
  return jsonb_build_object(
    'taken_at', now(),
    'offline_seq', coalesce((select jsonb_object_agg(x.register_id, x.seq) from (
       select o.register_id, max((regexp_match(o.offline_number, '-([0-9]+)$'))[1]::int) as seq
         from public.offline_sales o where o.company_id = p_company and o.branch_id = p_branch group by o.register_id) x), '{}'::jsonb),
    'customer', jsonb_build_object('id', v_cust.id, 'name', v_cust.name, 'list', v_cust.price_list_position),
    'settings', jsonb_build_object('prices_include_tax', v_set.prices_include_tax, 'tax_mode', v_set.tax_mode, 'tax_default_on', v_set.tax_default_on,
       'usd_enabled', v_set.usd_enabled, 'usd_rate', v_set.usd_rate, 'allow_negative_stock', v_set.allow_negative_stock),
    'methods', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'name', m.name, 'kind', m.kind, 'currency', m.currency,
         'requires_reference', m.requires_reference) order by m.position, m.name)
       from public.payment_methods m where m.company_id = p_company and m.status = 'activo' and m.kind not in ('credito', 'anticipo')), '[]'::jsonb),
    'products', coalesce((select jsonb_agg(jsonb_build_object(
         'id', p.id, 'code', p.code, 'name', p.name, 'unit_code', u.code, 'allow_decimals', u.allow_decimals,
         'price', coalesce((select pp.price from public.product_prices pp join public.price_lists pl on pl.id = pp.price_list_id where pp.product_id = p.id and pl.position = v_cust.price_list_position),
                           (select pp.price from public.product_prices pp join public.price_lists pl on pl.id = pp.price_list_id where pp.product_id = p.id and pl.position = 1)),
         'tax_rate', coalesce(t.rate, 0), 'is_kit', p.is_kit, 'is_service', p.is_service,
         'stock', case when p.is_service then null else coalesce((select s.quantity from public.inventory_stock s where s.product_id = p.id and s.warehouse_id = v_wh), 0) end,
         'kit', case when p.is_kit then (select jsonb_agg(jsonb_build_object('id', k.component_id, 'qty', k.quantity)) from public.product_kit_items k where k.kit_id = p.id) end,
         'barcodes', (select jsonb_agg(b.barcode) from public.product_barcodes b where b.product_id = p.id)) order by p.name)
       from public.products p
       join public.product_units u on u.id = p.unit_id
       left join public.tax_rates t on t.id = p.tax_rate_id
      where p.company_id = p_company and p.status = 'activo'), '[]'::jsonb),
    'promos', coalesce((select jsonb_agg(jsonb_build_object('product_id', pr.product_id, 'min_qty', pr.min_qty, 'promo_price', pr.promo_price, 'name', pr.name, 'ends_on', pr.ends_on))
       from public.active_promotions(p_company, (select array_agg(id) from public.products where company_id = p_company and status = 'activo'), v_cust.price_list_position) pr), '[]'::jsonb)
  );
end $$;
revoke all on function public.offline_snapshot(uuid, uuid) from public, anon;
grant execute on function public.offline_snapshot(uuid, uuid) to authenticated;
`;export{e as default};