var e=`-- =====================================================================
-- Fase 6: rendimiento (avisos del linter de Supabase).
-- * Políticas RLS: auth.uid() envuelto en (select ...) para evaluarlo una
--   vez por consulta y no por fila. Misma lógica; se usa ALTER POLICY.
-- * Índices para todas las claves foráneas sin índice (consultas por
--   sucursal, almacén, producto, forma de pago y validaciones de FK).
-- No cambia datos ni permisos.
-- =====================================================================

alter policy members_read on public.company_members
  using ((user_id = (select auth.uid())) or app.has_perm(company_id, 'usuarios.ver'));

alter policy profiles_read on public.profiles
  using ((id = (select auth.uid())) or app.shares_company(id));

alter policy profiles_update_self on public.profiles
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

alter policy sale_returns_select on public.sale_returns
  using (app.can_access_branch(branch_id) and ((user_id = (select auth.uid())) or app.has_perm(company_id, 'ventas.ver_todas')
         or app.has_perm(company_id, 'reportes.ventas') or app.has_perm(company_id, 'devoluciones.autorizar')
         or exists (select 1 from public.sales s where s.id = sale_returns.sale_id and app.can_see_sale(s.company_id, s.branch_id, s.user_id))));

alter policy suspended_insert on public.suspended_sales
  with check ((user_id = (select auth.uid())) and (app.has_perm(company_id, 'pos.suspender') or app.has_perm(company_id, 'pos.vender'))
              and app.can_access_branch(branch_id) and octet_length(cart::text) < 200000);

alter policy uba_read on public.user_branch_access
  using (exists (select 1 from public.company_members m
                  where m.id = user_branch_access.member_id
                    and ((m.user_id = (select auth.uid())) or app.has_perm(m.company_id, 'usuarios.ver'))));

-- Índices de claves foráneas
create index if not exists ix_fk_accounts_payable_branch_id on public.accounts_payable (branch_id);
create index if not exists ix_fk_accounts_receivable_branch_id on public.accounts_receivable (branch_id);
create index if not exists ix_fk_cash_movements_branch_id on public.cash_movements (branch_id);
create index if not exists ix_fk_cash_movements_company_id on public.cash_movements (company_id);
create index if not exists ix_fk_cash_sessions_branch_id on public.cash_sessions (branch_id);
create index if not exists ix_fk_cash_sessions_department_id on public.cash_sessions (department_id);
create index if not exists ix_fk_companies_created_by on public.companies (created_by);
create index if not exists ix_fk_company_members_default_branch_id on public.company_members (default_branch_id);
create index if not exists ix_fk_company_members_role_id on public.company_members (role_id);
create index if not exists ix_fk_customer_payments_method_id on public.customer_payments (method_id);
create index if not exists ix_fk_departments_branch_id on public.departments (branch_id);
create index if not exists ix_fk_document_sequences_company_id on public.document_sequences (company_id);
create index if not exists ix_fk_finance_entries_category_id on public.finance_entries (category_id);
create index if not exists ix_fk_finance_entries_method_id on public.finance_entries (method_id);
create index if not exists ix_fk_finance_entries_supplier_id on public.finance_entries (supplier_id);
create index if not exists ix_fk_inventory_document_items_company_id on public.inventory_document_items (company_id);
create index if not exists ix_fk_inventory_document_items_product_id on public.inventory_document_items (product_id);
create index if not exists ix_fk_inventory_documents_supplier_id on public.inventory_documents (supplier_id);
create index if not exists ix_fk_inventory_documents_target_warehouse_id on public.inventory_documents (target_warehouse_id);
create index if not exists ix_fk_inventory_documents_warehouse_id on public.inventory_documents (warehouse_id);
create index if not exists ix_fk_inventory_movements_branch_id on public.inventory_movements (branch_id);
create index if not exists ix_fk_inventory_movements_lot_id on public.inventory_movements (lot_id);
create index if not exists ix_fk_inventory_movements_warehouse_id on public.inventory_movements (warehouse_id);
create index if not exists ix_fk_inventory_session_items_company_id on public.inventory_session_items (company_id);
create index if not exists ix_fk_inventory_session_items_product_id on public.inventory_session_items (product_id);
create index if not exists ix_fk_inventory_sessions_adjustment_document_id on public.inventory_sessions (adjustment_document_id);
create index if not exists ix_fk_inventory_sessions_branch_id on public.inventory_sessions (branch_id);
create index if not exists ix_fk_inventory_sessions_company_id on public.inventory_sessions (company_id);
create index if not exists ix_fk_inventory_sessions_warehouse_id on public.inventory_sessions (warehouse_id);
create index if not exists ix_fk_inventory_stock_company_id on public.inventory_stock (company_id);
create index if not exists ix_fk_layaway_items_company_id on public.layaway_items (company_id);
create index if not exists ix_fk_layaway_items_product_id on public.layaway_items (product_id);
create index if not exists ix_fk_layaway_payments_company_id on public.layaway_payments (company_id);
create index if not exists ix_fk_layaway_payments_method_id on public.layaway_payments (method_id);
create index if not exists ix_fk_layaways_sale_id on public.layaways (sale_id);
create index if not exists ix_fk_layaways_warehouse_id on public.layaways (warehouse_id);
create index if not exists ix_fk_payment_allocations_company_id on public.payment_allocations (company_id);
create index if not exists ix_fk_product_categories_parent_id on public.product_categories (parent_id);
create index if not exists ix_fk_product_costs_company_id on public.product_costs (company_id);
create index if not exists ix_fk_product_kit_items_company_id on public.product_kit_items (company_id);
create index if not exists ix_fk_product_kit_items_component_id on public.product_kit_items (component_id);
create index if not exists ix_fk_product_lots_branch_id on public.product_lots (branch_id);
create index if not exists ix_fk_product_lots_product_id on public.product_lots (product_id);
create index if not exists ix_fk_product_lots_supplier_id on public.product_lots (supplier_id);
create index if not exists ix_fk_product_price_history_company_id on public.product_price_history (company_id);
create index if not exists ix_fk_product_price_history_price_list_id on public.product_price_history (price_list_id);
create index if not exists ix_fk_product_prices_company_id on public.product_prices (company_id);
create index if not exists ix_fk_product_prices_price_list_id on public.product_prices (price_list_id);
create index if not exists ix_fk_products_brand_id on public.products (brand_id);
create index if not exists ix_fk_products_supplier_id on public.products (supplier_id);
create index if not exists ix_fk_products_tax_rate_id on public.products (tax_rate_id);
create index if not exists ix_fk_products_unit_id on public.products (unit_id);
create index if not exists ix_fk_purchase_items_company_id on public.purchase_items (company_id);
create index if not exists ix_fk_purchase_items_order_item_id on public.purchase_items (order_item_id);
create index if not exists ix_fk_purchase_order_items_company_id on public.purchase_order_items (company_id);
create index if not exists ix_fk_purchase_order_items_product_id on public.purchase_order_items (product_id);
create index if not exists ix_fk_purchase_orders_supplier_id on public.purchase_orders (supplier_id);
create index if not exists ix_fk_purchase_orders_warehouse_id on public.purchase_orders (warehouse_id);
create index if not exists ix_fk_purchases_order_id on public.purchases (order_id);
create index if not exists ix_fk_purchases_warehouse_id on public.purchases (warehouse_id);
create index if not exists ix_fk_quotations_customer_id on public.quotations (customer_id);
create index if not exists ix_fk_quotations_sale_id on public.quotations (sale_id);
create index if not exists ix_fk_role_permissions_permission_code on public.role_permissions (permission_code);
create index if not exists ix_fk_sale_items_company_id on public.sale_items (company_id);
create index if not exists ix_fk_sale_payments_company_id on public.sale_payments (company_id);
create index if not exists ix_fk_sale_payments_method_id on public.sale_payments (method_id);
create index if not exists ix_fk_sale_return_items_company_id on public.sale_return_items (company_id);
create index if not exists ix_fk_sale_return_items_sale_item_id on public.sale_return_items (sale_item_id);
create index if not exists ix_fk_sale_returns_company_id on public.sale_returns (company_id);
create index if not exists ix_fk_sale_returns_session_id on public.sale_returns (session_id);
create index if not exists ix_fk_sales_register_id on public.sales (register_id);
create index if not exists ix_fk_supplier_payment_allocations_company_id on public.supplier_payment_allocations (company_id);
create index if not exists ix_fk_supplier_payments_method_id on public.supplier_payments (method_id);
create index if not exists ix_fk_suspended_sales_company_id on public.suspended_sales (company_id);
create index if not exists ix_fk_suspended_sales_customer_id on public.suspended_sales (customer_id);
create index if not exists ix_fk_warehouses_company_id on public.warehouses (company_id);
`;export{e as default};