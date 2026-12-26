var e=`-- =====================================================================
-- FASE 4 · MÓDULO 5: PROMOCIONES DE PRODUCTOS
--
-- Reglas:
--   * Una promoción fija un precio especial para un producto, en una lista de
--     precios (o en todas), desde una cantidad mínima y entre dos fechas.
--   * El servidor aplica la promoción al calcular el precio (app.price_lines):
--     ventas, cotizaciones, apartados y la vista previa la usan siempre; si hay
--     varias vigentes gana el precio más bajo y nunca sube el precio de lista.
--   * Se administran con el permiso «precios.modificar» y solo por RPC; no se
--     borran (se desactivan) y cada cambio queda en la bitácora.
-- =====================================================================

create table public.promotions (
  id                  uuid primary key default gen_random_uuid(),
  company_id          uuid not null references public.companies(id) on delete restrict,
  product_id          uuid not null references public.products(id) on delete restrict,
  name                text not null check (length(trim(name)) between 2 and 80),
  price_list_position smallint check (price_list_position is null or price_list_position between 1 and 10),
  min_qty             numeric(14,3) not null default 1 check (min_qty > 0),
  promo_price         numeric(14,2) not null check (promo_price >= 0),
  starts_on           date not null,
  ends_on             date not null,
  status              text not null default 'activo' check (status in ('activo','inactivo')),
  created_by          uuid not null,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  check (ends_on >= starts_on)
);
create index ix_promotions_product on public.promotions(product_id, status, starts_on, ends_on);
create index ix_promotions_company on public.promotions(company_id, ends_on desc);

create trigger trg_promotions_protect before delete on public.promotions
  for each row execute function app.immutable_row();

-- Mejor precio promocional vigente hoy (null si no hay).
create or replace function app.promo_price(p_company uuid, p_product uuid, p_list int, p_qty numeric) returns numeric
language sql stable security definer set search_path = '' as $$
  select min(promo_price) from public.promotions
   where company_id = p_company and product_id = p_product and status = 'activo'
     and (price_list_position is null or price_list_position = p_list)
     and min_qty <= p_qty
     and app.company_today(p_company) between starts_on and ends_on
$$;
revoke all on function app.promo_price(uuid, uuid, int, numeric) from public, anon, authenticated;

-- El precio de lista del renglón incluye la promoción vigente.
select app.patch_function('app.price_lines(uuid, jsonb, integer, boolean)',
$x$      v_price := coalesce(round((v_line->>'unit_price')::numeric, 2), v_list);$x$,
$x$      v_list := least(v_list, app.promo_price(p_company, v_prod.id, p_list_position, v_qty));
      v_price := coalesce(round((v_line->>'unit_price')::numeric, 2), v_list);$x$);

-- ---------------------------------------------------------------------
-- RPC
-- p: {id?, product_id, name, price_list_position? (null = todas), min_qty?, promo_price, starts_on, ends_on, status?}
-- ---------------------------------------------------------------------
create or replace function public.save_promotion(p_company uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_id    uuid := app.try_uuid(p->>'id');
  v_old   public.promotions;
  v_prod  record;
  v_list  int := (p->>'price_list_position')::int;
  v_min   numeric := coalesce((p->>'min_qty')::numeric, 1);
  v_price numeric := round((p->>'promo_price')::numeric, 2);
  v_from  date := (p->>'starts_on')::date;
  v_to    date := (p->>'ends_on')::date;
  v_st    text := coalesce(p->>'status', 'activo');
  v_name  text := trim(coalesce(p->>'name', ''));
begin
  if auth.uid() is null then raise exception 'Sesión no válida' using errcode = '28000'; end if;
  if not app.has_perm(p_company, 'precios.modificar') then
    return app.deny(p_company, 'productos', 'permiso_denegado', 'No tiene permiso para administrar promociones', jsonb_build_object('producto', p->>'product_id'));
  end if;
  if v_id is not null then
    select * into v_old from public.promotions where id = v_id and company_id = p_company for update;
    if not found then raise exception 'Promoción no encontrada' using errcode = 'P0002'; end if;
  end if;
  select pr.id, pr.code, pr.name, pr.status, u.allow_decimals into v_prod from public.products pr join public.product_units u on u.id = pr.unit_id
   where pr.id = app.try_uuid(p->>'product_id') and pr.company_id = p_company;
  if not found then raise exception 'Producto no válido' using errcode = '22023'; end if;
  if length(v_name) < 2 or length(v_name) > 80 then raise exception 'Indique el nombre de la promoción' using errcode = '22023'; end if;
  if v_list is not null and not exists (select 1 from public.price_lists where company_id = p_company and position = v_list) then
    raise exception 'Lista de precios no válida' using errcode = '22023';
  end if;
  if v_min is null or v_min <= 0 or (not v_prod.allow_decimals and v_min <> trunc(v_min)) then
    raise exception 'Cantidad mínima no válida' using errcode = '22023';
  end if;
  if v_price is null or v_price < 0 then raise exception 'Precio promocional no válido' using errcode = '22023'; end if;
  if v_from is null or v_to is null or v_to < v_from then raise exception 'Fechas de la promoción no válidas' using errcode = '22023'; end if;
  if v_to - v_from > 366 then raise exception 'Una promoción dura como máximo un año' using errcode = '22023'; end if;
  if v_id is null and v_to < app.company_today(p_company) then raise exception 'La promoción ya terminó' using errcode = '22023'; end if;
  if v_st not in ('activo','inactivo') then raise exception 'Estado no válido' using errcode = '22023'; end if;
  if v_price >= coalesce((select pp.price from public.product_prices pp join public.price_lists pl on pl.id = pp.price_list_id
                           where pp.product_id = v_prod.id and pl.position = coalesce(v_list, 1)), v_price + 1) then
    raise exception 'El precio promocional debe ser menor que el precio de lista' using errcode = '22023';
  end if;

  if v_id is null then
    insert into public.promotions(company_id, product_id, name, price_list_position, min_qty, promo_price, starts_on, ends_on, status, created_by)
    values (p_company, v_prod.id, v_name, v_list, v_min, v_price, v_from, v_to, v_st, auth.uid())
    returning id into v_id;
  else
    update public.promotions set product_id = v_prod.id, name = v_name, price_list_position = v_list, min_qty = v_min, promo_price = v_price,
           starts_on = v_from, ends_on = v_to, status = v_st, updated_at = now()
     where id = v_id;
  end if;
  perform app.log(p_company, 'operation', 'productos', case when v_old.id is null then 'promocion_creada' else 'promocion_modificada' end,
    'promotions', v_id::text,
    jsonb_build_object('producto', v_prod.code, 'nombre', v_name, 'precio', v_price, 'cantidad_minima', v_min, 'lista', v_list,
      'desde', v_from, 'hasta', v_to, 'estado', v_st,
      'anterior', case when v_old.id is null then null else jsonb_build_object('precio', v_old.promo_price, 'desde', v_old.starts_on,
        'hasta', v_old.ends_on, 'estado', v_old.status, 'cantidad_minima', v_old.min_qty) end), null);
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

-- Promociones vigentes hoy para el punto de venta (por producto y lista).
create or replace function public.active_promotions(p_company uuid, p_products uuid[], p_list_position int default 1)
returns table (product_id uuid, min_qty numeric, promo_price numeric, name text, ends_on date)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.is_member(p_company) then raise exception 'Sin acceso' using errcode = '42501'; end if;
  return query
  select pr.product_id, pr.min_qty, pr.promo_price, pr.name, pr.ends_on from public.promotions pr
   where pr.company_id = p_company and pr.product_id = any(coalesce(p_products, '{}')) and pr.status = 'activo'
     and (pr.price_list_position is null or pr.price_list_position = p_list_position)
     and app.company_today(p_company) between pr.starts_on and pr.ends_on
   order by pr.product_id, pr.min_qty, pr.promo_price
   limit 1000;
end $$;

-- ---------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------
alter table public.promotions enable row level security;
revoke all on public.promotions from anon;
revoke insert, update, delete, truncate on public.promotions from authenticated;
create policy promotions_select on public.promotions for select to authenticated using (app.is_member(company_id));

revoke all on function public.save_promotion(uuid, jsonb), public.active_promotions(uuid, uuid[], int) from public, anon;
grant execute on function public.save_promotion(uuid, jsonb), public.active_promotions(uuid, uuid[], int) to authenticated;
`;export{e as default};