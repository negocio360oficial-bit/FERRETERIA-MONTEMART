# Handoff: Fase 3 (punto de venta, caja e imágenes de productos)

Rama: `claude/fase-3-pos-caja` (trabajo en curso; `main` sigue en la Fase 2 y funciona).
Lea primero `CLAUDE.md` y `docs/ARQUITECTURA.md`.

## Ya hecho y probado
- `supabase/migrations/20261209000001_pos_caja.sql`: **completa, pero todavía NO aplicada en Supabase** (proyecto `tygpjsdbferfkohjsyji`).
  - Imágenes: bucket `product-images` (público, 512 KB, webp/jpeg/png), políticas por carpeta `<company_id>/`.
    - RPC `set_product_image(p_product, p_path)`.
    - Corrección de `save_product`: ya no borra `image_url` cuando no se envía.
  - Tablas:
    - `payment_methods`, `customers` (cliente por defecto «PÚBLICO EN GENERAL»);
    - `cash_sessions`, `cash_movements`;
    - `sales`, `sale_items`, `sale_payments`;
    - `sale_returns`, `sale_return_items`;
    - `quotations`, `suspended_sales`.
  - RPC:
    - turnos: `open_cash_session`, `add_cash_movement`, `cash_session_summary`, `close_cash_session`, `open_sessions_overview`;
    - ventas: `create_sale` (idempotente con `client_request_id`), `void_sale`, `create_sale_return`;
    - cotizaciones: `save_quotation`, `cancel_quotation`;
    - consultas: `preview_sale`, `pos_products`.
  - RLS, inmutabilidad y bitácora.
- `supabase/tests/03_pos_caja.sql`: unas 95 verificaciones. Todas las fases pasan.
  - Para correrlas, levante Postgres 16 local en el puerto 5433 con socket en `/tmp` y ejecute: `PGHOST=/tmp PGPORT=5433 PGUSER=postgres npm run test:db`.
  - `00_supabase_stub.sql` ahora emula `storage`.
- Frontend listo:
  - `src/lib/images.ts`: compresión en el navegador a 800 px en WebP, con respaldo JPEG, bajo ~480 KB. Pruebas en `images.test.ts`.
  - `src/modules/productos/ProductImageCard.tsx`, ya integrada en `ProductoFormPage`.
  - `src/modules/pos/api.ts`: tipos, hooks y `cartTotals`.
  - `src/modules/pos/ticket.ts`: impresión de venta, cotización y corte en 58/80 mm.
  - `src/modules/pos/PosPage.tsx`: pantalla tipo Akasia con atajos F2–F12 y Ctrl+P.

## Falta (en este orden)
1. Crear los componentes que `PosPage.tsx` importa y que todavía no existen:
   - `OpenSessionPanel.tsx`:
     - Muestra las cajas activas de la sucursal y pide el fondo inicial.
     - Llama a `rpc('open_cash_session', { p_register, p_opening_amount })`.
     - Si el usuario no tiene `caja.abrir`, muestra un mensaje.
   - `PaymentModal.tsx`:
     - Props: `{ companyId, total, money, sale, onClose, onPaid(r, paid) }`.
     - Usa los métodos de `usePaymentMethods` (todos salvo los de tipo `credito`).
     - Efectivo con botones rápidos; las tarjetas piden referencia.
     - Genera `client_request_id = crypto.randomUUID()` una sola vez al abrir el modal.
     - Llama a `rpc('create_sale', { p_company, p_sale: { ...sale, payments, client_request_id } })`.
   - `CustomerModal.tsx`:
     - Busca con `searchCustomers` y llama a `onPick(customer)`.
     - Permite el alta rápida si el usuario tiene `clientes.administrar` (insert directo en `customers`, permitido por RLS).
   - `CashMovementModal.tsx`:
     - Props: `{ sessionId, type, money, onClose }`.
     - Llama a `rpc('add_cash_movement', { p_session, p_type, p_amount, p_reason })`.
2. Crear las páginas:
   - `/caja/corte`:
     - Resumen del turno propio con `cash_session_summary`.
     - Conteo de efectivo y cierre con `close_cash_session`; imprime con `printCashCut`.
     - Historial de turnos (con `caja.cerrar_ajena`, también los de otros usuarios).
   - `/caja/movimientos`: lista de `cash_movements` y alta de movimientos.
   - `/ventas`:
     - Catálogo de ventas con detalle, reimpresión (`printSale` con `copy: true`) y anulación (`void_sale`).
     - Devolución con `create_sale_return`; `?devolver=1` abre la búsqueda por número.
   - `/devoluciones`: lista de `sale_returns`.
   - `/cotizaciones`: lista de cotizaciones; «Cargar en POS» navega a `/pos?cotizacion=<id>`; anular con `cancel_quotation`.
   - `/clientes`: CRUD de clientes (el cliente por defecto no se desactiva; el crédito requiere `clientes.limite_credito`).
3. `src/App.tsx`: agregar las rutas con `guard(...)`:
   - `/pos` con `pos.vender`;
   - `/caja/*` con `caja.cerrar` o `caja.movimientos`;
   - `/ventas` con `ventas.ver`;
   - `/cotizaciones` con `pos.cotizar`;
   - `/clientes` con `clientes.ver`;
   - `/devoluciones` con `devoluciones.crear`.
4. `src/layout/nav.ts`:
   - Poner `CURRENT_PHASE = 3` y dar `to` a los botones de la pestaña Ventas.
   - «Clientes» pasa a la fase 3.
   - «Tickets de apartados» y «Promoción de productos» pasan a la fase 4.
5. `DashboardPage.tsx`: reemplazar los «—» de «Cajas activas» y «Ventas de todos los turnos abiertos» con `open_sessions_overview(p_company, p_branch)`.
6. Mostrar la imagen (con `productImageUrl`) en `ProductosPage` y en `ChecadorPage`.
7. Verificar con `npx tsc -b && npm test && npm run build` y `npm run test:db`.
8. Aplicar la migración en Supabase con la herramienta MCP `apply_migration`, pasando el texto completo del archivo. Después revisar `get_advisors`.
9. Actualizar `docs/ARQUITECTURA.md` y `README.md` (Fase 3 ✅).
10. Commit en español, `git checkout main && git merge --ff-only claude/fase-3-pos-caja`, push de `main` y de la rama. Confirmar que GitHub Pages sirve el nuevo `assets/index-*.js`.

## Reglas clave
- Nada de `service_role` en el frontend.
- Escrituras de negocio solo por RPC; los intentos denegados usan `app.deny`.
- No borrar registros comerciales: se anulan.
- No editar migraciones ya aplicadas en producción; los cambios van en migraciones nuevas.
- Nada de datos falsos ni botones decorativos.
