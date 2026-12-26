var e=`-- =====================================================================
-- FASE 3 · PUNTO DE VENTA, CAJA, VENTAS, DEVOLUCIONES, COTIZACIONES
--          + imágenes de productos (Storage)
--
-- Reglas:
--   * Toda venta pertenece a un turno de caja abierto del usuario que cobra.
--   * Precios, impuestos, descuentos, costos y existencias se calculan en el
--     servidor (app.price_lines); el navegador solo muestra una vista previa.
--   * Ventas, pagos, movimientos de caja y cortes no se editan ni se borran:
--     se anulan (mismo turno) o se registran devoluciones.
--   * Totales: subtotal (sin impuesto, después de descuento) + impuesto = total.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Utilidades
-- ---------------------------------------------------------------------
create or replace function app.try_uuid(p text) returns uuid
language plpgsql immutable set search_path = '' as $$
begin
  return p::uuid;
exception when others then
  return null;
end $$;
grant execute on function app.try_uuid(text) to authenticated, anon;

-- ---------------------------------------------------------------------
-- Imágenes de productos
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('product-images', 'product-images', true, 524288, array['image/webp','image/jpeg','image/png'])
on conflict (id) do update set public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- Ruta: <company_id>/<product_id>-<marca de tiempo>.webp ; solo quien edita productos de esa empresa.
create policy product_images_select on storage.objects for select to authenticated
  using (bucket_id = 'product-images' and app.is_member(app.try_uuid((storage.foldername(name))[1])));
create policy product_images_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'product-images' and app.has_perm(app.try_uuid((storage.foldername(name))[1]), 'productos.editar'));
create policy product_images_update on storage.objects for update to authenticated
  using (bucket_id = 'product-images' and app.has_perm(app.try_uuid((storage.foldername(name))[1]), 'productos.editar'))
  with check (bucket_id = 'product-images' and app.has_perm(app.try_uuid((storage.foldername(name))[1]), 'productos.editar'));
create policy product_images_delete on storage.objects for delete to authenticated
  using (bucket_id = 'product-images' and app.has_perm(app.try_uuid((storage.foldername(name))[1]), 'productos.editar'));

-- save_product ya no borra la imagen cuando el formulario no la envía
-- (la imagen se administra con set_product_image).
do $$
declare
  v_src text := pg_get_functiondef('public.save_product(uuid, jsonb)'::regprocedure);
  v_old text := $x$image_url = nullif(p->>'image_url', '')$x$;
begin
  if position(v_old in v_src) = 0 then raise exception 'save_product: no se encontró la asignación de image_url'; end if;
  execute replace(v_src, v_old, $x$image_url = case when p ? 'image_url' then nullif(p->>'image_url', '') else image_url end$x$);
end $$;

create or replace function public.set_product_image(p_product uuid, p_path text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_p public.products;
begin
  select * into v_p from public.products where id = p_product for update;
  if not found then raise exception 'Producto no encontrado' using errcode = 'P0002'; end if;
  if not app.has_perm(v_p.company_id, 'productos.editar') then
    return app.deny(v_p.company_id, 'productos', 'permiso_denegado', 'No tiene permiso para cambiar la imagen del producto', jsonb_build_object('producto', p_product));
  end if;
  if p_path is not null and p_path !~ ('^' || v_p.company_id::text || '/[A-Za-z0-9_-]{1,80}\\.(webp|jpg|jpeg|png)$') then
    raise exception 'Ruta de imagen no válida' using errcode = '22023';
  end if;
  update public.products set image_url = p_path where id = p_product;
  return jsonb_build_object('ok', true, 'previous', v_p.image_url);
end $$;

-- ---------------------------------------------------------------------
-- Numeración: turnos no usan document_sequences (número correlativo por empresa)
-- ---------------------------------------------------------------------

-- ---------------------------------------------------------------------
-- Formas de pago y clientes
-- ---------------------------------------------------------------------
create table public.payment_methods (
  id                 uuid primary key default gen_random_uuid(),
  company_id         uuid not null references public.companies(id) on delete cascade,
  code               text not null check (code ~ '^[A-Z0-9]{1,10}$'),
  name               text not null check (length(trim(name)) between 2 and 60),
  kind               text not null check (kind in ('efectivo','tarjeta_credito','tarjeta_debito','transferencia','cheque','credito','otro')),
  requires_reference boolean not null default false,
  position           smallint not null default 10,
  status             text not null default 'activo' check (status in ('activo','inactivo')),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  unique (company_id, code)
);

create table public.customers (
  id                  uuid primary key default gen_random_uuid(),
  company_id          uuid not null references public.companies(id) on delete restrict,
  code                text check (code ~ '^[A-Za-z0-9_-]{1,20}$'),
  name                text not null check (length(trim(name)) between 2 and 150),
  legal_name          text,
  tax_id              text,
  phone               text,
  email               text,
  address             text,
  price_list_position smallint not null default 1 check (price_list_position between 1 and 5),
  credit_limit        numeric(14,2) not null default 0 check (credit_limit >= 0),
  credit_days         int not null default 0 check (credit_days between 0 and 365),
  is_default          boolean not null default false,
  notes               text,
  status              text not null default 'activo' check (status in ('activo','inactivo')),
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);
create unique index ux_customers_default on public.customers(company_id) where is_default;
create unique index ux_customers_code on public.customers(company_id, code) where code is not null;
create index ix_customers_name on public.customers(company_id, lower(name));

create or replace function app.protect_customer() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    if old.is_default and (new.status <> 'activo' or not new.is_default) then
      raise exception 'El cliente «Público en general» no se puede desactivar' using errcode = '42501';
    end if;
    if (new.credit_limit is distinct from old.credit_limit or new.credit_days is distinct from old.credit_days)
       and auth.uid() is not null and not app.has_perm(new.company_id, 'clientes.limite_credito') then
      raise exception 'No tiene permiso para modificar el crédito del cliente' using errcode = '42501';
    end if;
  elsif (new.credit_limit > 0 or new.credit_days > 0) and auth.uid() is not null and not app.has_perm(new.company_id, 'clientes.limite_credito') then
    raise exception 'No tiene permiso para asignar crédito al cliente' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger trg_customers_protect before insert or update on public.customers
  for each row execute function app.protect_customer();

-- ---------------------------------------------------------------------
-- Turnos y movimientos de caja
-- ---------------------------------------------------------------------
create table public.cash_sessions (
  id              uuid primary key default gen_random_uuid(),
  company_id      uuid not null references public.companies(id) on delete restrict,
  branch_id       uuid not null references public.branches(id) on delete restrict,
  register_id     uuid not null references public.registers(id) on delete restrict,
  department_id   uuid references public.departments(id),
  user_id         uuid not null,
  number          int not null,
  opening_amount  numeric(14,2) not null default 0 check (opening_amount >= 0),
  status          text not null default 'abierto' check (status in ('abierto','cerrado')),
  opened_at       timestamptz not null default now(),
  closed_at       timestamptz,
  closed_by       uuid,
  expected_cash   numeric(14,2),
  counted_cash    numeric(14,2),
  difference      numeric(14,2),
  counted_detail  jsonb,
  summary         jsonb,
  notes           text,
  unique (company_id, number)
);
create unique index ux_session_register_open on public.cash_sessions(register_id) where status = 'abierto';
create unique index ux_session_user_open on public.cash_sessions(company_id, user_id) where status = 'abierto';
create index ix_sessions_company_date on public.cash_sessions(company_id, opened_at desc);

create table public.cash_movements (
  id          bigint generated always as identity primary key,
  company_id  uuid not null references public.companies(id) on delete restrict,
  branch_id   uuid not null references public.branches(id) on delete restrict,
  session_id  uuid not null references public.cash_sessions(id) on delete restrict,
  type        text not null check (type in ('entrada','salida','devolucion')),
  amount      numeric(14,2) not null check (amount > 0),
  reason      text not null check (length(trim(reason)) between 3 and 300),
  ref_id      uuid,
  user_id     uuid,
  created_at  timestamptz not null default now()
);
create index ix_cash_movs_session on public.cash_movements(session_id);

-- ---------------------------------------------------------------------
-- Ventas
-- ---------------------------------------------------------------------
create table public.sales (
  id                  uuid primary key default gen_random_uuid(),
  company_id          uuid not null references public.companies(id) on delete restrict,
  branch_id           uuid not null references public.branches(id) on delete restrict,
  register_id         uuid not null references public.registers(id) on delete restrict,
  session_id          uuid not null references public.cash_sessions(id) on delete restrict,
  customer_id         uuid not null references public.customers(id) on delete restrict,
  user_id             uuid not null,
  doc_type            text not null check (doc_type in ('ticket','factura')),
  number              text not null,
  status              text not null default 'completada' check (status in ('completada','anulada')),
  price_list_position smallint not null default 1,
  customer_name       text not null,
  customer_tax_id     text,
  subtotal            numeric(14,2) not null,
  discount_total      numeric(14,2) not null default 0,
  tax_total           numeric(14,2) not null default 0,
  total               numeric(14,2) not null check (total >= 0),
  cost_total          numeric(14,2) not null default 0,
  paid_total          numeric(14,2) not null,
  change_amount       numeric(14,2) not null default 0 check (change_amount >= 0),
  notes               text,
  quotation_id        uuid,
  client_request_id   uuid unique,
  created_at          timestamptz not null default now(),
  voided_by           uuid,
  voided_at           timestamptz,
  void_reason         text,
  unique (branch_id, doc_type, number),
  check (subtotal + tax_total = total)
);
create index ix_sales_company_date on public.sales(company_id, created_at desc);
create index ix_sales_session on public.sales(session_id);
create index ix_sales_customer on public.sales(customer_id);

create table public.sale_items (
  id              uuid primary key default gen_random_uuid(),
  sale_id         uuid not null references public.sales(id) on delete restrict,
  company_id      uuid not null references public.companies(id) on delete restrict,
  line_no         smallint not null,
  product_id      uuid references public.products(id) on delete restrict,
  code            text,
  description     text not null,
  unit_code       text,
  quantity        numeric(14,3) not null check (quantity > 0),
  list_price      numeric(14,2) not null,
  unit_price      numeric(14,2) not null check (unit_price >= 0),
  discount_pct    numeric(6,3) not null default 0,
  discount_amount numeric(14,2) not null default 0 check (discount_amount >= 0),
  tax_rate        numeric(6,3) not null default 0,
  line_subtotal   numeric(14,2) not null,
  tax_amount      numeric(14,2) not null default 0,
  line_total      numeric(14,2) not null,
  unit_cost       numeric(14,4) not null default 0,
  is_generic      boolean not null default false,
  returned_qty    numeric(14,3) not null default 0 check (returned_qty >= 0 and returned_qty <= quantity),
  unique (sale_id, line_no)
);
create index ix_sale_items_product on public.sale_items(product_id);

create table public.sale_payments (
  id          uuid primary key default gen_random_uuid(),
  sale_id     uuid not null references public.sales(id) on delete restrict,
  company_id  uuid not null references public.companies(id) on delete restrict,
  method_id   uuid not null references public.payment_methods(id),
  kind        text not null,
  amount      numeric(14,2) not null check (amount > 0),
  reference   text,
  created_at  timestamptz not null default now()
);
create index ix_sale_payments_sale on public.sale_payments(sale_id);

create table public.sale_returns (
  id                uuid primary key default gen_random_uuid(),
  company_id        uuid not null references public.companies(id) on delete restrict,
  branch_id         uuid not null references public.branches(id) on delete restrict,
  sale_id           uuid not null references public.sales(id) on delete restrict,
  session_id        uuid not null references public.cash_sessions(id) on delete restrict,
  number            text not null,
  reason            text not null check (length(trim(reason)) between 3 and 300),
  restock           boolean not null default true,
  refund_amount     numeric(14,2) not null check (refund_amount >= 0),
  user_id           uuid,
  client_request_id uuid unique,
  created_at        timestamptz not null default now(),
  unique (branch_id, number)
);
create index ix_returns_sale on public.sale_returns(sale_id);

create table public.sale_return_items (
  return_id     uuid not null references public.sale_returns(id) on delete restrict,
  sale_item_id  uuid not null references public.sale_items(id) on delete restrict,
  company_id    uuid not null references public.companies(id) on delete restrict,
  quantity      numeric(14,3) not null check (quantity > 0),
  amount        numeric(14,2) not null,
  primary key (return_id, sale_item_id)
);

create table public.quotations (
  id              uuid primary key default gen_random_uuid(),
  company_id      uuid not null references public.companies(id) on delete restrict,
  branch_id       uuid not null references public.branches(id) on delete restrict,
  number          text not null,
  customer_id     uuid not null references public.customers(id),
  customer_name   text not null,
  price_list_position smallint not null default 1,
  items           jsonb not null,
  subtotal        numeric(14,2) not null,
  discount_total  numeric(14,2) not null default 0,
  tax_total       numeric(14,2) not null default 0,
  total           numeric(14,2) not null,
  valid_until     date not null,
  status          text not null default 'vigente' check (status in ('vigente','convertida','anulada')),
  notes           text,
  user_id         uuid,
  sale_id         uuid references public.sales(id),
  created_at      timestamptz not null default now(),
  unique (branch_id, number)
);
create index ix_quotations_company on public.quotations(company_id, created_at desc);

create table public.suspended_sales (
  id          uuid primary key default gen_random_uuid(),
  company_id  uuid not null references public.companies(id) on delete cascade,
  branch_id   uuid not null references public.branches(id) on delete cascade,
  user_id     uuid not null default auth.uid(),
  customer_id uuid references public.customers(id),
  label       text check (label is null or length(label) <= 80),
  cart        jsonb not null check (jsonb_typeof(cart) = 'object'),
  total       numeric(14,2) not null default 0,
  created_at  timestamptz not null default now()
);
create index ix_suspended_branch on public.suspended_sales(branch_id, created_at);

-- ---------------------------------------------------------------------
-- Integridad e inmutabilidad
-- ---------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['payment_methods','customers'] loop
    execute format('create trigger trg_%1$s_updated before update on public.%1$I for each row execute function app.set_updated_at()', t);
    execute format('create trigger trg_%1$s_company before update on public.%1$I for each row execute function app.forbid_company_change()', t);
  end loop;
end $$;
create trigger trg_suspended_branch before insert or update on public.suspended_sales
  for each row execute function app.check_branch_company();

create trigger trg_cash_movs_immutable before update or delete on public.cash_movements for each row execute function app.immutable_row();
create trigger trg_sale_payments_immutable before update or delete on public.sale_payments for each row execute function app.immutable_row();
-- La devolución se inserta con importe 0 y se fija una sola vez al terminar la RPC; después es inmutable.
create or replace function app.protect_sale_return() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then raise exception 'Las devoluciones no se pueden eliminar' using errcode = '42501'; end if;
  if old.refund_amount <> 0 or (to_jsonb(new) - 'refund_amount') <> (to_jsonb(old) - 'refund_amount') then
    raise exception 'Las devoluciones no se pueden modificar' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger trg_sale_returns_immutable before update or delete on public.sale_returns for each row execute function app.protect_sale_return();
create trigger trg_sale_return_items_immutable before update or delete on public.sale_return_items for each row execute function app.immutable_row();

create or replace function app.protect_sale() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then raise exception 'Las ventas no se eliminan: anúlelas' using errcode = '42501'; end if;
  if old.status = 'anulada' or new.status <> 'anulada'
     or (to_jsonb(new) - array['status','voided_by','voided_at','void_reason']) <> (to_jsonb(old) - array['status','voided_by','voided_at','void_reason']) then
    raise exception 'Venta inmutable' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger trg_sales_protect before update or delete on public.sales for each row execute function app.protect_sale();

create or replace function app.protect_sale_item() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then raise exception 'Detalle de venta inmutable' using errcode = '42501'; end if;
  if new.returned_qty < old.returned_qty
     or (to_jsonb(new) - 'returned_qty') <> (to_jsonb(old) - 'returned_qty') then
    raise exception 'Detalle de venta inmutable' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger trg_sale_items_protect before update or delete on public.sale_items for each row execute function app.protect_sale_item();

create or replace function app.protect_cash_session() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then raise exception 'Los turnos no se eliminan' using errcode = '42501'; end if;
  if old.status = 'cerrado' then raise exception 'El turno ya está cerrado' using errcode = '42501'; end if;
  if (to_jsonb(new) - array['status','closed_at','closed_by','expected_cash','counted_cash','difference','counted_detail','summary','notes'])
     <> (to_jsonb(old) - array['status','closed_at','closed_by','expected_cash','counted_cash','difference','counted_detail','summary','notes']) then
    raise exception 'Datos de apertura del turno inmutables' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger trg_cash_sessions_protect before update or delete on public.cash_sessions for each row execute function app.protect_cash_session();

create trigger trg_audit_customers after insert or update on public.customers for each row execute function app.audit_row('clientes');
create trigger trg_audit_payment_methods after insert or update on public.payment_methods for each row execute function app.audit_row('configuracion');

-- ---------------------------------------------------------------------
-- Datos iniciales por empresa
-- ---------------------------------------------------------------------
create or replace function app.seed_sales_catalogs(p_company uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.payment_methods(company_id, code, name, kind, requires_reference, position) values
    (p_company, 'EFE', 'Efectivo', 'efectivo', false, 1),
    (p_company, 'TC', 'Tarjeta de crédito', 'tarjeta_credito', true, 2),
    (p_company, 'TD', 'Tarjeta de débito', 'tarjeta_debito', true, 3),
    (p_company, 'TRF', 'Transferencia', 'transferencia', true, 4),
    (p_company, 'CHQ', 'Cheque', 'cheque', true, 5)
  on conflict do nothing;
  if not exists (select 1 from public.customers where company_id = p_company and is_default) then
    insert into public.customers(company_id, code, name, tax_id, is_default) values (p_company, 'PUBLICO', 'PÚBLICO EN GENERAL', null, true);
  end if;
end $$;
revoke all on function app.seed_sales_catalogs(uuid) from public;

create or replace function app.trg_seed_sales_catalogs() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform app.seed_sales_catalogs(new.id);
  return new;
end $$;
create trigger trg_companies_seed_sales after insert on public.companies
  for each row execute function app.trg_seed_sales_catalogs();
select app.seed_sales_catalogs(id) from public.companies;

-- ---------------------------------------------------------------------
-- Cálculo de precios (única fuente de verdad)
-- Entrada: [{product_id | generic:{description, price}, quantity, unit_price?, discount_pct?}]
-- Salida:  {lines:[...], subtotal, discount_total, tax_total, total, cost_total}
-- ---------------------------------------------------------------------
create or replace function app.price_lines(p_company uuid, p_lines jsonb, p_list_position int, p_check_perms boolean default true)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_incl     boolean;
  v_def_tax  numeric;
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
  select prices_include_tax, default_tax_rate into v_incl, v_def_tax from public.company_settings where company_id = p_company;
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

  return jsonb_build_object('lines', v_out, 'subtotal', t_sub, 'discount_total', t_disc, 'tax_total', t_tax, 'total', t_total, 'cost_total', t_cost);
end $$;
revoke all on function app.price_lines(uuid, jsonb, int, boolean) from public;

-- ---------------------------------------------------------------------
-- Resumen de turno (efectivo esperado y totales por forma de pago)
-- ---------------------------------------------------------------------
create or replace function app.session_summary(p_session uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_s        public.cash_sessions;
  v_methods  jsonb;
  v_cash     numeric;
  v_change   numeric;
  v_in       numeric;
  v_out      numeric;
  v_refunds  numeric;
  v_sales    record;
  v_returns  record;
begin
  select * into v_s from public.cash_sessions where id = p_session;
  select coalesce(jsonb_agg(jsonb_build_object('method_id', m.id, 'name', m.name, 'kind', m.kind, 'amount', coalesce(x.amount, 0)) order by m.position), '[]'::jsonb)
    into v_methods
    from public.payment_methods m
    left join (select sp.method_id, sum(sp.amount) as amount from public.sale_payments sp join public.sales s on s.id = sp.sale_id
                where s.session_id = p_session and s.status = 'completada' group by sp.method_id) x on x.method_id = m.id
   where m.company_id = v_s.company_id and (m.status = 'activo' or x.amount is not null);
  select coalesce(sum(sp.amount), 0) into v_cash from public.sale_payments sp join public.sales s on s.id = sp.sale_id
   where s.session_id = p_session and s.status = 'completada' and sp.kind = 'efectivo';
  select count(*) as n, coalesce(sum(total), 0) as total, coalesce(sum(change_amount), 0) as change,
         count(*) filter (where doc_type = 'factura') as invoices, coalesce(sum(cost_total), 0) as cost,
         coalesce(sum(discount_total), 0) as discounts, coalesce(sum(tax_total), 0) as taxes
    into v_sales from public.sales where session_id = p_session and status = 'completada';
  v_change := v_sales.change;
  select count(*) as n, coalesce(sum(refund_amount), 0) as total into v_returns from public.sale_returns where session_id = p_session;
  select coalesce(sum(amount) filter (where type = 'entrada'), 0), coalesce(sum(amount) filter (where type = 'salida'), 0),
         coalesce(sum(amount) filter (where type = 'devolucion'), 0)
    into v_in, v_out, v_refunds from public.cash_movements where session_id = p_session;
  return jsonb_build_object(
    'opening_amount', v_s.opening_amount, 'methods', v_methods,
    'cash_sales', v_cash - v_change, 'entradas', v_in, 'salidas', v_out, 'devoluciones', v_refunds,
    'expected_cash', v_s.opening_amount + v_cash - v_change + v_in - v_out - v_refunds,
    'sales_count', v_sales.n, 'sales_total', v_sales.total, 'invoices_count', v_sales.invoices,
    'discounts', v_sales.discounts, 'taxes', v_sales.taxes, 'cost_total', v_sales.cost,
    'voided_count', (select count(*) from public.sales where session_id = p_session and status = 'anulada'),
    'returns_count', v_returns.n, 'returns_total', v_returns.total);
end $$;
revoke all on function app.session_summary(uuid) from public;

-- Puede ver/operar un turno: el dueño del turno, o quien supervisa cajas en esa sucursal.
create or replace function app.can_see_session(p_session uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.cash_sessions s where s.id = p_session and app.can_access_branch(s.branch_id)
    and (s.user_id = auth.uid() or app.has_perm(s.company_id, 'caja.cerrar_ajena') or app.has_perm(s.company_id, 'ventas.ver_todas')
         or app.has_perm(s.company_id, 'reportes.ventas')))
$$;
grant execute on function app.can_see_session(uuid) to authenticated;

-- ---------------------------------------------------------------------
-- RPC: turnos de caja
-- ---------------------------------------------------------------------
create or replace function public.open_cash_session(p_register uuid, p_opening_amount numeric, p_department uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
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
  insert into public.cash_sessions(company_id, branch_id, register_id, department_id, user_id, number, opening_amount)
  values (v_r.company_id, v_r.branch_id, v_r.id, p_department, auth.uid(), v_number, round(p_opening_amount, 2))
  returning id into v_id;
  perform app.log(v_r.company_id, 'operation', 'caja', 'turno_abierto', 'cash_sessions', v_id::text,
    jsonb_build_object('turno', v_number, 'caja', v_r.code, 'fondo', p_opening_amount), v_r.branch_id);
  return jsonb_build_object('ok', true, 'id', v_id, 'number', v_number);
end $$;

create or replace function public.add_cash_movement(p_session uuid, p_type text, p_amount numeric, p_reason text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_s public.cash_sessions;
  v_expected numeric;
begin
  select * into v_s from public.cash_sessions where id = p_session for update;
  if not found then raise exception 'Turno no encontrado' using errcode = 'P0002'; end if;
  if not app.has_perm(v_s.company_id, 'caja.movimientos') or not app.can_access_branch(v_s.branch_id)
     or (v_s.user_id <> auth.uid() and not app.has_perm(v_s.company_id, 'caja.cerrar_ajena')) then
    return app.deny(v_s.company_id, 'caja', 'permiso_denegado', 'No tiene permiso para registrar entradas o salidas de efectivo', jsonb_build_object('turno', v_s.number));
  end if;
  if v_s.status <> 'abierto' then raise exception 'El turno está cerrado' using errcode = '22023'; end if;
  if p_type not in ('entrada','salida') then raise exception 'Tipo no válido' using errcode = '22023'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'Monto no válido' using errcode = '22023'; end if;
  if coalesce(length(trim(p_reason)), 0) < 3 then raise exception 'Indique el motivo' using errcode = '22023'; end if;
  if p_type = 'salida' then
    v_expected := (app.session_summary(p_session)->>'expected_cash')::numeric;
    if round(p_amount, 2) > v_expected then
      raise exception 'No hay suficiente efectivo en caja (disponible %)', v_expected using errcode = 'P0001';
    end if;
  end if;
  insert into public.cash_movements(company_id, branch_id, session_id, type, amount, reason, user_id)
  values (v_s.company_id, v_s.branch_id, p_session, p_type, round(p_amount, 2), trim(p_reason), auth.uid());
  perform app.log(v_s.company_id, 'operation', 'caja', 'efectivo_' || p_type, 'cash_sessions', p_session::text,
    jsonb_build_object('turno', v_s.number, 'monto', p_amount, 'motivo', p_reason), v_s.branch_id);
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.cash_session_summary(p_session uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.can_see_session(p_session) then raise exception 'No tiene acceso a este turno' using errcode = '42501'; end if;
  return app.session_summary(p_session);
end $$;

create or replace function public.close_cash_session(p_session uuid, p_counted_cash numeric, p_counted_detail jsonb default null, p_notes text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_s public.cash_sessions;
  v_sum jsonb;
  v_expected numeric;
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
  update public.cash_sessions
     set status = 'cerrado', closed_at = now(), closed_by = auth.uid(), expected_cash = v_expected,
         counted_cash = round(p_counted_cash, 2), difference = round(p_counted_cash, 2) - v_expected,
         counted_detail = p_counted_detail, summary = v_sum, notes = nullif(trim(p_notes), '')
   where id = p_session;
  perform app.log(v_s.company_id, 'operation', 'caja', 'turno_cerrado', 'cash_sessions', p_session::text,
    jsonb_build_object('turno', v_s.number, 'esperado', v_expected, 'contado', p_counted_cash, 'diferencia', round(p_counted_cash, 2) - v_expected), v_s.branch_id);
  return jsonb_build_object('ok', true, 'expected_cash', v_expected, 'difference', round(p_counted_cash, 2) - v_expected, 'summary', v_sum);
end $$;

-- Turnos abiertos de la sucursal y totales combinados (panel principal).
create or replace function public.open_sessions_overview(p_company uuid, p_branch uuid default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_all boolean := app.has_perm(p_company, 'caja.cerrar_ajena') or app.has_perm(p_company, 'ventas.ver_todas') or app.has_perm(p_company, 'reportes.ventas');
  v_sessions jsonb;
  v_ids uuid[];
  v_totals jsonb;
begin
  if not app.is_member(p_company) then raise exception 'Sin acceso' using errcode = '42501'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'number', s.number, 'register_code', r.code, 'register_name', r.name,
           'user_name', coalesce(nullif(pr.full_name, ''), pr.email), 'opened_at', s.opened_at, 'department', d.name, 'mine', s.user_id = auth.uid())
           order by s.opened_at), '[]'::jsonb), coalesce(array_agg(s.id), '{}')
    into v_sessions, v_ids
    from public.cash_sessions s
    join public.registers r on r.id = s.register_id
    left join public.profiles pr on pr.id = s.user_id
    left join public.departments d on d.id = s.department_id
   where s.company_id = p_company and s.status = 'abierto' and app.can_access_branch(s.branch_id)
     and (p_branch is null or s.branch_id = p_branch) and (v_all or s.user_id = auth.uid());

  select jsonb_build_object(
    'by_kind', coalesce((select jsonb_object_agg(kind, amount) from (
        select sp.kind, sum(sp.amount) - case when sp.kind = 'efectivo' then coalesce((select sum(change_amount) from public.sales where session_id = any(v_ids) and status = 'completada'), 0) else 0 end as amount
          from public.sale_payments sp join public.sales s on s.id = sp.sale_id
         where s.session_id = any(v_ids) and s.status = 'completada' group by sp.kind) k), '{}'::jsonb),
    'entradas', coalesce((select sum(amount) from public.cash_movements where session_id = any(v_ids) and type = 'entrada'), 0),
    'salidas', coalesce((select sum(amount) from public.cash_movements where session_id = any(v_ids) and type = 'salida'), 0),
    'devoluciones', coalesce((select sum(amount) from public.cash_movements where session_id = any(v_ids) and type = 'devolucion'), 0),
    'sales_count', (select count(*) from public.sales where session_id = any(v_ids) and status = 'completada'),
    'sales_total', coalesce((select sum(total) from public.sales where session_id = any(v_ids) and status = 'completada'), 0),
    'invoices_count', (select count(*) from public.sales where session_id = any(v_ids) and status = 'completada' and doc_type = 'factura'),
    'returns_count', (select count(*) from public.sale_returns where session_id = any(v_ids)),
    'opening', coalesce((select sum(opening_amount) from public.cash_sessions where id = any(v_ids)), 0)
  ) into v_totals;
  return jsonb_build_object('sessions', v_sessions, 'totals', v_totals, 'scope', case when v_all then 'todos' else 'propio' end);
end $$;

-- ---------------------------------------------------------------------
-- RPC: ventas
-- ---------------------------------------------------------------------
create or replace function public.create_sale(p_company uuid, p_sale jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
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
begin
  if auth.uid() is null then raise exception 'Sesión no válida' using errcode = '28000'; end if;
  if not app.has_perm(p_company, 'pos.vender') then
    return app.deny(p_company, 'pos', 'permiso_denegado', 'No tiene permiso para vender', '{}'::jsonb);
  end if;
  if v_req is not null then
    select * into v_existing from public.sales where client_request_id = v_req;
    if found then
      return jsonb_build_object('ok', true, 'id', v_existing.id, 'number', v_existing.number, 'total', v_existing.total,
                                'change', v_existing.change_amount, 'duplicate', true);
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

  v_calc := app.price_lines(p_company, p_sale->'lines', v_list, true);
  v_total := (v_calc->>'total')::numeric;

  -- Pagos
  if coalesce(jsonb_typeof(p_sale->'payments'), '') <> 'array' or jsonb_array_length(p_sale->'payments') = 0 then
    raise exception 'Indique la forma de pago' using errcode = '22023';
  end if;
  for v_pay in select * from jsonb_to_recordset(p_sale->'payments') as x(method_id uuid, amount numeric, reference text) loop
    select * into v_method from public.payment_methods where id = v_pay.method_id and company_id = p_company and status = 'activo';
    if not found then raise exception 'Forma de pago no válida' using errcode = '22023'; end if;
    if v_method.kind = 'credito' then
      raise exception 'Las ventas a crédito se habilitan con el módulo de clientes y crédito' using errcode = '22023';
    end if;
    if v_pay.amount is null or v_pay.amount <= 0 then raise exception 'Monto de pago no válido' using errcode = '22023'; end if;
    if v_method.requires_reference and coalesce(trim(v_pay.reference), '') = '' then
      raise exception 'Indique la referencia del pago con %', v_method.name using errcode = '22023';
    end if;
    v_paid := v_paid + round(v_pay.amount, 2);
    if v_method.kind = 'efectivo' then v_cash := v_cash + round(v_pay.amount, 2); else v_noncash := v_noncash + round(v_pay.amount, 2); end if;
  end loop;
  if v_noncash > v_total then raise exception 'Los pagos que no son en efectivo no pueden superar el total' using errcode = '22023'; end if;
  if v_paid < v_total then raise exception 'Falta por cobrar %', v_total - v_paid using errcode = '22023'; end if;
  v_change := v_paid - v_total;
  if v_change > v_cash then raise exception 'Solo se puede dar cambio de pagos en efectivo' using errcode = '22023'; end if;

  v_number := app.next_document_number(v_s.branch_id, v_doc_type);
  insert into public.sales(company_id, branch_id, register_id, session_id, customer_id, user_id, doc_type, number, price_list_position,
    customer_name, customer_tax_id, subtotal, discount_total, tax_total, total, cost_total, paid_total, change_amount, notes,
    quotation_id, client_request_id)
  values (p_company, v_s.branch_id, v_s.register_id, v_s.id, v_cust.id, auth.uid(), v_doc_type, v_number, v_list,
    v_cust.name, v_cust.tax_id, (v_calc->>'subtotal')::numeric, (v_calc->>'discount_total')::numeric, (v_calc->>'tax_total')::numeric,
    v_total, (v_calc->>'cost_total')::numeric, v_paid, v_change, nullif(trim(p_sale->>'notes'), ''),
    app.try_uuid(p_sale->>'quotation_id'), v_req)
  returning id into v_sale_id;

  insert into public.sale_payments(sale_id, company_id, method_id, kind, amount, reference)
  select v_sale_id, p_company, x.method_id, m.kind, round(x.amount, 2), nullif(trim(x.reference), '')
    from jsonb_to_recordset(p_sale->'payments') as x(method_id uuid, amount numeric, reference text)
    join public.payment_methods m on m.id = x.method_id;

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
    jsonb_build_object('numero', v_number, 'total', v_total, 'turno', v_s.number), v_s.branch_id);
  return jsonb_build_object('ok', true, 'id', v_sale_id, 'number', v_number, 'total', v_total, 'change', v_change);
end $$;

-- Anulación: solo mientras el turno de la venta sigue abierto y sin devoluciones.
create or replace function public.void_sale(p_sale uuid, p_reason text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_sale public.sales;
  v_mov  record;
begin
  select * into v_sale from public.sales where id = p_sale for update;
  if not found then raise exception 'Venta no encontrada' using errcode = 'P0002'; end if;
  if not app.has_perm(v_sale.company_id, 'ventas.anular') or not app.can_access_branch(v_sale.branch_id) then
    return app.deny(v_sale.company_id, 'ventas', 'permiso_denegado', 'No tiene permiso para anular ventas', jsonb_build_object('venta', v_sale.number));
  end if;
  if v_sale.status = 'anulada' then raise exception 'La venta ya está anulada' using errcode = '22023'; end if;
  if coalesce(length(trim(p_reason)), 0) < 5 then raise exception 'Indique el motivo de la anulación' using errcode = '22023'; end if;
  if not exists (select 1 from public.cash_sessions where id = v_sale.session_id and status = 'abierto') then
    raise exception 'El turno de esta venta ya se cerró: registre una devolución' using errcode = '22023';
  end if;
  if exists (select 1 from public.sale_returns where sale_id = p_sale) then
    raise exception 'La venta tiene devoluciones; no se puede anular' using errcode = '22023';
  end if;
  for v_mov in
    select m.warehouse_id, m.product_id, m.lot_id, m.quantity, m.unit_cost from public.inventory_movements m
     where m.ref_type = 'sale_item' and m.ref_id in (select id from public.sale_items where sale_id = p_sale)
     order by m.product_id, m.id
  loop
    perform app.apply_movement(v_sale.company_id, v_mov.warehouse_id, v_mov.product_id, -v_mov.quantity, 'anulacion', v_mov.unit_cost,
      v_mov.lot_id, 'sale', p_sale, v_sale.number, 'Anulación: ' || trim(p_reason));
  end loop;
  update public.sales set status = 'anulada', voided_by = auth.uid(), voided_at = now(), void_reason = trim(p_reason) where id = p_sale;
  perform app.log(v_sale.company_id, 'operation', 'ventas', 'venta_anulada', 'sales', p_sale::text,
    jsonb_build_object('numero', v_sale.number, 'total', v_sale.total, 'motivo', p_reason), v_sale.branch_id);
  return jsonb_build_object('ok', true);
end $$;

-- Devolución parcial o total; el reembolso sale en efectivo del turno de quien la registra.
create or replace function public.create_sale_return(p_ret jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_req     uuid := app.try_uuid(p_ret->>'client_request_id');
  v_sale    public.sales;
  v_s       public.cash_sessions;
  v_line    record;
  v_item    public.sale_items;
  v_ret_id  uuid;
  v_number  text;
  v_amount  numeric;
  v_total   numeric := 0;
  v_restock boolean := coalesce((p_ret->>'restock')::boolean, true);
  v_mov     record;
  v_ratio   numeric;
  v_existing public.sale_returns;
begin
  if v_req is not null then
    select * into v_existing from public.sale_returns where client_request_id = v_req;
    if found then return jsonb_build_object('ok', true, 'id', v_existing.id, 'number', v_existing.number, 'refund', v_existing.refund_amount, 'duplicate', true); end if;
  end if;
  select * into v_sale from public.sales where id = app.try_uuid(p_ret->>'sale_id') for update;
  if not found then raise exception 'Venta no encontrada' using errcode = 'P0002'; end if;
  if not app.has_perm(v_sale.company_id, 'devoluciones.crear') or not app.can_access_branch(v_sale.branch_id) then
    return app.deny(v_sale.company_id, 'ventas', 'permiso_denegado', 'No tiene permiso para registrar devoluciones', jsonb_build_object('venta', v_sale.number));
  end if;
  if v_sale.status <> 'completada' then raise exception 'La venta está anulada' using errcode = '22023'; end if;
  if coalesce(length(trim(p_ret->>'reason')), 0) < 3 then raise exception 'Indique el motivo de la devolución' using errcode = '22023'; end if;
  select * into v_s from public.cash_sessions where company_id = v_sale.company_id and user_id = auth.uid() and status = 'abierto' for update;
  if not found then raise exception 'Abra un turno de caja para registrar la devolución' using errcode = 'P0001'; end if;
  if v_s.branch_id <> v_sale.branch_id then raise exception 'La devolución debe registrarse en la sucursal de la venta' using errcode = '22023'; end if;
  if coalesce(jsonb_typeof(p_ret->'lines'), '') <> 'array' or jsonb_array_length(p_ret->'lines') = 0 then
    raise exception 'Indique los productos a devolver' using errcode = '22023';
  end if;

  v_number := app.next_document_number(v_sale.branch_id, 'devolucion');
  insert into public.sale_returns(company_id, branch_id, sale_id, session_id, number, reason, restock, refund_amount, user_id, client_request_id)
  values (v_sale.company_id, v_sale.branch_id, v_sale.id, v_s.id, v_number, trim(p_ret->>'reason'), v_restock, 0, auth.uid(), v_req)
  returning id into v_ret_id;

  for v_line in select * from jsonb_to_recordset(p_ret->'lines') as x(sale_item_id uuid, quantity numeric) order by sale_item_id loop
    select * into v_item from public.sale_items where id = v_line.sale_item_id and sale_id = v_sale.id for update;
    if not found then raise exception 'Renglón de venta no válido' using errcode = '22023'; end if;
    if v_line.quantity is null or v_line.quantity <= 0 or v_line.quantity > v_item.quantity - v_item.returned_qty then
      raise exception 'Cantidad a devolver no válida para % (disponible %)', v_item.description, v_item.quantity - v_item.returned_qty using errcode = '22023';
    end if;
    v_amount := case when v_line.quantity = v_item.quantity - v_item.returned_qty
                     then v_item.line_total - coalesce((select sum(ri.amount) from public.sale_return_items ri where ri.sale_item_id = v_item.id), 0)
                     else round(v_item.line_total * v_line.quantity / v_item.quantity, 2) end;
    insert into public.sale_return_items(return_id, sale_item_id, company_id, quantity, amount)
    values (v_ret_id, v_item.id, v_sale.company_id, v_line.quantity, v_amount);
    update public.sale_items set returned_qty = returned_qty + v_line.quantity where id = v_item.id;
    v_total := v_total + v_amount;

    if v_restock and not v_item.is_generic then
      v_ratio := v_line.quantity / v_item.quantity;
      -- Reingresa cada componente movido por la venta al mismo lote de donde salió (el primero).
      for v_mov in
        select m.product_id, m.warehouse_id, sum(-m.quantity) as qty, (array_agg(m.lot_id order by m.id))[1] as lot_id,
               max(m.unit_cost) as unit_cost
          from public.inventory_movements m
         where m.ref_type = 'sale_item' and m.ref_id = v_item.id and m.movement_type = 'venta'
         group by m.product_id, m.warehouse_id order by m.product_id
      loop
        perform app.apply_movement(v_sale.company_id, v_mov.warehouse_id, v_mov.product_id, round(v_mov.qty * v_ratio, 3), 'devolucion_venta',
          v_mov.unit_cost, v_mov.lot_id, 'sale_return', v_ret_id, v_number, null);
      end loop;
    end if;
  end loop;

  if v_total <= 0 then raise exception 'La devolución no tiene importe' using errcode = '22023'; end if;
  if v_total > (app.session_summary(v_s.id)->>'expected_cash')::numeric then
    raise exception 'No hay suficiente efectivo en caja para reembolsar % (registre una entrada de efectivo)', v_total using errcode = 'P0001';
  end if;
  update public.sale_returns set refund_amount = v_total where id = v_ret_id;

  insert into public.cash_movements(company_id, branch_id, session_id, type, amount, reason, ref_id, user_id)
  values (v_sale.company_id, v_sale.branch_id, v_s.id, 'devolucion', v_total, 'Devolución ' || v_number || ' de ' || v_sale.number, v_ret_id, auth.uid());

  perform app.log(v_sale.company_id, 'operation', 'ventas', 'devolucion_registrada', 'sale_returns', v_ret_id::text,
    jsonb_build_object('numero', v_number, 'venta', v_sale.number, 'reembolso', v_total, 'reingreso', v_restock), v_sale.branch_id);
  return jsonb_build_object('ok', true, 'id', v_ret_id, 'number', v_number, 'refund', v_total);
end $$;

-- ---------------------------------------------------------------------
-- RPC: cotizaciones
-- ---------------------------------------------------------------------
create or replace function public.save_quotation(p_company uuid, p_q jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_branch uuid := app.try_uuid(p_q->>'branch_id');
  v_cust   public.customers;
  v_list   int;
  v_calc   jsonb;
  v_days   int := coalesce((p_q->>'valid_days')::int, 15);
  v_number text;
  v_id     uuid;
begin
  if not app.has_perm(p_company, 'pos.cotizar') then
    return app.deny(p_company, 'pos', 'permiso_denegado', 'No tiene permiso para cotizar', '{}'::jsonb);
  end if;
  if v_branch is null or not exists (select 1 from public.branches where id = v_branch and company_id = p_company) or not app.can_access_branch(v_branch) then
    raise exception 'Sucursal no válida' using errcode = '22023';
  end if;
  if v_days < 1 or v_days > 90 then raise exception 'Vigencia no válida (1 a 90 días)' using errcode = '22023'; end if;
  if nullif(p_q->>'customer_id', '') is null then
    select * into v_cust from public.customers where company_id = p_company and is_default;
  else
    select * into v_cust from public.customers where id = app.try_uuid(p_q->>'customer_id') and company_id = p_company and status = 'activo';
  end if;
  if v_cust.id is null then raise exception 'Cliente no válido' using errcode = '22023'; end if;
  v_list := coalesce((p_q->>'price_list_position')::int, v_cust.price_list_position);
  if v_list <> v_cust.price_list_position and not app.has_perm(p_company, 'pos.cambiar_precio') then
    raise exception 'No tiene permiso para cotizar con otra lista de precios' using errcode = '42501';
  end if;
  v_calc := app.price_lines(p_company, p_q->'lines', v_list, true);
  v_number := app.next_document_number(v_branch, 'cotizacion');
  insert into public.quotations(company_id, branch_id, number, customer_id, customer_name, price_list_position, items,
    subtotal, discount_total, tax_total, total, valid_until, notes, user_id)
  values (p_company, v_branch, v_number, v_cust.id, coalesce(nullif(trim(p_q->>'customer_name'), ''), v_cust.name), v_list, v_calc->'lines',
    (v_calc->>'subtotal')::numeric, (v_calc->>'discount_total')::numeric, (v_calc->>'tax_total')::numeric, (v_calc->>'total')::numeric,
    current_date + v_days, nullif(trim(p_q->>'notes'), ''), auth.uid())
  returning id into v_id;
  perform app.log(p_company, 'operation', 'ventas', 'cotizacion_guardada', 'quotations', v_id::text,
    jsonb_build_object('numero', v_number, 'total', v_calc->>'total'), v_branch);
  return jsonb_build_object('ok', true, 'id', v_id, 'number', v_number, 'total', (v_calc->>'total')::numeric);
end $$;

create or replace function public.cancel_quotation(p_quotation uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_q public.quotations;
begin
  select * into v_q from public.quotations where id = p_quotation for update;
  if not found then raise exception 'Cotización no encontrada' using errcode = 'P0002'; end if;
  if not app.has_perm(v_q.company_id, 'pos.cotizar') or not app.can_access_branch(v_q.branch_id) then
    return app.deny(v_q.company_id, 'pos', 'permiso_denegado', 'No tiene permiso para anular cotizaciones', jsonb_build_object('cotizacion', v_q.number));
  end if;
  if v_q.status <> 'vigente' then raise exception 'La cotización no está vigente' using errcode = '22023'; end if;
  update public.quotations set status = 'anulada' where id = p_quotation;
  perform app.log(v_q.company_id, 'operation', 'ventas', 'cotizacion_anulada', 'quotations', p_quotation::text, jsonb_build_object('numero', v_q.number), v_q.branch_id);
  return jsonb_build_object('ok', true);
end $$;

-- Vista previa de precios para el punto de venta (mismo cálculo que el cobro, sin guardar).
create or replace function public.preview_sale(p_company uuid, p_lines jsonb, p_list_position int default 1) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (app.has_perm(p_company, 'pos.vender') or app.has_perm(p_company, 'pos.cotizar')) then
    raise exception 'Sin permiso' using errcode = '42501';
  end if;
  return app.price_lines(p_company, p_lines, p_list_position, true);
end $$;

-- Productos para el punto de venta: precio de la lista elegida, existencia en la bodega principal e imagen.
create or replace function public.pos_products(p_company uuid, p_branch uuid, p_query text, p_list_position int default 1, p_limit int default 30)
returns table (id uuid, code text, name text, unit_code text, allow_decimals boolean, price numeric, list1_price numeric,
               tax_rate numeric, stock numeric, is_kit boolean, is_service boolean, image_url text, exact boolean)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_q  text := trim(coalesce(p_query, ''));
  v_wh uuid;
begin
  if not (app.has_perm(p_company, 'pos.vender') or app.has_perm(p_company, 'pos.cotizar') or app.has_perm(p_company, 'productos.ver')) then
    raise exception 'Sin permiso' using errcode = '42501';
  end if;
  if not app.can_access_branch(p_branch) then raise exception 'Sin acceso a la sucursal' using errcode = '42501'; end if;
  select w.id into v_wh from public.warehouses w where w.branch_id = p_branch and w.is_default;
  return query
  with hits as (
    select p.id as pid, (lower(p.code) = lower(v_q) or exists (select 1 from public.product_barcodes b where b.product_id = p.id and b.barcode = v_q)) as is_exact
      from public.products p
     where p.company_id = p_company and p.status = 'activo'
       and (v_q = '' or lower(p.code) = lower(v_q) or p.name ilike '%' || v_q || '%' or p.code ilike v_q || '%'
            or exists (select 1 from public.product_barcodes b where b.product_id = p.id and b.barcode = v_q))
  )
  select p.id, p.code, p.name, u.code, u.allow_decimals,
         coalesce((select pp.price from public.product_prices pp join public.price_lists pl on pl.id = pp.price_list_id where pp.product_id = p.id and pl.position = p_list_position),
                  (select pp.price from public.product_prices pp join public.price_lists pl on pl.id = pp.price_list_id where pp.product_id = p.id and pl.position = 1)),
         (select pp.price from public.product_prices pp join public.price_lists pl on pl.id = pp.price_list_id where pp.product_id = p.id and pl.position = 1),
         coalesce(t.rate, 0),
         case when p.is_service then null
              when p.is_kit then (select min(floor(coalesce(s.quantity, 0) / k.quantity)) from public.product_kit_items k
                                   left join public.inventory_stock s on s.product_id = k.component_id and s.warehouse_id = v_wh where k.kit_id = p.id)
              else coalesce((select s.quantity from public.inventory_stock s where s.product_id = p.id and s.warehouse_id = v_wh), 0) end,
         p.is_kit, p.is_service, p.image_url, h.is_exact
    from hits h
    join public.products p on p.id = h.pid
    join public.product_units u on u.id = p.unit_id
    left join public.tax_rates t on t.id = p.tax_rate_id
   order by h.is_exact desc, p.name
   limit least(greatest(coalesce(p_limit, 30), 1), 100);
end $$;

-- ---------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------
alter table public.payment_methods   enable row level security;
alter table public.customers         enable row level security;
alter table public.cash_sessions     enable row level security;
alter table public.cash_movements    enable row level security;
alter table public.sales             enable row level security;
alter table public.sale_items        enable row level security;
alter table public.sale_payments     enable row level security;
alter table public.sale_returns      enable row level security;
alter table public.sale_return_items enable row level security;
alter table public.quotations        enable row level security;
alter table public.suspended_sales   enable row level security;

revoke all on public.payment_methods, public.customers, public.cash_sessions, public.cash_movements, public.sales, public.sale_items,
  public.sale_payments, public.sale_returns, public.sale_return_items, public.quotations, public.suspended_sales from anon, authenticated;
grant select on public.payment_methods, public.customers, public.cash_sessions, public.cash_movements, public.sales, public.sale_items,
  public.sale_payments, public.sale_returns, public.sale_return_items, public.quotations, public.suspended_sales to authenticated;
grant insert, update on public.payment_methods, public.customers to authenticated;
grant insert, delete on public.suspended_sales to authenticated;

create policy payment_methods_select on public.payment_methods for select to authenticated using (app.is_member(company_id));
create policy payment_methods_insert on public.payment_methods for insert to authenticated with check (app.has_perm(company_id, 'configuracion.editar'));
create policy payment_methods_update on public.payment_methods for update to authenticated
  using (app.has_perm(company_id, 'configuracion.editar')) with check (app.has_perm(company_id, 'configuracion.editar'));

create policy customers_select on public.customers for select to authenticated
  using (app.has_perm(company_id, 'clientes.ver') or app.has_perm(company_id, 'pos.vender') or app.has_perm(company_id, 'pos.cotizar'));
create policy customers_insert on public.customers for insert to authenticated with check (app.has_perm(company_id, 'clientes.administrar') and not is_default);
create policy customers_update on public.customers for update to authenticated
  using (app.has_perm(company_id, 'clientes.administrar')) with check (app.has_perm(company_id, 'clientes.administrar'));

create policy cash_sessions_select on public.cash_sessions for select to authenticated using (app.can_see_session(id));
create policy cash_movements_select on public.cash_movements for select to authenticated using (app.can_see_session(session_id));

create or replace function app.can_see_sale(p_company uuid, p_branch uuid, p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select app.can_access_branch(p_branch)
     and (app.has_perm(p_company, 'ventas.ver_todas') or app.has_perm(p_company, 'reportes.ventas')
          or (p_user = auth.uid() and app.has_perm(p_company, 'ventas.ver')))
$$;
grant execute on function app.can_see_sale(uuid, uuid, uuid) to authenticated;

create policy sales_select on public.sales for select to authenticated using (app.can_see_sale(company_id, branch_id, user_id));
create policy sale_items_select on public.sale_items for select to authenticated
  using (exists (select 1 from public.sales s where s.id = sale_id and app.can_see_sale(s.company_id, s.branch_id, s.user_id)));
create policy sale_payments_select on public.sale_payments for select to authenticated
  using (exists (select 1 from public.sales s where s.id = sale_id and app.can_see_sale(s.company_id, s.branch_id, s.user_id)));
create policy sale_returns_select on public.sale_returns for select to authenticated
  using (app.can_access_branch(branch_id) and (user_id = auth.uid() or app.has_perm(company_id, 'ventas.ver_todas')
         or app.has_perm(company_id, 'reportes.ventas') or app.has_perm(company_id, 'devoluciones.autorizar')
         or exists (select 1 from public.sales s where s.id = sale_id and app.can_see_sale(s.company_id, s.branch_id, s.user_id))));
create policy sale_return_items_select on public.sale_return_items for select to authenticated
  using (exists (select 1 from public.sale_returns r where r.id = return_id));

create policy quotations_select on public.quotations for select to authenticated
  using (app.can_access_branch(branch_id) and (app.has_perm(company_id, 'pos.cotizar') or app.has_perm(company_id, 'ventas.ver')));

create policy suspended_select on public.suspended_sales for select to authenticated
  using (app.has_perm(company_id, 'pos.vender') and app.can_access_branch(branch_id));
create policy suspended_insert on public.suspended_sales for insert to authenticated
  with check (user_id = auth.uid() and (app.has_perm(company_id, 'pos.suspender') or app.has_perm(company_id, 'pos.vender'))
              and app.can_access_branch(branch_id) and octet_length(cart::text) < 200000);
create policy suspended_delete on public.suspended_sales for delete to authenticated
  using (app.has_perm(company_id, 'pos.vender') and app.can_access_branch(branch_id));

revoke all on function app.session_summary(uuid), app.price_lines(uuid, jsonb, int, boolean) from public, anon, authenticated;
revoke all on function public.set_product_image(uuid, text), public.open_cash_session(uuid, numeric, uuid),
  public.add_cash_movement(uuid, text, numeric, text), public.cash_session_summary(uuid),
  public.close_cash_session(uuid, numeric, jsonb, text), public.open_sessions_overview(uuid, uuid),
  public.create_sale(uuid, jsonb), public.void_sale(uuid, text), public.create_sale_return(jsonb),
  public.save_quotation(uuid, jsonb), public.cancel_quotation(uuid), public.preview_sale(uuid, jsonb, int),
  public.pos_products(uuid, uuid, text, int, int) from public, anon;
grant execute on function public.set_product_image(uuid, text), public.open_cash_session(uuid, numeric, uuid),
  public.add_cash_movement(uuid, text, numeric, text), public.cash_session_summary(uuid),
  public.close_cash_session(uuid, numeric, jsonb, text), public.open_sessions_overview(uuid, uuid),
  public.create_sale(uuid, jsonb), public.void_sale(uuid, text), public.create_sale_return(jsonb),
  public.save_quotation(uuid, jsonb), public.cancel_quotation(uuid), public.preview_sale(uuid, jsonb, int),
  public.pos_products(uuid, uuid, text, int, int) to authenticated;
`;export{e as default};