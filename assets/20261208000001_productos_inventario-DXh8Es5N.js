var e=`-- =====================================================================
-- FASE 2 · PRODUCTOS, INVENTARIO Y PROVEEDORES
--
-- Reglas:
--   * Las existencias (inventory_stock) y los lotes SOLO cambian mediante
--     app.apply_movement(), que siempre deja un movimiento en el kardex.
--   * Los movimientos y documentos de inventario no se editan ni se borran:
--     se anulan con un documento inverso.
--   * Bloqueo de filas en orden de producto para evitar inconsistencias y
--     deadlocks entre operaciones concurrentes.
--   * Costos en tabla separada (product_costs), visible solo con
--     productos.ver_costos.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Numeración: nuevos tipos de documento
-- ---------------------------------------------------------------------
alter table public.document_sequences drop constraint document_sequences_doc_type_check;
alter table public.document_sequences add constraint document_sequences_doc_type_check
  check (doc_type in ('ticket','factura','cotizacion','devolucion','nota_credito','recibo','compra','orden_compra',
                      'traslado','ajuste','inventario_fisico','entrada','salida'));

create or replace function app.seed_branch_sequences() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.document_sequences(company_id, branch_id, doc_type, series, prefix)
  select new.company_id, new.id, t.doc_type, 'A', t.prefix
  from (values ('ticket','T'),('factura','F'),('cotizacion','C'),('devolucion','D'),('nota_credito','NC'),
               ('recibo','R'),('compra','CP'),('orden_compra','OC'),('traslado','TR'),('ajuste','AJ'),('inventario_fisico','IF'),
               ('entrada','EN'),('salida','SA')) t(doc_type, prefix)
  on conflict do nothing;
  return new;
end $$;

insert into public.document_sequences(company_id, branch_id, doc_type, series, prefix)
select b.company_id, b.id, t.doc_type, 'A', t.prefix
from public.branches b cross join (values ('entrada','EN'),('salida','SA')) t(doc_type, prefix)
on conflict do nothing;

-- ---------------------------------------------------------------------
-- Catálogos auxiliares
-- ---------------------------------------------------------------------
create table public.product_units (
  id             uuid primary key default gen_random_uuid(),
  company_id     uuid not null references public.companies(id) on delete cascade,
  code           text not null check (code ~ '^[A-Z0-9]{1,10}$'),
  name           text not null check (length(trim(name)) between 1 and 60),
  allow_decimals boolean not null default false,
  status         text not null default 'activo' check (status in ('activo','inactivo')),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (company_id, code)
);

create table public.tax_rates (
  id          uuid primary key default gen_random_uuid(),
  company_id  uuid not null references public.companies(id) on delete cascade,
  name        text not null check (length(trim(name)) between 1 and 60),
  rate        numeric(6,3) not null check (rate between 0 and 100),
  kind        text not null default 'iva' check (kind in ('iva','exento','otro')),
  is_default  boolean not null default false,
  status      text not null default 'activo' check (status in ('activo','inactivo')),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (company_id, name)
);
create unique index ux_tax_default on public.tax_rates(company_id) where is_default;

create table public.product_categories (
  id          uuid primary key default gen_random_uuid(),
  company_id  uuid not null references public.companies(id) on delete cascade,
  parent_id   uuid references public.product_categories(id) on delete restrict,
  name        text not null check (length(trim(name)) between 1 and 80),
  status      text not null default 'activo' check (status in ('activo','inactivo')),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create unique index ux_categories_name on public.product_categories(company_id, coalesce(parent_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(name));

create table public.product_brands (
  id          uuid primary key default gen_random_uuid(),
  company_id  uuid not null references public.companies(id) on delete cascade,
  name        text not null check (length(trim(name)) between 1 and 80),
  status      text not null default 'activo' check (status in ('activo','inactivo')),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create unique index ux_brands_name on public.product_brands(company_id, lower(name));

create table public.price_lists (
  id          uuid primary key default gen_random_uuid(),
  company_id  uuid not null references public.companies(id) on delete cascade,
  position    smallint not null check (position between 1 and 5),
  name        text not null check (length(trim(name)) between 1 and 40),
  status      text not null default 'activo' check (status in ('activo','inactivo')),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (company_id, position)
);

create table public.suppliers (
  id             uuid primary key default gen_random_uuid(),
  company_id     uuid not null references public.companies(id) on delete cascade,
  code           text check (code ~ '^[A-Za-z0-9_-]{1,20}$'),
  trade_name     text not null check (length(trim(trade_name)) between 2 and 150),
  legal_name     text,
  tax_id         text,
  phone          text,
  email          text,
  address        text,
  contact_name   text,
  payment_terms_days int not null default 0 check (payment_terms_days between 0 and 365),
  notes          text,
  status         text not null default 'activo' check (status in ('activo','inactivo')),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create unique index ux_suppliers_code on public.suppliers(company_id, code) where code is not null;
create index ix_suppliers_name on public.suppliers(company_id, lower(trade_name));

-- ---------------------------------------------------------------------
-- Productos
-- ---------------------------------------------------------------------
create table public.products (
  id           uuid primary key default gen_random_uuid(),
  company_id   uuid not null references public.companies(id) on delete restrict,
  code         text not null check (code ~ '^[A-Za-z0-9._/-]{1,30}$'),
  name         text not null check (length(trim(name)) between 2 and 200),
  description  text,
  category_id  uuid references public.product_categories(id),
  brand_id     uuid references public.product_brands(id),
  unit_id      uuid not null references public.product_units(id),
  tax_rate_id  uuid references public.tax_rates(id),
  supplier_id  uuid references public.suppliers(id),
  min_stock    numeric(14,3) not null default 0 check (min_stock >= 0),
  max_stock    numeric(14,3) check (max_stock is null or max_stock >= 0),
  is_kit       boolean not null default false,
  tracks_lots  boolean not null default false,
  is_service   boolean not null default false,
  image_url    text,
  status       text not null default 'activo' check (status in ('activo','inactivo')),
  created_by   uuid,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (company_id, code),
  check (not (is_kit and tracks_lots)),
  check (not (is_service and (is_kit or tracks_lots)))
);
create index ix_products_company_name on public.products(company_id, lower(name));
create index ix_products_category on public.products(category_id);

create table public.product_costs (
  product_id  uuid primary key references public.products(id) on delete cascade,
  company_id  uuid not null references public.companies(id) on delete cascade,
  avg_cost    numeric(14,4) not null default 0 check (avg_cost >= 0),
  last_cost   numeric(14,4) not null default 0 check (last_cost >= 0),
  updated_at  timestamptz not null default now()
);

create table public.product_barcodes (
  id          uuid primary key default gen_random_uuid(),
  company_id  uuid not null references public.companies(id) on delete cascade,
  product_id  uuid not null references public.products(id) on delete cascade,
  barcode     text not null check (barcode ~ '^[A-Za-z0-9-]{3,40}$'),
  created_at  timestamptz not null default now(),
  unique (company_id, barcode)
);
create index ix_barcodes_product on public.product_barcodes(product_id);

create table public.product_prices (
  product_id     uuid not null references public.products(id) on delete cascade,
  price_list_id  uuid not null references public.price_lists(id) on delete restrict,
  company_id     uuid not null references public.companies(id) on delete cascade,
  price          numeric(14,2) not null check (price >= 0),
  updated_at     timestamptz not null default now(),
  primary key (product_id, price_list_id)
);

create table public.product_price_history (
  id             bigint generated always as identity primary key,
  company_id     uuid not null references public.companies(id) on delete cascade,
  product_id     uuid not null references public.products(id) on delete cascade,
  price_list_id  uuid not null references public.price_lists(id),
  old_price      numeric(14,2),
  new_price      numeric(14,2) not null,
  changed_by     uuid,
  changed_at     timestamptz not null default now()
);
create index ix_price_history_product on public.product_price_history(product_id, changed_at desc);

create table public.product_kit_items (
  kit_id        uuid not null references public.products(id) on delete cascade,
  component_id  uuid not null references public.products(id) on delete restrict,
  company_id    uuid not null references public.companies(id) on delete cascade,
  quantity      numeric(14,3) not null check (quantity > 0),
  primary key (kit_id, component_id),
  check (kit_id <> component_id)
);

-- ---------------------------------------------------------------------
-- Bodegas, existencias, lotes, documentos y movimientos
-- ---------------------------------------------------------------------
create table public.warehouses (
  id          uuid primary key default gen_random_uuid(),
  company_id  uuid not null references public.companies(id) on delete restrict,
  branch_id   uuid not null references public.branches(id) on delete restrict,
  code        text not null check (code ~ '^[A-Za-z0-9_-]{1,20}$'),
  name        text not null check (length(trim(name)) between 2 and 80),
  is_default  boolean not null default false,
  status      text not null default 'activo' check (status in ('activo','inactivo')),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (branch_id, code)
);
create unique index ux_warehouse_default on public.warehouses(branch_id) where is_default;

create table public.inventory_stock (
  warehouse_id  uuid not null references public.warehouses(id) on delete restrict,
  product_id    uuid not null references public.products(id) on delete restrict,
  company_id    uuid not null references public.companies(id) on delete restrict,
  branch_id     uuid not null references public.branches(id) on delete restrict,
  quantity      numeric(14,3) not null default 0,
  min_stock     numeric(14,3),
  max_stock     numeric(14,3),
  updated_at    timestamptz not null default now(),
  primary key (warehouse_id, product_id)
);
create index ix_stock_product on public.inventory_stock(product_id);
create index ix_stock_branch on public.inventory_stock(branch_id);

create table public.product_lots (
  id             uuid primary key default gen_random_uuid(),
  company_id     uuid not null references public.companies(id) on delete restrict,
  branch_id      uuid not null references public.branches(id) on delete restrict,
  warehouse_id   uuid not null references public.warehouses(id) on delete restrict,
  product_id     uuid not null references public.products(id) on delete restrict,
  lot_number     text not null check (length(trim(lot_number)) between 1 and 40),
  mfg_date       date,
  exp_date       date,
  qty_received   numeric(14,3) not null default 0,
  qty_available  numeric(14,3) not null default 0 check (qty_available >= 0),
  supplier_id    uuid references public.suppliers(id),
  created_at     timestamptz not null default now(),
  unique (warehouse_id, product_id, lot_number),
  check (exp_date is null or mfg_date is null or exp_date >= mfg_date)
);
create index ix_lots_expiry on public.product_lots(company_id, exp_date) where qty_available > 0;

create table public.inventory_documents (
  id                  uuid primary key default gen_random_uuid(),
  company_id          uuid not null references public.companies(id) on delete restrict,
  branch_id           uuid not null references public.branches(id) on delete restrict,
  warehouse_id        uuid not null references public.warehouses(id) on delete restrict,
  target_warehouse_id uuid references public.warehouses(id) on delete restrict,
  doc_type            text not null check (doc_type in ('entrada','salida','ajuste','traslado')),
  number              text not null,
  reason              text not null check (reason in ('compra_directa','inventario_inicial','devolucion_cliente','sobrante',
                                                      'merma','danado','vencido','consumo_interno','devolucion_proveedor','robo',
                                                      'correccion','inventario_fisico','traslado','otro')),
  notes               text,
  supplier_id         uuid references public.suppliers(id),
  status              text not null default 'aplicado' check (status in ('aplicado','anulado')),
  client_request_id   uuid unique,
  created_by          uuid,
  created_at          timestamptz not null default now(),
  voided_by           uuid,
  voided_at           timestamptz,
  void_reason         text,
  unique (branch_id, doc_type, number),
  check (doc_type <> 'traslado' or (target_warehouse_id is not null and target_warehouse_id <> warehouse_id))
);
create index ix_invdocs_company_date on public.inventory_documents(company_id, created_at desc);

create table public.inventory_document_items (
  id           uuid primary key default gen_random_uuid(),
  document_id  uuid not null references public.inventory_documents(id) on delete restrict,
  company_id   uuid not null references public.companies(id) on delete restrict,
  product_id   uuid not null references public.products(id) on delete restrict,
  quantity     numeric(14,3) not null check (quantity <> 0),
  unit_cost    numeric(14,4) check (unit_cost is null or unit_cost >= 0),
  lot_number   text,
  mfg_date     date,
  exp_date     date
);
create index ix_invdoc_items_doc on public.inventory_document_items(document_id);

create table public.inventory_movements (
  id              bigint generated always as identity primary key,
  company_id      uuid not null references public.companies(id) on delete restrict,
  branch_id       uuid not null references public.branches(id) on delete restrict,
  warehouse_id    uuid not null references public.warehouses(id) on delete restrict,
  product_id      uuid not null references public.products(id) on delete restrict,
  lot_id          uuid references public.product_lots(id) on delete restrict,
  movement_type   text not null check (movement_type in ('entrada','salida','ajuste','traslado_salida','traslado_entrada',
                                                         'venta','devolucion_venta','compra','devolucion_compra','anulacion')),
  quantity        numeric(14,3) not null check (quantity <> 0),
  qty_before      numeric(14,3) not null,
  qty_after       numeric(14,3) not null,
  unit_cost       numeric(14,4) not null default 0,
  ref_type        text,
  ref_id          uuid,
  document_number text,
  notes           text,
  user_id         uuid,
  created_at      timestamptz not null default now()
);
create index ix_movs_product_date on public.inventory_movements(product_id, created_at desc);
create index ix_movs_company_date on public.inventory_movements(company_id, created_at desc);
create index ix_movs_ref on public.inventory_movements(ref_type, ref_id);

create table public.inventory_sessions (
  id                      uuid primary key default gen_random_uuid(),
  company_id              uuid not null references public.companies(id) on delete restrict,
  branch_id               uuid not null references public.branches(id) on delete restrict,
  warehouse_id            uuid not null references public.warehouses(id) on delete restrict,
  number                  text not null,
  status                  text not null default 'abierto' check (status in ('abierto','aplicado','cancelado')),
  scope                   jsonb not null default '{}'::jsonb,
  notes                   text,
  created_by              uuid,
  created_at              timestamptz not null default now(),
  closed_by               uuid,
  closed_at               timestamptz,
  adjustment_document_id  uuid references public.inventory_documents(id)
);

create table public.inventory_session_items (
  session_id    uuid not null references public.inventory_sessions(id) on delete restrict,
  product_id    uuid not null references public.products(id) on delete restrict,
  company_id    uuid not null references public.companies(id) on delete restrict,
  system_qty    numeric(14,3) not null,
  counted_qty   numeric(14,3) check (counted_qty is null or counted_qty >= 0),
  counted_by    uuid,
  counted_at    timestamptz,
  primary key (session_id, product_id)
);

-- ---------------------------------------------------------------------
-- Triggers genéricos (updated_at, empresa inmutable, coherencia, auditoría)
-- ---------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['product_units','tax_rates','product_categories','product_brands','price_lists','suppliers','products','warehouses'] loop
    execute format('create trigger trg_%1$s_updated before update on public.%1$I for each row execute function app.set_updated_at()', t);
    execute format('create trigger trg_%1$s_company before update on public.%1$I for each row execute function app.forbid_company_change()', t);
  end loop;
end $$;

create trigger trg_warehouses_branch before insert or update on public.warehouses
  for each row execute function app.check_branch_company();

-- Las referencias de catálogo de un producto deben ser de su misma empresa.
create or replace function app.check_product_refs() returns trigger
language plpgsql set search_path = '' as $$
begin
  if (new.category_id is not null and not exists (select 1 from public.product_categories x where x.id = new.category_id and x.company_id = new.company_id))
  or not exists (select 1 from public.product_units x where x.id = new.unit_id and x.company_id = new.company_id)
  or (new.brand_id is not null and not exists (select 1 from public.product_brands x where x.id = new.brand_id and x.company_id = new.company_id))
  or (new.tax_rate_id is not null and not exists (select 1 from public.tax_rates x where x.id = new.tax_rate_id and x.company_id = new.company_id))
  or (new.supplier_id is not null and not exists (select 1 from public.suppliers x where x.id = new.supplier_id and x.company_id = new.company_id)) then
    raise exception 'Categoría, marca, unidad, impuesto o proveedor no pertenece a la empresa' using errcode = '23503';
  end if;
  return new;
end $$;
create trigger trg_products_refs before insert or update on public.products
  for each row execute function app.check_product_refs();

create or replace function app.check_category_parent() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.parent_id is not null then
    if new.parent_id = new.id or not exists (select 1 from public.product_categories p where p.id = new.parent_id and p.company_id = new.company_id) then
      raise exception 'Categoría superior no válida' using errcode = '23503';
    end if;
    if exists (with recursive up as (
                 select parent_id from public.product_categories where id = new.parent_id
                 union all
                 select c.parent_id from public.product_categories c join up on c.id = up.parent_id)
               select 1 from up where parent_id = new.id) then
      raise exception 'La categoría no puede ser subcategoría de sí misma' using errcode = '23514';
    end if;
  end if;
  return new;
end $$;
create trigger trg_categories_parent before insert or update on public.product_categories
  for each row execute function app.check_category_parent();

-- Movimientos y documentos inmutables.
create or replace function app.immutable_row() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'Registro histórico inmutable (%): use una anulación', tg_table_name using errcode = '42501';
end $$;
create trigger trg_movs_immutable before update or delete on public.inventory_movements
  for each row execute function app.immutable_row();
create trigger trg_movs_no_truncate before truncate on public.inventory_movements
  for each statement execute function app.immutable_row();
create trigger trg_docitems_immutable before update or delete on public.inventory_document_items
  for each row execute function app.immutable_row();

create or replace function app.protect_inventory_document() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'Los documentos de inventario no se eliminan: anúlelos' using errcode = '42501';
  end if;
  -- Solo se permite el paso aplicado -> anulado con sus datos de anulación.
  if old.status = 'anulado'
     or new.status <> 'anulado'
     or (to_jsonb(new) - array['status','voided_by','voided_at','void_reason']) <> (to_jsonb(old) - array['status','voided_by','voided_at','void_reason']) then
    raise exception 'Documento de inventario inmutable' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger trg_invdocs_protect before update or delete on public.inventory_documents
  for each row execute function app.protect_inventory_document();

-- Historial de precios automático.
create or replace function app.price_history() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' or new.price is distinct from old.price then
    insert into public.product_price_history(company_id, product_id, price_list_id, old_price, new_price, changed_by)
    values (new.company_id, new.product_id, new.price_list_id, case when tg_op = 'UPDATE' then old.price end, new.price, auth.uid());
  end if;
  return null;
end $$;
-- AFTER: un upsert que termina en actualización no deja un registro de inserción falso.
create trigger trg_prices_history after insert or update on public.product_prices
  for each row execute function app.price_history();

create trigger trg_audit_products after insert or update on public.products for each row execute function app.audit_row('productos');
create trigger trg_audit_suppliers after insert or update on public.suppliers for each row execute function app.audit_row('proveedores');
create trigger trg_audit_categories after insert or update on public.product_categories for each row execute function app.audit_row('productos');
create trigger trg_audit_units after insert or update on public.product_units for each row execute function app.audit_row('productos');
create trigger trg_audit_taxes after insert or update on public.tax_rates for each row execute function app.audit_row('productos');
create trigger trg_audit_pricelists after insert or update on public.price_lists for each row execute function app.audit_row('productos');
create trigger trg_audit_warehouses after insert or update on public.warehouses for each row execute function app.audit_row('inventario');

-- ---------------------------------------------------------------------
-- Datos iniciales por empresa y bodega por sucursal
-- ---------------------------------------------------------------------
create or replace function app.seed_company_catalogs(p_company uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.product_units(company_id, code, name, allow_decimals) values
    (p_company,'UND','Unidad',false),(p_company,'PAR','Par',false),(p_company,'CJ','Caja',false),(p_company,'PAQ','Paquete',false),
    (p_company,'BLS','Bolsa',false),(p_company,'ROL','Rollo',false),(p_company,'JGO','Juego',false),
    (p_company,'KG','Kilogramo',true),(p_company,'LB','Libra',true),(p_company,'QQ','Quintal',true),
    (p_company,'MT','Metro',true),(p_company,'PIE','Pie',true),(p_company,'VR','Vara',true),
    (p_company,'LT','Litro',true),(p_company,'GL','Galón',true),(p_company,'CUB','Cubeta',false),(p_company,'M2','Metro cuadrado',true)
  on conflict do nothing;
  insert into public.tax_rates(company_id, name, rate, kind, is_default) values
    (p_company, 'IVA 15%', 15, 'iva', true), (p_company, 'Exento', 0, 'exento', false)
  on conflict do nothing;
  insert into public.price_lists(company_id, position, name, status) values
    (p_company, 1, 'Público', 'activo'), (p_company, 2, 'Mayorista', 'activo'), (p_company, 3, 'Contratista', 'activo'),
    (p_company, 4, 'Lista 4', 'inactivo'), (p_company, 5, 'Lista 5', 'inactivo')
  on conflict do nothing;
  insert into public.product_categories(company_id, name)
  select p_company, 'General' where not exists (select 1 from public.product_categories where company_id = p_company);
end $$;

create or replace function app.trg_seed_company_catalogs() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform app.seed_company_catalogs(new.id);
  return new;
end $$;
create trigger trg_companies_seed_catalogs after insert on public.companies
  for each row execute function app.trg_seed_company_catalogs();

create or replace function app.trg_seed_branch_warehouse() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.warehouses(company_id, branch_id, code, name, is_default)
  values (new.company_id, new.id, 'PRINCIPAL', 'Bodega principal', true)
  on conflict do nothing;
  return new;
end $$;
create trigger trg_branches_seed_warehouse after insert on public.branches
  for each row execute function app.trg_seed_branch_warehouse();

-- Empresas y sucursales existentes
select app.seed_company_catalogs(id) from public.companies;
insert into public.warehouses(company_id, branch_id, code, name, is_default)
select b.company_id, b.id, 'PRINCIPAL', 'Bodega principal', true from public.branches b
on conflict do nothing;

-- ---------------------------------------------------------------------
-- Funciones de seguridad específicas
-- ---------------------------------------------------------------------
create or replace function app.can_see_products(p_company uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select app.has_perm(p_company, 'productos.ver') or app.has_perm(p_company, 'inventario.ver')
      or app.has_perm(p_company, 'pos.vender') or app.has_perm(p_company, 'compras.ver')
$$;

create or replace function app.can_see_stock(p_company uuid, p_branch uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select (app.has_perm(p_company, 'inventario.ver') or app.has_perm(p_company, 'pos.vender') or app.has_perm(p_company, 'productos.ver'))
     and app.can_access_branch(p_branch)
$$;
grant execute on function app.can_see_products(uuid), app.can_see_stock(uuid, uuid) to authenticated;

-- ---------------------------------------------------------------------
-- Núcleo de inventario
-- ---------------------------------------------------------------------

-- Aplica una cantidad (positiva = entra, negativa = sale) a una bodega.
-- Devuelve [{lot_id, qty}] con los lotes afectados (FEFO en salidas).
create or replace function app.apply_movement(
  p_company uuid, p_warehouse uuid, p_product uuid, p_qty numeric, p_type text,
  p_unit_cost numeric default null, p_lot_id uuid default null,
  p_ref_type text default null, p_ref_id uuid default null, p_doc_number text default null, p_notes text default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_branch  uuid;
  v_prod    record;
  v_stock   numeric;
  v_allow   boolean;
  v_cost    numeric;
  v_out     jsonb := '[]'::jsonb;
  v_rem     numeric;
  v_take    numeric;
  v_lot     record;
begin
  if p_qty is null or p_qty = 0 then return v_out; end if;

  select w.branch_id into v_branch from public.warehouses w where w.id = p_warehouse and w.company_id = p_company;
  if not found then raise exception 'Bodega no válida' using errcode = '22023'; end if;

  select id, code, name, is_kit, is_service, tracks_lots into v_prod
    from public.products where id = p_product and company_id = p_company;
  if not found then raise exception 'Producto no válido' using errcode = '22023'; end if;
  if v_prod.is_kit or v_prod.is_service then
    raise exception 'El producto % no maneja existencias (kit o servicio)', v_prod.code using errcode = '22023';
  end if;

  insert into public.inventory_stock(company_id, branch_id, warehouse_id, product_id)
  values (p_company, v_branch, p_warehouse, p_product) on conflict do nothing;
  select quantity into v_stock from public.inventory_stock
   where warehouse_id = p_warehouse and product_id = p_product for update;

  select allow_negative_stock into v_allow from public.company_settings where company_id = p_company;
  v_cost := coalesce(p_unit_cost, (select avg_cost from public.product_costs where product_id = p_product), 0);

  if v_prod.tracks_lots then
    if p_qty > 0 then
      if p_lot_id is null then raise exception 'Debe indicar el lote de %', v_prod.code using errcode = '22023'; end if;
      update public.product_lots set qty_available = qty_available + p_qty,
             qty_received = qty_received + case when p_type in ('entrada','compra','traslado_entrada') then p_qty else 0 end
       where id = p_lot_id and product_id = p_product and warehouse_id = p_warehouse;
      if not found then raise exception 'Lote no válido para %', v_prod.code using errcode = '22023'; end if;
      insert into public.inventory_movements(company_id, branch_id, warehouse_id, product_id, lot_id, movement_type, quantity,
        qty_before, qty_after, unit_cost, ref_type, ref_id, document_number, notes, user_id)
      values (p_company, v_branch, p_warehouse, p_product, p_lot_id, p_type, p_qty, v_stock, v_stock + p_qty, v_cost,
        p_ref_type, p_ref_id, p_doc_number, p_notes, auth.uid());
      v_out := jsonb_build_array(jsonb_build_object('lot_id', p_lot_id, 'qty', p_qty));
      v_stock := v_stock + p_qty;
    else
      v_rem := -p_qty;
      for v_lot in
        select id, qty_available from public.product_lots
         where warehouse_id = p_warehouse and product_id = p_product and qty_available > 0
           and (p_lot_id is null or id = p_lot_id)
         order by exp_date nulls last, created_at, id
         for update
      loop
        exit when v_rem <= 0;
        v_take := least(v_rem, v_lot.qty_available);
        update public.product_lots set qty_available = qty_available - v_take where id = v_lot.id;
        insert into public.inventory_movements(company_id, branch_id, warehouse_id, product_id, lot_id, movement_type, quantity,
          qty_before, qty_after, unit_cost, ref_type, ref_id, document_number, notes, user_id)
        values (p_company, v_branch, p_warehouse, p_product, v_lot.id, p_type, -v_take, v_stock, v_stock - v_take, v_cost,
          p_ref_type, p_ref_id, p_doc_number, p_notes, auth.uid());
        v_stock := v_stock - v_take;
        v_rem := v_rem - v_take;
        v_out := v_out || jsonb_build_object('lot_id', v_lot.id, 'qty', -v_take);
      end loop;
      if v_rem > 0 then
        raise exception 'Existencia insuficiente en lotes de % (%): faltan %', v_prod.code, v_prod.name, v_rem using errcode = 'P0001';
      end if;
    end if;
  else
    if v_stock + p_qty < 0 and not coalesce(v_allow, false) then
      raise exception 'Existencia insuficiente de % (%): disponible %, solicitado %', v_prod.code, v_prod.name, v_stock, -p_qty using errcode = 'P0001';
    end if;
    insert into public.inventory_movements(company_id, branch_id, warehouse_id, product_id, movement_type, quantity,
      qty_before, qty_after, unit_cost, ref_type, ref_id, document_number, notes, user_id)
    values (p_company, v_branch, p_warehouse, p_product, p_type, p_qty, v_stock, v_stock + p_qty, v_cost,
      p_ref_type, p_ref_id, p_doc_number, p_notes, auth.uid());
    v_out := jsonb_build_array(jsonb_build_object('lot_id', null, 'qty', p_qty));
    v_stock := v_stock + p_qty;
  end if;

  update public.inventory_stock set quantity = v_stock, updated_at = now()
   where warehouse_id = p_warehouse and product_id = p_product;
  return v_out;
end $$;

-- Costo promedio ponderado (se llama ANTES de aplicar la entrada).
create or replace function app.update_avg_cost(p_company uuid, p_product uuid, p_qty numeric, p_cost numeric) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_total numeric;
  v_avg   numeric;
begin
  if p_cost is null or p_qty <= 0 then return; end if;
  insert into public.product_costs(product_id, company_id) values (p_product, p_company) on conflict do nothing;
  select avg_cost into v_avg from public.product_costs where product_id = p_product for update;
  select greatest(coalesce(sum(quantity), 0), 0) into v_total from public.inventory_stock where product_id = p_product;
  update public.product_costs
     set avg_cost = round(case when v_total + p_qty = 0 then p_cost else (v_avg * v_total + p_cost * p_qty) / (v_total + p_qty) end, 4),
         last_cost = p_cost, updated_at = now()
   where product_id = p_product;
end $$;

-- Obtiene/crea un lote.
create or replace function app.get_or_create_lot(
  p_company uuid, p_warehouse uuid, p_product uuid, p_lot_number text, p_exp date, p_mfg date, p_supplier uuid default null
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
  v_branch uuid;
begin
  if coalesce(trim(p_lot_number), '') = '' then raise exception 'Número de lote obligatorio' using errcode = '22023'; end if;
  select branch_id into v_branch from public.warehouses where id = p_warehouse;
  insert into public.product_lots(company_id, branch_id, warehouse_id, product_id, lot_number, exp_date, mfg_date, supplier_id)
  values (p_company, v_branch, p_warehouse, p_product, upper(trim(p_lot_number)), p_exp, p_mfg, p_supplier)
  on conflict (warehouse_id, product_id, lot_number) do nothing
  returning id into v_id;
  if v_id is null then
    select id into v_id from public.product_lots
     where warehouse_id = p_warehouse and product_id = p_product and lot_number = upper(trim(p_lot_number));
  end if;
  return v_id;
end $$;

-- Crea y aplica un documento de inventario (sin validar permisos: lo hacen las RPC públicas).
create or replace function app.create_inventory_document(p_company uuid, p_doc jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_type     text := p_doc->>'doc_type';
  v_wh       public.warehouses;
  v_target   public.warehouses;
  v_req      uuid := nullif(p_doc->>'client_request_id', '')::uuid;
  v_existing public.inventory_documents;
  v_doc_id   uuid;
  v_number   text;
  v_line     record;
  v_prod     record;
  v_lot      uuid;
  v_moved    jsonb;
  v_part     jsonb;
  v_src_lot  public.product_lots;
  v_cost     numeric;
  v_count    int := 0;
begin
  if v_type not in ('entrada','salida','ajuste','traslado') then
    raise exception 'Tipo de documento no válido' using errcode = '22023';
  end if;

  -- Idempotencia: un reintento o doble clic devuelve el documento ya creado.
  if v_req is not null then
    select * into v_existing from public.inventory_documents where client_request_id = v_req;
    if found then
      return jsonb_build_object('ok', true, 'id', v_existing.id, 'number', v_existing.number, 'duplicate', true);
    end if;
  end if;

  select * into v_wh from public.warehouses where id = (p_doc->>'warehouse_id')::uuid and company_id = p_company and status = 'activo';
  if not found then raise exception 'Bodega no válida' using errcode = '22023'; end if;
  if v_type = 'traslado' then
    select * into v_target from public.warehouses where id = (p_doc->>'target_warehouse_id')::uuid and company_id = p_company and status = 'activo';
    if not found or v_target.id = v_wh.id then raise exception 'Bodega destino no válida' using errcode = '22023'; end if;
  end if;
  if coalesce(jsonb_typeof(p_doc->'lines'), '') <> 'array' or jsonb_array_length(p_doc->'lines') = 0 then
    raise exception 'El documento no tiene productos' using errcode = '22023';
  end if;
  if jsonb_array_length(p_doc->'lines') > 500 then
    raise exception 'Máximo 500 productos por documento' using errcode = '22023';
  end if;
  if (select count(*) from (select distinct x->>'product_id' from jsonb_array_elements(p_doc->'lines') x) d)
     <> jsonb_array_length(p_doc->'lines') then
    raise exception 'Hay productos repetidos en el documento' using errcode = '22023';
  end if;

  v_number := app.next_document_number(v_wh.branch_id, v_type);
  insert into public.inventory_documents(company_id, branch_id, warehouse_id, target_warehouse_id, doc_type, number, reason,
    notes, supplier_id, client_request_id, created_by)
  values (p_company, v_wh.branch_id, v_wh.id, v_target.id, v_type, v_number,
    coalesce(nullif(p_doc->>'reason', ''), case v_type when 'traslado' then 'traslado' when 'ajuste' then 'correccion' else 'otro' end),
    nullif(trim(p_doc->>'notes'), ''), nullif(p_doc->>'supplier_id', '')::uuid, v_req, auth.uid())
  returning id into v_doc_id;

  -- Orden por producto: bloqueo determinista (evita deadlocks).
  for v_line in
    select * from jsonb_to_recordset(p_doc->'lines')
      as x(product_id uuid, quantity numeric, unit_cost numeric, lot_number text, exp_date date, mfg_date date, lot_id uuid)
    order by product_id
  loop
    select p.id, p.code, p.name, p.status, p.is_kit, p.is_service, p.tracks_lots, u.allow_decimals into v_prod
      from public.products p join public.product_units u on u.id = p.unit_id
     where p.id = v_line.product_id and p.company_id = p_company;
    if not found then raise exception 'Producto no válido' using errcode = '22023'; end if;
    if v_prod.status <> 'activo' then raise exception 'El producto % está inactivo', v_prod.code using errcode = '22023'; end if;
    if v_line.quantity is null or v_line.quantity = 0 or (v_type <> 'ajuste' and v_line.quantity < 0) then
      raise exception 'Cantidad no válida para %', v_prod.code using errcode = '22023';
    end if;
    if not v_prod.allow_decimals and v_line.quantity <> trunc(v_line.quantity) then
      raise exception 'La unidad de % no admite decimales', v_prod.code using errcode = '22023';
    end if;
    if v_line.unit_cost is not null and v_line.unit_cost < 0 then
      raise exception 'Costo no válido para %', v_prod.code using errcode = '22023';
    end if;

    insert into public.inventory_document_items(document_id, company_id, product_id, quantity, unit_cost, lot_number, mfg_date, exp_date)
    values (v_doc_id, p_company, v_prod.id, v_line.quantity, v_line.unit_cost, nullif(upper(trim(v_line.lot_number)), ''), v_line.mfg_date, v_line.exp_date);

    v_lot := null;
    if v_prod.tracks_lots and (v_type = 'entrada' or (v_type = 'ajuste' and v_line.quantity > 0)) then
      v_lot := app.get_or_create_lot(p_company, v_wh.id, v_prod.id, v_line.lot_number, v_line.exp_date, v_line.mfg_date,
                                     nullif(p_doc->>'supplier_id', '')::uuid);
    elsif v_prod.tracks_lots and v_line.lot_id is not null then
      v_lot := v_line.lot_id;
    end if;

    if v_type = 'entrada' then
      perform app.update_avg_cost(p_company, v_prod.id, v_line.quantity, v_line.unit_cost);
      perform app.apply_movement(p_company, v_wh.id, v_prod.id, v_line.quantity, 'entrada', v_line.unit_cost, v_lot,
                                 'inventory_document', v_doc_id, v_number, null);
    elsif v_type = 'salida' then
      perform app.apply_movement(p_company, v_wh.id, v_prod.id, -v_line.quantity, 'salida', null, v_lot,
                                 'inventory_document', v_doc_id, v_number, null);
    elsif v_type = 'ajuste' then
      perform app.apply_movement(p_company, v_wh.id, v_prod.id, v_line.quantity, 'ajuste', null, v_lot,
                                 'inventory_document', v_doc_id, v_number, null);
    else
      v_cost := (select avg_cost from public.product_costs where product_id = v_prod.id);
      v_moved := app.apply_movement(p_company, v_wh.id, v_prod.id, -v_line.quantity, 'traslado_salida', v_cost, v_lot,
                                    'inventory_document', v_doc_id, v_number, null);
      for v_part in select * from jsonb_array_elements(v_moved) loop
        v_lot := null;
        if v_prod.tracks_lots then
          select * into v_src_lot from public.product_lots where id = (v_part->>'lot_id')::uuid;
          v_lot := app.get_or_create_lot(p_company, v_target.id, v_prod.id, v_src_lot.lot_number, v_src_lot.exp_date,
                                         v_src_lot.mfg_date, v_src_lot.supplier_id);
        end if;
        perform app.apply_movement(p_company, v_target.id, v_prod.id, -((v_part->>'qty')::numeric), 'traslado_entrada', v_cost, v_lot,
                                   'inventory_document', v_doc_id, v_number, null);
      end loop;
    end if;
    v_count := v_count + 1;
  end loop;

  perform app.log(p_company, 'operation', 'inventario', v_type || '_aplicada', 'inventory_documents', v_doc_id::text,
    jsonb_build_object('numero', v_number, 'productos', v_count, 'motivo', p_doc->>'reason'), v_wh.branch_id);
  return jsonb_build_object('ok', true, 'id', v_doc_id, 'number', v_number);
end $$;

revoke all on function app.apply_movement(uuid, uuid, uuid, numeric, text, numeric, uuid, text, uuid, text, text),
  app.update_avg_cost(uuid, uuid, numeric, numeric), app.get_or_create_lot(uuid, uuid, uuid, text, date, date, uuid),
  app.create_inventory_document(uuid, jsonb), app.seed_company_catalogs(uuid) from public;

-- ---------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------
alter table public.product_units            enable row level security;
alter table public.tax_rates                enable row level security;
alter table public.product_categories       enable row level security;
alter table public.product_brands           enable row level security;
alter table public.price_lists              enable row level security;
alter table public.suppliers                enable row level security;
alter table public.products                 enable row level security;
alter table public.product_costs            enable row level security;
alter table public.product_barcodes         enable row level security;
alter table public.product_prices           enable row level security;
alter table public.product_price_history    enable row level security;
alter table public.product_kit_items        enable row level security;
alter table public.warehouses               enable row level security;
alter table public.inventory_stock          enable row level security;
alter table public.product_lots             enable row level security;
alter table public.inventory_documents      enable row level security;
alter table public.inventory_document_items enable row level security;
alter table public.inventory_movements      enable row level security;
alter table public.inventory_sessions       enable row level security;
alter table public.inventory_session_items  enable row level security;

revoke all on public.product_units, public.tax_rates, public.product_categories, public.product_brands, public.price_lists,
  public.suppliers, public.products, public.product_costs, public.product_barcodes, public.product_prices,
  public.product_price_history, public.product_kit_items, public.warehouses, public.inventory_stock, public.product_lots,
  public.inventory_documents, public.inventory_document_items, public.inventory_movements, public.inventory_sessions,
  public.inventory_session_items from anon;

-- Catálogos de producto: lectura para miembros; escritura con productos.editar (sin borrar).
do $$
declare t text;
begin
  foreach t in array array['product_units','tax_rates','product_categories','product_brands','price_lists'] loop
    execute format('create policy %1$s_read on public.%1$I for select to authenticated using (app.is_member(company_id))', t);
    execute format($p$create policy %1$s_insert on public.%1$I for insert to authenticated with check (app.has_perm(company_id, 'productos.editar'))$p$, t);
    execute format($p$create policy %1$s_update on public.%1$I for update to authenticated using (app.has_perm(company_id, 'productos.editar')) with check (app.has_perm(company_id, 'productos.editar'))$p$, t);
    execute format('revoke delete, truncate on public.%I from authenticated', t);
  end loop;
end $$;
revoke insert on public.price_lists from authenticated;  -- las 5 listas son fijas; solo se renombran/activan

create policy suppliers_read on public.suppliers for select to authenticated
  using (app.has_perm(company_id, 'proveedores.ver') or app.has_perm(company_id, 'compras.ver') or app.has_perm(company_id, 'inventario.entradas'));
create policy suppliers_insert on public.suppliers for insert to authenticated
  with check (app.has_perm(company_id, 'proveedores.administrar'));
create policy suppliers_update on public.suppliers for update to authenticated
  using (app.has_perm(company_id, 'proveedores.administrar')) with check (app.has_perm(company_id, 'proveedores.administrar'));
revoke delete, truncate on public.suppliers from authenticated;

create policy products_read on public.products for select to authenticated using (app.can_see_products(company_id));
create policy barcodes_read on public.product_barcodes for select to authenticated using (app.can_see_products(company_id));
create policy prices_read on public.product_prices for select to authenticated using (app.can_see_products(company_id));
create policy kit_items_read on public.product_kit_items for select to authenticated using (app.can_see_products(company_id));
create policy costs_read on public.product_costs for select to authenticated using (app.has_perm(company_id, 'productos.ver_costos'));
create policy price_history_read on public.product_price_history for select to authenticated using (app.has_perm(company_id, 'productos.ver'));
-- Escritura de productos, precios, costos, códigos y kits: solo vía public.save_product().
revoke insert, update, delete, truncate on public.products, public.product_costs, public.product_barcodes, public.product_prices,
  public.product_price_history, public.product_kit_items from authenticated;

create policy warehouses_read on public.warehouses for select to authenticated using (app.can_access_branch(branch_id));
create policy warehouses_insert on public.warehouses for insert to authenticated
  with check (app.has_perm(company_id, 'sucursales.administrar') and app.can_access_branch(branch_id));
create policy warehouses_update on public.warehouses for update to authenticated
  using (app.has_perm(company_id, 'sucursales.administrar') and app.can_access_branch(branch_id))
  with check (app.has_perm(company_id, 'sucursales.administrar') and app.can_access_branch(branch_id));
revoke delete, truncate on public.warehouses from authenticated;

create policy stock_read on public.inventory_stock for select to authenticated using (app.can_see_stock(company_id, branch_id));
create policy lots_read on public.product_lots for select to authenticated using (app.can_see_stock(company_id, branch_id));
create policy invdocs_read on public.inventory_documents for select to authenticated
  using (app.has_perm(company_id, 'inventario.ver') and app.can_access_branch(branch_id));
create policy invdoc_items_read on public.inventory_document_items for select to authenticated
  using (exists (select 1 from public.inventory_documents d where d.id = document_id
                 and app.has_perm(d.company_id, 'inventario.ver') and app.can_access_branch(d.branch_id)));
create policy movements_read on public.inventory_movements for select to authenticated
  using (app.has_perm(company_id, 'inventario.ver') and app.can_access_branch(branch_id));
create policy sessions_read on public.inventory_sessions for select to authenticated
  using ((app.has_perm(company_id, 'inventario.fisico') or app.has_perm(company_id, 'inventario.ver')) and app.can_access_branch(branch_id));
create policy session_items_read on public.inventory_session_items for select to authenticated
  using (exists (select 1 from public.inventory_sessions s where s.id = session_id
                 and (app.has_perm(s.company_id, 'inventario.fisico') or app.has_perm(s.company_id, 'inventario.ver'))
                 and app.can_access_branch(s.branch_id)));
revoke insert, update, delete, truncate on public.inventory_stock, public.product_lots, public.inventory_documents,
  public.inventory_document_items, public.inventory_movements, public.inventory_sessions, public.inventory_session_items from authenticated;

-- ---------------------------------------------------------------------
-- RPC: productos
-- ---------------------------------------------------------------------

-- Crea o actualiza un producto con códigos de barras, precios, costo y kit, en una sola transacción.
create or replace function public.save_product(p_company uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_id        uuid := nullif(p->>'id', '')::uuid;
  v_old       public.products;
  v_is_new    boolean := v_id is null;
  v_code      text := upper(trim(p->>'code'));
  v_is_kit    boolean := coalesce((p->>'is_kit')::boolean, false);
  v_lots      boolean := coalesce((p->>'tracks_lots')::boolean, false);
  v_service   boolean := coalesce((p->>'is_service')::boolean, false);
  v_has_stock boolean;
  v_bc        text;
  v_owner     text;
  v_price     record;
  v_cost      numeric := nullif(p->>'cost', '')::numeric;
  v_old_cost  numeric;
  v_item      record;
begin
  if auth.uid() is null then raise exception 'Sesión no válida' using errcode = '28000'; end if;
  if v_is_new and not app.has_perm(p_company, 'productos.crear') then
    return app.deny(p_company, 'productos', 'permiso_denegado', 'No tiene permiso para crear productos', jsonb_build_object('permiso', 'productos.crear'));
  end if;
  if not v_is_new then
    select * into v_old from public.products where id = v_id and company_id = p_company for update;
    if not found then raise exception 'Producto no encontrado' using errcode = 'P0002'; end if;
    if not app.has_perm(p_company, 'productos.editar') then
      return app.deny(p_company, 'productos', 'permiso_denegado', 'No tiene permiso para editar productos', jsonb_build_object('permiso', 'productos.editar', 'producto', v_id));
    end if;
  end if;

  if v_code is null or v_code !~ '^[A-Z0-9._/-]{1,30}$' then
    raise exception 'Código interno no válido (letras, números, . _ / -; máx. 30)' using errcode = '22023';
  end if;
  if coalesce(length(trim(p->>'name')), 0) < 2 then raise exception 'El nombre es obligatorio' using errcode = '22023'; end if;
  if nullif(p->>'unit_id', '') is null then raise exception 'La unidad de medida es obligatoria' using errcode = '22023'; end if;
  if v_is_kit and v_lots then raise exception 'Un kit no puede manejar lotes' using errcode = '22023'; end if;
  if v_service and (v_is_kit or v_lots) then raise exception 'Un servicio no puede ser kit ni manejar lotes' using errcode = '22023'; end if;
  if exists (select 1 from public.products where company_id = p_company and code = v_code and id is distinct from v_id) then
    raise exception 'Ya existe un producto con el código %', v_code using errcode = '23505';
  end if;

  if not v_is_new then
    select exists (select 1 from public.inventory_stock where product_id = v_id and quantity <> 0)
        or exists (select 1 from public.inventory_movements where product_id = v_id) into v_has_stock;
    if v_has_stock and (v_old.is_kit <> v_is_kit or v_old.tracks_lots <> v_lots or v_old.is_service <> v_service) then
      raise exception 'No se puede cambiar el tipo (kit, lotes o servicio) de un producto con movimientos' using errcode = '22023';
    end if;
  end if;

  if v_is_new then
    insert into public.products(company_id, code, name, description, category_id, brand_id, unit_id, tax_rate_id, supplier_id,
      min_stock, max_stock, is_kit, tracks_lots, is_service, image_url, created_by)
    values (p_company, v_code, trim(p->>'name'), nullif(trim(p->>'description'), ''), nullif(p->>'category_id', '')::uuid,
      nullif(p->>'brand_id', '')::uuid, (p->>'unit_id')::uuid, nullif(p->>'tax_rate_id', '')::uuid, nullif(p->>'supplier_id', '')::uuid,
      coalesce(nullif(p->>'min_stock', '')::numeric, 0), nullif(p->>'max_stock', '')::numeric, v_is_kit, v_lots, v_service,
      nullif(p->>'image_url', ''), auth.uid())
    returning id into v_id;
    insert into public.product_costs(product_id, company_id, avg_cost, last_cost)
    values (v_id, p_company, coalesce(v_cost, 0), coalesce(v_cost, 0));
  else
    update public.products set code = v_code, name = trim(p->>'name'), description = nullif(trim(p->>'description'), ''),
      category_id = nullif(p->>'category_id', '')::uuid, brand_id = nullif(p->>'brand_id', '')::uuid, unit_id = (p->>'unit_id')::uuid,
      tax_rate_id = nullif(p->>'tax_rate_id', '')::uuid, supplier_id = nullif(p->>'supplier_id', '')::uuid,
      min_stock = coalesce(nullif(p->>'min_stock', '')::numeric, 0), max_stock = nullif(p->>'max_stock', '')::numeric,
      is_kit = v_is_kit, tracks_lots = v_lots, is_service = v_service, image_url = nullif(p->>'image_url', '')
    where id = v_id;
    -- Costo: solo con permiso específico.
    if v_cost is not null then
      insert into public.product_costs(product_id, company_id) values (v_id, p_company) on conflict do nothing;
      select avg_cost into v_old_cost from public.product_costs where product_id = v_id for update;
      if v_old_cost is distinct from v_cost then
        if not app.has_perm(p_company, 'productos.editar_costos') then
          raise exception 'No tiene permiso para modificar costos' using errcode = '42501';
        end if;
        update public.product_costs set avg_cost = v_cost, updated_at = now() where product_id = v_id;
        perform app.log(p_company, 'update', 'productos', 'costo_modificado', 'products', v_id::text,
          jsonb_build_object('antes', v_old_cost, 'despues', v_cost));
      end if;
    end if;
  end if;

  -- Códigos de barras (reemplaza el conjunto).
  if p ? 'barcodes' then
    for v_bc in select distinct upper(trim(x)) from jsonb_array_elements_text(p->'barcodes') x where trim(x) <> '' loop
      select pr.code into v_owner from public.product_barcodes b join public.products pr on pr.id = b.product_id
       where b.company_id = p_company and b.barcode = v_bc and b.product_id <> v_id;
      if found then raise exception 'El código de barras % ya está asignado al producto %', v_bc, v_owner using errcode = '23505'; end if;
    end loop;
    delete from public.product_barcodes where product_id = v_id
      and barcode not in (select upper(trim(x)) from jsonb_array_elements_text(p->'barcodes') x);
    insert into public.product_barcodes(company_id, product_id, barcode)
    select p_company, v_id, upper(trim(x)) from jsonb_array_elements_text(p->'barcodes') x where trim(x) <> ''
    on conflict (company_id, barcode) do nothing;
  end if;

  -- Precios por lista.
  if p ? 'prices' then
    for v_price in select * from jsonb_to_recordset(p->'prices') as x(price_list_id uuid, price numeric) loop
      if not exists (select 1 from public.price_lists where id = v_price.price_list_id and company_id = p_company) then
        raise exception 'Lista de precios no válida' using errcode = '22023';
      end if;
      if v_price.price is null then
        if not v_is_new and not app.has_perm(p_company, 'precios.modificar') then
          raise exception 'No tiene permiso para modificar precios' using errcode = '42501';
        end if;
        delete from public.product_prices where product_id = v_id and price_list_id = v_price.price_list_id;
        continue;
      end if;
      if v_price.price < 0 then raise exception 'Precio no válido' using errcode = '22023'; end if;
      if not v_is_new and not app.has_perm(p_company, 'precios.modificar')
         and v_price.price is distinct from (select price from public.product_prices where product_id = v_id and price_list_id = v_price.price_list_id) then
        raise exception 'No tiene permiso para modificar precios' using errcode = '42501';
      end if;
      insert into public.product_prices(product_id, price_list_id, company_id, price)
      values (v_id, v_price.price_list_id, p_company, round(v_price.price, 2))
      on conflict (product_id, price_list_id) do update set price = excluded.price, updated_at = now();
    end loop;
  end if;

  -- Componentes del kit.
  delete from public.product_kit_items where kit_id = v_id;
  if v_is_kit then
    if coalesce(jsonb_typeof(p->'kit_items'), '') <> 'array' or jsonb_array_length(p->'kit_items') = 0 then
      raise exception 'El kit debe tener al menos un componente' using errcode = '22023';
    end if;
    for v_item in select * from jsonb_to_recordset(p->'kit_items') as x(component_id uuid, quantity numeric) loop
      if v_item.quantity is null or v_item.quantity <= 0 then raise exception 'Cantidad de componente no válida' using errcode = '22023'; end if;
      if not exists (select 1 from public.products c where c.id = v_item.component_id and c.company_id = p_company
                     and not c.is_kit and not c.is_service and c.id <> v_id) then
        raise exception 'Componente de kit no válido (no puede ser otro kit ni un servicio)' using errcode = '22023';
      end if;
      insert into public.product_kit_items(kit_id, component_id, company_id, quantity)
      values (v_id, v_item.component_id, p_company, v_item.quantity)
      on conflict (kit_id, component_id) do update set quantity = excluded.quantity;
    end loop;
  end if;

  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

create or replace function public.set_product_status(p_product uuid, p_status text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_p public.products;
begin
  select * into v_p from public.products where id = p_product for update;
  if not found then raise exception 'Producto no encontrado' using errcode = 'P0002'; end if;
  if not app.has_perm(v_p.company_id, 'productos.desactivar') then
    return app.deny(v_p.company_id, 'productos', 'permiso_denegado', 'No tiene permiso para activar o desactivar productos',
                    jsonb_build_object('permiso', 'productos.desactivar', 'producto', p_product));
  end if;
  if p_status not in ('activo','inactivo') then raise exception 'Estado no válido' using errcode = '22023'; end if;
  update public.products set status = p_status where id = p_product;
  return jsonb_build_object('ok', true);
end $$;

-- Búsqueda/listado paginado de productos (nombre, código interno o código de barras).
create or replace function public.search_products(
  p_company uuid, p_query text default null, p_warehouse uuid default null, p_category uuid default null,
  p_status text default 'activo', p_kind text default null, p_limit int default 25, p_offset int default 0
) returns table (
  id uuid, code text, name text, category_name text, brand_name text, unit_code text, allow_decimals boolean,
  barcodes text[], price1 numeric, quantity numeric, min_stock numeric, is_kit boolean, tracks_lots boolean,
  is_service boolean, status text, total_count bigint
)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_q text := nullif(trim(p_query), '');
  v_stock boolean;
begin
  if not app.can_see_products(p_company) then
    raise exception 'No tiene permiso para ver productos' using errcode = '42501';
  end if;
  v_stock := p_warehouse is not null and exists (
    select 1 from public.warehouses w where w.id = p_warehouse and w.company_id = p_company and app.can_see_stock(p_company, w.branch_id));
  return query
  select p.id, p.code, p.name, c.name, b.name, u.code, u.allow_decimals,
         coalesce((select array_agg(bc.barcode order by bc.barcode) from public.product_barcodes bc where bc.product_id = p.id), '{}'),
         (select pp.price from public.product_prices pp join public.price_lists pl on pl.id = pp.price_list_id
           where pp.product_id = p.id and pl.position = 1),
         case when v_stock then coalesce((select s.quantity from public.inventory_stock s where s.product_id = p.id and s.warehouse_id = p_warehouse), 0) end,
         p.min_stock, p.is_kit, p.tracks_lots, p.is_service, p.status,
         count(*) over ()
  from public.products p
  join public.product_units u on u.id = p.unit_id
  left join public.product_categories c on c.id = p.category_id
  left join public.product_brands b on b.id = p.brand_id
  where p.company_id = p_company
    and (p_status is null or p.status = p_status)
    and (p_category is null or p.category_id = p_category)
    and (p_kind is null or (p_kind = 'kit' and p.is_kit) or (p_kind = 'lotes' and p.tracks_lots)
         or (p_kind = 'servicio' and p.is_service) or (p_kind = 'normal' and not p.is_kit and not p.is_service))
    and (v_q is null
         or p.code ilike v_q || '%'
         or p.name ilike '%' || v_q || '%'
         or exists (select 1 from public.product_barcodes bc where bc.product_id = p.id and bc.barcode = upper(v_q)))
  order by (p.code = upper(coalesce(v_q, '')) or exists (select 1 from public.product_barcodes bc where bc.product_id = p.id and bc.barcode = upper(coalesce(v_q, '')))) desc,
           p.name
  limit least(greatest(p_limit, 1), 200) offset greatest(p_offset, 0);
end $$;

-- Importación masiva (CSV/Excel). Crea o actualiza por código interno.
-- Filas: code, name, barcode, category, brand, unit, cost, price1..price5, min_stock, max_stock, initial_stock, description
create or replace function public.import_products(p_company uuid, p_rows jsonb, p_warehouse uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_row      jsonb;
  v_idx      int := 0;
  v_created  int := 0;
  v_updated  int := 0;
  v_errors   jsonb := '[]'::jsonb;
  v_id       uuid;
  v_cat      uuid;
  v_brand    uuid;
  v_unit     uuid;
  v_tax      uuid;
  v_prices   jsonb;
  v_res      jsonb;
  v_initial  jsonb := '[]'::jsonb;
  v_pos      int;
  v_exists   boolean;
  v_doc      jsonb;
begin
  if auth.uid() is null then raise exception 'Sesión no válida' using errcode = '28000'; end if;
  if not app.has_perm(p_company, 'productos.importar') then
    return app.deny(p_company, 'productos', 'permiso_denegado', 'No tiene permiso para importar productos', jsonb_build_object('permiso', 'productos.importar'));
  end if;
  if coalesce(jsonb_typeof(p_rows), '') <> 'array' or jsonb_array_length(p_rows) > 1000 then
    raise exception 'Envíe entre 1 y 1000 filas por lote' using errcode = '22023';
  end if;
  select id into v_tax from public.tax_rates where company_id = p_company and is_default;

  for v_row in select * from jsonb_array_elements(p_rows) loop
    v_idx := v_idx + 1;
    begin
      if coalesce(trim(v_row->>'code'), '') = '' or coalesce(trim(v_row->>'name'), '') = '' then
        raise exception 'Código y nombre son obligatorios';
      end if;

      v_cat := null; v_brand := null; v_unit := null;
      if coalesce(trim(v_row->>'category'), '') <> '' then
        select id into v_cat from public.product_categories where company_id = p_company and parent_id is null and lower(name) = lower(trim(v_row->>'category'));
        if v_cat is null then
          insert into public.product_categories(company_id, name) values (p_company, trim(v_row->>'category')) returning id into v_cat;
        end if;
      end if;
      if coalesce(trim(v_row->>'brand'), '') <> '' then
        select id into v_brand from public.product_brands where company_id = p_company and lower(name) = lower(trim(v_row->>'brand'));
        if v_brand is null then
          insert into public.product_brands(company_id, name) values (p_company, trim(v_row->>'brand')) returning id into v_brand;
        end if;
      end if;
      select id into v_unit from public.product_units where company_id = p_company
        and (code = upper(coalesce(nullif(trim(v_row->>'unit'), ''), 'UND')) or lower(name) = lower(trim(v_row->>'unit')));
      if v_unit is null then raise exception 'Unidad "%" no existe', v_row->>'unit'; end if;

      v_prices := '[]'::jsonb;
      for v_pos in 1..5 loop
        if nullif(trim(v_row->>('price' || v_pos)), '') is not null then
          v_prices := v_prices || jsonb_build_object('price_list_id',
            (select id from public.price_lists where company_id = p_company and position = v_pos),
            'price', (v_row->>('price' || v_pos))::numeric);
        end if;
      end loop;

      select id into v_id from public.products where company_id = p_company and code = upper(trim(v_row->>'code'));
      v_exists := v_id is not null;
      v_res := public.save_product(p_company, jsonb_strip_nulls(jsonb_build_object(
        'id', v_id, 'code', v_row->>'code', 'name', v_row->>'name', 'description', v_row->>'description',
        'category_id', v_cat, 'brand_id', v_brand, 'unit_id', v_unit,
        'tax_rate_id', case when v_exists then (select tax_rate_id from public.products where id = v_id) else v_tax end,
        'min_stock', nullif(trim(v_row->>'min_stock'), ''), 'max_stock', nullif(trim(v_row->>'max_stock'), ''),
        'cost', case when v_exists then null else nullif(trim(v_row->>'cost'), '') end,
        'prices', v_prices,
        'barcodes', case when coalesce(trim(v_row->>'barcode'), '') <> ''
                         then coalesce((select jsonb_agg(barcode) from public.product_barcodes where product_id = v_id), '[]'::jsonb)
                              || to_jsonb(upper(trim(v_row->>'barcode'))) end
      )));
      if not coalesce((v_res->>'ok')::boolean, false) then raise exception '%', v_res->>'message'; end if;

      if v_exists then v_updated := v_updated + 1; else v_created := v_created + 1; end if;
      if not v_exists and coalesce(nullif(trim(v_row->>'initial_stock'), '')::numeric, 0) > 0 then
        v_initial := v_initial || jsonb_build_object('product_id', v_res->>'id', 'quantity', (v_row->>'initial_stock')::numeric,
          'unit_cost', nullif(trim(v_row->>'cost'), '')::numeric, 'lot_number', 'INICIAL');
      end if;
    exception when others then
      v_errors := v_errors || jsonb_build_object('fila', v_idx, 'codigo', v_row->>'code', 'error', sqlerrm);
    end;
  end loop;

  if jsonb_array_length(v_initial) > 0 then
    if p_warehouse is null then
      v_errors := v_errors || jsonb_build_object('fila', 0, 'error', 'Se omitió la existencia inicial: no se indicó bodega');
    elsif not app.has_perm(p_company, 'inventario.entradas')
          or not exists (select 1 from public.warehouses w where w.id = p_warehouse and w.company_id = p_company and app.can_access_branch(w.branch_id)) then
      v_errors := v_errors || jsonb_build_object('fila', 0, 'error', 'Se omitió la existencia inicial: sin permiso de entradas en esa bodega');
    else
      v_doc := app.create_inventory_document(p_company, jsonb_build_object('doc_type', 'entrada', 'warehouse_id', p_warehouse,
        'reason', 'inventario_inicial', 'notes', 'Existencia inicial por importación', 'lines', v_initial));
    end if;
  end if;

  perform app.log(p_company, 'operation', 'productos', 'importacion', null, null,
    jsonb_build_object('creados', v_created, 'actualizados', v_updated, 'errores', jsonb_array_length(v_errors)));
  return jsonb_build_object('ok', true, 'created', v_created, 'updated', v_updated, 'errors', v_errors,
                            'initial_document', v_doc->>'number');
end $$;

-- ---------------------------------------------------------------------
-- RPC: inventario
-- ---------------------------------------------------------------------
create or replace function public.post_inventory_document(p_company uuid, p_doc jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_type   text := p_doc->>'doc_type';
  v_perm   text;
  v_branch uuid;
begin
  if auth.uid() is null then raise exception 'Sesión no válida' using errcode = '28000'; end if;
  v_perm := case v_type when 'entrada' then 'inventario.entradas' when 'salida' then 'inventario.salidas'
                        when 'ajuste' then 'inventario.ajustes' when 'traslado' then 'inventario.traslados' end;
  if v_perm is null then raise exception 'Tipo de documento no válido' using errcode = '22023'; end if;
  if not app.has_perm(p_company, v_perm) then
    return app.deny(p_company, 'inventario', 'permiso_denegado', 'No tiene permiso para esta operación de inventario',
                    jsonb_build_object('permiso', v_perm));
  end if;
  select branch_id into v_branch from public.warehouses where id = (p_doc->>'warehouse_id')::uuid and company_id = p_company;
  if v_branch is null then raise exception 'Bodega no válida' using errcode = '22023'; end if;
  if not app.can_access_branch(v_branch) then
    return app.deny(p_company, 'inventario', 'acceso_sucursal_denegado', 'No tiene acceso a la sucursal de esa bodega',
                    jsonb_build_object('bodega', p_doc->>'warehouse_id'));
  end if;
  if v_type = 'entrada' and p_doc->>'reason' = 'compra_directa' and nullif(p_doc->>'supplier_id', '') is null then
    raise exception 'Indique el proveedor de la compra' using errcode = '22023';
  end if;
  return app.create_inventory_document(p_company, p_doc);
end $$;

-- Anula un documento generando los movimientos inversos.
create or replace function public.void_inventory_document(p_document uuid, p_reason text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_doc  public.inventory_documents;
  v_mov  record;
begin
  select * into v_doc from public.inventory_documents where id = p_document for update;
  if not found then raise exception 'Documento no encontrado' using errcode = 'P0002'; end if;
  if not app.has_perm(v_doc.company_id, 'inventario.autorizar_ajustes') or not app.can_access_branch(v_doc.branch_id) then
    return app.deny(v_doc.company_id, 'inventario', 'permiso_denegado', 'No tiene permiso para anular documentos de inventario',
                    jsonb_build_object('permiso', 'inventario.autorizar_ajustes', 'documento', p_document));
  end if;
  if v_doc.status = 'anulado' then raise exception 'El documento ya está anulado' using errcode = '22023'; end if;
  if coalesce(length(trim(p_reason)), 0) < 5 then raise exception 'Indique el motivo de la anulación' using errcode = '22023'; end if;

  for v_mov in
    select warehouse_id, product_id, lot_id, quantity, unit_cost from public.inventory_movements
     where ref_type = 'inventory_document' and ref_id = p_document and movement_type <> 'anulacion'
     order by product_id, id
  loop
    perform app.apply_movement(v_doc.company_id, v_mov.warehouse_id, v_mov.product_id, -v_mov.quantity, 'anulacion',
      v_mov.unit_cost, v_mov.lot_id, 'inventory_document', p_document, v_doc.number, 'Anulación: ' || trim(p_reason));
  end loop;

  update public.inventory_documents set status = 'anulado', voided_by = auth.uid(), voided_at = now(), void_reason = trim(p_reason)
   where id = p_document;
  perform app.log(v_doc.company_id, 'operation', 'inventario', 'documento_anulado', 'inventory_documents', p_document::text,
    jsonb_build_object('numero', v_doc.number, 'motivo', p_reason), v_doc.branch_id);
  return jsonb_build_object('ok', true);
end $$;

-- Inventario físico: crear sesión (toma la existencia del sistema en ese momento).
create or replace function public.create_inventory_session(
  p_company uuid, p_warehouse uuid, p_category_ids uuid[] default null, p_product_ids uuid[] default null, p_notes text default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_wh public.warehouses;
  v_id uuid;
  v_number text;
  v_count int;
begin
  if not app.has_perm(p_company, 'inventario.fisico') then
    return app.deny(p_company, 'inventario', 'permiso_denegado', 'No tiene permiso para inventarios físicos', jsonb_build_object('permiso', 'inventario.fisico'));
  end if;
  select * into v_wh from public.warehouses where id = p_warehouse and company_id = p_company and status = 'activo';
  if not found or not app.can_access_branch(v_wh.branch_id) then raise exception 'Bodega no válida' using errcode = '22023'; end if;
  if exists (select 1 from public.inventory_sessions where warehouse_id = p_warehouse and status = 'abierto') then
    raise exception 'Ya hay un inventario físico abierto en esta bodega' using errcode = '23505';
  end if;

  v_number := app.next_document_number(v_wh.branch_id, 'inventario_fisico');
  insert into public.inventory_sessions(company_id, branch_id, warehouse_id, number, scope, notes, created_by)
  values (p_company, v_wh.branch_id, p_warehouse, v_number,
          jsonb_build_object('categorias', p_category_ids, 'productos', p_product_ids), nullif(trim(p_notes), ''), auth.uid())
  returning id into v_id;

  insert into public.inventory_session_items(session_id, product_id, company_id, system_qty)
  select v_id, p.id, p_company, coalesce(s.quantity, 0)
    from public.products p
    left join public.inventory_stock s on s.product_id = p.id and s.warehouse_id = p_warehouse
   where p.company_id = p_company and p.status = 'activo' and not p.is_kit and not p.is_service
     and (p_category_ids is null or p.category_id = any(p_category_ids))
     and (p_product_ids is null or p.id = any(p_product_ids));
  get diagnostics v_count = row_count;
  if v_count = 0 then raise exception 'No hay productos en el alcance seleccionado' using errcode = '22023'; end if;

  perform app.log(p_company, 'operation', 'inventario', 'inventario_fisico_iniciado', 'inventory_sessions', v_id::text,
    jsonb_build_object('numero', v_number, 'productos', v_count), v_wh.branch_id);
  return jsonb_build_object('ok', true, 'id', v_id, 'number', v_number, 'items', v_count);
end $$;

create or replace function public.save_inventory_counts(p_session uuid, p_counts jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_s public.inventory_sessions;
  v_c record;
  v_n int := 0;
begin
  select * into v_s from public.inventory_sessions where id = p_session for update;
  if not found then raise exception 'Inventario no encontrado' using errcode = 'P0002'; end if;
  if not app.has_perm(v_s.company_id, 'inventario.fisico') or not app.can_access_branch(v_s.branch_id) then
    return app.deny(v_s.company_id, 'inventario', 'permiso_denegado', 'No tiene permiso para registrar conteos', jsonb_build_object('sesion', p_session));
  end if;
  if v_s.status <> 'abierto' then raise exception 'El inventario ya está cerrado' using errcode = '22023'; end if;
  for v_c in select * from jsonb_to_recordset(p_counts) as x(product_id uuid, counted_qty numeric) loop
    if v_c.counted_qty is not null and v_c.counted_qty < 0 then raise exception 'Cantidad contada no válida' using errcode = '22023'; end if;
    update public.inventory_session_items
       set counted_qty = v_c.counted_qty, counted_by = auth.uid(), counted_at = now()
     where session_id = p_session and product_id = v_c.product_id;
    if found then v_n := v_n + 1; end if;
  end loop;
  return jsonb_build_object('ok', true, 'saved', v_n);
end $$;

-- Aplica las diferencias (contado - sistema al iniciar) como un documento de ajuste. Requiere autorización.
create or replace function public.apply_inventory_session(p_session uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_s     public.inventory_sessions;
  v_lines jsonb;
  v_doc   jsonb;
begin
  select * into v_s from public.inventory_sessions where id = p_session for update;
  if not found then raise exception 'Inventario no encontrado' using errcode = 'P0002'; end if;
  if not app.has_perm(v_s.company_id, 'inventario.autorizar_ajustes') or not app.can_access_branch(v_s.branch_id) then
    return app.deny(v_s.company_id, 'inventario', 'permiso_denegado', 'Se requiere autorización para aplicar ajustes de inventario',
                    jsonb_build_object('permiso', 'inventario.autorizar_ajustes', 'sesion', p_session));
  end if;
  if v_s.status <> 'abierto' then raise exception 'El inventario ya está cerrado' using errcode = '22023'; end if;

  select coalesce(jsonb_agg(jsonb_build_object('product_id', i.product_id, 'quantity', i.counted_qty - i.system_qty,
           'lot_number', case when p.tracks_lots and i.counted_qty > i.system_qty then 'AJ-' || v_s.number end)), '[]'::jsonb)
    into v_lines
    from public.inventory_session_items i join public.products p on p.id = i.product_id
   where i.session_id = p_session and i.counted_qty is not null and i.counted_qty <> i.system_qty;

  if jsonb_array_length(v_lines) > 0 then
    v_doc := app.create_inventory_document(v_s.company_id, jsonb_build_object('doc_type', 'ajuste', 'warehouse_id', v_s.warehouse_id,
      'reason', 'inventario_fisico', 'notes', 'Ajuste por inventario físico ' || v_s.number, 'lines', v_lines));
  end if;

  update public.inventory_sessions set status = 'aplicado', closed_by = auth.uid(), closed_at = now(),
         adjustment_document_id = (v_doc->>'id')::uuid
   where id = p_session;
  perform app.log(v_s.company_id, 'operation', 'inventario', 'inventario_fisico_aplicado', 'inventory_sessions', p_session::text,
    jsonb_build_object('numero', v_s.number, 'ajuste', v_doc->>'number', 'diferencias', jsonb_array_length(v_lines)), v_s.branch_id);
  return jsonb_build_object('ok', true, 'adjustment_number', v_doc->>'number', 'differences', jsonb_array_length(v_lines));
end $$;

create or replace function public.cancel_inventory_session(p_session uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_s public.inventory_sessions;
begin
  select * into v_s from public.inventory_sessions where id = p_session for update;
  if not found then raise exception 'Inventario no encontrado' using errcode = 'P0002'; end if;
  if not app.has_perm(v_s.company_id, 'inventario.fisico') or not app.can_access_branch(v_s.branch_id) then
    return app.deny(v_s.company_id, 'inventario', 'permiso_denegado', 'No tiene permiso para cancelar inventarios', jsonb_build_object('sesion', p_session));
  end if;
  if v_s.status <> 'abierto' then raise exception 'El inventario ya está cerrado' using errcode = '22023'; end if;
  update public.inventory_sessions set status = 'cancelado', closed_by = auth.uid(), closed_at = now() where id = p_session;
  perform app.log(v_s.company_id, 'operation', 'inventario', 'inventario_fisico_cancelado', 'inventory_sessions', p_session::text,
    jsonb_build_object('numero', v_s.number), v_s.branch_id);
  return jsonb_build_object('ok', true);
end $$;

-- Reporte de existencias por bodega (con valorización si puede ver costos).
create or replace function public.stock_report(
  p_company uuid, p_warehouse uuid, p_query text default null, p_filter text default 'todos',
  p_category uuid default null, p_limit int default 50, p_offset int default 0
) returns table (
  product_id uuid, code text, name text, category_name text, unit_code text, quantity numeric,
  min_stock numeric, max_stock numeric, tracks_lots boolean, avg_cost numeric, stock_value numeric, total_count bigint
)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_branch uuid;
  v_costs boolean := app.has_perm(p_company, 'productos.ver_costos');
  v_q text := nullif(trim(p_query), '');
begin
  select branch_id into v_branch from public.warehouses where id = p_warehouse and company_id = p_company;
  if v_branch is null or not app.can_see_stock(p_company, v_branch) then
    raise exception 'No tiene acceso a las existencias de esa bodega' using errcode = '42501';
  end if;
  return query
  with base as (
    select p.id, p.code, p.name, c.name as cat, u.code as ucode, coalesce(s.quantity, 0) as qty,
           coalesce(s.min_stock, p.min_stock) as mn, coalesce(s.max_stock, p.max_stock) as mx, p.tracks_lots,
           case when v_costs then coalesce(pc.avg_cost, 0) end as cost
    from public.products p
    join public.product_units u on u.id = p.unit_id
    left join public.product_categories c on c.id = p.category_id
    left join public.inventory_stock s on s.product_id = p.id and s.warehouse_id = p_warehouse
    left join public.product_costs pc on pc.product_id = p.id
    where p.company_id = p_company and p.status = 'activo' and not p.is_kit and not p.is_service
      and (p_category is null or p.category_id = p_category)
      and (v_q is null or p.code ilike v_q || '%' or p.name ilike '%' || v_q || '%'
           or exists (select 1 from public.product_barcodes bc where bc.product_id = p.id and bc.barcode = upper(v_q)))
  )
  select b.id, b.code, b.name, b.cat, b.ucode, b.qty, b.mn, b.mx, b.tracks_lots, b.cost,
         case when v_costs then round(b.qty * b.cost, 2) end, count(*) over ()
  from base b
  where p_filter = 'todos'
     or (p_filter = 'agotado' and b.qty <= 0)
     or (p_filter = 'bajo' and b.qty > 0 and b.qty <= b.mn)
     or (p_filter = 'sobre' and b.mx is not null and b.qty > b.mx)
  order by b.name
  limit least(greatest(p_limit, 1), 500) offset greatest(p_offset, 0);
end $$;

-- Alertas de inventario para el panel principal.
create or replace function public.inventory_alerts(p_company uuid, p_branch uuid default null, p_days int default 30) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v jsonb;
begin
  if not (app.has_perm(p_company, 'inventario.ver') or app.has_perm(p_company, 'productos.ver')) then
    return jsonb_build_object('agotados', null, 'bajo_minimo', null, 'por_vencer', null, 'vencidos', null);
  end if;
  with wh as (
    select w.id from public.warehouses w
     where w.company_id = p_company and w.status = 'activo' and app.can_access_branch(w.branch_id)
       and (p_branch is null or w.branch_id = p_branch)
  ), st as (
    select p.id, p.min_stock, coalesce(sum(s.quantity), 0) as qty
      from public.products p
      left join public.inventory_stock s on s.product_id = p.id and s.warehouse_id in (select id from wh)
     where p.company_id = p_company and p.status = 'activo' and not p.is_kit and not p.is_service
     group by p.id, p.min_stock
  )
  select jsonb_build_object(
    'agotados', (select count(*) from st where qty <= 0),
    'bajo_minimo', (select count(*) from st where qty > 0 and qty <= min_stock),
    'por_vencer', (select count(*) from public.product_lots l where l.warehouse_id in (select id from wh) and l.qty_available > 0
                     and l.exp_date >= current_date and l.exp_date <= current_date + p_days),
    'vencidos', (select count(*) from public.product_lots l where l.warehouse_id in (select id from wh) and l.qty_available > 0
                     and l.exp_date < current_date)
  ) into v;
  return v;
end $$;

revoke all on function public.save_product(uuid, jsonb), public.set_product_status(uuid, text),
  public.search_products(uuid, text, uuid, uuid, text, text, int, int), public.import_products(uuid, jsonb, uuid),
  public.post_inventory_document(uuid, jsonb), public.void_inventory_document(uuid, text),
  public.create_inventory_session(uuid, uuid, uuid[], uuid[], text), public.save_inventory_counts(uuid, jsonb),
  public.apply_inventory_session(uuid), public.cancel_inventory_session(uuid),
  public.stock_report(uuid, uuid, text, text, uuid, int, int), public.inventory_alerts(uuid, uuid, int) from public, anon;
grant execute on function public.save_product(uuid, jsonb), public.set_product_status(uuid, text),
  public.search_products(uuid, text, uuid, uuid, text, text, int, int), public.import_products(uuid, jsonb, uuid),
  public.post_inventory_document(uuid, jsonb), public.void_inventory_document(uuid, text),
  public.create_inventory_session(uuid, uuid, uuid[], uuid[], text), public.save_inventory_counts(uuid, jsonb),
  public.apply_inventory_session(uuid), public.cancel_inventory_session(uuid),
  public.stock_report(uuid, uuid, text, text, uuid, int, int), public.inventory_alerts(uuid, uuid, int) to authenticated;
`;export{e as default};