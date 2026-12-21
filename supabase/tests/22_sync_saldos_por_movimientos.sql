-- Varias computadoras (etapa 1): los saldos se recalculan con los movimientos.
-- 1) Con TODO lo que hicieron las pruebas anteriores (ventas, devoluciones, compras,
--    abonos, lotes, anulaciones…), cada saldo guardado es igual a su fórmula.
-- 2) Lo que llega de dos computadoras distintas, en cualquier orden y aunque llegue
--    repetido, se suma sin pisarse; lo que se pasa queda con aviso para revisar.
\set ON_ERROR_STOP 1

create or replace function pg_temp.check(p_ok boolean, p_label text) returns void language plpgsql as $$
begin
  if not coalesce(p_ok, false) then raise exception 'FALLO: %', p_label; end if;
  raise notice 'OK: %', p_label;
end $$;
create temp table k (name text primary key, v text);
create or replace function pg_temp.put(p text, v text) returns void language sql as $$
  insert into k values (p, v) on conflict (name) do update set v = excluded.v $$;
create or replace function pg_temp.get(p text) returns text language sql as $$ select v from k where name = p $$;
-- Aplica un cambio como si llegara de otra computadora.
create or replace function pg_temp.llega(p_table text, p_op text, p_row jsonb) returns void language plpgsql as $$
begin
  perform set_config('app.sync_apply', 'on', true);
  perform app.sync_apply_change(p_table, p_op, app.sync_pk_of(p_table, p_row), p_row);
  perform set_config('app.sync_apply', '', true);
end $$;
create or replace function pg_temp.mov(p_id bigint, p_w uuid, p_p uuid, p_lot uuid, p_qty numeric, p_type text default 'venta') returns jsonb
language sql as $$
  select jsonb_build_object('id', p_id, 'company_id', w.company_id, 'branch_id', w.branch_id, 'warehouse_id', p_w, 'product_id', p_p,
    'lot_id', p_lot, 'movement_type', p_type, 'quantity', p_qty, 'qty_before', 0, 'qty_after', 0, 'unit_cost', 0, 'created_at', now())
  from public.warehouses w where w.id = p_w $$;

-- ------------------------------------------------------------ 1) todo cuadra
select pg_temp.check((select count(*) from public.inventory_movements) > 20 and (select count(*) from public.accounts_receivable) > 0
  and (select count(*) from public.accounts_payable) > 0 and (select count(*) from public.sale_return_items) > 0
  and (select count(*) from public.product_lots) > 0 and (select count(*) from public.purchase_order_items) > 0,
  'Hay datos de todas las operaciones de las pruebas anteriores');
select pg_temp.check((select sum(app.sync_recalc_empresa(c.id)) from public.companies c) = 0,
  'Existencias, lotes, cuentas por cobrar y por pagar, devuelto y recibido: cada saldo es igual a su fórmula');
select pg_temp.check(not exists (select 1 from app.sync_avisos a where a.tipo <> 'existencia_negativa'
    or not exists (select 1 from public.inventory_stock s where s.quantity < 0 and a.ref_id = s.warehouse_id || '/' || s.product_id)),
  'Con los datos normales solo hay avisos de existencias que de verdad están negativas');
select pg_temp.check(app.sync_es_derivada('inventory_stock') and app.sync_es_derivada('accounts_receivable') and not app.sync_es_derivada('sales'),
  'Se sabe qué tablas guardan saldos calculados');
select pg_temp.check(not has_table_privilege('authenticated', 'app.sync_avisos', 'select'), 'Los avisos no se leen directamente');

begin;
-- ------------------------------------------------------------ 2a) existencias
select pg_temp.put('w', s.warehouse_id::text), pg_temp.put('p', s.product_id::text), pg_temp.put('q0', s.quantity::text)
  from public.inventory_stock s join public.products p on p.id = s.product_id
 where not p.tracks_lots and s.quantity >= 5 limit 1;
select pg_temp.llega('inventory_movements', 'I', pg_temp.mov(2000000000001, pg_temp.get('w')::uuid, pg_temp.get('p')::uuid, null, -3));
select pg_temp.check((select quantity from public.inventory_stock where warehouse_id = pg_temp.get('w')::uuid and product_id = pg_temp.get('p')::uuid)
  = pg_temp.get('q0')::numeric - 3, 'Llega una venta de la computadora A: la existencia baja 3');
-- Llega la fila de existencia tal como la tenía A (vieja): no pisa lo calculado aquí.
select pg_temp.llega('inventory_stock', 'U', (select to_jsonb(s) || jsonb_build_object('quantity', 999)
  from public.inventory_stock s where warehouse_id = pg_temp.get('w')::uuid and product_id = pg_temp.get('p')::uuid));
select pg_temp.check((select quantity from public.inventory_stock where warehouse_id = pg_temp.get('w')::uuid and product_id = pg_temp.get('p')::uuid)
  = pg_temp.get('q0')::numeric - 3, 'La existencia que manda otra computadora no pisa la de aquí');
select pg_temp.llega('inventory_movements', 'I', pg_temp.mov(3000000000001, pg_temp.get('w')::uuid, pg_temp.get('p')::uuid, null, -2));
select pg_temp.llega('inventory_movements', 'I', pg_temp.mov(3000000000001, pg_temp.get('w')::uuid, pg_temp.get('p')::uuid, null, -2));
select pg_temp.check((select quantity from public.inventory_stock where warehouse_id = pg_temp.get('w')::uuid and product_id = pg_temp.get('p')::uuid)
  = pg_temp.get('q0')::numeric - 5, 'Se suma la venta de la computadora B (y si llega repetida no se cuenta dos veces)');
select pg_temp.llega('inventory_movements', 'I', pg_temp.mov(2000000000002, pg_temp.get('w')::uuid, pg_temp.get('p')::uuid, null, -(pg_temp.get('q0')::numeric)));
select pg_temp.check((select quantity from public.inventory_stock where warehouse_id = pg_temp.get('w')::uuid and product_id = pg_temp.get('p')::uuid) = -5
  and exists (select 1 from app.sync_avisos where tipo = 'existencia_negativa' and ref_id = pg_temp.get('w') || '/' || pg_temp.get('p')),
  'Dos computadoras vendieron lo mismo sin conexión: la existencia queda exacta (negativa) y hay aviso de faltante');
select pg_temp.llega('inventory_movements', 'I', pg_temp.mov(2000000000003, pg_temp.get('w')::uuid, pg_temp.get('p')::uuid, null, 5, 'entrada'));
select pg_temp.check(not exists (select 1 from app.sync_avisos where tipo = 'existencia_negativa' and ref_id = pg_temp.get('w') || '/' || pg_temp.get('p')),
  'Al entrar mercadería el aviso se quita solo');

-- ------------------------------------------------------------ 2b) lotes
select pg_temp.put('lot', l.id::text), pg_temp.put('la', l.qty_available::text), pg_temp.put('lw', l.warehouse_id::text), pg_temp.put('lp', l.product_id::text),
       pg_temp.put('ls', (select quantity from public.inventory_stock s where s.warehouse_id = l.warehouse_id and s.product_id = l.product_id)::text)
  from public.product_lots l where l.qty_available > 0 limit 1;
select pg_temp.llega('inventory_movements', 'I', pg_temp.mov(2000000000010, pg_temp.get('lw')::uuid, pg_temp.get('lp')::uuid, pg_temp.get('lot')::uuid, -(pg_temp.get('la')::numeric)));
select pg_temp.llega('inventory_movements', 'I', pg_temp.mov(3000000000010, pg_temp.get('lw')::uuid, pg_temp.get('lp')::uuid, pg_temp.get('lot')::uuid, -(pg_temp.get('la')::numeric)));
select pg_temp.check((select qty_available from public.product_lots where id = pg_temp.get('lot')::uuid) = -(pg_temp.get('la')::numeric)
  and (select quantity from public.inventory_stock where warehouse_id = pg_temp.get('lw')::uuid and product_id = pg_temp.get('lp')::uuid)
      = pg_temp.get('ls')::numeric - 2 * pg_temp.get('la')::numeric
  and exists (select 1 from app.sync_avisos where tipo = 'lote_negativo' and ref_id = pg_temp.get('lot')),
  'Dos computadoras sacaron del mismo lote: lote y existencia cuadran con lo vendido y hay aviso');

-- ------------------------------------------------------------ 2c) cuentas por cobrar
select pg_temp.put('ar', a.id::text), pg_temp.put('bal', a.balance::text), pg_temp.put('arco', a.company_id::text),
       pg_temp.put('arbr', a.branch_id::text), pg_temp.put('arcu', a.customer_id::text)
  from public.accounts_receivable a where a.status = 'pendiente' order by a.balance desc limit 1;
select pg_temp.put('met', (select id::text from public.payment_methods where company_id = pg_temp.get('arco')::uuid and kind = 'transferencia' limit 1));
select pg_temp.llega('customer_payments', 'I', jsonb_build_object('id', 'b2200000-0000-0000-0000-00000000000' || n, 'company_id', pg_temp.get('arco'),
         'branch_id', pg_temp.get('arbr'), 'customer_id', pg_temp.get('arcu'), 'method_id', pg_temp.get('met'), 'kind', 'transferencia',
         'number', 'SYNC-' || n, 'amount', pg_temp.get('bal'), 'status', 'aplicado', 'user_id', 'b2200000-0000-0000-0000-000000000000'))
  from generate_series(1, 2) n;
select pg_temp.llega('payment_allocations', 'I', jsonb_build_object('payment_id', 'b2200000-0000-0000-0000-000000000001',
  'receivable_id', pg_temp.get('ar'), 'company_id', pg_temp.get('arco'), 'amount', pg_temp.get('bal')));
select pg_temp.check((select balance = 0 and status = 'pagada' and paid_at is not null from public.accounts_receivable where id = pg_temp.get('ar')::uuid),
  'Llega el abono de la computadora A: la cuenta queda pagada');
-- A manda su copia de la cuenta (pagada) y B manda la suya (aún pendiente): no pisan lo calculado.
select pg_temp.llega('accounts_receivable', 'U', (select to_jsonb(a) || jsonb_build_object('balance', pg_temp.get('bal'), 'status', 'pendiente', 'paid_at', null)
  from public.accounts_receivable a where id = pg_temp.get('ar')::uuid));
select pg_temp.check((select balance = 0 and status = 'pagada' from public.accounts_receivable where id = pg_temp.get('ar')::uuid),
  'La copia vieja de la cuenta que manda otra computadora no la vuelve a abrir');
select pg_temp.llega('payment_allocations', 'I', jsonb_build_object('payment_id', 'b2200000-0000-0000-0000-000000000002',
  'receivable_id', pg_temp.get('ar'), 'company_id', pg_temp.get('arco'), 'amount', pg_temp.get('bal')));
select pg_temp.check((select balance = 0 and status = 'pagada' from public.accounts_receivable where id = pg_temp.get('ar')::uuid)
  and (select (detalle ->> 'excedente')::numeric from app.sync_avisos where tipo = 'cobro_excedente' and ref_id = pg_temp.get('ar')) = pg_temp.get('bal')::numeric,
  'La computadora B también cobró la misma cuenta: queda pagada y el excedente cobrado queda con aviso');
select pg_temp.llega('customer_payments', 'U', (select to_jsonb(p) || jsonb_build_object('status', 'anulado') from public.customer_payments p
  where id = 'b2200000-0000-0000-0000-000000000002'));
select pg_temp.check((select balance = 0 and status = 'pagada' from public.accounts_receivable where id = pg_temp.get('ar')::uuid)
  and not exists (select 1 from app.sync_avisos where tipo = 'cobro_excedente' and ref_id = pg_temp.get('ar')),
  'Se anula el abono repetido: la cuenta sigue pagada y el aviso se quita');
select pg_temp.llega('customer_payments', 'U', (select to_jsonb(p) || jsonb_build_object('status', 'anulado') from public.customer_payments p
  where id = 'b2200000-0000-0000-0000-000000000001'));
select pg_temp.check((select balance = pg_temp.get('bal')::numeric and status = 'pendiente' and paid_at is null from public.accounts_receivable where id = pg_temp.get('ar')::uuid),
  'Se anulan los dos abonos: la cuenta vuelve a su saldo exacto');

-- ------------------------------------------------------------ 2d) devoluciones
select pg_temp.put('si', i.id::text), pg_temp.put('siq', i.quantity::text), pg_temp.put('sale', i.sale_id::text),
       pg_temp.put('sico', i.company_id::text), pg_temp.put('sibr', s.branch_id::text), pg_temp.put('sises', s.session_id::text)
  from public.sale_items i join public.sales s on s.id = i.sale_id
 where s.status <> 'anulada' and i.returned_qty = 0 and s.session_id is not null limit 1;
select pg_temp.llega('sale_returns', 'I', jsonb_build_object('id', 'b2200000-0000-0000-0000-0000000001' || lpad(n::text, 2, '0'), 'company_id', pg_temp.get('sico'),
         'branch_id', pg_temp.get('sibr'), 'sale_id', pg_temp.get('sale'), 'session_id', pg_temp.get('sises'), 'number', 'DSYNC-' || n,
         'reason', 'Devolución en otra computadora', 'refund_amount', 0))
  from generate_series(1, 2) n;
select pg_temp.llega('sale_return_items', 'I', jsonb_build_object('return_id', 'b2200000-0000-0000-0000-0000000001' || lpad(n::text, 2, '0'),
         'sale_item_id', pg_temp.get('si'), 'company_id', pg_temp.get('sico'), 'quantity', pg_temp.get('siq'), 'amount', 0))
  from generate_series(1, 2) n;
select pg_temp.check((select returned_qty from public.sale_items where id = pg_temp.get('si')::uuid) = pg_temp.get('siq')::numeric
  and exists (select 1 from app.sync_avisos where tipo = 'devolucion_excedente' and ref_id = pg_temp.get('si')),
  'Dos computadoras devolvieron el mismo artículo: nunca se marca más de lo vendido y queda aviso');

-- ------------------------------------------------------------ 2e) el resultado no depende del orden
select pg_temp.check(app.sync_recalc_empresa(c.id) = 0, 'Recalcular todo desde cero da exactamente lo mismo que lo calculado al recibir')
  from (select distinct company_id as id from app.sync_avisos) c;
rollback;

select 'PRUEBAS DE SALDOS POR MOVIMIENTOS PASARON';
