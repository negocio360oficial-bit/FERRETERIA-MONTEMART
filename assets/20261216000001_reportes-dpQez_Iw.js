var e=`-- =====================================================================
-- Fase 5: reportes, utilidad bruta/neta, inventario valorizado y respaldo.
--
-- Todas las funciones de reporte son de solo lectura (STABLE), validan
-- permisos y acceso a sucursal en el servidor y nunca exponen costos a
-- quien no tenga productos.ver_costos o reportes.financieros.
--
-- Criterio contable de ventas: las ventas se cuentan por la fecha de la
-- venta y netas de las devoluciones registradas sobre ellas (proporción de
-- cantidad devuelta). Los importes "netos" van sin IVA.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Renglones de venta (base común de los reportes). Uso interno.
-- ---------------------------------------------------------------------
create or replace function app.report_sale_lines(p_company uuid, p_from date, p_to date, p_branch uuid)
returns table (
  sale_id uuid, sale_date date, branch_id uuid, register_id uuid, user_id uuid, customer_id uuid, customer_name text,
  product_id uuid, code text, description text, unit_code text, category_id uuid,
  quantity numeric, returned_qty numeric, net_qty numeric, revenue numeric, tax numeric, total numeric, cost numeric
)
language sql stable security definer set search_path = '' as $$
  with tz as (select coalesce((select timezone from public.company_settings where company_id = p_company), 'America/Managua') as v)
  select s.id, (s.created_at at time zone tz.v)::date, s.branch_id, s.register_id, s.user_id, s.customer_id, s.customer_name,
         i.product_id, i.code, i.description, i.unit_code, p.category_id,
         i.quantity, i.returned_qty, i.quantity - i.returned_qty,
         round(i.line_subtotal * (i.quantity - i.returned_qty) / i.quantity, 2),
         round(i.tax_amount * (i.quantity - i.returned_qty) / i.quantity, 2),
         round(i.line_total * (i.quantity - i.returned_qty) / i.quantity, 2),
         round(i.unit_cost * (i.quantity - i.returned_qty), 2)
    from tz, public.sales s
    join public.sale_items i on i.sale_id = s.id
    left join public.products p on p.id = i.product_id
   where s.company_id = p_company and s.status = 'completada'
     and app.can_access_branch(s.branch_id) and (p_branch is null or s.branch_id = p_branch)
     and s.created_at >= (p_from::timestamp at time zone tz.v)
     and s.created_at <  ((p_to + 1)::timestamp at time zone tz.v)
$$;
revoke all on function app.report_sale_lines(uuid, date, date, uuid) from public, anon, authenticated;

create or replace function app.report_check_range(p_from date, p_to date, p_branch uuid) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 731 then
    raise exception 'Rango de fechas no válido (máximo dos años)' using errcode = '22023';
  end if;
  if p_branch is not null and not app.can_access_branch(p_branch) then
    raise exception 'Sin acceso a la sucursal' using errcode = '42501';
  end if;
end $$;
revoke all on function app.report_check_range(date, date, uuid) from public, anon, authenticated;

create or replace function app.can_see_costs(p_company uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select app.has_perm(p_company, 'productos.ver_costos') or app.has_perm(p_company, 'reportes.financieros')
$$;
grant execute on function app.can_see_costs(uuid) to authenticated;

-- ---------------------------------------------------------------------
-- Productos vendidos
-- ---------------------------------------------------------------------
create or replace function public.report_sales_by_product(p_company uuid, p_from date, p_to date, p_branch uuid default null)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_costs boolean := app.can_see_costs(p_company);
  v_out jsonb;
begin
  if not app.has_perm(p_company, 'reportes.ventas') then
    raise exception 'No tiene permiso para ver reportes de ventas' using errcode = '42501';
  end if;
  perform app.report_check_range(p_from, p_to, p_branch);

  with g as (
    select l.product_id, coalesce(max(l.code), '') as code, max(l.description) as description, max(l.unit_code) as unit_code,
           max(c.name) as category, sum(l.quantity) as qty, sum(l.returned_qty) as returned, sum(l.net_qty) as net_qty,
           sum(l.revenue) as revenue, sum(l.tax) as tax, sum(l.total) as total, sum(l.cost) as cost,
           count(distinct l.sale_id) as sales
      from app.report_sale_lines(p_company, p_from, p_to, p_branch) l
      left join public.product_categories c on c.id = l.category_id
     group by l.product_id, case when l.product_id is null then l.description end
  )
  select jsonb_build_object(
    'from', p_from, 'to', p_to, 'show_costs', v_costs,
    'rows', coalesce(jsonb_agg(jsonb_build_object(
        'product_id', product_id, 'code', code, 'description', description, 'unit_code', unit_code, 'category', category,
        'sales', sales, 'qty', qty, 'returned', returned, 'net_qty', net_qty,
        'revenue', revenue, 'tax', tax, 'total', total,
        'cost', case when v_costs then cost end,
        'profit', case when v_costs then revenue - cost end,
        'margin', case when v_costs and revenue > 0 then round((revenue - cost) * 100 / revenue, 2) end)
      order by revenue desc, description), '[]'::jsonb),
    'totals', jsonb_build_object(
        'net_qty', coalesce(sum(net_qty), 0), 'revenue', coalesce(sum(revenue), 0), 'tax', coalesce(sum(tax), 0),
        'total', coalesce(sum(total), 0),
        'cost', case when v_costs then coalesce(sum(cost), 0) end,
        'profit', case when v_costs then coalesce(sum(revenue - cost), 0) end,
        'margin', case when v_costs and sum(revenue) > 0 then round(sum(revenue - cost) * 100 / sum(revenue), 2) end))
  into v_out from g;
  return v_out;
end $$;

-- ---------------------------------------------------------------------
-- Resumen de ventas agrupado
-- ---------------------------------------------------------------------
create or replace function public.report_sales_summary(p_company uuid, p_from date, p_to date, p_branch uuid default null,
                                                       p_group text default 'day')
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_costs boolean := app.can_see_costs(p_company);
  v_out jsonb;
begin
  if not app.has_perm(p_company, 'reportes.ventas') then
    raise exception 'No tiene permiso para ver reportes de ventas' using errcode = '42501';
  end if;
  if p_group not in ('day','month','user','register','branch','category','customer') then
    raise exception 'Agrupación no válida' using errcode = '22023';
  end if;
  perform app.report_check_range(p_from, p_to, p_branch);

  with l as (select * from app.report_sale_lines(p_company, p_from, p_to, p_branch)),
  k as (
    select case p_group
             when 'day' then l.sale_date::text
             when 'month' then to_char(l.sale_date, 'YYYY-MM')
             when 'user' then l.user_id::text
             when 'register' then l.register_id::text
             when 'branch' then l.branch_id::text
             when 'category' then coalesce(l.category_id::text, '')
             when 'customer' then l.customer_id::text end as key,
           l.*
      from l
  ),
  g as (
    select key, count(distinct sale_id) as sales, sum(revenue) as revenue, sum(tax) as tax, sum(total) as total, sum(cost) as cost,
           max(customer_name) as customer_name
      from k group by key
  )
  select jsonb_build_object(
    'from', p_from, 'to', p_to, 'group', p_group, 'show_costs', v_costs,
    'rows', coalesce(jsonb_agg(jsonb_build_object(
        'key', g.key,
        'label', case p_group
                   when 'day' then g.key
                   when 'month' then g.key
                   when 'user' then coalesce(nullif((select full_name from public.profiles where id = g.key::uuid), ''),
                                             (select email from public.profiles where id = g.key::uuid), 'Usuario')
                   when 'register' then (select name from public.registers where id = g.key::uuid)
                   when 'branch' then (select name from public.branches where id = g.key::uuid)
                   when 'category' then coalesce((select name from public.product_categories where id = app.try_uuid(g.key)), 'Sin categoría')
                   when 'customer' then g.customer_name end,
        'sales', g.sales, 'revenue', g.revenue, 'tax', g.tax, 'total', g.total,
        'cost', case when v_costs then g.cost end,
        'profit', case when v_costs then g.revenue - g.cost end,
        'margin', case when v_costs and g.revenue > 0 then round((g.revenue - g.cost) * 100 / g.revenue, 2) end)
      order by case when p_group in ('day','month') then g.key end, g.revenue desc), '[]'::jsonb),
    'totals', jsonb_build_object(
        'sales', (select count(distinct sale_id) from l),
        'revenue', coalesce(sum(g.revenue), 0), 'tax', coalesce(sum(g.tax), 0), 'total', coalesce(sum(g.total), 0),
        'cost', case when v_costs then coalesce(sum(g.cost), 0) end,
        'profit', case when v_costs then coalesce(sum(g.revenue - g.cost), 0) end))
  into v_out from g;
  return v_out;
end $$;

-- ---------------------------------------------------------------------
-- Estado de resultados: utilidad bruta y neta
-- ---------------------------------------------------------------------
create or replace function public.report_profit(p_company uuid, p_from date, p_to date, p_branch uuid default null)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_sales record;
  v_exp numeric;
  v_inc numeric;
  v_out jsonb;
begin
  if not (app.has_perm(p_company, 'reportes.financieros') or app.has_perm(p_company, 'finanzas.ver')) then
    raise exception 'No tiene permiso para ver reportes financieros' using errcode = '42501';
  end if;
  perform app.report_check_range(p_from, p_to, p_branch);

  select coalesce(sum(revenue), 0) as revenue, coalesce(sum(cost), 0) as cost, coalesce(sum(tax), 0) as tax,
         count(distinct sale_id) as sales
    into v_sales from app.report_sale_lines(p_company, p_from, p_to, p_branch);

  select coalesce(sum(amount) filter (where kind = 'gasto'), 0), coalesce(sum(amount) filter (where kind = 'ingreso'), 0)
    into v_exp, v_inc
    from public.finance_entries
   where company_id = p_company and status = 'aplicado' and app.can_access_branch(branch_id)
     and (p_branch is null or branch_id = p_branch) and entry_date between p_from and p_to;

  v_out := jsonb_build_object(
    'from', p_from, 'to', p_to, 'sales_count', v_sales.sales,
    'net_sales', v_sales.revenue, 'tax', v_sales.tax, 'cost_of_sales', v_sales.cost,
    'gross_profit', v_sales.revenue - v_sales.cost,
    'gross_margin', case when v_sales.revenue > 0 then round((v_sales.revenue - v_sales.cost) * 100 / v_sales.revenue, 2) end,
    'other_income', v_inc, 'expenses', v_exp,
    'net_profit', v_sales.revenue - v_sales.cost + v_inc - v_exp,
    'net_margin', case when v_sales.revenue > 0 then round((v_sales.revenue - v_sales.cost + v_inc - v_exp) * 100 / v_sales.revenue, 2) end,
    'expenses_by_category', coalesce((
        select jsonb_agg(jsonb_build_object('category', c.name, 'amount', t) order by t desc)
          from (select category_id, sum(amount) t from public.finance_entries
                 where company_id = p_company and kind = 'gasto' and status = 'aplicado' and app.can_access_branch(branch_id)
                   and (p_branch is null or branch_id = p_branch) and entry_date between p_from and p_to
                 group by category_id) e
          join public.finance_categories c on c.id = e.category_id), '[]'::jsonb),
    'income_by_category', coalesce((
        select jsonb_agg(jsonb_build_object('category', c.name, 'amount', t) order by t desc)
          from (select category_id, sum(amount) t from public.finance_entries
                 where company_id = p_company and kind = 'ingreso' and status = 'aplicado' and app.can_access_branch(branch_id)
                   and (p_branch is null or branch_id = p_branch) and entry_date between p_from and p_to
                 group by category_id) e
          join public.finance_categories c on c.id = e.category_id), '[]'::jsonb),
    'months', coalesce((
        select jsonb_agg(jsonb_build_object('month', month, 'net_sales', coalesce(m.revenue, 0), 'cost_of_sales', coalesce(m.cost, 0),
                 'gross_profit', coalesce(m.revenue, 0) - coalesce(m.cost, 0), 'expenses', coalesce(f.exp, 0), 'other_income', coalesce(f.inc, 0),
                 'net_profit', coalesce(m.revenue, 0) - coalesce(m.cost, 0) + coalesce(f.inc, 0) - coalesce(f.exp, 0)) order by month)
          from (select to_char(sale_date, 'YYYY-MM') as month, sum(revenue) revenue, sum(cost) cost
                  from app.report_sale_lines(p_company, p_from, p_to, p_branch) group by 1) m
          full join (select to_char(entry_date, 'YYYY-MM') as month,
                            sum(amount) filter (where kind = 'gasto') exp, sum(amount) filter (where kind = 'ingreso') inc
                       from public.finance_entries
                      where company_id = p_company and status = 'aplicado' and app.can_access_branch(branch_id)
                        and (p_branch is null or branch_id = p_branch) and entry_date between p_from and p_to group by 1) f
            using (month)), '[]'::jsonb)
  );
  return v_out;
end $$;

-- ---------------------------------------------------------------------
-- Inventario valorizado
-- ---------------------------------------------------------------------
create or replace function public.report_inventory_value(p_company uuid, p_warehouse uuid default null)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_costs boolean := app.has_perm(p_company, 'productos.ver_costos');
  v_out jsonb;
begin
  if not (app.has_perm(p_company, 'reportes.inventario') or app.has_perm(p_company, 'inventario.ver')) then
    raise exception 'No tiene permiso para ver reportes de inventario' using errcode = '42501';
  end if;
  if p_warehouse is not null and not exists (
      select 1 from public.warehouses w where w.id = p_warehouse and w.company_id = p_company and app.can_access_branch(w.branch_id)) then
    raise exception 'Almacén no válido' using errcode = '42501';
  end if;

  with r as (
    select p.id, p.code, p.name, c.name as category, u.code as unit_code, sum(st.quantity) as qty,
           max(p.min_stock) as min_stock, coalesce(max(pc.avg_cost), 0) as avg_cost,
           coalesce((select pp.price from public.product_prices pp join public.price_lists pl on pl.id = pp.price_list_id
                      where pp.product_id = p.id and pl.position = 1), 0) as price1
      from public.inventory_stock st
      join public.warehouses w on w.id = st.warehouse_id
      join public.products p on p.id = st.product_id
      left join public.product_categories c on c.id = p.category_id
      left join public.product_units u on u.id = p.unit_id
      left join public.product_costs pc on pc.product_id = p.id
     where st.company_id = p_company and app.can_access_branch(w.branch_id)
       and (p_warehouse is null or st.warehouse_id = p_warehouse) and not p.is_service
     group by p.id, p.code, p.name, c.name, u.code
  )
  select jsonb_build_object(
    'show_costs', v_costs,
    'rows', coalesce(jsonb_agg(jsonb_build_object(
        'product_id', id, 'code', code, 'name', name, 'category', category, 'unit_code', unit_code,
        'qty', qty, 'min_stock', min_stock, 'price1', price1, 'retail_value', round(greatest(qty, 0) * price1, 2),
        'avg_cost', case when v_costs then avg_cost end,
        'cost_value', case when v_costs then round(greatest(qty, 0) * avg_cost, 2) end)
      order by name), '[]'::jsonb),
    'totals', jsonb_build_object(
        'products', count(*) filter (where qty > 0), 'units', coalesce(sum(greatest(qty, 0)), 0),
        'negative', count(*) filter (where qty < 0), 'below_min', count(*) filter (where qty < min_stock),
        'retail_value', coalesce(sum(round(greatest(qty, 0) * price1, 2)), 0),
        'cost_value', case when v_costs then coalesce(sum(round(greatest(qty, 0) * avg_cost, 2)), 0) end))
  into v_out from r;
  return v_out;
end $$;

-- ---------------------------------------------------------------------
-- Respaldo de datos de la empresa (exportación JSON por páginas)
-- ---------------------------------------------------------------------
-- Tablas respaldables: las de \`public\` con columna company_id, más la fila
-- de la propia empresa. El nombre de tabla nunca se interpola sin validar.
create or replace function app.backup_tables() returns table (table_name text, order_by text)
language sql stable security definer set search_path = '' as $$
  select c.relname::text,
         coalesce((select string_agg(quote_ident(a.attname), ', ' order by array_position(i.indkey::int2[], a.attnum))
                     from pg_catalog.pg_index i join pg_catalog.pg_attribute a on a.attrelid = i.indrelid and a.attnum = any(i.indkey)
                    where i.indrelid = c.oid and i.indisprimary), 'ctid')
    from pg_catalog.pg_class c
    join pg_catalog.pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relkind = 'r'
     and (c.relname = 'companies' or exists (select 1 from pg_catalog.pg_attribute a
                                              where a.attrelid = c.oid and a.attname = 'company_id' and not a.attisdropped))
   order by c.relname
$$;
revoke all on function app.backup_tables() from public, anon, authenticated;

create or replace function public.backup_start(p_company uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_tables jsonb;
  v_t record;
  v_n bigint;
begin
  if not app.has_perm(p_company, 'respaldo.ejecutar') then
    return app.deny(p_company, 'sistema', 'permiso_denegado', 'No tiene permiso para generar respaldos', jsonb_build_object('accion', 'respaldo'));
  end if;
  v_tables := '[]'::jsonb;
  for v_t in select * from app.backup_tables() loop
    execute format('select count(*) from public.%I where %s = $1', v_t.table_name,
                   case when v_t.table_name = 'companies' then 'id' else 'company_id' end)
      into v_n using p_company;
    v_tables := v_tables || jsonb_build_object('table', v_t.table_name, 'rows', v_n);
  end loop;
  perform app.log(p_company, 'operation', 'sistema', 'respaldo_generado', 'companies', p_company::text,
                  jsonb_build_object('tablas', jsonb_array_length(v_tables),
                                     'filas', (select sum((e->>'rows')::bigint) from jsonb_array_elements(v_tables) e)));
  return jsonb_build_object('ok', true, 'generated_at', now(), 'tables', v_tables);
end $$;

create or replace function public.backup_table(p_company uuid, p_table text, p_offset int default 0, p_limit int default 1000)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_order text;
  v_rows jsonb;
begin
  if not app.has_perm(p_company, 'respaldo.ejecutar') then
    raise exception 'No tiene permiso para generar respaldos' using errcode = '42501';
  end if;
  select order_by into v_order from app.backup_tables() where table_name = p_table;
  if v_order is null then raise exception 'Tabla no respaldable' using errcode = '22023'; end if;
  if p_offset is null or p_offset < 0 or p_limit is null or p_limit not between 1 and 5000 then
    raise exception 'Paginación no válida' using errcode = '22023';
  end if;
  execute format('select coalesce(jsonb_agg(to_jsonb(t)), ''[]''::jsonb) from (select * from public.%I where %s = $1 order by %s offset $2 limit $3) t',
                 p_table, case when p_table = 'companies' then 'id' else 'company_id' end, v_order)
    into v_rows using p_company, p_offset, p_limit;
  return jsonb_build_object('table', p_table, 'offset', p_offset, 'rows', v_rows);
end $$;

-- ---------------------------------------------------------------------
-- Permisos de ejecución
-- ---------------------------------------------------------------------
revoke all on function public.report_sales_by_product(uuid, date, date, uuid), public.report_sales_summary(uuid, date, date, uuid, text),
  public.report_profit(uuid, date, date, uuid), public.report_inventory_value(uuid, uuid),
  public.backup_start(uuid), public.backup_table(uuid, text, int, int) from public, anon;
grant execute on function public.report_sales_by_product(uuid, date, date, uuid), public.report_sales_summary(uuid, date, date, uuid, text),
  public.report_profit(uuid, date, date, uuid), public.report_inventory_value(uuid, uuid),
  public.backup_start(uuid), public.backup_table(uuid, text, int, int) to authenticated;
`;export{e as default};