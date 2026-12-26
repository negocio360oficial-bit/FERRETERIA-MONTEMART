var e=`-- =====================================================================
-- Varias computadoras sin internet (etapa 1): los saldos se calculan a
-- partir de los movimientos.
--
-- Hasta ahora la sincronización copiaba la fila tal como quedó del otro lado.
-- Con varias computadoras vendiendo a la vez, una copia de «quedan 5» pisaría
-- a la otra. Ahora estos saldos NUNCA se copian: cada base los recalcula con
-- los movimientos que tiene (que sí se copian y nunca se pisan), así todas
-- llegan al mismo resultado sin importar el orden en que reciban los cambios:
--
--   inventory_stock.quantity            = Σ inventory_movements.quantity (bodega, producto)
--   product_lots.qty_available          = Σ movimientos del lote
--   product_lots.qty_received           = Σ entradas (entrada, compra, traslado) del lote
--   accounts_receivable.balance/status  = monto − abonos aplicados − crédito de devoluciones
--   accounts_payable.balance/status     = monto − pagos aplicados
--   sale_items.returned_qty             = Σ cantidades devueltas
--   purchase_order_items.received_qty   = Σ recibido en compras no anuladas
--
-- Si al juntar lo hecho en varias computadoras algo se pasa (dos cajas cobran
-- la misma cuenta, dos devuelven el mismo artículo, un lote queda negativo),
-- no se pierde nada: se anota un aviso para revisarlo en app.sync_avisos.
-- Antes de esta migración se comprobó, con todos los datos de prueba y los de
-- producción, que cada saldo guardado es exactamente igual a su fórmula.
-- =====================================================================

-- Un lote puede quedar negativo al juntar ventas sin conexión de dos
-- computadoras (las existencias ya lo admitían). Revisado: el FEFO y los
-- reportes solo miran lotes con qty_available > 0.
alter table public.product_lots drop constraint if exists product_lots_qty_available_check;

-- Avisos para revisar (uno por objeto y tipo; se borra solo si deja de aplicar).
create table if not exists app.sync_avisos (
  id          bigint generated always as identity primary key,
  company_id  uuid not null,
  tipo        text not null,
  tabla       text not null,
  ref_id      text not null,
  detalle     jsonb not null default '{}'::jsonb,
  creado      timestamptz not null default now(),
  actualizado timestamptz not null default now(),
  unique (tipo, tabla, ref_id)
);
create index if not exists ix_sync_avisos_company on app.sync_avisos(company_id, creado desc);
revoke all on app.sync_avisos from public, anon, authenticated;

create or replace function app.sync_aviso(p_company uuid, p_tipo text, p_tabla text, p_ref text, p_activo boolean, p_detalle jsonb)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_activo then
    insert into app.sync_avisos(company_id, tipo, tabla, ref_id, detalle) values (p_company, p_tipo, p_tabla, p_ref, p_detalle)
    on conflict (tipo, tabla, ref_id) do update set detalle = excluded.detalle, actualizado = now()
     where app.sync_avisos.detalle is distinct from excluded.detalle;
  else
    delete from app.sync_avisos where tipo = p_tipo and tabla = p_tabla and ref_id = p_ref;
  end if;
end $$;

-- ------------------------------------------------------------ recálculos
create or replace function app.recalc_stock(p_warehouse uuid, p_product uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_qty numeric;
  v_w   record;
  v_neg boolean;
begin
  select w.company_id, w.branch_id into v_w from public.warehouses w where w.id = p_warehouse;
  if not found or not exists (select 1 from public.products where id = p_product) then return; end if;
  select coalesce(sum(quantity), 0) into v_qty from public.inventory_movements
   where warehouse_id = p_warehouse and product_id = p_product;
  insert into public.inventory_stock as s (company_id, branch_id, warehouse_id, product_id, quantity)
  values (v_w.company_id, v_w.branch_id, p_warehouse, p_product, v_qty)
  on conflict (warehouse_id, product_id) do update set quantity = excluded.quantity, updated_at = now()
   where s.quantity is distinct from excluded.quantity;
  select not coalesce(cs.allow_negative_stock, false) into v_neg from public.company_settings cs where cs.company_id = v_w.company_id;
  perform app.sync_aviso(v_w.company_id, 'existencia_negativa', 'inventory_stock', p_warehouse || '/' || p_product,
    v_qty < 0 and coalesce(v_neg, true),
    jsonb_build_object('bodega', p_warehouse, 'producto', p_product, 'existencia', v_qty));
end $$;

create or replace function app.recalc_lot(p_lot uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_l   public.product_lots;
  v_av  numeric;
  v_rec numeric;
begin
  select * into v_l from public.product_lots where id = p_lot;
  if not found then return; end if;
  select coalesce(sum(quantity), 0),
         coalesce(sum(quantity) filter (where quantity > 0 and movement_type in ('entrada', 'compra', 'traslado_entrada')), 0)
    into v_av, v_rec
    from public.inventory_movements where lot_id = p_lot;
  if v_l.qty_available is distinct from v_av or v_l.qty_received is distinct from v_rec then
    update public.product_lots set qty_available = v_av, qty_received = v_rec where id = p_lot;
  end if;
  perform app.sync_aviso(v_l.company_id, 'lote_negativo', 'product_lots', p_lot::text, v_av < 0,
    jsonb_build_object('lote', v_l.lot_number, 'producto', v_l.product_id, 'disponible', v_av));
end $$;

create or replace function app.recalc_receivable(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_a      public.accounts_receivable;
  v_bal    numeric;
  v_status text;
begin
  select * into v_a from public.accounts_receivable where id = p_id;
  if not found then return; end if;
  v_bal := v_a.amount
    - coalesce((select sum(pa.amount) from public.payment_allocations pa join public.customer_payments p on p.id = pa.payment_id
                 where pa.receivable_id = p_id and p.status = 'aplicado'), 0)
    - coalesce((select sum(r.credit_applied) from public.sale_returns r where r.sale_id = v_a.sale_id), 0);
  -- Cobrada de más (p. ej., dos cajas recibieron el mismo abono sin conexión): queda pagada y se avisa del excedente.
  perform app.sync_aviso(v_a.company_id, 'cobro_excedente', 'accounts_receivable', p_id::text, v_bal < 0,
    jsonb_build_object('cuenta', v_a.number, 'cliente', v_a.customer_id, 'excedente', -v_bal));
  if v_a.status = 'anulada' then return; end if;  -- anulada: queda como está
  v_bal := least(greatest(v_bal, 0), v_a.amount);
  v_status := case when v_bal = 0 then 'pagada' else 'pendiente' end;
  if v_a.balance is distinct from v_bal or v_a.status is distinct from v_status then
    update public.accounts_receivable
       set balance = v_bal, status = v_status,
           paid_at = case when v_status = 'pagada' then coalesce(v_a.paid_at, now()) end,
           updated_at = now()
     where id = p_id;
  end if;
end $$;

create or replace function app.recalc_payable(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_a      public.accounts_payable;
  v_bal    numeric;
  v_status text;
begin
  select * into v_a from public.accounts_payable where id = p_id;
  if not found then return; end if;
  v_bal := v_a.amount
    - coalesce((select sum(pa.amount) from public.supplier_payment_allocations pa join public.supplier_payments p on p.id = pa.payment_id
                 where pa.payable_id = p_id and p.status = 'aplicado'), 0);
  perform app.sync_aviso(v_a.company_id, 'pago_excedente', 'accounts_payable', p_id::text, v_bal < 0,
    jsonb_build_object('cuenta', v_a.number, 'proveedor', v_a.supplier_id, 'excedente', -v_bal));
  if v_a.status = 'anulada' then return; end if;  -- anulada: queda como está
  v_bal := least(greatest(v_bal, 0), v_a.amount);
  v_status := case when v_bal = 0 then 'pagada' else 'pendiente' end;
  if v_a.balance is distinct from v_bal or v_a.status is distinct from v_status then
    update public.accounts_payable
       set balance = v_bal, status = v_status,
           paid_at = case when v_status = 'pagada' then coalesce(v_a.paid_at, now()) end,
           updated_at = now()
     where id = p_id;
  end if;
end $$;

create or replace function app.recalc_returned(p_item uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_i   public.sale_items;
  v_ret numeric;
begin
  select * into v_i from public.sale_items where id = p_item;
  if not found then return; end if;
  select coalesce(sum(quantity), 0) into v_ret from public.sale_return_items where sale_item_id = p_item;
  perform app.sync_aviso(v_i.company_id, 'devolucion_excedente', 'sale_items', p_item::text, v_ret > v_i.quantity,
    jsonb_build_object('venta', v_i.sale_id, 'producto', v_i.product_id, 'vendido', v_i.quantity, 'devuelto', v_ret));
  v_ret := least(v_ret, v_i.quantity);
  if v_i.returned_qty is distinct from v_ret then
    update public.sale_items set returned_qty = v_ret where id = p_item;
  end if;
end $$;

create or replace function app.recalc_received(p_item uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_rec numeric;
begin
  select coalesce(sum(pi.quantity), 0) into v_rec
    from public.purchase_items pi join public.purchases p on p.id = pi.purchase_id
   where pi.order_item_id = p_item and p.status <> 'anulada';
  update public.purchase_order_items set received_qty = v_rec where id = p_item and received_qty is distinct from v_rec;
end $$;

-- Tablas cuyos saldos se recalculan (lo que llega de otra computadora no los pisa).
create or replace function app.sync_es_derivada(p_table text) returns boolean
language sql immutable set search_path = '' as $$
  select p_table in ('inventory_stock', 'product_lots', 'accounts_receivable', 'accounts_payable', 'sale_items', 'purchase_order_items')
$$;
grant execute on function app.sync_es_derivada(text) to public;

-- Después de aplicar un cambio recibido: recalcula los saldos que dependen de él.
create or replace function app.sync_recalc(p_table text, p_row jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  case p_table
    when 'inventory_movements' then
      perform app.recalc_stock((p_row ->> 'warehouse_id')::uuid, (p_row ->> 'product_id')::uuid);
      if p_row ->> 'lot_id' is not null then perform app.recalc_lot((p_row ->> 'lot_id')::uuid); end if;
    when 'inventory_stock' then
      perform app.recalc_stock((p_row ->> 'warehouse_id')::uuid, (p_row ->> 'product_id')::uuid);
    when 'product_lots' then
      perform app.recalc_lot((p_row ->> 'id')::uuid);
    when 'accounts_receivable' then
      perform app.recalc_receivable((p_row ->> 'id')::uuid);
    when 'payment_allocations' then
      perform app.recalc_receivable((p_row ->> 'receivable_id')::uuid);
    when 'customer_payments' then
      for r in select receivable_id from public.payment_allocations where payment_id = (p_row ->> 'id')::uuid loop
        perform app.recalc_receivable(r.receivable_id);
      end loop;
    when 'sale_returns' then
      for r in select id from public.accounts_receivable where sale_id = (p_row ->> 'sale_id')::uuid loop
        perform app.recalc_receivable(r.id);
      end loop;
    when 'accounts_payable' then
      perform app.recalc_payable((p_row ->> 'id')::uuid);
    when 'supplier_payment_allocations' then
      perform app.recalc_payable((p_row ->> 'payable_id')::uuid);
    when 'supplier_payments' then
      for r in select payable_id from public.supplier_payment_allocations where payment_id = (p_row ->> 'id')::uuid loop
        perform app.recalc_payable(r.payable_id);
      end loop;
    when 'sale_items' then
      perform app.recalc_returned((p_row ->> 'id')::uuid);
    when 'sale_return_items' then
      perform app.recalc_returned((p_row ->> 'sale_item_id')::uuid);
    when 'purchase_order_items' then
      perform app.recalc_received((p_row ->> 'id')::uuid);
    when 'purchase_items' then
      if p_row ->> 'order_item_id' is not null then perform app.recalc_received((p_row ->> 'order_item_id')::uuid); end if;
    when 'purchases' then
      for r in select distinct order_item_id from public.purchase_items
                where purchase_id = (p_row ->> 'id')::uuid and order_item_id is not null loop
        perform app.recalc_received(r.order_item_id);
      end loop;
    else null;
  end case;
end $$;

-- Recalcula todos los saldos de una empresa (tras una copia o restauración, y para comprobar).
-- Devuelve 1 si algún saldo cambió, 0 si todo cuadraba.
create or replace function app.sync_recalc_empresa(p_company uuid) returns int
language plpgsql security definer set search_path = '' as $$
declare
  r record;
  v_antes text;
  v_huella text := $q$
    select md5(concat_ws('|',
      (select string_agg(warehouse_id::text || product_id::text || ':' || quantity, ',' order by warehouse_id, product_id) from public.inventory_stock where company_id = $1),
      (select string_agg(id || ':' || qty_available || ':' || qty_received, ',' order by id) from public.product_lots where company_id = $1),
      (select string_agg(id || ':' || balance || status, ',' order by id) from public.accounts_receivable where company_id = $1),
      (select string_agg(id || ':' || balance || status, ',' order by id) from public.accounts_payable where company_id = $1),
      (select string_agg(id || ':' || returned_qty, ',' order by id) from public.sale_items where company_id = $1 and returned_qty <> 0),
      (select string_agg(id || ':' || received_qty, ',' order by id) from public.purchase_order_items where company_id = $1)))$q$;
  v_despues text;
  v_apply text := coalesce(current_setting('app.sync_apply', true), '');
begin
  -- Como al aplicar lo recibido: sin repetir reglas ni la guardia de la tienda.
  perform set_config('app.sync_apply', 'on', true);
  execute v_huella into v_antes using p_company;
  for r in select distinct warehouse_id, product_id from public.inventory_movements where company_id = p_company
           union select warehouse_id, product_id from public.inventory_stock where company_id = p_company loop
    perform app.recalc_stock(r.warehouse_id, r.product_id);
  end loop;
  for r in select id from public.product_lots where company_id = p_company loop perform app.recalc_lot(r.id); end loop;
  for r in select id from public.accounts_receivable where company_id = p_company loop perform app.recalc_receivable(r.id); end loop;
  for r in select id from public.accounts_payable where company_id = p_company loop perform app.recalc_payable(r.id); end loop;
  for r in select distinct sale_item_id as id from public.sale_return_items where company_id = p_company
           union select id from public.sale_items where company_id = p_company and returned_qty <> 0 loop
    perform app.recalc_returned(r.id);
  end loop;
  for r in select id from public.purchase_order_items where company_id = p_company loop perform app.recalc_received(r.id); end loop;
  execute v_huella into v_despues using p_company;
  perform set_config('app.sync_apply', v_apply, true);
  return case when v_despues is distinct from v_antes then 1 else 0 end;
end $$;
revoke all on function app.sync_recalc_empresa(uuid) from public, anon, authenticated;

-- ------------------------------------------- aplicar cambios recibidos
-- Igual que antes y, al final, recalcula los saldos que dependen del cambio.
create or replace function app.sync_apply_change(p_table text, p_op text, p_pk jsonb, p_row jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_rel regclass;
  v_cols text;
  v_set text;
  v_pk text;
  v_where text;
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
  execute format('insert into public.%I as t (%s) overriding system value select %s from jsonb_populate_record(null::public.%I, $1) on conflict (%s) do %s',
                 p_table, v_cols, v_cols, p_table, v_pk,
                 case when p_table = 'audit_logs' or v_set is null then 'nothing' else 'update set ' || v_set end)
    using p_row;
  perform app.sync_recalc(p_table, p_row);
end $$;

select app.sync_install_capture();
select app.sync_wrap_triggers();
`;export{e as default};