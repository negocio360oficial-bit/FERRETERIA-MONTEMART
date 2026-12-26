var e=`-- =====================================================================
-- Varias computadoras (etapa 4): códigos repetidos sin conexión, avisos
-- visibles y estado de cada computadora.
--
--  * Si dos computadoras crean sin conexión un producto (o cliente, proveedor,
--    código de barras, marca, categoría…) con el mismo código o nombre, al
--    juntarse la base rechazaba el segundo y todo lo que dependía de él (sus
--    ventas) tampoco llegaba. Ahora app.sync_apply_change lo resuelve solo y
--    de la misma forma en la nube y en cada computadora: se queda con el
--    código el registro de id menor y al otro se le agrega un sufijo
--    («MART-3F2A»), con un aviso «codigo_repetido» para revisarlo.
--    Si se repite una marca de «predeterminado» (cliente, impuesto, bodega,
--    sucursal principal), queda la del id menor.
--  * public.sync_avisos_list: avisos para revisar, con texto claro.
--    public.sync_aviso_revisado: marca como revisado un aviso que no se quita
--    solo (códigos repetidos, facturas de proveedor repetidas).
--  * public.sync_nodes_list: además el número de cada computadora, su último
--    envío y recepción, y cuántos cambios le faltan por recibir.
-- =====================================================================

-- Restricciones únicas que se resuelven solas (dato de configuración, igual en todas las bases).
create table if not exists app.sync_unicos (
  restriccion text primary key,
  tabla       text not null,
  columna     text not null,
  bandera     boolean not null default false,   -- true: columna booleana (se apaga en el que pierde)
  largo       int,                              -- largo máximo del valor
  sep         text not null default '-',
  minusculas  boolean not null default false,
  donde       text not null,                    -- t = fila existente, r = fila que llega
  tipo_aviso  text not null default 'codigo_repetido'
);
revoke all on app.sync_unicos from public, anon, authenticated;

insert into app.sync_unicos(restriccion, tabla, columna, bandera, largo, sep, minusculas, donde, tipo_aviso) values
 ('products_company_id_code_key', 'products', 'code', false, 30, '-', false, 't.company_id = r.company_id and t.code = r.code', 'codigo_repetido'),
 ('product_barcodes_company_id_barcode_key', 'product_barcodes', 'barcode', false, 40, '-', false, 't.company_id = r.company_id and t.barcode = r.barcode', 'codigo_repetido'),
 ('ux_customers_code', 'customers', 'code', false, 20, '-', false, 't.company_id = r.company_id and t.code = r.code', 'codigo_repetido'),
 ('ux_suppliers_code', 'suppliers', 'code', false, 20, '-', false, 't.company_id = r.company_id and t.code = r.code', 'codigo_repetido'),
 ('ux_brands_name', 'product_brands', 'name', false, 80, ' ~', false, 't.company_id = r.company_id and lower(t.name) = lower(r.name)', 'codigo_repetido'),
 ('ux_categories_name', 'product_categories', 'name', false, 80, ' ~', false,
   't.company_id = r.company_id and t.parent_id is not distinct from r.parent_id and lower(t.name) = lower(r.name)', 'codigo_repetido'),
 ('ux_departments_name', 'departments', 'name', false, 120, ' ~', false,
   't.company_id = r.company_id and t.branch_id is not distinct from r.branch_id and lower(t.name) = lower(r.name)', 'codigo_repetido'),
 ('ux_finance_categories', 'finance_categories', 'name', false, 80, ' ~', false,
   't.company_id = r.company_id and t.kind = r.kind and upper(t.name) = upper(r.name)', 'codigo_repetido'),
 ('tax_rates_company_id_name_key', 'tax_rates', 'name', false, 60, ' ~', false, 't.company_id = r.company_id and t.name = r.name', 'codigo_repetido'),
 ('product_units_company_id_code_key', 'product_units', 'code', false, 10, '', false, 't.company_id = r.company_id and t.code = r.code', 'codigo_repetido'),
 ('warehouses_branch_id_code_key', 'warehouses', 'code', false, 20, '-', false, 't.branch_id = r.branch_id and t.code = r.code', 'codigo_repetido'),
 ('registers_branch_id_code_key', 'registers', 'code', false, 20, '-', false, 't.branch_id = r.branch_id and t.code = r.code', 'codigo_repetido'),
 ('branches_company_id_code_key', 'branches', 'code', false, 20, '-', false, 't.company_id = r.company_id and t.code = r.code', 'codigo_repetido'),
 ('payment_methods_company_id_code_key', 'payment_methods', 'code', false, 10, '', false, 't.company_id = r.company_id and t.code = r.code', 'codigo_repetido'),
 ('roles_company_id_code_key', 'roles', 'code', false, 40, '_', true, 't.company_id = r.company_id and t.code = r.code', 'codigo_repetido'),
 ('product_lots_warehouse_id_product_id_lot_number_key', 'product_lots', 'lot_number', false, 40, '-', false,
   't.warehouse_id = r.warehouse_id and t.product_id = r.product_id and t.lot_number = r.lot_number', 'codigo_repetido'),
 ('ux_purchases_supplier_invoice', 'purchases', 'supplier_invoice', false, 40, '-', false,
   't.supplier_id = r.supplier_id and upper(t.supplier_invoice) = upper(r.supplier_invoice) and t.status = ''aplicada'' and r.status = ''aplicada''',
   'factura_repetida'),
 ('ux_customers_default', 'customers', 'is_default', true, null, '', false, 't.company_id = r.company_id and t.is_default and r.is_default', 'predeterminado_repetido'),
 ('ux_tax_default', 'tax_rates', 'is_default', true, null, '', false, 't.company_id = r.company_id and t.is_default and r.is_default', 'predeterminado_repetido'),
 ('ux_warehouse_default', 'warehouses', 'is_default', true, null, '', false, 't.branch_id = r.branch_id and t.is_default and r.is_default', 'predeterminado_repetido'),
 ('ux_branches_one_main', 'branches', 'is_main', true, null, '', false, 't.company_id = r.company_id and t.is_main and r.is_main', 'predeterminado_repetido')
on conflict (restriccion) do update set tabla = excluded.tabla, columna = excluded.columna, bandera = excluded.bandera, largo = excluded.largo,
  sep = excluded.sep, minusculas = excluded.minusculas, donde = excluded.donde, tipo_aviso = excluded.tipo_aviso;

-- Empresa de una fila (por company_id o por su sucursal).
create or replace function app.sync_empresa_de(p_row jsonb) returns uuid
language sql stable security definer set search_path = '' as $$
  select coalesce(app.try_uuid(p_row ->> 'company_id'),
                  (select b.company_id from public.branches b where b.id = app.try_uuid(p_row ->> 'branch_id')))
$$;
revoke all on function app.sync_empresa_de(jsonb) from public, anon, authenticated;

-- Resuelve una restricción única violada al aplicar un cambio recibido. Devuelve la fila que hay que
-- volver a intentar (cambiada si pierde la que llega), o null si no es un caso que se resuelva solo.
-- Regla (igual en todas las bases, sin importar el orden en que lleguen): gana el id menor.
create or replace function app.sync_resolver_unico(p_table text, p_con text, p_row jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  m       app.sync_unicos;
  v_me    uuid := app.try_uuid(p_row ->> 'id');
  v_otro  uuid;
  v_pierde uuid;
  v_val   text;
  v_nuevo text;
  v_suf   text;
begin
  select * into m from app.sync_unicos where restriccion = p_con and tabla = p_table;
  if not found or v_me is null then return null; end if;
  execute format('select t.id from public.%I t, jsonb_populate_record(null::public.%I, $1) r where t.id <> r.id and %s limit 1',
                 p_table, p_table, m.donde) into v_otro using p_row;
  if v_otro is null then return null; end if;
  v_pierde := case when v_me::text > v_otro::text then v_me else v_otro end;

  if m.bandera then
    if v_pierde = v_me then
      p_row := jsonb_set(p_row, array[m.columna], 'false'::jsonb);
    else
      execute format('update public.%I set %I = false where id = $1', p_table, m.columna) using v_otro;
    end if;
    perform app.sync_aviso(app.sync_empresa_de(p_row), m.tipo_aviso, p_table, v_pierde::text, true,
      jsonb_build_object('columna', m.columna, 'queda', least(v_me::text, v_otro::text)));
    return p_row;
  end if;

  v_suf := upper(left(replace(v_pierde::text, '-', ''), 4));
  if m.minusculas then v_suf := lower(v_suf); end if;
  if v_pierde = v_me then
    v_val := p_row ->> m.columna;
  else
    execute format('select %I::text from public.%I where id = $1', m.columna, p_table) into v_val using v_otro;
  end if;
  v_nuevo := left(trim(v_val), coalesce(m.largo, 200) - length(m.sep) - 4) || m.sep || v_suf;
  if v_pierde = v_me then
    p_row := jsonb_set(p_row, array[m.columna], to_jsonb(v_nuevo));
  else
    execute format('update public.%I set %I = $2 where id = $1', p_table, m.columna) using v_otro, v_nuevo;
  end if;
  perform app.sync_aviso(app.sync_empresa_de(p_row), m.tipo_aviso, p_table, v_pierde::text, true,
    jsonb_build_object('columna', m.columna, 'antes', v_val, 'ahora', v_nuevo, 'queda', least(v_me::text, v_otro::text)));
  return p_row;
end $$;
revoke all on function app.sync_resolver_unico(text, text, jsonb) from public, anon, authenticated;

-- Igual que antes y, si choca con un código o nombre único de otro registro, lo resuelve solo.
create or replace function app.sync_apply_change(p_table text, p_op text, p_pk jsonb, p_row jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_rel regclass;
  v_cols text;
  v_set text;
  v_pk text;
  v_where text;
  v_sql text;
  v_row jsonb := p_row;
  v_con text;
  v_nueva jsonb;
begin
  if p_table = '_auth_users' then
    if p_op <> 'D' then
      perform app.sync_apply_auth_user(p_row);
    else
      -- Solo cuentas sueltas (creación que se deshizo): nunca la de un miembro.
      delete from auth.users u where u.id = (p_pk ->> 'id')::uuid
         and not exists (select 1 from public.company_members m where m.user_id = u.id);
    end if;
    return;
  end if;
  if p_table = 'profiles' and p_op = 'D' then return; end if;  -- se borra solo junto con su cuenta
  v_rel := to_regclass(format('public.%I', p_table));
  if v_rel is null or p_table = 'permissions' then raise exception 'Tabla no sincronizable: %', p_table using errcode = '22023'; end if;
  select string_agg(quote_ident(a.attname), ', ' order by array_position(i.indkey::int2[], a.attnum)),
         string_agg(format('t.%1$I = (jsonb_populate_record(null::public.%2$I, $1)).%1$I', a.attname, p_table), ' and ')
    into v_pk, v_where
    from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any(i.indkey)
   where i.indrelid = v_rel and i.indisprimary;
  if p_op = 'D' then
    execute format('delete from public.%I t where %s', p_table, v_where) using p_pk;
    return;
  end if;
  select string_agg(quote_ident(a.attname), ', ' order by a.attnum),
         string_agg(format('%1$I = excluded.%1$I', a.attname), ', ' order by a.attnum)
           filter (where not (a.attnum = any(i.indkey)))
    into v_cols, v_set
    from pg_attribute a join pg_index i on i.indrelid = a.attrelid and i.indisprimary
   where a.attrelid = v_rel and a.attnum > 0 and not a.attisdropped and a.attgenerated = '' and p_row ? a.attname;
  v_sql := format('insert into public.%I as t (%s) overriding system value select %s from jsonb_populate_record(null::public.%I, $1) on conflict (%s) do %s',
                  p_table, v_cols, v_cols, p_table, v_pk,
                  case when p_table = 'audit_logs' or v_set is null then 'nothing' else 'update set ' || v_set end);
  for i in 1..6 loop
    begin
      execute v_sql using v_row;
      exit;
    exception when unique_violation then
      get stacked diagnostics v_con = constraint_name;
      v_nueva := case when i < 6 then app.sync_resolver_unico(p_table, v_con, v_row) end;
      if v_nueva is null then raise; end if;
      v_row := v_nueva;
    end;
  end loop;
  perform app.sync_recalc(p_table, v_row);
end $$;

-- ------------------------------------------------ avisos visibles
create or replace function public.sync_avisos_list(p_company uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.has_perm(p_company, 'empresa.editar') then return '[]'::jsonb; end if;
  return coalesce((
    select jsonb_agg(x.j order by x.creado desc)
      from (
        select a.creado, jsonb_build_object(
          'id', a.id, 'tipo', a.tipo, 'creado', a.creado, 'actualizado', a.actualizado,
          'se_quita_solo', a.tipo not in ('codigo_repetido', 'factura_repetida', 'predeterminado_repetido'),
          'texto', case a.tipo
            when 'existencia_negativa' then
              'Existencia negativa: «' || coalesce(p.name, '?') || '» (' || coalesce(p.code, '') || ') quedó en '
              || trim(to_char((a.detalle ->> 'existencia')::numeric, 'FM999999990.###')) || ' en ' || coalesce(w.name, 'la bodega')
              || '. Se vendió en dos computadoras más de lo que había: revise con un conteo o una entrada.'
            when 'lote_negativo' then
              'El lote ' || coalesce(a.detalle ->> 'lote', '') || ' de «' || coalesce(p.name, '?') || '» quedó en '
              || coalesce(a.detalle ->> 'disponible', '?') || '. Revise el lote.'
            when 'cobro_excedente' then
              'La cuenta por cobrar ' || coalesce(a.detalle ->> 'cuenta', '') || ' de ' || coalesce(c.name, 'un cliente')
              || ' se cobró de más en dos computadoras (C$ ' || coalesce(a.detalle ->> 'excedente', '?') || '). Devuelva el excedente o déjelo como anticipo.'
            when 'pago_excedente' then
              'La cuenta por pagar ' || coalesce(a.detalle ->> 'cuenta', '') || ' de ' || coalesce(s.trade_name, 'un proveedor')
              || ' se pagó de más en dos computadoras (C$ ' || coalesce(a.detalle ->> 'excedente', '?') || '). Pida el reintegro al proveedor.'
            when 'devolucion_excedente' then
              'Se devolvió más de lo vendido de «' || coalesce(p.name, '?') || '» (vendido ' || coalesce(a.detalle ->> 'vendido', '?')
              || ', devuelto ' || coalesce(a.detalle ->> 'devuelto', '?') || ') en dos computadoras. Revise las devoluciones.'
            when 'turno_duplicado' then
              coalesce(u.full_name, 'Un cajero') || ' tiene ' || coalesce(a.detalle ->> 'turnos_abiertos', '2')
              || ' turnos abiertos en computadoras distintas. Cierre los que sobren.'
            when 'caja_duplicada' then
              'La caja ' || coalesce(rg.code, '') || ' tiene ' || coalesce(a.detalle ->> 'turnos_abiertos', '2')
              || ' turnos abiertos (se abrió a la vez en dos computadoras). Cierre los que sobren.'
            when 'codigo_repetido' then
              'Se creó en dos computadoras el mismo ' || case a.tabla when 'products' then 'código de producto'
                when 'product_barcodes' then 'código de barras' when 'customers' then 'código de cliente'
                when 'suppliers' then 'código de proveedor' when 'product_lots' then 'número de lote' else 'código o nombre' end
              || ' «' || coalesce(a.detalle ->> 'antes', '?') || '». Uno quedó como «' || coalesce(a.detalle ->> 'ahora', '?')
              || '»: revise si son lo mismo y corríjalo.'
            when 'factura_repetida' then
              'La factura de proveedor «' || coalesce(a.detalle ->> 'antes', '?') || '» se registró en dos computadoras; una quedó como «'
              || coalesce(a.detalle ->> 'ahora', '?') || '». Revise si es la misma compra y anule la repetida.'
            when 'predeterminado_repetido' then
              'Se marcó en dos computadoras un registro como predeterminado (' || a.tabla || '). Quedó uno solo: revise que sea el correcto.'
            else a.tipo end) as j
          from app.sync_avisos a
          left join public.products p on p.id = app.try_uuid(coalesce(a.detalle ->> 'producto', ''))
          left join public.warehouses w on w.id = app.try_uuid(coalesce(a.detalle ->> 'bodega', ''))
          left join public.customers c on c.id = app.try_uuid(coalesce(a.detalle ->> 'cliente', ''))
          left join public.suppliers s on s.id = app.try_uuid(coalesce(a.detalle ->> 'proveedor', ''))
          left join public.profiles u on u.id = app.try_uuid(coalesce(a.detalle ->> 'usuario', ''))
          left join public.registers rg on rg.id = app.try_uuid(coalesce(a.detalle ->> 'caja', ''))
         where a.company_id = p_company
         order by a.creado desc
         limit 200) x), '[]'::jsonb);
end $$;
revoke all on function public.sync_avisos_list(uuid) from public, anon;
grant execute on function public.sync_avisos_list(uuid) to authenticated;

-- Marca como revisado un aviso que no se quita solo (queda en la bitácora).
create or replace function public.sync_aviso_revisado(p_aviso bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_a app.sync_avisos;
begin
  select * into v_a from app.sync_avisos where id = p_aviso;
  if not found then raise exception 'Aviso no encontrado' using errcode = 'P0002'; end if;
  if not app.has_perm(v_a.company_id, 'empresa.editar') then
    return app.deny(v_a.company_id, 'empresa', 'permiso_denegado', 'No tiene permiso para revisar los avisos',
      jsonb_build_object('aviso', p_aviso));
  end if;
  if v_a.tipo not in ('codigo_repetido', 'factura_repetida', 'predeterminado_repetido') then
    raise exception 'Este aviso se quita solo cuando se corrige lo que lo causa' using errcode = '22023';
  end if;
  delete from app.sync_avisos where id = p_aviso;
  perform app.log(v_a.company_id, 'operation', 'empresa', 'aviso_revisado', 'sync_avisos', p_aviso::text,
    jsonb_build_object('tipo', v_a.tipo, 'tabla', v_a.tabla, 'detalle', v_a.detalle));
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.sync_aviso_revisado(bigint) from public, anon;
grant execute on function public.sync_aviso_revisado(bigint) to authenticated;

-- ------------------------------------------------ estado de cada computadora
create or replace function public.sync_nodes_list(p_company uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not app.has_perm(p_company, 'empresa.editar') then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', n.id, 'name', n.name, 'status', n.status, 'numero', n.numero,
      'created_at', n.created_at, 'claimed_at', n.claimed_at, 'last_seen_at', n.last_seen_at,
      'last_pull_at', n.last_pull_at, 'last_push_at', n.last_push_at, 'link_expires_at', n.link_expires_at,
      'por_recibir', case when n.status = 'activo' then
          (select count(*) from (select 1 from app.sync_changes c
                                  where c.id > n.pull_cursor and c.company_id = n.company_id and c.origen is distinct from n.id
                                  limit 10000) x) end) order by n.numero nulls last, n.created_at desc)
    from app.sync_nodes n where n.company_id = p_company and n.status <> 'revocado'), '[]'::jsonb);
end $$;

select app.sync_install_capture();
select app.sync_wrap_triggers();
`;export{e as default};