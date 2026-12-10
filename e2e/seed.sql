-- Datos de prueba E2E (ficticios). Solo para la base local erp_e2e.
\set ON_ERROR_STOP 1
-- PostgREST 12 entrega el JWT en request.jwt.claims; el stub de pruebas lee request.jwt.claim.sub.
create or replace function auth.uid() returns uuid language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''),
                  nullif(current_setting('request.jwt.claims', true), '')::jsonb->>'sub')::uuid
$$;
insert into auth.users(id, email, raw_user_meta_data) values
 ('e2e00000-0000-0000-0000-000000000001', 'dueno@e2e.local', '{"full_name":"Dueña E2E"}'),
 ('e2e00000-0000-0000-0000-000000000002', 'cajero@e2e.local', '{"full_name":"Cajero E2E"}');

create temp table k (name text primary key, id uuid);
select set_config('request.jwt.claim.sub', 'e2e00000-0000-0000-0000-000000000001', false);
insert into k select 'co', public.create_company('Ferretería E2E');
insert into k select 'wh', (select w.id from public.warehouses w join public.branches b on b.id = w.branch_id where b.company_id = (select id from k where name = 'co') and w.is_default);
select public.add_member((select id from k where name = 'co'), 'e2e00000-0000-0000-0000-000000000002',
  (select id from public.roles where company_id = (select id from k where name = 'co') and code = 'cajero'), true, null);

-- Martillo C$ 115 (IVA incluido) con 3 en existencia; Clavo C$ 10 sin existencia.
insert into k select 'mart', (public.save_product((select id from k where name = 'co'), jsonb_build_object('code', 'MART', 'name', 'Martillo de uña',
  'unit_id', (select id from public.product_units where company_id = (select id from k where name = 'co') and code = 'UND'),
  'tax_rate_id', (select id from public.tax_rates where company_id = (select id from k where name = 'co') and is_default),
  'prices', jsonb_build_array(jsonb_build_object('price_list_id', (select id from public.price_lists where company_id = (select id from k where name = 'co') and position = 1), 'price', 115))))->>'id')::uuid;
insert into k select 'clavo', (public.save_product((select id from k where name = 'co'), jsonb_build_object('code', 'CLAVO', 'name', 'Clavo 2 pulgadas',
  'unit_id', (select id from public.product_units where company_id = (select id from k where name = 'co') and code = 'UND'),
  'prices', jsonb_build_array(jsonb_build_object('price_list_id', (select id from public.price_lists where company_id = (select id from k where name = 'co') and position = 1), 'price', 10))))->>'id')::uuid;
select public.post_inventory_document((select id from k where name = 'co'), jsonb_build_object('doc_type', 'entrada', 'warehouse_id', (select id from k where name = 'wh'),
  'reason', 'inventario_inicial', 'lines', jsonb_build_array(jsonb_build_object('product_id', (select id from k where name = 'mart'), 'quantity', 3, 'unit_cost', 60))));

-- Cliente con crédito y una factura vencida hace 10 días.
insert into public.customers(company_id, code, name, tax_id, credit_limit, credit_days)
values ((select id from k where name = 'co'), 'CONST', 'Constructora Prueba', 'J0310000000099', 5000, 30);

-- Reglas del cliente: IVA opcional (casilla desmarcada por defecto), dólares a 36.50, bloqueo por vencidos.
update public.company_settings set tax_mode = 'opcional', tax_default_on = false, usd_enabled = true where company_id = (select id from k where name = 'co');
select public.set_exchange_rate((select id from k where name = 'co'), 36.5);

-- Factura vencida: se crea con una venta a crédito del dueño y se mueve la fecha de vencimiento.
select public.open_cash_session((select id from public.registers where company_id = (select id from k where name = 'co') and code = 'CAJA1'), 0);
select public.create_sale((select id from k where name = 'co'), jsonb_build_object(
  'customer_id', (select id from public.customers where code = 'CONST' and company_id = (select id from k where name = 'co')),
  'lines', jsonb_build_array(jsonb_build_object('product_id', (select id from k where name = 'mart'), 'quantity', 1)),
  'payments', jsonb_build_array(jsonb_build_object('method_id', (select id from public.payment_methods where code = 'CRE' and company_id = (select id from k where name = 'co')), 'amount', 115))));
select public.close_cash_session((select id from public.cash_sessions where company_id = (select id from k where name = 'co') and status = 'abierto'), 0, null, null, 0);
set session_replication_role = replica;
update public.accounts_receivable set due_date = due_date - 40 where company_id = (select id from k where name = 'co');
set session_replication_role = origin;
-- Caja 2 para el dueño.
insert into public.registers(company_id, branch_id, code, name)
select company_id, branch_id, 'CAJA2', 'Caja 2' from public.registers where company_id = (select id from k where name = 'co') and code = 'CAJA1';
