var e=`-- =====================================================================
-- FASE 6 · DECISIONES DEL CLIENTE: IVA OPCIONAL, CÓRDOBAS Y DÓLARES, CRÉDITO
--
-- IVA (company_settings.tax_mode):
--   * 'siempre'  — toda venta lleva IVA (comportamiento anterior).
--   * 'opcional' — cada venta decide con la casilla «Cobrar IVA»; tax_default_on
--                  dice cómo aparece marcada. Sin IVA, la tasa de cada renglón es 0.
--   * 'nunca'    — ninguna venta lleva IVA.
--   app.price_lines recibe p_apply_tax; el servidor manda sobre lo que pida la venta.
--
-- Dólares (sin descuadres):
--   * Forma de pago «Efectivo dólares» (currency = 'USD', solo efectivo).
--   * El cajero indica los US$ recibidos; el servidor los convierte con el tipo de
--     cambio vigente (company_settings.usd_rate) y guarda US$, tasa y C$ en el pago.
--   * El cambio siempre se entrega en córdobas.
--   * La caja lleva dos cuentas: córdobas y dólares. Al abrir se indica el fondo de
--     cada moneda y al cerrar se cuentan por separado; cada una tiene su diferencia.
--   * Los dólares solo se reciben en ventas de caja: abonos, apartados, pagos a
--     proveedores y movimientos de finanzas siguen en córdobas.
--   * El tipo de cambio lo actualiza quien tenga «caja.tipo_cambio» o
--     «configuracion.editar» (RPC set_exchange_rate, queda en la bitácora).
--
-- Crédito (configurable por la empresa):
--   * Días y límite que se proponen al crear un cliente.
--   * Bloquear el crédito a clientes con facturas vencidas, con días de gracia.
--     Quien tenga «pos.credito_exceder_limite» puede autorizar la excepción.
--
-- Inventario: no se vende sin existencia (allow_negative_stock = false).
-- =====================================================================

-- ---------------------------------------------------------------------
-- Configuración
-- ---------------------------------------------------------------------
alter table public.company_settings
  add column tax_mode            text not null default 'siempre' check (tax_mode in ('siempre','opcional','nunca')),
  add column tax_default_on      boolean not null default true,
  add column usd_enabled         boolean not null default false,
  add column usd_rate            numeric(12,4) check (usd_rate is null or usd_rate between 1 and 1000),
  add column usd_rate_updated_at timestamptz,
  add column credit_default_days  int not null default 30 check (credit_default_days between 0 and 365),
  add column credit_default_limit numeric(14,2) not null default 0 check (credit_default_limit >= 0),
  add column credit_block_overdue boolean not null default true,
  add column credit_grace_days    int not null default 0 check (credit_grace_days between 0 and 90);

-- Decisión del cliente: no vender sin existencia.
update public.company_settings set allow_negative_stock = false where allow_negative_stock;

-- ---------------------------------------------------------------------
-- Moneda en formas de pago, pagos y caja
-- ---------------------------------------------------------------------
alter table public.payment_methods
  add column currency text not null default 'NIO' check (currency in ('NIO','USD'));
alter table public.payment_methods
  add constraint payment_methods_usd_cash check (currency = 'NIO' or kind = 'efectivo');

alter table public.sale_payments
  add column currency       text not null default 'NIO' check (currency in ('NIO','USD')),
  add column foreign_amount numeric(14,2),
  add column exchange_rate  numeric(12,4);
alter table public.sale_payments
  add constraint sale_payments_currency check (
    (currency = 'NIO' and foreign_amount is null and exchange_rate is null)
    or (currency = 'USD' and foreign_amount > 0 and exchange_rate > 0));

alter table public.cash_sessions
  add column opening_usd    numeric(14,2) not null default 0 check (opening_usd >= 0),
  add column expected_usd   numeric(14,2),
  add column counted_usd    numeric(14,2),
  add column difference_usd numeric(14,2);

alter table public.cash_movements
  add column currency text not null default 'NIO' check (currency in ('NIO','USD'));

-- El cierre también guarda lo esperado, contado y la diferencia en dólares.
create or replace function app.protect_cash_session() returns trigger
language plpgsql set search_path = '' as $f$
declare
  v_close text[] := array['status','closed_at','closed_by','expected_cash','counted_cash','difference','counted_detail','summary','notes',
                          'expected_usd','counted_usd','difference_usd'];
begin
  if tg_op = 'DELETE' then raise exception 'Los turnos no se eliminan' using errcode = '42501'; end if;
  if old.status = 'cerrado' then raise exception 'El turno ya está cerrado' using errcode = '42501'; end if;
  if (to_jsonb(new) - v_close) <> (to_jsonb(old) - v_close) then
    raise exception 'Datos de apertura del turno inmutables' using errcode = '42501';
  end if;
  return new;
end $f$;

-- Forma de pago en dólares para cada empresa (nueva y existentes).
create or replace function app.seed_sales_catalogs(p_company uuid) returns void
language plpgsql security definer set search_path = '' as $f$
begin
  insert into public.payment_methods(company_id, code, name, kind, requires_reference, position, currency) values
    (p_company, 'EFE', 'Efectivo', 'efectivo', false, 1, 'NIO'),
    (p_company, 'USD', 'Efectivo dólares', 'efectivo', false, 1, 'USD'),
    (p_company, 'TC', 'Tarjeta de crédito', 'tarjeta_credito', true, 2, 'NIO'),
    (p_company, 'TD', 'Tarjeta de débito', 'tarjeta_debito', true, 3, 'NIO'),
    (p_company, 'TRF', 'Transferencia', 'transferencia', true, 4, 'NIO'),
    (p_company, 'CHQ', 'Cheque', 'cheque', true, 5, 'NIO'),
    (p_company, 'CRE', 'Crédito', 'credito', false, 6, 'NIO'),
    (p_company, 'ANT', 'Anticipo de apartado', 'anticipo', false, 7, 'NIO')
  on conflict do nothing;
  if not exists (select 1 from public.customers where company_id = p_company and is_default) then
    insert into public.customers(company_id, code, name, tax_id, is_default) values (p_company, 'PUBLICO', 'PÚBLICO EN GENERAL', null, true);
  end if;
end $f$;

insert into public.payment_methods(company_id, code, name, kind, requires_reference, position, currency)
select c.id, 'USD', 'Efectivo dólares', 'efectivo', false, 1, 'USD' from public.companies c
on conflict (company_id, code) do nothing;

-- La moneda de una forma de pago no se cambia después de creada (los pagos guardados dependen de ella).
create or replace function app.protect_payment_method() returns trigger
language plpgsql set search_path = '' as $f$
begin
  -- Solo escrituras directas del usuario (no las de funciones del sistema, que corren como propietario).
  if current_user in ('authenticated', 'anon') and (new.kind = 'anticipo' or (tg_op = 'UPDATE' and old.kind = 'anticipo')) then
    raise exception 'La forma de pago «Anticipo de apartado» es del sistema' using errcode = '42501';
  end if;
  if tg_op = 'UPDATE' and new.currency is distinct from old.currency then
    raise exception 'La moneda de una forma de pago no se puede cambiar' using errcode = '42501';
  end if;
  return new;
end $f$;

-- Los dólares solo se reciben en ventas de caja.
create or replace function app.only_nio_method() returns trigger
language plpgsql set search_path = '' as $f$
begin
  if exists (select 1 from public.payment_methods where id = new.method_id and currency <> 'NIO') then
    raise exception 'Los dólares solo se reciben en ventas de caja; registre este pago en córdobas' using errcode = '22023';
  end if;
  return new;
end $f$;
create trigger trg_customer_payments_nio before insert on public.customer_payments for each row execute function app.only_nio_method();
create trigger trg_layaway_payments_nio before insert on public.layaway_payments for each row execute function app.only_nio_method();
create trigger trg_supplier_payments_nio before insert on public.supplier_payments for each row execute function app.only_nio_method();
create trigger trg_finance_entries_nio before insert on public.finance_entries for each row execute function app.only_nio_method();

-- ---------------------------------------------------------------------
-- Permiso y RPC del tipo de cambio
-- ---------------------------------------------------------------------
insert into public.permissions(code, module, description, sort_order)
values ('caja.tipo_cambio', 'caja', 'Actualizar el tipo de cambio del dólar', 409)
on conflict do nothing;

update app.role_templates set perms = array_append(perms, 'caja.tipo_cambio')
 where code in ('admin_empresa', 'admin_sucursal', 'supervisor') and not ('caja.tipo_cambio' = any(perms));

insert into public.role_permissions(role_id, permission_code)
select r.id, 'caja.tipo_cambio' from public.roles r
 where r.code in ('superadmin', 'admin_empresa', 'admin_sucursal', 'supervisor')
on conflict do nothing;

create or replace function public.set_exchange_rate(p_company uuid, p_rate numeric) returns jsonb
language plpgsql security definer set search_path = '' as $f$
declare v_old numeric;
begin
  if auth.uid() is null then raise exception 'Sesión no válida' using errcode = '28000'; end if;
  if not (app.has_perm(p_company, 'caja.tipo_cambio') or app.has_perm(p_company, 'configuracion.editar')) then
    return app.deny(p_company, 'caja', 'permiso_denegado', 'No tiene permiso para cambiar el tipo de cambio', jsonb_build_object('tasa', p_rate));
  end if;
  if p_rate is null or round(p_rate, 4) < 1 or round(p_rate, 4) > 1000 then
    raise exception 'Tipo de cambio no válido' using errcode = '22023';
  end if;
  select usd_rate into v_old from public.company_settings where company_id = p_company for update;
  update public.company_settings set usd_rate = round(p_rate, 4), usd_rate_updated_at = now() where company_id = p_company;
  perform app.log(p_company, 'operation', 'caja', 'tipo_cambio_actualizado', 'company_settings', p_company::text,
    jsonb_build_object('anterior', v_old, 'nuevo', round(p_rate, 4)), null);
  return jsonb_build_object('ok', true, 'rate', round(p_rate, 4));
end $f$;
revoke all on function public.set_exchange_rate(uuid, numeric) from public, anon;
grant execute on function public.set_exchange_rate(uuid, numeric) to authenticated;

-- ---------------------------------------------------------------------
-- Cálculo de precios con IVA opcional (nuevo parámetro p_apply_tax)
-- ---------------------------------------------------------------------
drop function app.price_lines(uuid, jsonb, int, boolean);
create function app.price_lines(p_company uuid, p_lines jsonb, p_list_position integer, p_check_perms boolean DEFAULT true, p_apply_tax boolean DEFAULT NULL)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $f$
declare
  v_incl     boolean;
  v_def_tax  numeric;
  v_mode     text;
  v_tax_on   boolean;
  v_line     jsonb;
  v_n        int := 0;
  v_prod     record;
  v_qty      numeric;
  v_list     numeric;
  v_price    numeric;
  v_pct      numeric;
  v_gross    numeric;
  v_disc     numeric;
  v_net      numeric;
  v_rate     numeric;
  v_tax      numeric;
  v_sub      numeric;
  v_total    numeric;
  v_cost     numeric;
  v_out      jsonb := '[]'::jsonb;
  t_sub numeric := 0; t_disc numeric := 0; t_tax numeric := 0; t_total numeric := 0; t_cost numeric := 0;
begin
  select prices_include_tax, default_tax_rate, tax_mode, coalesce(p_apply_tax, tax_default_on)
    into v_incl, v_def_tax, v_mode, v_tax_on from public.company_settings where company_id = p_company;
  -- IVA: «siempre» lo cobra, «nunca» no lo cobra y «opcional» lo decide la venta (casilla «Cobrar IVA»).
  v_tax_on := case v_mode when 'siempre' then true when 'nunca' then false else coalesce(v_tax_on, true) end;
  if coalesce(jsonb_typeof(p_lines), '') <> 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'La venta no tiene productos' using errcode = '22023';
  end if;
  if jsonb_array_length(p_lines) > 300 then raise exception 'Máximo 300 renglones por documento' using errcode = '22023'; end if;
  if not exists (select 1 from public.price_lists where company_id = p_company and position = p_list_position and status = 'activo') then
    raise exception 'Lista de precios no válida o inactiva' using errcode = '22023';
  end if;

  for v_line in select * from jsonb_array_elements(p_lines) loop
    v_n := v_n + 1;
    v_qty := (v_line->>'quantity')::numeric;
    if v_qty is null or v_qty <= 0 then raise exception 'Cantidad no válida en el renglón %', v_n using errcode = '22023'; end if;
    v_pct := coalesce((v_line->>'discount_pct')::numeric, 0);
    if v_pct < 0 or v_pct > 100 then raise exception 'Descuento no válido en el renglón %', v_n using errcode = '22023'; end if;
    if v_pct > 0 and p_check_perms and not app.has_perm(p_company, 'pos.descuento') then
      raise exception 'No tiene permiso para aplicar descuentos' using errcode = '42501';
    end if;

    if v_line ? 'generic' then
      if p_check_perms and not app.has_perm(p_company, 'pos.articulo_generico') then
        raise exception 'No tiene permiso para vender artículos genéricos' using errcode = '42501';
      end if;
      if coalesce(length(trim(v_line->'generic'->>'description')), 0) < 2 then raise exception 'Describa el artículo genérico' using errcode = '22023'; end if;
      v_list := round((v_line->'generic'->>'price')::numeric, 2);
      if v_list is null or v_list <= 0 then raise exception 'Precio no válido para el artículo genérico' using errcode = '22023'; end if;
      v_price := v_list;
      v_rate := coalesce((v_line->'generic'->>'tax_rate')::numeric, v_def_tax, 0);
      v_cost := 0;
      select null::uuid as id, 'GENERICO'::text as code, trim(v_line->'generic'->>'description') as name, 'UND'::text as unit_code,
             false as allow_decimals, true as generic into v_prod;
    else
      select p.id, p.code, p.name, p.status, p.is_kit, p.is_service, u.code as unit_code, u.allow_decimals, coalesce(t.rate, 0) as rate,
             coalesce(pc.avg_cost, 0) as avg_cost, false as generic
        into v_prod
        from public.products p
        join public.product_units u on u.id = p.unit_id
        left join public.tax_rates t on t.id = p.tax_rate_id
        left join public.product_costs pc on pc.product_id = p.id
       where p.id = app.try_uuid(v_line->>'product_id') and p.company_id = p_company;
      if not found then raise exception 'Producto no válido en el renglón %', v_n using errcode = '22023'; end if;
      if v_prod.status <> 'activo' then raise exception 'El producto % está inactivo', v_prod.code using errcode = '22023'; end if;
      if not v_prod.allow_decimals and v_qty <> trunc(v_qty) then
        raise exception 'El producto % se vende en % (solo cantidades enteras)', v_prod.code, v_prod.unit_code using errcode = '22023';
      end if;
      select pp.price into v_list from public.product_prices pp join public.price_lists pl on pl.id = pp.price_list_id
       where pp.product_id = v_prod.id and pl.position = p_list_position;
      if v_list is null then
        select pp.price into v_list from public.product_prices pp join public.price_lists pl on pl.id = pp.price_list_id
         where pp.product_id = v_prod.id and pl.position = 1;
      end if;
      v_list := least(v_list, app.promo_price(p_company, v_prod.id, p_list_position, v_qty));
      v_price := coalesce(round((v_line->>'unit_price')::numeric, 2), v_list);
      if v_price is null then raise exception 'El producto % no tiene precio de venta', v_prod.code using errcode = '22023'; end if;
      if v_price < 0 then raise exception 'Precio no válido para %', v_prod.code using errcode = '22023'; end if;
      if v_price is distinct from v_list and p_check_perms and not app.has_perm(p_company, 'pos.cambiar_precio') then
        raise exception 'No tiene permiso para cambiar el precio de %', v_prod.code using errcode = '42501';
      end if;
      v_list := coalesce(v_list, v_price);
      v_rate := v_prod.rate;
      v_cost := v_prod.avg_cost;
      if v_prod.is_kit then
        select coalesce(sum(k.quantity * coalesce(pc.avg_cost, 0)), 0) into v_cost
          from public.product_kit_items k left join public.product_costs pc on pc.product_id = k.component_id
         where k.kit_id = v_prod.id;
      end if;
    end if;

    if not v_tax_on then v_rate := 0; end if;
    v_gross := round(v_price * v_qty, 2);
    v_disc := round(v_gross * v_pct / 100, 2);
    v_net := v_gross - v_disc;
    if v_incl then
      v_tax := round(v_net - v_net / (1 + v_rate / 100), 2);
      v_total := v_net;
      v_sub := v_net - v_tax;
    else
      v_tax := round(v_net * v_rate / 100, 2);
      v_sub := v_net;
      v_total := v_net + v_tax;
    end if;

    v_out := v_out || jsonb_build_object(
      'line_no', v_n, 'product_id', v_prod.id, 'code', v_prod.code, 'description', v_prod.name, 'unit_code', v_prod.unit_code,
      'quantity', v_qty, 'list_price', v_list, 'unit_price', v_price, 'discount_pct', v_pct, 'discount_amount', v_disc,
      'tax_rate', v_rate, 'line_subtotal', v_sub, 'tax_amount', v_tax, 'line_total', v_total,
      'unit_cost', round(v_cost, 4), 'is_generic', coalesce(v_prod.generic, false));
    t_sub := t_sub + v_sub; t_disc := t_disc + v_disc; t_tax := t_tax + v_tax; t_total := t_total + v_total;
    t_cost := t_cost + round(v_cost * v_qty, 2);
  end loop;

  return jsonb_build_object('lines', v_out, 'subtotal', t_sub, 'discount_total', t_disc, 'tax_total', t_tax, 'total', t_total, 'cost_total', t_cost, 'tax_applied', v_tax_on);
end $f$

;
revoke all on function app.price_lines(uuid, jsonb, int, boolean, boolean) from public, anon, authenticated;

select app.patch_function('public.save_quotation(uuid, jsonb)',
$x$app.price_lines(p_company, p_q->'lines', v_list, true)$x$,
$x$app.price_lines(p_company, p_q->'lines', v_list, true, (p_q->>'apply_tax')::boolean)$x$);
select app.patch_function('public.create_layaway(uuid, jsonb)',
$x$app.price_lines(p_company, p->'lines', v_list, true)$x$,
$x$app.price_lines(p_company, p->'lines', v_list, true, (p->>'apply_tax')::boolean)$x$);

-- ---------------------------------------------------------------------
-- Venta: dólares convertidos en el servidor y bloqueo por facturas vencidas
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.create_sale(p_company uuid, p_sale jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $f$
declare
  v_req       uuid := app.try_uuid(p_sale->>'client_request_id');
  v_existing  public.sales;
  v_s         public.cash_sessions;
  v_cust      public.customers;
  v_list      int;
  v_doc_type  text := coalesce(p_sale->>'doc_type', 'ticket');
  v_calc      jsonb;
  v_total     numeric;
  v_pay       record;
  v_method    public.payment_methods;
  v_paid      numeric := 0;
  v_cash      numeric := 0;
  v_noncash   numeric := 0;
  v_change    numeric;
  v_sale_id   uuid;
  v_number    text;
  v_wh        uuid;
  v_line      jsonb;
  v_item_id   uuid;
  v_prod      record;
  v_comp      record;
  v_credit    numeric := 0;
  v_open_bal  numeric;
  v_set       public.company_settings;
  v_amount    numeric;
  v_fa        numeric;
  v_pays      jsonb := '[]'::jsonb;
  v_overdue   numeric;
begin
  if auth.uid() is null then raise exception 'Sesión no válida' using errcode = '28000'; end if;
  if not app.has_perm(p_company, 'pos.vender') then
    return app.deny(p_company, 'pos', 'permiso_denegado', 'No tiene permiso para vender', '{}'::jsonb);
  end if;
  if v_req is not null then
    select * into v_existing from public.sales where client_request_id = v_req;
    if found then
      return jsonb_build_object('ok', true, 'id', v_existing.id, 'number', v_existing.number, 'total', v_existing.total,
                                'paid', v_existing.paid_total, 'change', v_existing.change_amount, 'duplicate', true);
    end if;
  end if;

  select * into v_s from public.cash_sessions where company_id = p_company and user_id = auth.uid() and status = 'abierto' for update;
  if not found then raise exception 'Abra un turno de caja para cobrar' using errcode = 'P0001'; end if;
  if not app.can_access_branch(v_s.branch_id) then
    return app.deny(p_company, 'pos', 'acceso_sucursal_denegado', 'No tiene acceso a la sucursal del turno', '{}'::jsonb);
  end if;

  if nullif(p_sale->>'customer_id', '') is null then
    select * into v_cust from public.customers where company_id = p_company and is_default;
  else
    select * into v_cust from public.customers where id = app.try_uuid(p_sale->>'customer_id') and company_id = p_company and status = 'activo';
  end if;
  if v_cust.id is null then raise exception 'Cliente no válido' using errcode = '22023'; end if;
  if v_doc_type not in ('ticket','factura') then raise exception 'Tipo de documento no válido' using errcode = '22023'; end if;
  if v_doc_type = 'factura' and (v_cust.is_default or coalesce(trim(v_cust.tax_id), '') = '') then
    raise exception 'Para emitir factura seleccione un cliente con RUC o cédula' using errcode = '22023';
  end if;

  v_list := coalesce((p_sale->>'price_list_position')::int, v_cust.price_list_position);
  if v_list <> v_cust.price_list_position and not app.has_perm(p_company, 'pos.cambiar_precio') then
    raise exception 'No tiene permiso para vender con otra lista de precios' using errcode = '42501';
  end if;

  select * into v_set from public.company_settings where company_id = p_company;
  v_calc := app.price_lines(p_company, p_sale->'lines', v_list, true, (p_sale->>'apply_tax')::boolean);
  v_total := (v_calc->>'total')::numeric;

  -- Pagos
  if coalesce(jsonb_typeof(p_sale->'payments'), '') <> 'array' or jsonb_array_length(p_sale->'payments') = 0 then
    raise exception 'Indique la forma de pago' using errcode = '22023';
  end if;
  for v_pay in select * from jsonb_to_recordset(p_sale->'payments') as x(method_id uuid, amount numeric, reference text, foreign_amount numeric) loop
    select * into v_method from public.payment_methods where id = v_pay.method_id and company_id = p_company and status = 'activo';
    if not found then raise exception 'Forma de pago no válida' using errcode = '22023'; end if;
    if v_method.kind = 'anticipo' then raise exception 'Forma de pago no válida' using errcode = '22023'; end if;
    -- Dólares: el cajero indica los US$ recibidos y el servidor los convierte con el tipo de cambio vigente.
    v_fa := null;
    v_amount := round(v_pay.amount, 2);
    if v_method.currency = 'USD' then
      if not v_set.usd_enabled or coalesce(v_set.usd_rate, 0) <= 0 then
        raise exception 'El cobro en dólares no está habilitado o falta el tipo de cambio' using errcode = '22023';
      end if;
      v_fa := round(v_pay.foreign_amount, 2);
      if v_fa is null or v_fa <= 0 then raise exception 'Indique los dólares recibidos' using errcode = '22023'; end if;
      v_amount := round(v_fa * v_set.usd_rate, 2);
    end if;
    if v_method.kind = 'credito' then
      v_credit := v_credit + coalesce(v_amount, 0);
    end if;
    if v_amount is null or v_amount <= 0 then raise exception 'Monto de pago no válido' using errcode = '22023'; end if;
    if v_method.requires_reference and coalesce(trim(v_pay.reference), '') = '' then
      raise exception 'Indique la referencia del pago con %', v_method.name using errcode = '22023';
    end if;
    v_paid := v_paid + v_amount;
    if v_method.kind = 'efectivo' then v_cash := v_cash + v_amount; else v_noncash := v_noncash + v_amount; end if;
    v_pays := v_pays || jsonb_build_object('method_id', v_method.id, 'kind', v_method.kind, 'amount', v_amount,
      'reference', nullif(trim(v_pay.reference), ''), 'currency', v_method.currency, 'foreign_amount', v_fa,
      'exchange_rate', case when v_fa is not null then v_set.usd_rate end);
  end loop;
  if v_noncash > v_total then raise exception 'Los pagos que no son en efectivo no pueden superar el total' using errcode = '22023'; end if;
  if v_paid < v_total then raise exception 'Falta por cobrar %', v_total - v_paid using errcode = '22023'; end if;
  v_change := v_paid - v_total;
  if v_change > v_cash then raise exception 'Solo se puede dar cambio de pagos en efectivo' using errcode = '22023'; end if;

  -- Crédito: permiso, cliente identificado y límite (bloqueando al cliente para evitar carreras).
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
    -- Política de la empresa: no dar más crédito a quien tiene facturas vencidas (más los días de gracia).
    if v_set.credit_block_overdue then
      select coalesce(sum(balance), 0) into v_overdue from public.accounts_receivable
       where customer_id = v_cust.id and status = 'pendiente' and due_date + v_set.credit_grace_days < app.company_today(p_company);
      if v_overdue > 0 and not app.has_perm(p_company, 'pos.credito_exceder_limite') then
        return app.deny(p_company, 'pos', 'cliente_con_vencidos',
          format('El cliente tiene facturas vencidas por C$ %s: debe ponerse al día antes de comprar a crédito', v_overdue),
          jsonb_build_object('cliente', v_cust.name, 'credito', v_credit, 'vencido', v_overdue));
      end if;
    end if;
  end if;

  v_number := app.next_document_number(v_s.branch_id, v_doc_type);
  insert into public.sales(company_id, branch_id, register_id, session_id, customer_id, user_id, doc_type, number, price_list_position,
    customer_name, customer_tax_id, subtotal, discount_total, tax_total, total, cost_total, paid_total, change_amount, notes,
    quotation_id, client_request_id)
  values (p_company, v_s.branch_id, v_s.register_id, v_s.id, v_cust.id, auth.uid(), v_doc_type, v_number, v_list,
    v_cust.name, v_cust.tax_id, (v_calc->>'subtotal')::numeric, (v_calc->>'discount_total')::numeric, (v_calc->>'tax_total')::numeric,
    v_total, (v_calc->>'cost_total')::numeric, v_paid, v_change, nullif(trim(p_sale->>'notes'), ''),
    app.try_uuid(p_sale->>'quotation_id'), v_req)
  returning id into v_sale_id;

  insert into public.sale_payments(sale_id, company_id, method_id, kind, amount, reference, currency, foreign_amount, exchange_rate)
  select v_sale_id, p_company, x.method_id, x.kind, x.amount, x.reference, x.currency, x.foreign_amount, x.exchange_rate
    from jsonb_to_recordset(v_pays) as x(method_id uuid, kind text, amount numeric, reference text, currency text, foreign_amount numeric, exchange_rate numeric);

  if v_credit > 0 then
    insert into public.accounts_receivable(company_id, branch_id, customer_id, sale_id, number, amount, balance, due_date)
    values (p_company, v_s.branch_id, v_cust.id, v_sale_id, v_number, v_credit, v_credit, app.company_today(p_company) + v_cust.credit_days);
  end if;

  select id into v_wh from public.warehouses where branch_id = v_s.branch_id and is_default and status = 'activo';
  if v_wh is null then raise exception 'La sucursal no tiene bodega principal activa' using errcode = 'P0001'; end if;

  -- Renglones y existencias (orden por producto para bloquear siempre igual).
  for v_line in select l from jsonb_array_elements(v_calc->'lines') l order by l->>'product_id' nulls last, (l->>'line_no')::int loop
    insert into public.sale_items(sale_id, company_id, line_no, product_id, code, description, unit_code, quantity, list_price, unit_price,
      discount_pct, discount_amount, tax_rate, line_subtotal, tax_amount, line_total, unit_cost, is_generic)
    values (v_sale_id, p_company, (v_line->>'line_no')::int, app.try_uuid(v_line->>'product_id'), v_line->>'code', v_line->>'description',
      v_line->>'unit_code', (v_line->>'quantity')::numeric, (v_line->>'list_price')::numeric, (v_line->>'unit_price')::numeric,
      (v_line->>'discount_pct')::numeric, (v_line->>'discount_amount')::numeric, (v_line->>'tax_rate')::numeric,
      (v_line->>'line_subtotal')::numeric, (v_line->>'tax_amount')::numeric, (v_line->>'line_total')::numeric,
      (v_line->>'unit_cost')::numeric, (v_line->>'is_generic')::boolean)
    returning id into v_item_id;

    if (v_line->>'is_generic')::boolean then continue; end if;
    select is_kit, is_service into v_prod from public.products where id = (v_line->>'product_id')::uuid;
    if v_prod.is_service then continue; end if;
    if v_prod.is_kit then
      for v_comp in select component_id, quantity from public.product_kit_items where kit_id = (v_line->>'product_id')::uuid order by component_id loop
        perform app.apply_movement(p_company, v_wh, v_comp.component_id, -(v_comp.quantity * (v_line->>'quantity')::numeric), 'venta',
          null, null, 'sale_item', v_item_id, v_number, null);
      end loop;
    else
      perform app.apply_movement(p_company, v_wh, (v_line->>'product_id')::uuid, -((v_line->>'quantity')::numeric), 'venta',
        null, null, 'sale_item', v_item_id, v_number, null);
    end if;
  end loop;

  if app.try_uuid(p_sale->>'quotation_id') is not null then
    update public.quotations set status = 'convertida', sale_id = v_sale_id
     where id = app.try_uuid(p_sale->>'quotation_id') and company_id = p_company and status = 'vigente';
  end if;
  if app.try_uuid(p_sale->>'suspended_id') is not null then
    delete from public.suspended_sales where id = app.try_uuid(p_sale->>'suspended_id') and company_id = p_company;
  end if;

  perform app.log(p_company, 'operation', 'ventas', 'venta_registrada', 'sales', v_sale_id::text,
    jsonb_build_object('numero', v_number, 'total', v_total, 'turno', v_s.number, 'credito', v_credit), v_s.branch_id);
  return jsonb_build_object('ok', true, 'id', v_sale_id, 'number', v_number, 'total', v_total, 'paid', v_paid, 'change', v_change, 'credit', v_credit);
end $f$

;

-- ---------------------------------------------------------------------
-- Caja en dos monedas
-- ---------------------------------------------------------------------
create or replace function app.session_summary(p_session uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $f$
declare
  v_s        public.cash_sessions;
  v_methods  jsonb;
  v_cash     numeric;
  v_usd      numeric;
  v_usd_eq   numeric;
  v_change   numeric;
  v_in       numeric;
  v_out      numeric;
  v_refunds  numeric;
  v_usd_in   numeric;
  v_usd_out  numeric;
  v_sales    record;
  v_returns  record;
  v_abonos   record;
  v_prov     numeric;
  v_apart    record;
  v_fin      record;
begin
  select * into v_s from public.cash_sessions where id = p_session;
  select coalesce(jsonb_agg(jsonb_build_object('method_id', m.id, 'name', m.name, 'kind', m.kind, 'currency', m.currency,
           'amount', coalesce(x.amount, 0), 'foreign_amount', x.foreign_amount) order by m.position, m.code), '[]'::jsonb)
    into v_methods
    from public.payment_methods m
    left join (select sp.method_id, sum(sp.amount) as amount, sum(sp.foreign_amount) as foreign_amount
                 from public.sale_payments sp join public.sales s on s.id = sp.sale_id
                where s.session_id = p_session and s.status = 'completada' group by sp.method_id) x on x.method_id = m.id
   where m.company_id = v_s.company_id and (m.status = 'activo' or x.amount is not null);
  -- Efectivo en córdobas y en dólares por separado; el cambio siempre sale en córdobas.
  select coalesce(sum(sp.amount) filter (where sp.currency = 'NIO'), 0),
         coalesce(sum(sp.foreign_amount) filter (where sp.currency = 'USD'), 0),
         coalesce(sum(sp.amount) filter (where sp.currency = 'USD'), 0)
    into v_cash, v_usd, v_usd_eq
    from public.sale_payments sp join public.sales s on s.id = sp.sale_id
   where s.session_id = p_session and s.status = 'completada' and sp.kind = 'efectivo';
  select count(*) as n, coalesce(sum(total), 0) as total, coalesce(sum(change_amount), 0) as change,
         count(*) filter (where doc_type = 'factura') as invoices, coalesce(sum(cost_total), 0) as cost,
         coalesce(sum(discount_total), 0) as discounts, coalesce(sum(tax_total), 0) as taxes
    into v_sales from public.sales where session_id = p_session and status = 'completada';
  v_change := v_sales.change;
  select count(*) as n, coalesce(sum(refund_amount), 0) as total into v_returns from public.sale_returns where session_id = p_session;
  select coalesce(sum(amount) filter (where type = 'entrada' and currency = 'NIO'), 0),
         coalesce(sum(amount) filter (where type = 'salida' and currency = 'NIO'), 0),
         coalesce(sum(amount) filter (where type = 'devolucion'), 0),
         coalesce(sum(amount) filter (where type = 'entrada' and currency = 'USD'), 0),
         coalesce(sum(amount) filter (where type = 'salida' and currency = 'USD'), 0)
    into v_in, v_out, v_refunds, v_usd_in, v_usd_out from public.cash_movements where session_id = p_session;
  select count(*) as n, coalesce(sum(amount), 0) as total, coalesce(sum(amount) filter (where kind = 'efectivo'), 0) as cash
    into v_abonos from public.customer_payments where session_id = p_session and status = 'aplicado';
  select coalesce(sum(amount), 0) into v_prov from public.supplier_payments where session_id = p_session and status = 'aplicado';
  select count(*) as n, coalesce(sum(amount), 0) as total, coalesce(sum(amount) filter (where kind = 'efectivo'), 0) as cash
    into v_apart from public.layaway_payments where session_id = p_session;
  select coalesce(sum(amount) filter (where kind = 'gasto'), 0) as gastos, coalesce(sum(amount) filter (where kind = 'ingreso'), 0) as ingresos
    into v_fin from public.finance_entries where session_id = p_session and status = 'aplicado';
  return jsonb_build_object(
    'gastos_caja', v_fin.gastos, 'ingresos_caja', v_fin.ingresos,
    'apartados_count', v_apart.n, 'apartados_total', v_apart.total, 'apartados_cash', v_apart.cash,
    'pagos_proveedores', v_prov,
    'abonos_count', v_abonos.n, 'abonos_total', v_abonos.total, 'abonos_cash', v_abonos.cash,
    'opening_amount', v_s.opening_amount, 'methods', v_methods,
    'cash_sales', v_cash - v_change, 'change_given', v_change, 'entradas', v_in, 'salidas', v_out, 'devoluciones', v_refunds,
    'expected_cash', v_s.opening_amount + v_cash - v_change + v_in - v_out - v_refunds + v_abonos.cash - v_prov + v_apart.cash - v_fin.gastos + v_fin.ingresos,
    'opening_usd', v_s.opening_usd, 'usd_sales', v_usd, 'usd_sales_nio', v_usd_eq, 'usd_entradas', v_usd_in, 'usd_salidas', v_usd_out,
    'expected_usd', v_s.opening_usd + v_usd + v_usd_in - v_usd_out,
    'sales_count', v_sales.n, 'sales_total', v_sales.total, 'invoices_count', v_sales.invoices,
    'discounts', v_sales.discounts, 'taxes', v_sales.taxes, 'cost_total', v_sales.cost,
    'voided_count', (select count(*) from public.sales where session_id = p_session and status = 'anulada'),
    'returns_count', v_returns.n, 'returns_total', v_returns.total);
end $f$;
revoke all on function app.session_summary(uuid) from public, anon, authenticated;

-- Apertura con fondo en córdobas y en dólares.
drop function public.open_cash_session(uuid, numeric, uuid);
create function public.open_cash_session(p_register uuid, p_opening_amount numeric, p_department uuid default null, p_opening_usd numeric default 0)
returns jsonb language plpgsql security definer set search_path = '' as $f$
declare
  v_r      public.registers;
  v_number int;
  v_id     uuid;
begin
  if auth.uid() is null then raise exception 'Sesión no válida' using errcode = '28000'; end if;
  select * into v_r from public.registers where id = p_register;
  if not found then raise exception 'Caja no encontrada' using errcode = 'P0002'; end if;
  if not app.has_perm(v_r.company_id, 'caja.abrir') or not app.can_access_branch(v_r.branch_id) then
    return app.deny(v_r.company_id, 'caja', 'permiso_denegado', 'No tiene permiso para abrir turnos en esta caja', jsonb_build_object('caja', p_register));
  end if;
  if v_r.status <> 'activo' then raise exception 'La caja está inactiva' using errcode = '22023'; end if;
  if p_opening_amount is null or p_opening_amount < 0 then raise exception 'Fondo inicial no válido' using errcode = '22023'; end if;
  if coalesce(p_opening_usd, 0) < 0 then raise exception 'Fondo inicial en dólares no válido' using errcode = '22023'; end if;
  if p_department is not null and not exists (select 1 from public.departments where id = p_department and company_id = v_r.company_id) then
    raise exception 'Departamento no válido' using errcode = '22023';
  end if;
  -- Serializa la numeración de turnos de la empresa.
  perform 1 from public.companies where id = v_r.company_id for update;
  if exists (select 1 from public.cash_sessions where register_id = p_register and status = 'abierto') then
    raise exception 'La caja % ya tiene un turno abierto', v_r.code using errcode = '23505';
  end if;
  if exists (select 1 from public.cash_sessions where company_id = v_r.company_id and user_id = auth.uid() and status = 'abierto') then
    raise exception 'Usted ya tiene un turno abierto en otra caja' using errcode = '23505';
  end if;
  select coalesce(max(number), 0) + 1 into v_number from public.cash_sessions where company_id = v_r.company_id;
  insert into public.cash_sessions(company_id, branch_id, register_id, department_id, user_id, number, opening_amount, opening_usd)
  values (v_r.company_id, v_r.branch_id, v_r.id, p_department, auth.uid(), v_number, round(p_opening_amount, 2), round(coalesce(p_opening_usd, 0), 2))
  returning id into v_id;
  perform app.log(v_r.company_id, 'operation', 'caja', 'turno_abierto', 'cash_sessions', v_id::text,
    jsonb_build_object('turno', v_number, 'caja', v_r.code, 'fondo', p_opening_amount, 'fondo_usd', coalesce(p_opening_usd, 0)), v_r.branch_id);
  return jsonb_build_object('ok', true, 'id', v_id, 'number', v_number);
end $f$;
revoke all on function public.open_cash_session(uuid, numeric, uuid, numeric) from public, anon;
grant execute on function public.open_cash_session(uuid, numeric, uuid, numeric) to authenticated;

-- Entradas y salidas de efectivo en la moneda indicada.
drop function public.add_cash_movement(uuid, text, numeric, text);
create function public.add_cash_movement(p_session uuid, p_type text, p_amount numeric, p_reason text, p_currency text default 'NIO')
returns jsonb language plpgsql security definer set search_path = '' as $f$
declare
  v_s public.cash_sessions;
  v_expected numeric;
  v_cur text := upper(coalesce(p_currency, 'NIO'));
begin
  select * into v_s from public.cash_sessions where id = p_session for update;
  if not found then raise exception 'Turno no encontrado' using errcode = 'P0002'; end if;
  if not app.has_perm(v_s.company_id, 'caja.movimientos') or not app.can_access_branch(v_s.branch_id)
     or (v_s.user_id <> auth.uid() and not app.has_perm(v_s.company_id, 'caja.cerrar_ajena')) then
    return app.deny(v_s.company_id, 'caja', 'permiso_denegado', 'No tiene permiso para registrar entradas o salidas de efectivo', jsonb_build_object('turno', v_s.number));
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
  insert into public.cash_movements(company_id, branch_id, session_id, type, amount, reason, user_id, currency)
  values (v_s.company_id, v_s.branch_id, p_session, p_type, round(p_amount, 2), trim(p_reason), auth.uid(), v_cur);
  perform app.log(v_s.company_id, 'operation', 'caja', 'efectivo_' || p_type, 'cash_sessions', p_session::text,
    jsonb_build_object('turno', v_s.number, 'monto', p_amount, 'moneda', v_cur, 'motivo', p_reason), v_s.branch_id);
  return jsonb_build_object('ok', true);
end $f$;
revoke all on function public.add_cash_movement(uuid, text, numeric, text, text) from public, anon;
grant execute on function public.add_cash_movement(uuid, text, numeric, text, text) to authenticated;

-- Cierre: se cuentan córdobas y dólares; cada moneda tiene su diferencia.
drop function public.close_cash_session(uuid, numeric, jsonb, text);
create function public.close_cash_session(p_session uuid, p_counted_cash numeric, p_counted_detail jsonb default null, p_notes text default null,
  p_counted_usd numeric default null)
returns jsonb language plpgsql security definer set search_path = '' as $f$
declare
  v_s public.cash_sessions;
  v_sum jsonb;
  v_expected numeric;
  v_exp_usd numeric;
  v_usd numeric;
  v_usd_on boolean;
begin
  select * into v_s from public.cash_sessions where id = p_session for update;
  if not found then raise exception 'Turno no encontrado' using errcode = 'P0002'; end if;
  if not app.can_access_branch(v_s.branch_id)
     or not ((v_s.user_id = auth.uid() and app.has_perm(v_s.company_id, 'caja.cerrar')) or app.has_perm(v_s.company_id, 'caja.cerrar_ajena')) then
    return app.deny(v_s.company_id, 'caja', 'permiso_denegado', 'No tiene permiso para cerrar este turno', jsonb_build_object('turno', v_s.number));
  end if;
  if v_s.status <> 'abierto' then raise exception 'El turno ya está cerrado' using errcode = '22023'; end if;
  if p_counted_cash is null or p_counted_cash < 0 then raise exception 'Indique el efectivo contado' using errcode = '22023'; end if;
  v_sum := app.session_summary(p_session);
  v_expected := (v_sum->>'expected_cash')::numeric;
  v_exp_usd := (v_sum->>'expected_usd')::numeric;
  select usd_enabled into v_usd_on from public.company_settings where company_id = v_s.company_id;
  if p_counted_usd is null and (v_usd_on or v_exp_usd <> 0) then
    raise exception 'Indique los dólares contados (escriba 0 si no hay)' using errcode = '22023';
  end if;
  if p_counted_usd is not null and p_counted_usd < 0 then raise exception 'Dólares contados no válidos' using errcode = '22023'; end if;
  v_usd := round(coalesce(p_counted_usd, 0), 2);
  update public.cash_sessions
     set status = 'cerrado', closed_at = now(), closed_by = auth.uid(), expected_cash = v_expected,
         counted_cash = round(p_counted_cash, 2), difference = round(p_counted_cash, 2) - v_expected,
         expected_usd = v_exp_usd, counted_usd = v_usd, difference_usd = v_usd - v_exp_usd,
         counted_detail = p_counted_detail, summary = v_sum, notes = nullif(trim(p_notes), '')
   where id = p_session;
  perform app.log(v_s.company_id, 'operation', 'caja', 'turno_cerrado', 'cash_sessions', p_session::text,
    jsonb_build_object('turno', v_s.number, 'esperado', v_expected, 'contado', p_counted_cash, 'diferencia', round(p_counted_cash, 2) - v_expected,
      'esperado_usd', v_exp_usd, 'contado_usd', v_usd, 'diferencia_usd', v_usd - v_exp_usd), v_s.branch_id);
  return jsonb_build_object('ok', true, 'expected_cash', v_expected, 'difference', round(p_counted_cash, 2) - v_expected,
    'expected_usd', v_exp_usd, 'difference_usd', v_usd - v_exp_usd, 'summary', v_sum);
end $f$;
revoke all on function public.close_cash_session(uuid, numeric, jsonb, text, numeric) from public, anon;
grant execute on function public.close_cash_session(uuid, numeric, jsonb, text, numeric) to authenticated;

-- Resumen de turnos abiertos: el efectivo en dólares aparece aparte (en C$ equivalentes y en US$).
select app.patch_function('public.open_sessions_overview(uuid, uuid)',
$x$        select sp.kind, sum(sp.amount) - case when sp.kind = 'efectivo' then$x$,
$x$        select case when sp.currency = 'USD' then 'efectivo_usd' else sp.kind end as kind,
               sum(sp.amount) - case when sp.kind = 'efectivo' and sp.currency = 'NIO' then$x$);
select app.patch_function('public.open_sessions_overview(uuid, uuid)',
$x$ group by sp.kind) k)$x$,
$x$ group by 1, sp.kind, sp.currency) k)$x$);

-- ---------------------------------------------------------------------
-- Estado de crédito con la política de la empresa (para mostrarlo en caja)
-- ---------------------------------------------------------------------
create or replace function public.customer_credit(p_customer uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $f$
declare
  v_c     public.customers;
  v_set   public.company_settings;
  v_today date;
  v_r     record;
  v_block numeric;
begin
  select * into v_c from public.customers where id = p_customer;
  if not found or not (app.has_perm(v_c.company_id, 'cxc.ver') or app.has_perm(v_c.company_id, 'pos.venta_credito')) then
    raise exception 'Sin acceso' using errcode = '42501';
  end if;
  select * into v_set from public.company_settings where company_id = v_c.company_id;
  v_today := app.company_today(v_c.company_id);
  select coalesce(sum(balance), 0) as balance, coalesce(sum(balance) filter (where due_date < v_today), 0) as overdue,
         coalesce(sum(balance) filter (where due_date + v_set.credit_grace_days < v_today), 0) as blocking,
         count(*) as open_count, min(due_date) as oldest_due
    into v_r from public.accounts_receivable where customer_id = p_customer and status = 'pendiente';
  v_block := case when v_set.credit_block_overdue then v_r.blocking else 0 end;
  return jsonb_build_object('credit_limit', v_c.credit_limit, 'credit_days', v_c.credit_days, 'balance', v_r.balance,
    'available', greatest(v_c.credit_limit - v_r.balance, 0), 'overdue', v_r.overdue, 'open_count', v_r.open_count, 'oldest_due', v_r.oldest_due,
    'blocked', v_block > 0, 'blocked_amount', v_block, 'grace_days', v_set.credit_grace_days);
end $f$;

-- Entradas y salidas del panel: solo las de córdobas (las de dólares se ven en el corte de cada turno).
select app.patch_function('public.open_sessions_overview(uuid, uuid)',
$x$where session_id = any(v_ids) and type = 'entrada'), 0)$x$,
$x$where session_id = any(v_ids) and type = 'entrada' and currency = 'NIO'), 0)$x$);
select app.patch_function('public.open_sessions_overview(uuid, uuid)',
$x$where session_id = any(v_ids) and type = 'salida'), 0)$x$,
$x$where session_id = any(v_ids) and type = 'salida' and currency = 'NIO'), 0)$x$);
`;export{e as default};