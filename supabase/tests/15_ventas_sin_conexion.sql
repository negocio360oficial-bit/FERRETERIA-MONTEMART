-- Ventas sin conexión: dos computadoras venden sin internet y al volver la conexión
-- envían sus ventas. No se duplican, no chocan, los faltantes quedan como aviso y
-- solo el dueño del turno puede enviarlas.
\set ON_ERROR_STOP 1

create or replace function pg_temp.login(p_user uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce(p_user::text, ''), false); end $$;
create or replace function pg_temp.check(p_ok boolean, p_label text) returns void language plpgsql as $$
begin
  if not coalesce(p_ok, false) then raise exception 'FALLO: %', p_label; end if;
  raise notice 'OK: %', p_label;
end $$;
create or replace function pg_temp.expect_error(p_sql text, p_label text) returns void language plpgsql as $$
begin
  begin execute p_sql; exception when others then raise notice 'OK (bloqueado): % -> %', p_label, sqlerrm; return; end;
  raise exception 'FALLO: se permitió %', p_label;
end $$;
create or replace function pg_temp.expect_denied(p_sql text, p_label text) returns void language plpgsql as $$
declare r jsonb;
begin
  begin execute p_sql into r; exception when others then raise notice 'OK (bloqueado): % -> %', p_label, sqlerrm; return; end;
  if coalesce((r->>'ok')::boolean, true) then raise exception 'FALLO: se permitió %', p_label; end if;
  raise notice 'OK (denegado y registrado): % -> %', p_label, r->>'message';
end $$;
create temp table k (name text primary key, id uuid);
create or replace function pg_temp.id(p text) returns uuid language sql as $$ select id from k where name = p $$;
create or replace function pg_temp.put(p text, v uuid) returns void language sql as $$
  insert into k values (p, v) on conflict (name) do update set id = excluded.id $$;
-- Venta sin conexión: renglones [[producto, cantidad, precio]], pagos.
create or replace function pg_temp.off(p_id text, p_session text, p_num text, p_lines jsonb, p_pays jsonb, p_extra jsonb default '{}') returns jsonb language sql as $$
  select public.sync_offline_sale(pg_temp.id('co'), jsonb_build_object(
    'offline_id', p_id, 'session_id', pg_temp.id(p_session), 'offline_number', p_num, 'sold_at', now() - interval '2 hours',
    'lines', (select jsonb_agg(jsonb_build_object('product_id', pg_temp.id(l->>0), 'quantity', (l->>1)::numeric, 'unit_price', (l->>2)::numeric)) from jsonb_array_elements(p_lines) l),
    'payments', p_pays) || p_extra) $$;
create or replace function pg_temp.stock(p text) returns numeric language sql as $$
  select coalesce((select quantity from public.inventory_stock where product_id = pg_temp.id(p)), 0) $$;
grant all on k to authenticated;
grant execute on all functions in schema pg_temp to authenticated;

insert into auth.users(id, email, raw_user_meta_data) values
 ('61000000-0000-0000-0000-000000000001','dueno.off@test.local','{"full_name":"Dueña"}'),
 ('62000000-0000-0000-0000-000000000002','ana.off@test.local','{"full_name":"Ana"}'),
 ('63000000-0000-0000-0000-000000000003','beto.off@test.local','{"full_name":"Beto"}'),
 ('64000000-0000-0000-0000-000000000004','sin.permiso.off@test.local','{"full_name":"Bodeguero"}');
set role authenticated;

select pg_temp.login('61000000-0000-0000-0000-000000000001');
select pg_temp.put('co', public.create_company('Sin Conexión Pruebas'));
select pg_temp.put('br', (select id from public.branches where company_id = pg_temp.id('co')));
select pg_temp.put('wh', (select id from public.warehouses where company_id = pg_temp.id('co') and is_default));
select pg_temp.put('efe', (select id from public.payment_methods where company_id = pg_temp.id('co') and code = 'EFE'));
select pg_temp.put('usd', (select id from public.payment_methods where company_id = pg_temp.id('co') and code = 'USD'));
select pg_temp.put('cre', (select id from public.payment_methods where company_id = pg_temp.id('co') and code = 'CRE'));
select pg_temp.put('c1', (select id from public.registers where company_id = pg_temp.id('co') and code = 'CAJA1'));
insert into public.registers(company_id, branch_id, code, name) values (pg_temp.id('co'), pg_temp.id('br'), 'CAJA2', 'Caja 2');
select pg_temp.put('c2', (select id from public.registers where company_id = pg_temp.id('co') and code = 'CAJA2'));
select public.add_member(pg_temp.id('co'), '62000000-0000-0000-0000-000000000002', (select id from public.roles where company_id = pg_temp.id('co') and code = 'cajero'), true, null);
select public.add_member(pg_temp.id('co'), '63000000-0000-0000-0000-000000000003', (select id from public.roles where company_id = pg_temp.id('co') and code = 'cajero'), true, null);
select public.add_member(pg_temp.id('co'), '64000000-0000-0000-0000-000000000004', (select id from public.roles where company_id = pg_temp.id('co') and code = 'inventario'), true, null);
select public.set_exchange_rate(pg_temp.id('co'), 36.6);
reset role;
update public.company_settings set usd_enabled = true where company_id = pg_temp.id('co');
set role authenticated;
select public.import_products(pg_temp.id('co'), $j$[
  {"code":"MART","name":"Martillo","unit":"UND","cost":60,"price1":100,"initial_stock":3},
  {"code":"PALA","name":"Pala","unit":"UND","cost":150,"price1":250,"initial_stock":10}]$j$::jsonb, pg_temp.id('wh'));
select pg_temp.put('mart', (select id from public.products where company_id = pg_temp.id('co') and code = 'MART'));
select pg_temp.put('pala', (select id from public.products where company_id = pg_temp.id('co') and code = 'PALA'));

-- La copia de trabajo para vender sin conexión
select pg_temp.login('62000000-0000-0000-0000-000000000002');
select pg_temp.put('t1', (public.open_cash_session(pg_temp.id('c1'), 500)->>'id')::uuid);
select pg_temp.check((select (s->'customer'->>'name') is not null and jsonb_array_length(s->'products') = 2
    and (select (p->>'stock')::numeric from jsonb_array_elements(s->'products') p where p->>'code' = 'MART') = 3
    and (select (p->>'price')::numeric from jsonb_array_elements(s->'products') p where p->>'code' = 'MART') = 100
    and not exists (select 1 from jsonb_array_elements(s->'methods') m where m->>'kind' in ('credito','anticipo'))
    from public.offline_snapshot(pg_temp.id('co'), pg_temp.id('br')) s),
  'La copia trae catálogo, precio, existencia y solo formas de pago de contado');
select pg_temp.login('63000000-0000-0000-0000-000000000003');
select pg_temp.put('t2', (public.open_cash_session(pg_temp.id('c2'), 500)->>'id')::uuid);

-- Los turnos se abrieron en la mañana (para comprobar la hora real de las ventas).
reset role;
alter table public.cash_sessions disable trigger trg_cash_sessions_protect;
update public.cash_sessions set opened_at = now() - interval '5 hours' where id in (pg_temp.id('t1'), pg_temp.id('t2'));
alter table public.cash_sessions enable trigger trg_cash_sessions_protect;
set role authenticated;

-- Sin internet: Ana (Caja 1) y Beto (Caja 2) venden 2 martillos cada uno (solo había 3).
select pg_temp.login('62000000-0000-0000-0000-000000000002');
select pg_temp.put('r1', (pg_temp.off('a1000000-0000-0000-0000-000000000001', 't1', 'SC-CAJA1-1',
  '[["mart",2,100]]', jsonb_build_array(jsonb_build_object('method_id', pg_temp.id('efe'), 'amount', 200)))->>'sale_id')::uuid);
select pg_temp.check((select status = 'registrada' and warnings = '[]'::jsonb from public.offline_sales where id = 'a1000000-0000-0000-0000-000000000001'),
  'La primera venta sin conexión se registra sin avisos');
select pg_temp.check((select s.offline_number = 'SC-CAJA1-1' and s.number <> 'SC-CAJA1-1' and s.user_id = '62000000-0000-0000-0000-000000000002'
    and s.session_id = pg_temp.id('t1') and s.created_at < now() - interval '1 hour' from public.sales s where s.id = pg_temp.id('r1')),
  'Recibe número definitivo, conserva el provisional, la hora real y el turno de la cajera');
select pg_temp.check(pg_temp.stock('mart') = 1, 'Descuenta la existencia (3 - 2 = 1)');

-- Reenvío (se cayó el internet a medio envío): no se duplica.
select pg_temp.check((pg_temp.off('a1000000-0000-0000-0000-000000000001', 't1', 'SC-CAJA1-1',
  '[["mart",2,100]]', jsonb_build_array(jsonb_build_object('method_id', pg_temp.id('efe'), 'amount', 200)))->>'duplicate')::boolean
  and (select count(*) from public.sales where offline_id = 'a1000000-0000-0000-0000-000000000001') = 1 and pg_temp.stock('mart') = 1,
  'Reenviar la misma venta no la duplica ni descuenta dos veces');

-- Beto envía su venta: choca por las últimas unidades -> se acepta con aviso de faltante.
select pg_temp.login('63000000-0000-0000-0000-000000000003');
select pg_temp.off('b2000000-0000-0000-0000-000000000001', 't2', 'SC-CAJA2-1',
  '[["mart",2,100],["pala",1,250]]', jsonb_build_array(jsonb_build_object('method_id', pg_temp.id('efe'), 'amount', 500)));
select pg_temp.check((select o.status = 'registrada' and o.warnings @> '[{"tipo":"faltante","codigo":"MART","faltante":1}]'::jsonb
    from public.offline_sales o where o.id = 'b2000000-0000-0000-0000-000000000001'),
  'Choque entre computadoras: la venta se acepta y queda aviso de faltante (1 martillo)');
select pg_temp.check(pg_temp.stock('mart') = 0 and pg_temp.stock('pala') = 9, 'La existencia queda en 0, nunca negativa');
reset role;  -- un cajero solo ve sus ventas: se comprueba como administrador de la base
select pg_temp.check((select count(*) = 2 from public.sales where offline_number in ('SC-CAJA1-1', 'SC-CAJA2-1')),
  'Los números provisionales de dos cajas no chocan');
set role authenticated;
select pg_temp.check((select (public.cash_session_summary(pg_temp.id('t2'))->>'sales_total')::numeric = 450),
  'La venta sin conexión entra al corte del turno de Beto');

-- Precio distinto (la lista cambió durante el corte): se respeta lo cobrado, con aviso.
select pg_temp.off('b2000000-0000-0000-0000-000000000002', 't2', 'SC-CAJA2-2',
  '[["pala",1,230]]', jsonb_build_array(jsonb_build_object('method_id', pg_temp.id('efe'), 'amount', 230)));
select pg_temp.check((select o.status = 'registrada' and o.warnings @> '[{"tipo":"precio","cobrado":230,"vigente":250}]'::jsonb
    and (select total from public.sales where id = o.sale_id) = 230 from public.offline_sales o where o.id = 'b2000000-0000-0000-0000-000000000002'),
  'Precio distinto al vigente: se registra lo cobrado y queda aviso');

-- Dólares con el tipo de cambio que tenía la computadora.
select pg_temp.off('b2000000-0000-0000-0000-000000000003', 't2', 'SC-CAJA2-3',
  '[["pala",1,250]]', jsonb_build_array(jsonb_build_object('method_id', pg_temp.id('usd'), 'foreign_amount', 7)), '{"usd_rate": 36.5}');
select pg_temp.check((select p.amount = 255.5 and p.exchange_rate = 36.5 and s.change_amount = 5.5
    from public.offline_sales o join public.sales s on s.id = o.sale_id join public.sale_payments p on p.sale_id = s.id
   where o.id = 'b2000000-0000-0000-0000-000000000003'), 'Dólares: usa el tipo de cambio de la computadora (7 x 36.5 = 255.50)');
select pg_temp.check((select warnings @> '[{"tipo":"tipo_cambio"}]'::jsonb from public.offline_sales where id = 'b2000000-0000-0000-0000-000000000003'),
  'Tipo de cambio distinto al vigente: queda aviso');

-- Crédito sin conexión: se guarda la venta pero queda con problema (no se registra).
select pg_temp.off('b2000000-0000-0000-0000-000000000004', 't2', 'SC-CAJA2-4',
  '[["pala",1,250]]', jsonb_build_array(jsonb_build_object('method_id', pg_temp.id('cre'), 'amount', 250)));
select pg_temp.check((select status = 'con_problema' and sale_id is null and error ilike '%contado%' from public.offline_sales where id = 'b2000000-0000-0000-0000-000000000004'),
  'Una venta a crédito no se registra: queda guardada «con problema» para revisión');

-- Seguridad
select pg_temp.expect_denied($$select pg_temp.off('b2000000-0000-0000-0000-000000000009', 't1', 'SC-CAJA1-9', '[["pala",1,250]]',
  jsonb_build_array(jsonb_build_object('method_id', pg_temp.id('efe'), 'amount', 250)))$$, 'enviar una venta al turno de otra cajera');
select pg_temp.expect_error($$select pg_temp.off('a1000000-0000-0000-0000-000000000001', 't2', 'SC-CAJA2-9', '[["pala",1,250]]',
  jsonb_build_array(jsonb_build_object('method_id', pg_temp.id('efe'), 'amount', 250)))$$, 'reutilizar el identificador de una venta de otra cajera');
select pg_temp.expect_error($$select pg_temp.off('b2000000-0000-0000-0000-000000000010', 't2', 'CAJA2; drop', '[["pala",1,250]]',
  jsonb_build_array(jsonb_build_object('method_id', pg_temp.id('efe'), 'amount', 250)))$$, 'número provisional con formato no válido');
select pg_temp.expect_error($$select pg_temp.off('b2000000-0000-0000-0000-000000000011', 't2', 'SC-CAJA2-1', '[["pala",1,250]]',
  jsonb_build_array(jsonb_build_object('method_id', pg_temp.id('efe'), 'amount', 250)))$$, 'repetir un número provisional ya usado');
select pg_temp.expect_error($$update public.offline_sales set payload = '{}' where id = 'b2000000-0000-0000-0000-000000000004'$$, 'modificar una venta sin conexión');
select pg_temp.expect_error($$delete from public.offline_sales where id = 'b2000000-0000-0000-0000-000000000004'$$, 'borrar una venta sin conexión');
select pg_temp.check((select count(*) = 0 from public.offline_sales where user_id <> '63000000-0000-0000-0000-000000000003'),
  'Un cajero solo ve sus propias ventas sin conexión');
select pg_temp.login('64000000-0000-0000-0000-000000000004');
select pg_temp.expect_denied($$select public.sync_offline_sale(pg_temp.id('co'), '{}'::jsonb)$$, 'enviar ventas sin permiso de vender');
select pg_temp.expect_error($$select public.offline_snapshot(pg_temp.id('co'), pg_temp.id('br'))$$, 'descargar la copia sin permiso de vender');
select pg_temp.login('63000000-0000-0000-0000-000000000003');
select pg_temp.expect_denied($$select public.review_offline_sale('b2000000-0000-0000-0000-000000000004', 'revisado')$$, 'cajero marca como revisada una venta');

-- La dueña revisa: reintenta (sigue con problema) y la marca como revisada con nota.
select pg_temp.login('61000000-0000-0000-0000-000000000001');
select pg_temp.check((select count(*) = 5 from public.offline_sales), 'La dueña ve todas las ventas sin conexión');
select pg_temp.check(public.retry_offline_sale('b2000000-0000-0000-0000-000000000004')->>'status' = 'con_problema', 'Reintentar una venta a crédito sigue con problema');
select pg_temp.expect_error($$select public.review_offline_sale('b2000000-0000-0000-0000-000000000004', '')$$, 'revisar sin escribir qué se hizo');
select pg_temp.check((public.review_offline_sale('b2000000-0000-0000-0000-000000000004', 'Se cobró de contado al cliente')->>'ok')::boolean, 'La dueña la marca como revisada con nota');
select pg_temp.check((select reviewed_at is not null and review_note = 'Se cobró de contado al cliente' from public.offline_sales where id = 'b2000000-0000-0000-0000-000000000004'), 'Queda la fecha y la nota de la revisión');
select pg_temp.check((select count(*) >= 4 from public.audit_logs where action = 'venta_sin_conexion_registrada')
  and exists (select 1 from public.audit_logs where action = 'venta_sin_conexion_revisada'), 'Todo queda en la bitácora');

-- Turno cerrado antes de que lleguen las ventas: se guardan con problema, no se pierden.
select pg_temp.login('62000000-0000-0000-0000-000000000002');
select public.close_cash_session(pg_temp.id('t1'), (public.cash_session_summary(pg_temp.id('t1'))->>'expected_cash')::numeric, null, null, 0);
select pg_temp.off('a1000000-0000-0000-0000-000000000002', 't1', 'SC-CAJA1-2',
  '[["pala",1,250]]', jsonb_build_array(jsonb_build_object('method_id', pg_temp.id('efe'), 'amount', 250)));
select pg_temp.check((select status = 'con_problema' and error ilike '%cerrado%' from public.offline_sales where id = 'a1000000-0000-0000-0000-000000000002'),
  'Si el turno ya estaba cerrado la venta queda guardada «con problema» (no se pierde)');
select pg_temp.check((select (s->'offline_seq'->>pg_temp.id('c1')::text)::int = 2 from public.offline_snapshot(pg_temp.id('co'), pg_temp.id('br')) s),
  'La copia trae el último número provisional de cada caja (para no repetirlo tras reinstalar)');
reset role;
select 'PRUEBAS DE VENTAS SIN CONEXIÓN PASARON';
