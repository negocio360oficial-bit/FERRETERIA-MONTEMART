# MonteMart ERP · Propuesta de arquitectura

Sistema ERP/POS web propio para **Ferretería MonteMart** (Nicaragua, moneda base NIO).
Toma como referencia funcional Akasia Punto de Venta, pero con identidad, código y base de datos propios.

---

## 1. Análisis de las capturas de referencia (Akasia)

| Pantalla | Qué muestra | Cómo se traduce al sistema nuevo |
|---|---|---|
| **Punto de venta** | Caja `PRINCIPAL`, turno `354`, usuario; cliente "PÚBLICO EN GENERAL" con NUC; búsqueda por código/nombre con escáner; grilla C. Barras / Cant / Unidad / Producto / P(lista de precio) / Costo uni. / Importe / Total; atajos F2–F10 (artículo genérico, cantidad, eliminar, descuento individual, cambiar precio, checar precios, entradas, salidas); cotización, venta en espera, devoluciones, ventas, facturas, cerrar turno; "última venta: total, recibió, cambio"; subtotal, descuento, IVA, IEPS, retención; documento de impresión (TICKET); moneda NIO | Módulo **POS** (Fase 3) con atajos de teclado equivalentes, cliente genérico por defecto, 5 listas de precio, cobro mediante RPC transaccional, panel de "última venta". IEPS/retención son de México: aquí se usará un **catálogo de impuestos configurable** (IVA 15 % por defecto, exentos, retenciones IR/IMI cuando aplique). |
| **Administración de sucursal** | Cajas activas (clave, vendedor, apertura, departamento, turno); totales de turnos abiertos por forma de pago (efectivo, tarjeta crédito/débito, cheque, transferencia, a crédito, entradas/salidas extraordinarias, abonos, devoluciones); estadísticas; avisos (productos agotados, por agotarse, cuentas por pagar, **86 ventas a crédito vencidas**) | **Panel principal** con KPIs y alertas calculados por consultas/vistas en PostgreSQL. El crédito vencido es un problema real del negocio: la cartera de crédito (Fase 4) es prioritaria. |
| **Pestaña Productos** | Catálogo, lotes/caducidad, nuevo producto, kit, recepción de mercancía y de embarques, historial E/S, productos recepción, cuentas por pagar, proveedores, unidades, impuestos, nuevo inventario, historial de inventarios, promociones, inventario bajo, caducados, códigos de barras, checador de precios, categorías | Módulos **Productos**, **Inventarios**, **Compras** (Fases 2 y 4). Promociones e impresión de etiquetas de código de barras se planifican como extensiones. |
| **Pestaña Ventas** | Punto de venta, arrendamiento de maquinaria, catálogo de ventas, tickets de apartado, productos vendidos, servicios periódicos, facturas, estudiantes, cortes de caja, entradas y salidas, clientes, clientes con crédito, abonos, reimpresión, ganancias, cotizaciones | **Ventas**, **Clientes**, **Caja**. *Arrendamiento, estudiantes y servicios periódicos* quedan como **módulos opcionales** (no se construyen salvo que el negocio los necesite). *Apartados* se evaluará con el cliente. |
| **Pestaña Empresa** | Empresa, sucursales, departamentos, cajas, gastos generales, ingresos generales, flujo de efectivo | **Empresa y sucursales** (Fase 1, hecho) y **Finanzas** (Fase 4). |
| **Pestaña Usuarios** | Catálogo, agregar usuario, bitácora de movimientos, log de recargas/servicios, registro de eventos | **Usuarios, roles y permisos** + **Bitácora** (Fase 1, hecho). |
| **Pestaña Base de datos** | Desbloquear opciones, respaldar base de datos | **Respaldos** gestionados por Supabase (PITR/backups diarios) + exportación lógica verificable (Fase 6). |

**Observación importante:** las capturas muestran que la instalación actual de Akasia es una copia **sin licencia** ("Cracked By KarMa"). Además del riesgo legal, una copia alterada puede contener código malicioso y la base de datos está en `localhost` de un solo equipo, sin respaldo externo. Recomendamos migrar al sistema nuevo y, mientras tanto, **respaldar esos datos** y no usar ese equipo para banca en línea.

---

## 2. Arquitectura

```
┌───────────────────────────── Navegador (PC / tablet / celular) ─────────────────────────────┐
│ React 19 + TypeScript + Vite + Tailwind 4                                                      │
│  ├─ modules/<módulo>/   pantallas + api.ts (consultas React Query)                             │
│  ├─ components/         UI reutilizable (tabla→tarjetas en móvil, modales, toasts, confirmación)│
│  ├─ context/            empresa/sucursal activa + permisos efectivos (desde el servidor)       │
│  └─ lib/                cliente Supabase (solo clave anon), dinero, errores                    │
└───────────────┬──────────────────────────────────────────────────────────────────────────────┘
                │ HTTPS + JWT del usuario
┌───────────────▼──────────────── Supabase ────────────────────────────────────────────────────┐
│ Auth (correo+contraseña, recuperación, refresco de sesión, rate-limit)                         │
│ PostgREST → tablas con RLS (lecturas y CRUD simple de catálogos)                               │
│ RPC (funciones SQL SECURITY DEFINER) → operaciones críticas atómicas (venta, cobro, cierre…)   │
│ Edge Functions (Deno) → tareas que requieren service_role (alta de usuarios) o servicios       │
│                          externos (correo, futura facturación electrónica)                     │
│ Storage → logos, imágenes de productos, adjuntos (buckets privados con políticas)              │
│ PostgreSQL 15+: esquema public (expuesto, con RLS) + esquema app (funciones internas, NO       │
│                 expuesto por la API)                                                           │
└──────────────────────────────────────────────────────────────────────────────────────────────┘
Hosting del frontend: GitHub Pages desde la raíz de `main` (sitio compilado commiteado; HashRouter, base relativa).
```

**Principios**

1. **El servidor decide.** Ocultar botones es solo comodidad; cada escritura pasa por RLS o por una RPC que valida permisos con `auth.uid()`.
2. **Operaciones de negocio = RPC transaccionales.** El navegador nunca escribe directamente ventas, pagos, existencias ni movimientos de caja; llama a una función que hace todo o nada.
3. **Inmutabilidad contable.** Ventas, movimientos de inventario, pagos y bitácora no se editan ni se borran: se anulan o se compensan con un documento nuevo.
4. **Dinero en `NUMERIC`.** En el navegador solo se muestran/estiman montos (aritmética en centavos enteros); el total válido lo calcula PostgreSQL.
5. **Idempotencia.** Cada operación de cobro lleva una `client_request_id` (UUID) con restricción `UNIQUE`: un doble clic o un reintento por red no duplica la venta.

---

## 3. Mapa de módulos

| # | Módulo | Pantallas principales | Fase | Estado |
|---|---|---|---|---|
| 1 | Panel principal | Panel de administración de sucursal (cajas activas, ventas de turnos, estadísticas, avisos, botonera por pestañas), KPIs y gráficos | 1 → 5 | **Hecho** (gráfico de 30 días y más vendidos) |
| 2 | Punto de venta | Venta, carrito, cobro mixto, espera, cotización, checador de precios, reimpresión | 3 | Checador de precios hecho |
| 3 | Productos | Catálogo, categorías, marcas, unidades, impuestos, precios (5 listas), códigos de barras, kits, lotes, importar/exportar, historial de precios | 2 | **Hecho** |
| 4 | Inventarios | Existencias por sucursal/bodega, entradas, salidas, ajustes, traslados, inventario físico, kardex, bajo stock, por vencer | 2 | **Hecho** |
| 5 | Compras y proveedores | Proveedores, órdenes, compras, recepción parcial, cuentas por pagar, pagos | 2 (proveedores) / 4 | **Hecho** |
| 6 | Ventas | Catálogo de ventas, detalle, devoluciones, anulaciones, cortes de caja | 3 | **Hecho** |
| 7 | Clientes | Catálogo, crédito, estado de cuenta, abonos, morosos | 4 | **Hecho** |
| 8 | Facturación | Series y numeración, documentos emitidos, notas de crédito | 1 (series) / 5 | **Hecho** (catálogo de facturas y notas de devolución) |
| 9 | Finanzas | Gastos, ingresos, flujo de efectivo, utilidad bruta/neta | 4 / 5 | **Hecho** |
| 10 | Empresa y sucursales | Empresa, sucursales, departamentos, cajas | 1 | **Hecho** |
| 11 | Usuarios y permisos | Usuarios, roles, matriz de permisos, acceso por sucursal | 1 | **Hecho** |
| 12 | Reportes | Centro de reportes con filtros y exportación Excel/CSV/PDF | 5 | **Hecho** |
| 13 | Configuración | Moneda, redondeo, impuestos, candados operativos, ticket | 1 | **Hecho** |
| 14 | Seguridad y auditoría | Bitácora inmutable, eventos de seguridad | 1 | **Hecho** |
| — | Opcionales | Arrendamiento, servicios periódicos, apartados, promociones, estudiantes | A demanda | — |

---

## 4. Modelo de base de datos

Convenciones: PK `uuid`, `company_id` en toda tabla de negocio, `branch_id` donde la operación ocurre en una sucursal, `created_at/updated_at`, estados con `CHECK`, montos `numeric(14,2)`, cantidades `numeric(14,3)`, costos `numeric(14,4)`.

### 4.1 Fase 1 (implementado · `supabase/migrations/20261207000001_fundamentos.sql`)

```mermaid
erDiagram
  companies ||--|| company_settings : configura
  companies ||--o{ branches : tiene
  companies ||--o{ departments : tiene
  branches  ||--o{ registers : tiene
  companies ||--o{ roles : define
  roles     ||--o{ role_permissions : otorga
  permissions ||--o{ role_permissions : ""
  companies ||--o{ company_members : ""
  auth_users ||--o{ company_members : pertenece
  auth_users ||--|| profiles : ""
  roles ||--o{ company_members : asigna
  company_members ||--o{ user_branch_access : accede
  branches ||--o{ user_branch_access : ""
  branches ||--o{ document_sequences : numera
  companies ||--o{ audit_logs : registra
```

### 4.2 Fase 2 (implementado · `supabase/migrations/20261208000001_productos_inventario.sql`)

* Catálogos por empresa sembrados al crear la empresa: 17 unidades (UND, KG, LB, QQ, MT, PIE, VR, GL…), IVA 15 % predeterminado y Exento, 5 listas de precio (Público, Mayorista, Contratista activas; 4 y 5 inactivas), categoría General. Cada sucursal recibe su bodega `PRINCIPAL`.
* `products` + `product_costs` (separado: solo visible con `productos.ver_costos`) + `product_barcodes` + `product_prices` + `product_price_history` (trigger AFTER) + `product_kit_items`.
* `warehouses`, `inventory_stock`, `product_lots`, `inventory_documents` (+ items), `inventory_movements` (append-only, con saldo antes/después), `inventory_sessions` (+ items).
* Núcleo: `app.apply_movement()` bloquea la fila de existencia (`FOR UPDATE`), valida negativos según `company_settings.allow_negative_stock` (los lotes nunca quedan negativos), descuenta lotes por FEFO y escribe el kárdex. Los documentos bloquean productos en orden de `product_id` (evita interbloqueos) y son idempotentes por `client_request_id`.
* RPC: `save_product`, `set_product_status`, `search_products`, `import_products`, `post_inventory_document`, `void_inventory_document` (movimientos inversos), `create_inventory_session`, `save_inventory_counts`, `apply_inventory_session` (requiere `inventario.autorizar_ajustes`), `cancel_inventory_session`, `stock_report`, `inventory_alerts`.
* Pruebas: `supabase/tests/02_productos_inventario.sql` (costo promedio, existencias insuficientes, FEFO, traslados con lote, anulación, inmutabilidad, negativos, inventario físico, importación, permisos por rol y sucursal, aislamiento entre empresas, consistencia existencia = suma del kárdex).

### 4.3 Fase 3 (implementado · `supabase/migrations/20261209000001_pos_caja.sql`)

* **Tablas:**
  * `payment_methods` (EFE, TC, TD, TRF, CHQ sembrados por empresa) y `customers` (cliente por defecto «PÚBLICO EN GENERAL»; cambiar el crédito exige `clientes.limite_credito`).
  * `cash_sessions` (un turno abierto por caja y por usuario; número correlativo por empresa; al cerrar guarda el resumen, el efectivo esperado, el contado y la diferencia) y `cash_movements` (entrada / salida / devolución; inmutable).
  * `sales` + `sale_items` + `sale_payments` (inmutables; solo se permite el cambio a `anulada`), `sale_returns` + `sale_return_items`, `quotations` y `suspended_sales`.
* **Cálculo:** `app.price_lines` es la única fuente de precios, descuentos, IVA (incluido o agregado) y costo. El navegador solo muestra una vista previa.
* **RPC de caja y ventas:**
  * `open_cash_session`, `add_cash_movement`, `cash_session_summary`, `close_cash_session`, `open_sessions_overview` (panel);
  * `create_sale` (idempotente con `client_request_id`; descuenta kits por componente y lotes por FEFO), `void_sale` (solo con el turno abierto y sin devoluciones; regresa al lote original), `create_sale_return` (reembolso en efectivo del turno, sin superar el efectivo disponible);
  * `save_quotation`, `cancel_quotation`, `pos_products`, `preview_sale`.
* **Imágenes:** bucket público `product-images` con ruta `<empresa>/<producto>-<marca>.webp`; solo `productos.editar` puede escribir. El navegador reduce la foto a 800 px y la guarda en WebP antes de subirla. `set_product_image` valida la ruta.
* **Pruebas:** `supabase/tests/03_pos_caja.sql`.

### 4.4 Fase 4 · módulo 1 (implementado · `supabase/migrations/20261211000001_credito_abonos.sql`)

* **Venta a crédito**: forma de pago `CRE` (tipo `credito`). `create_sale` exige `pos.venta_credito`, cliente identificado y saldo + crédito ≤ límite (salvo `pos.credito_exceder_limite`; el intento queda en bitácora como `limite_credito_excedido`). Bloquea la fila del cliente para evitar carreras. Crea una fila en `accounts_receivable` con vencimiento = hoy (zona de la empresa) + `credit_days`.
* **Abonos**: `register_customer_payment` (permiso `cxc.abonar`, número de serie `recibo`, idempotente por `client_request_id`). Se aplica a las cuentas más antiguas o a las indicadas (`payment_allocations`). El efectivo exige turno abierto y suma al efectivo esperado del corte (`abonos_cash` en `session_summary`). `void_customer_payment` (permiso nuevo `cxc.anular`) solo mientras el turno siga abierto; restituye saldos.
* **Anulación / devolución**: anular una venta a crédito exige que no tenga abonos vigentes (la cuenta queda `anulada`). La devolución de una venta a crédito reduce primero la deuda (`sale_returns.credit_applied`) y solo el resto sale en efectivo.
* **Invariante probado**: importe = saldo + abonos vigentes + devoluciones aplicadas. Cuentas, abonos y aplicaciones no se borran ni se editan fuera de las RPC.
* **Consultas**: `customer_credit` (límite, saldo, disponible, vencido) y `receivables_overview` (cartera con antigüedad 1–30/31–60/61–90/+90).
* Pantallas: Clientes con crédito (`/cxc`), estado de cuenta (`/cxc/:id`), catálogo de abonos (`/cxc/abonos`), cobro a crédito en el POS y aviso de crédito vencido en el panel.

### 4.5 Fase 4 · módulos 2–5 (implementados)

**Compras y cuentas por pagar** (`20261212000001_compras.sql`, prueba `06_compras.sql`)
* `purchase_orders` + items: la orden no mueve inventario; guarda `received_qty` por renglón y pasa a parcial/recibida.
* `create_purchase` (`compras.recibir`): entradas `compra` con `app.apply_movement`, lotes obligatorios para productos con lote, costo promedio y avance de la orden. Siempre crea `accounts_payable`; la compra de contado se paga en el acto con `app.pay_supplier`. Factura del proveedor única por proveedor.
* `register_supplier_payment` (`cxp.abonar`): FIFO por vencimiento o a una factura. Si sale de caja (solo efectivo) exige turno abierto y efectivo suficiente; resta en el corte (`pagos_proveedores`).
* `void_purchase` (`compras.anular`) solo sin pagos (salvo su propio pago de contado, con el turno abierto); revierte inventario con `anulacion`. `void_supplier_payment` (permiso nuevo `cxp.anular`) restituye saldos.
* Numeración nueva por sucursal: `pago_proveedor` (PP), `gasto` (G), `ingreso` (I), `apartado` (AP).

**Apartados** (`20261213000001_apartados.sql`, prueba `07_apartados.sql`)
* `layaways` + items + `layaway_payments`. `create_layaway` (`apartados.crear`): cliente identificado, turno abierto, anticipo > 0, sin genéricos, plazo 1–180 días; la mercancía sale con movimiento `apartado`.
* `pay_layaway`: abonos al turno de quien cobra. Al completar se liquida: se crea la venta pagada con la forma interna `ANT` (tipo `anticipo`, que no vuelve a contar efectivo) y el kárdex pasa de `apartado` a `venta`.
* `cancel_layaway` (`apartados.cancelar`): la mercancía vuelve (`apartado_cancelado`); reembolso total o parcial en efectivo del turno de quien cancela.
* La forma `ANT` es del sistema: no se crea ni edita a mano, `create_sale`/abonos/pagos la rechazan y la venta que liquidó un apartado no se anula (se devuelve).

**Finanzas** (`20261214000001_finanzas.sql`, prueba `08_finanzas.sql`)
* `finance_categories` (sembradas por empresa) y `finance_entries` (tipo gasto/ingreso, categoría, forma de pago, opcional de caja). RPC `register_finance_entry`, `void_finance_entry` (`finanzas.anular`), `save_finance_category`.
* Gastos de caja no pueden superar el efectivo esperado; se reflejan en el corte (`gastos_caja`, `ingresos_caja`) y en turnos abiertos.
* `cash_flow(empresa, desde, hasta, sucursal)`: entradas (ventas de contado netas de cambio, abonos, apartados, ingresos) y salidas (pagos a proveedores, gastos, devoluciones) por concepto, forma de pago, día y categoría de gasto.

**Promociones** (`20261215000001_promociones.sql`, prueba `09_promociones.sql`)
* `promotions`: producto, lista (o todas), cantidad mínima, precio, vigencia y estado; solo por `save_promotion` (`precios.modificar`), con bitácora del valor anterior; no se borran.
* `app.price_lines` toma el menor entre precio de lista y la mejor promoción vigente: ventas, cotizaciones, apartados y vista previa la aplican en el servidor. El POS la muestra con `active_promotions`.

Pantallas: `/compras`, `/compras/nueva`, `/compras/ordenes`, `/cxp`, `/cxp/:id`, `/apartados` (y botón «Apartado» en el POS), `/gastos`, `/ingresos`, `/flujo`, `/promociones`. El corte de caja y el panel muestran apartados, gastos, ingresos y pagos a proveedores de caja.

### 4.6 Fase 5 · reportes y respaldo (implementado · `20261216000001_reportes.sql`, prueba `10_reportes.sql`)

* Funciones de solo lectura (`STABLE`, `SECURITY DEFINER`) que validan permiso y sucursal en el servidor. Base común interna `app.report_sale_lines` (sin `EXECUTE` para usuarios): ventas completadas por fecha local de la empresa, **netas de devoluciones** (proporción devuelta de cada renglón), venta sin IVA, IVA, total y costo al momento de vender.
* `report_sales_by_product` y `report_sales_summary` (por día, mes, usuario, caja, sucursal, categoría o cliente): `reportes.ventas`. Costo, utilidad y margen solo con `productos.ver_costos` o `reportes.financieros`; si no, llegan en `null`.
* `report_profit` (`reportes.financieros` o `finanzas.ver`): estado de resultados — ventas netas − costo = utilidad bruta; + otros ingresos − gastos (Finanzas, no anulados) = utilidad neta; por categoría y por mes.
* `report_inventory_value` (`reportes.inventario` o `inventario.ver`): existencias a costo promedio (solo con `productos.ver_costos`) y a precio de lista 1.
* Respaldo: `backup_start` (`respaldo.ejecutar`; intento denegado con `app.deny`, respaldo con bitácora `respaldo_generado`) y `backup_table` por páginas de hasta 5000 filas. Solo tablas de `public` con `company_id` (más la fila de la empresa), con el nombre validado contra el catálogo — nunca interpolado sin validar. No incluye tablas globales ni de Auth.
* Exportación en el navegador a CSV, Excel (XML 2003, números reales) y PDF (impresión). Los botones requieren `reportes.exportar`; los datos ya vienen filtrados por el servidor.

Pantallas: `/reportes` (centro), `/reportes/productos`, `/reportes/ganancias`, `/reportes/resultados`, `/reportes/inventario`, `/facturas` (facturas y notas de devolución, reimpresión), `/etiquetas` (Code 128 en rollo 50×25 / 38×25 mm u hoja carta de 30), `/respaldo` (JSON descargable). El panel muestra la venta diaria de 30 días y los más vendidos a quien tiene `reportes.ventas`.

### 4.7 Fase 6 · verificación de producción

* **Concurrencia** (`supabase/tests/11_concurrencia.sh`, sesiones paralelas reales): 12 cajeros venden a la vez el último artículo (solo una venta, existencia 0, un movimiento de kárdex); 180 ventas paralelas sin números duplicados ni huecos; reintentos simultáneos con el mismo `client_request_id` crean una sola venta; doble cierre de turno y doble apertura de caja; ventas a crédito simultáneas que exceden el límite; abonos simultáneos por el saldo total (nunca negativo).
* **Rendimiento** (`20261217000001_rendimiento.sql`): `auth.uid()` en subconsulta en 6 políticas RLS (misma lógica, `alter policy`) e índices para las 76 claves foráneas que señalaba el linter de Supabase.
* **Respaldo y restauración verificada** (`scripts/restaurar-respaldo.mjs`, `docs/RESTAURACION.md`, prueba `12_respaldo_restauracion.sh`): el respaldo generado con las RPC de la pantalla se restaura en una base nueva en una sola transacción, sin sobrescribir, y las 56 tablas quedan idénticas; los archivos manipulados se rechazan.
* **Pruebas E2E en navegador** (`e2e/`, `npm run test:e2e`): base PostgreSQL local nueva (`erp_e2e`, con todas las migraciones y datos ficticios de `e2e/seed.sql`), PostgREST local y la aplicación compilada en Chromium (Playwright). El navegador no puede salir a ningún otro servidor (se verifica), así que **nunca toca datos del cliente**. 25 comprobaciones: inicio de sesión (contraseña errónea rechazada), apertura de caja en C$ y US$, no vender sin existencia, IVA opcional por venta, cobro en dólares con cambio en córdobas, baja de existencia, crédito bloqueado por facturas vencidas (y registrado en bitácora), cajero sin acceso a configuración, corte en dos monedas cuadrado y cambios de configuración del dueño. Encontró y corrigió un error real: `crypto.randomUUID` no existe en navegadores antiguos ni en páginas sin HTTPS (`src/lib/uuid.ts`).
* **Decisiones del cliente (dic. 2026)**: IVA opcional por venta (`tax_mode`); cobro en córdobas y dólares con tipo de cambio del día y cambio siempre en córdobas, corte separado por moneda (`20261218000001_moneda_iva_credito.sql`); crédito con plazo, límite, bloqueo por vencidos y días de gracia configurables; no se vende sin existencia; sin dominio propio; sin migración desde Akasia; protección de contraseñas filtradas descartada; las pruebas en el local las hace el cliente.

### 4.7b Ventas sin conexión (implementado · `20261220000001_ventas_sin_conexion.sql`, prueba `15_ventas_sin_conexion.sql`)

Decisión del cliente (dic. 2026): si se cae el internet, cada caja sigue vendiendo **de contado** hasta 7 días y todo se envía a la nube al volver la conexión. La base de datos oficial sigue siendo Supabase.

* **La aplicación se abre sin internet**: un *service worker* (`scripts/sw-template.js`, generado en cada `npm run build` como `sw.js` + `version.json`) guarda los archivos del sitio. Nunca guarda respuestas de Supabase. Las actualizaciones se aplican con el aviso «Actualizar ahora».
* **Copia de trabajo** (`public.offline_snapshot`, requiere `pos.vender` y acceso a la sucursal): con el turno abierto y conexión, el POS descarga cada 10 minutos el catálogo con precios del cliente «Público en general», IVA, existencias de la bodega principal, promociones, formas de pago de contado, configuración y el último número provisional usado por caja. Se guarda en IndexedDB (`montemart-sin-conexion`). **Excepción aprobada** a «no usar el navegador como base de datos»: solo se guardan esta copia y las ventas pendientes de enviar. La copia se desactiva al cerrar sesión, al cambiar de usuario y al cerrar el turno.
* **Modo sin conexión** (`src/modules/offline/`): cuando una petición falla y la verificación `auth/v1/health` tampoco responde, la app pasa sola al POS sin conexión. Solo contado, sin crédito, anticipos, descuentos ni cambio de cajero. Cada venta lleva un identificador único generado por la computadora y un número provisional `SC-<CAJA>-<n>` que no choca entre cajas. Se imprime el ticket con la leyenda «VENTA SIN CONEXIÓN» y hay corte provisional.
* **Envío idempotente** (`public.sync_offline_sale`): cada venta se guarda primero en la bandeja `public.offline_sales` (sin edición ni borrado, protegido por *trigger*) y luego se registra como venta real con la serie normal, conservando el número provisional y la hora real. Reenviar la misma venta no la duplica. Solo el cajero dueño del turno puede enviarla.
* **Choques entre computadoras**: si dos cajas vendieron las últimas unidades, la venta se acepta (la mercancía ya salió), la existencia queda en 0 y se guarda un **aviso de faltante**. También se avisan precios y tipo de cambio distintos de los vigentes. Si no se puede registrar (p. ej., el turno ya estaba cerrado) queda «con problema».
* **Revisión** (`/ventas/sin-conexion`, `ventas.ver_todas`; acciones con `ventas.anular` validadas en el servidor): bandeja con avisos y problemas, «Reintentar» (`retry_offline_sale`) y «Marcar revisada» con nota obligatoria (`review_offline_sale`, en bitácora). El panel principal avisa cuando hay ventas por revisar.
* **Protecciones en la caja**: no se puede cerrar sesión ni cerrar el turno mientras haya ventas sin enviar en esa computadora.
* **Pruebas**: `15_ventas_sin_conexion.sql` (31 comprobaciones) y E2E (cae el internet, venta con número provisional, otra computadora vende el último artículo, vuelve el internet, envío automático con faltante, revisión de la dueña).

### 4.8 Diseño original (referencia)

**Catálogo** — `product_categories` (árbol, `parent_id`), `product_brands`, `product_units` (código, nombre, decimales permitidos), `tax_rates` (nombre, tasa, tipo: IVA/exento/retención), `products` (código interno único por empresa, nombre, descripción, categoría, marca, unidad, impuesto, `cost` actual, stock mín/máx por defecto, `is_kit`, `tracks_lots`, `allow_generic_price`, estado, imagen en Storage), `product_barcodes` (varios códigos por producto, `UNIQUE(company_id, barcode)`), `price_lists` (hasta 5 por empresa: Público, Mayorista, Especial…), `product_prices` (producto × lista → precio, `UNIQUE`), `product_price_history` (llenada por trigger), `product_kit_items` (kit → componente × cantidad), `product_suppliers`.

**Inventario** — `warehouses` (bodegas por sucursal; una por defecto), `inventory_stock` (producto × bodega → `quantity`, `reserved`, mín/máx; **solo la modifica `app.apply_movement()`**), `product_lots` (lote, fabricación, vencimiento, cantidad recibida/disponible, proveedor), `inventory_movements` (tipo: venta, devolución, compra, entrada, salida, ajuste, traslado_salida, traslado_entrada, inventario_fisico, kit; cantidad con signo, `qty_before`, `qty_after`, costo unitario, referencia polimórfica `ref_type/ref_id`, usuario, observaciones; **append-only**), `inventory_transfers` + items, `inventory_sessions` + `inventory_session_items` (conteo físico con estados borrador → contado → autorizado → aplicado).

**Compras** — `suppliers`, `purchase_orders` + items (sin efecto en inventario), `purchases` (documento del proveedor) + items, `purchase_receipts` + items (recepciones parciales; **aquí** se genera el movimiento de inventario y se actualiza el costo promedio), `accounts_payable` (por compra a crédito, vencimiento, saldo), `supplier_payments`.

**Ventas / caja** — `cash_sessions` (turno: caja, usuario, apertura, fondo inicial, estado abierto/cerrado/reabierto; índice único parcial `UNIQUE(register_id) WHERE status='abierto'`), `cash_movements` (entrada/salida extraordinaria, gasto en caja, retiro; append-only), `cash_closures` (conteo por denominación y por método, esperado vs. contado, diferencia; inmutable), `customers` (cliente "PÚBLICO EN GENERAL" sembrado por empresa; tipo, límite de crédito, días de crédito, lista de precio), `sales` (número de documento, sucursal, caja, turno, cliente, vendedor, subtotal, descuento, impuesto, total, costo total, estado: completada/anulada, `client_request_id UNIQUE`), `sale_items` (precio de lista y precio aplicado, descuento, impuesto, costo al momento de la venta, lote), `payment_methods` (efectivo, tarjeta crédito, débito, transferencia, cheque, crédito, configurables), `sale_payments` (método, monto, referencia, cambio), `sale_returns` + items (referencia a `sale_items`, cantidad ≤ vendida − devuelta, reingresa a inventario sí/no, reembolso o saldo a favor), `suspended_sales` (carrito en espera, por caja), `quotations` + items (vigencia, conversión a venta).

**Cartera** — `accounts_receivable` (una por venta a crédito: total, saldo, vencimiento, estado), `customer_payments` (abono, método, turno de caja si es en efectivo), `payment_allocations` (abono → una o varias cuentas; también para proveedores).

**Finanzas** — `expense_categories`, `expenses`, `income_categories`, `general_income` (con adjunto, sucursal, método, anulación documentada), vistas de flujo de efectivo.

**Documentos y sistema** — `invoices` (documento emitido: tipo, serie, número, venta, datos fiscales del cliente; `UNIQUE(branch_id, doc_type, series, number)`), `attachments` (Storage), `notifications`.

**Relaciones clave de integridad**

* Una venta → N `sale_items` → N `inventory_movements` (uno por componente si es kit, uno por lote si aplica FEFO).
* Una venta → N `sale_payments`; si hay método "crédito" → 1 `accounts_receivable`.
* Una venta en efectivo pertenece a un `cash_session`; el cierre suma `sale_payments` + `cash_movements` + `customer_payments` del turno.
* Una devolución → referencia `sale_items` originales → movimientos de reingreso → reembolso (`cash_movements`) o nota de crédito.
* Una recepción de compra → movimientos de entrada + lotes + actualización de costo + `accounts_payable` si es a crédito.

---

## 5. Riesgos de seguridad identificados y mitigación

| Riesgo | Mitigación |
|---|---|
| Fuga entre empresas (multi-tenant) | `company_id` en todo; RLS con `app.is_member()`; pruebas automatizadas de aislamiento. |
| Acceso a sucursales no autorizadas | `app.can_access_branch()` en políticas de toda tabla con `branch_id`. |
| Escalada de privilegios (un admin se da más permisos, se vuelve superadmin) | Membresías y permisos solo vía RPC; nadie modifica su propio acceso; nadie otorga permisos que no tiene; solo un superadmin crea/modifica superadmins. **Probado.** |
| Exposición de `service_role` | Solo en Edge Functions (variable de entorno del servidor). El frontend usa la clave `anon`, pública por diseño. `.env` ignorado por git. |
| Manipulación de precios/totales desde el navegador | La RPC de venta recalcula precios desde `product_prices`, valida descuentos contra permisos y límites, ignora totales enviados por el cliente. |
| Ventas duplicadas (doble clic, reintento) | `client_request_id UNIQUE`; botón deshabilitado durante el envío; la RPC devuelve la venta existente si ya se registró. |
| Inventario inconsistente por concurrencia | `SELECT … FOR UPDATE` sobre `inventory_stock` en orden determinista (por `product_id`) para evitar *deadlocks*; `CHECK (quantity >= 0)` salvo configuración. |
| Alteración de historial | Triggers que bloquean `UPDATE/DELETE` en ventas cerradas, movimientos, cierres y bitácora; `REVOKE` explícito. |
| Funciones `SECURITY DEFINER` secuestrables | `SET search_path = ''` y nombres calificados en todas. |
| Fuerza bruta en login | Rate-limit de Supabase Auth (configurable en el panel), contraseñas mín. 10 caracteres, opción de CAPTCHA (hCaptcha/Turnstile) en Auth. |
| Registro abierto de cuentas | **Desactivar "Allow new users to sign up"** en Supabase: los usuarios los crea el administrador. `create_company` limita 3 empresas por usuario. |
| Cajeros sin correo | Cuenta de Auth con dirección interna `usuario@usuarios.montemart.invalid` (dominio reservado, sin buzón); siempre con contraseña inicial. No pueden recuperar por correo: el administrador la cambia desde **Usuarios → Cambiar contraseña** (Edge Function `admin-users`, acción `set_password`): la RPC `authorize_password_change`, con el token del administrador, valida `usuarios.administrar`, impide cambiar la propia, la de un Superadministrador (si no lo es) y la de cuentas de otra empresa, y registra `contrasena_cambiada` en la bitácora; solo entonces el servidor aplica el cambio con service_role. |
| Datos de la sesión anterior en el mismo equipo | Al cerrar sesión o cambiar de usuario se vacía la caché de consultas y se vuelve al inicio (`AuthProvider`): el siguiente usuario no ve pantallas, datos ni permisos del anterior. |
| Intentos no autorizados sin rastro | Las RPC sensibles registran el intento y devuelven el error **sin** lanzar excepción (una excepción revertiría también el registro). Los rechazos de RLS en escrituras directas quedan en los logs de la API de Supabase. |
| XSS | React escapa por defecto; no se usa `dangerouslySetInnerHTML`; CSP recomendada al migrar a un hosting con cabeceras. |
| Pérdida de datos | Backups diarios de Supabase + PITR (plan Pro) + exportación lógica programada y **prueba de restauración** periódica (Fase 6). |

---

## 6. Operaciones que requieren transacción (RPC)

| RPC | Hace atómicamente |
|---|---|
| `create_company` ✅ | empresa, configuración, roles, matriz, caja, departamento, numeración, membresía superadmin |
| `update_member`, `add_member`, `set_role_permissions` ✅ | validación de privilegios + cambio + bitácora |
| `app.next_document_number` ✅ | numeración con bloqueo de fila, sin duplicados ni retrocesos |
| `open_cash_session` / `close_cash_session` / `reopen_cash_session` | turno único por caja, cálculo de esperado vs. contado, diferencia, bitácora |
| `register_cash_movement` | entrada/salida con turno abierto y permiso |
| `checkout_sale` | idempotencia → validar turno, cliente, crédito → recalcular precios/impuestos/descuentos → bloquear existencias → venta + items + pagos → movimientos (kits, lotes FEFO) → CxC → número de documento → bitácora |
| `void_sale` | anulación con permiso y motivo, reverso de inventario, pagos y CxC |
| `create_sale_return` | validar cantidades pendientes de devolver → reingreso opcional → reembolso o saldo a favor |
| `register_customer_payment` / `register_supplier_payment` | abono, distribución en cuentas, saldo, caja |
| `receive_purchase` | recepción parcial, lotes, costo promedio, entrada de inventario, CxP |
| `apply_inventory_movement` (entrada/salida/ajuste) | bloqueo, validación de negativos, movimiento + existencias |
| `transfer_stock` | salida en origen + entrada en destino |
| `apply_inventory_session` | ajustes por diferencias con autorización |
| `convert_quotation_to_sale` | reutiliza `checkout_sale` |

---

## 7. Estrategia RLS

* **Toda** tabla de `public` tiene RLS activado; `anon` no tiene privilegios.
* Funciones auxiliares en el esquema **`app`** (no expuesto por PostgREST), `SECURITY DEFINER`, `STABLE`, `search_path=''`:
  * `app.is_member(company)` — miembro activo de empresa activa.
  * `app.is_superadmin(company)`.
  * `app.has_perm(company, 'modulo.accion')` — vía `company_members → role_permissions`; el superadmin tiene todo.
  * `app.can_access_branch(branch)` — `all_branches`, permiso `sucursales.todas` o fila en `user_branch_access`.
* Patrón de políticas:
  * **SELECT**: `is_member(company_id)` y, si hay sucursal, `can_access_branch(branch_id)`; datos sensibles exigen permiso (`auditoria.ver`, `usuarios.ver`, `finanzas.ver`, `productos.ver_costos` mediante vista/columna separada).
  * **INSERT/UPDATE** de catálogos: `has_perm(company_id, '<permiso>')` en `USING` y `WITH CHECK`, más trigger que impide cambiar `company_id`.
  * **DELETE**: revocado en tablas de negocio (se usan estados).
  * **Tablas transaccionales** (ventas, pagos, movimientos, caja): sin políticas de escritura → solo escriben las RPC.
* Los costos de compra se ocultan a quien no tenga `productos.ver_costos` mediante una vista `products_public` y RPC de lectura (RLS filtra filas, no columnas).
* Pruebas: `supabase/tests/*.sql` simulan usuarios con `request.jwt.claim.sub` y verifican cada candado; corren en CI.

---

## 8. Plan por fases

| Fase | Contenido | Criterio de terminado |
|---|---|---|
| **1 · Fundamentos** ✅ | Proyecto, Supabase, Auth, empresa, sucursales, departamentos, cajas, usuarios, roles, permisos, RLS, bitácora, numeración, diseño responsive, CI/CD | 45 verificaciones de seguridad SQL + pruebas unitarias + build en CI |
| **2 · Productos e inventario** ✅ | Catálogo completo, 5 listas de precio, códigos de barras, unidades, impuestos, kits, lotes/FEFO, bodegas, existencias, entradas/salidas/ajustes, traslados, inventario físico, kardex, importar/exportar CSV/Excel, proveedores | Pruebas: movimiento nunca sin kardex, no negativos, concurrencia |
| **3 · POS y caja** ✅ | Turnos, POS con escáner y atajos, carrito, cobro mixto, crédito, espera, cotizaciones, tickets 80/58 mm, catálogo de ventas, devoluciones, anulaciones, cortes | Pruebas 1, 2, 5, 6, 7, 13 de la lista obligatoria |
| **4 · Clientes y finanzas** ✅ | Clientes, crédito y límites, CxC, abonos, estados de cuenta, morosos, compras/recepciones, CxP, gastos, ingresos, flujo de efectivo | Pruebas 3, 4 |
| **5 · Administración y reportes** ✅ | Dashboard con gráficos, centro de reportes, exportación Excel/CSV/PDF, documentos emitidos, utilidad bruta/neta | Prueba 14 |
| **6 · Pruebas y producción** (completada) | Pruebas E2E (Playwright), concurrencia, responsive, impresión, revisión de seguridad (advisors de Supabase), respaldo y restauración verificada, migración de datos desde Akasia | Lista completa de 15 pruebas |

---

## 9. Decisiones que necesitan confirmación del cliente

1. **Plan de Supabase**: el proyecto existe (us-east-1). Free sirve para pruebas; para producción se recomienda **Pro** (backups diarios, PITR, sin pausa por inactividad).
2. **Facturación fiscal DGI**: ¿emiten facturas con numeración autorizada por la DGI (talonarios/imprenta) o solo tickets internos? ¿Necesitarán facturación electrónica más adelante?
3. **Impuestos**: ¿todos los precios incluyen IVA 15 %? ¿Hay productos exentos? ¿Aplican retenciones (IR 2 %, IMI 1 %) a clientes grandes?
4. **Dólares**: ¿aceptan pagos en USD en caja? ¿Con qué tipo de cambio (BCN del día o propio)?
5. **Listas de precio**: nombres de las 5 listas (Público, Mayorista, Contratista…) y quién puede cambiarlas.
6. **Crédito**: plazos estándar (15/30 días), límite por cliente, ¿bloquear al cliente con facturas vencidas?
7. **Inventario negativo**: ¿se permite vender sin existencia (recomendado: no)?
8. **Lotes/caducidad**: ¿qué productos lo necesitan (químicos, pinturas, agroquímicos)?
9. **Sucursales y cajas**: cantidad actual y prevista.
10. **Migración desde Akasia**: ¿se pueden exportar productos, clientes y saldos a Excel/CSV desde el sistema actual?
11. **Impresoras**: modelo de las impresoras térmicas (80 o 58 mm) y si hay gaveta de dinero.
12. **Módulos opcionales**: ¿usan apartados, arrendamiento de maquinaria, servicios periódicos o promociones?
13. **Dominio**: hoy en `negocio360oficial-bit.github.io/FERRETERIA-MONTEMART`; ¿se usará un dominio propio más adelante?

## 10. Programa de Windows

* **Versión 3 (actual): un solo programa** para todas las computadoras, «Ferretería MonteMart para Windows»
  (`descargas/FerreteriaMonteMart-Setup.exe`, lo arma `servidor/windows/build-windows.sh <versión>`). Desde la 3.0.9 el
  instalador **no pregunta nada**: cada computadora guarda su propia copia (el servidor de la tienda, §11, §11.1c). El acceso directo «Ferretería MonteMart» abre
  `montemart.exe` (lanzador, `servidor/lanzador/`, sin consola) que abre el sistema en su propia ventana de Edge/Chrome
  en modo aplicación; la persona nunca escribe direcciones. Detalle en §11.5.
* El parámetro `?escritorio=N` se recuerda en `sessionStorage` de esa ventana para ocultar el botón de descarga
  (`src/lib/desktop.tsx`): `3` = programa único (la caja abre la nube solo si no encuentra la principal), `1` = versión 2
  (solo abría la nube): ahí se muestra el aviso «Hay un programa nuevo…» para reinstalar.
* Versión 2 (accesos directos a Edge con la nube) y versión 1 (Electron): en el historial de git (`desktop/`). El
  actualizador de la versión 1 sigue leyendo `descargas/escritorio.json` y ejecuta el instalador con `/S /RELANZAR`
  (queda como caja). El instalador 3 quita los accesos directos y registros de la versión 2 y del instalador aparte del
  servidor.
* El instalador no está firmado: SmartScreen puede pedir «Más información» → «Ejecutar de todas formas».

## 11. Servidor de la tienda (híbrido: funciona completo sin internet)

**Etapas 1, 2 y 3 implementadas** (`servidor/`, migraciones `20261221000001_servidor_local_vinculo.sql`,
`20261222000001_servidor_local_sync.sql`, `20261223000001_servidor_local_recuperacion.sql` y
`20261224000001_servidor_local_imagenes.sql`, `20261225000001_servidor_local_direcciones.sql`, Edge Function
`sync-imagen`, pruebas `supabase/tests/16_…` a `20_…`,
`servidor/*_test.go` y `e2e/servidor_local.sh`).

Una computadora de la ferretería que queda encendida lleva el **sistema completo**:

| Pieza | En la nube | En el servidor de la tienda |
|---|---|---|
| Base de datos | Supabase (PostgreSQL) | PostgreSQL 16 (solo escucha en 127.0.0.1:54329) |
| Reglas, permisos, RLS, RPC | migraciones | **las mismas migraciones**, embebidas en el programa |
| API | PostgREST de Supabase | PostgREST 12 (127.0.0.1:54330) |
| Cuentas | Supabase Auth | `/auth/v1` del programa: compara con el **hash bcrypt copiado de la nube** (mismo usuario y contraseña) |
| `admin-users` | Edge Function | `/functions/v1/admin-users` del programa (mismas reglas; la autorización la decide PostgreSQL) |
| Imágenes | Storage | carpeta `imagenes/` con las mismas reglas (carpeta = empresa, permiso `productos.editar`) |
| Aplicación | GitHub Pages | la misma compilación, servida en `http://<servidor>:8080` |

- La aplicación detecta el servidor por `window.__MONTEMART_SERVIDOR__` (lo inyecta el programa en `index.html`)
  y usa esa dirección en vez de la nube (`src/lib/servidor.ts`, `src/lib/supabase.ts`). Las demás computadoras
  de la tienda abren `http://<ip del servidor>:8080` (mismo router). Si el servidor se apaga, la caja sigue con el
  modo sin conexión del navegador (§4.7b).
- **Vinculación** (una vez, con internet): en la nube, *Configuración → Servidor de la tienda* genera un código de
  un solo uso (30 min, `sync_link_create`, permiso `empresa.editar`). En el servidor, `http://localhost:8080/servidor/`
  (solo desde esa computadora) lo canjea por un token (`sync_link_claim`; en la nube solo se guarda su SHA-256) y
  descarga **solo los datos de su empresa** (`sync_export`), incluidas las cuentas de sus miembros. Revocar
  (`sync_node_revoke`) invalida el token. Todo queda en la bitácora.
- La copia se escribe en una sola transacción. Cada servidor recibe al vincularse su propio rango de identificadores
  numéricos (`id_base` = n × 10¹², el primero empieza en 1 000 000 000 000) para no chocar con la nube ni con otros
  servidores. Si la tienda tiene cambios que aún no llegan a la nube, **no se puede volver a copiar encima**.
- Windows: `servidor/windows/build-windows.sh <versión>` arma `descargas/FerreteriaMonteMart-Setup.exe` (PostgreSQL
  recortado, PostgREST, Visual C++ de Microsoft, la aplicación). Se instala como servicio `MonteMartServidor`
  (cuenta NETWORK SERVICE, arranque automático, reinicio si falla). Datos en `C:\ProgramData\MonteMart Servidor`
  (solo sistema/administradores/servicio). Regla de firewall para el puerto 8080. Desinstalar **no** borra los datos.

### 11.1 Sincronización con la nube (etapa 2)

- **La tienda manda en las operaciones.** Mientras la empresa tiene un servidor ACTIVO, la nube rechaza escribir en
  ventas, devoluciones, caja, inventario (existencias, kárdex, documentos, inventario físico, lotes), crédito y abonos,
  cuentas por pagar, compras y órdenes, apartados, finanzas, cotizaciones, numeración, ventas sin conexión y ventas en
  espera (disparador `trg_sync_guard`, mensaje «haga esta operación en la tienda»). La aplicación en la nube muestra un
  aviso (`sync_store_status`). **Revocar el servidor** devuelve todo a la nube.
- Catálogo, precios, clientes, proveedores, configuración, usuarios, roles y contraseñas se pueden cambiar en ambos lados.
- **Captura:** cada tabla de `public` (menos `permissions`) tiene `trg_sync_capture` y `auth.users` tiene
  `aa_trg_sync_capture_auth` (solo correo, hash, nombre y bloqueo; se ejecuta antes de crear el perfil). Los cambios van a
  `app.sync_changes`. En la nube solo se anotan si la empresa tiene servidor activo; en la tienda siempre
  (`alter database … set app.sync_role = 'tienda'`, en `servidor/sql/post/10_local.sql`).
- **Aplicar sin repetir reglas:** al aplicar lo recibido (`app.sync_apply = 'on'`) se inserta/actualiza la fila tal como
  quedó del otro lado (`app.sync_apply_change`, solo con las columnas que trae). Todo disparador de fila lleva
  `WHEN (app.sync_normal())`, así no se duplican bitácora, historial de precios, semillas ni existencias. **Excepción:**
  `trg_audit_no_update`/`trg_audit_no_truncate`: la bitácora no se modifica ni se borra tampoco por sincronización
  (las filas de bitácora solo se insertan, `on conflict do nothing`).
- **Una migración que cree tablas o disparadores** debe terminar con
  `select app.sync_install_capture(); select app.sync_wrap_triggers();` (la prueba 17 falla si falta). El servidor de la
  tienda también los ejecuta en cada arranque.
- **Ciclo** (`servidor/sync.go`, cada 15 s): 1) **recibe** (`sync_pull`): cambios de la nube o de otros servidores de la
  empresa, filtrados por empresa (cuentas y perfiles solo de sus miembros). Si la misma fila cambió en la tienda y aún no
  se envió, **gana la tienda** y se anota en `local_srv.sync_conflictos`. 2) **envía** (`sync_push`, lotes de 300): cada
  cambio se aplica por separado; la llave se toma de la fila, se verifica que la fila (antes y después) sea de la empresa
  del servidor, que la tabla admita borrados (solo códigos de barra, kits, precios, permisos de rol, accesos a sucursal,
  roles y ventas en espera) y que las cuentas no sean de otra empresa. Los rechazos vuelven y se guardan en
  `local_srv.sync_errores`. Sin internet el ciclo falla sin consecuencias y reintenta.
- **Orden consistente:** quien anota toma `pg_advisory_xact_lock_shared(7310001)`; quien lee toma el candado exclusivo
  (`app.sync_read_lock`), así ningún cambio con número menor aparece después de leer.
- Estado: `/servidor/api/estado` → `sync` (último éxito, error, pendientes, conflictos, errores); el panel `/servidor/` y el
  pie de la aplicación en la tienda («Nube: al día» / «Nube: sin conexión · N por enviar»).
- Limpieza: la nube borra lo que todos los servidores activos ya recibieron (después de 15 días, para poder recuperar
  una tienda restaurada); la tienda, lo enviado hace más de 7 días.

### 11.1b Saldos calculados con movimientos (varias computadoras, etapa 1)

Migración `20261227000001_sync_saldos_por_movimientos.sql`, prueba `22_sync_saldos_por_movimientos.sql`. Para que varias
computadoras puedan trabajar sin internet y juntarse sin descuadres, los saldos **no se copian**: cada base los
recalcula con los movimientos (que sí se copian, nunca se pisan y no dependen del orden):

| Saldo | Fórmula |
|---|---|
| `inventory_stock.quantity` | Σ `inventory_movements.quantity` (bodega, producto) |
| `product_lots.qty_available` / `qty_received` | Σ movimientos del lote / Σ entradas positivas (entrada, compra, traslado) |
| `accounts_receivable.balance/status` | monto − abonos aplicados − `sale_returns.credit_applied` |
| `accounts_payable.balance/status` | monto − pagos aplicados |
| `sale_items.returned_qty` | Σ `sale_return_items.quantity` |
| `purchase_order_items.received_qty` | Σ recibido en compras no anuladas |

- `app.sync_apply_change` llama al final a `app.sync_recalc(tabla, fila)`: al recibir un movimiento, abono, pago,
  devolución o compra se recalcula lo que depende de él; si llega la fila de saldo de otra computadora, se vuelve a
  calcular con lo de aquí. En la tienda, esas tablas (`app.sync_es_derivada`) no cuentan como conflicto.
- Lo que se pasa al juntar no se pierde ni rompe la sincronización: queda en `app.sync_avisos` (`existencia_negativa`,
  `lote_negativo`, `cobro_excedente`, `pago_excedente`, `devolucion_excedente`) y el aviso se quita solo si deja de
  aplicar. Una cuenta cobrada de más queda pagada (saldo 0) con el excedente en el aviso; lo devuelto nunca pasa de lo
  vendido. Los lotes pueden quedar negativos (se quitó `product_lots_qty_available_check`).
- `app.sync_recalc_empresa(empresa)` recalcula todo (devuelve 1 si algo cambió). Antes de la migración se comprobó con
  todos los datos de las pruebas y con producción que cada saldo guardado es igual a su fórmula.
- Pendiente (etapas siguientes): costo promedio, crédito repartido
  entre cajas, precios solo desde administración, avisos visibles en la aplicación.

### 11.1c Varias computadoras activas a la vez (etapa 2)

Migración `20261228000001_sync_varias_computadoras.sql`, pruebas `21_…` y `23_sync_varias_computadoras.sql`, y de punta a
punta `e2e/varias_computadoras.sh` (dos servidores de la tienda + nube simulada; mismas variables que `servidor_local.sh`).

- Cada computadora vinculada tiene un **número** en su empresa (`app.sync_nodes.numero`), que guarda en `app.sync_local`
  (en la nube esa tabla está vacía y todo sigue como antes). Vincular con usuario y contraseña **agrega** la computadora;
  solo pregunta si ya hay una activa con el mismo nombre (la misma reinstalada: «Reemplazar»).
- **Numeración propia**: en la computadora N la serie «A» pasa a «A<N>» (TA1-000001, TA2-000001…; se crea sola copiando
  prefijo, relleno y si es fiscal) y los turnos van de N×10000+1. Nunca chocan aunque trabajen sin conexión.
  Ojo: las series fiscales también se separan por computadora (consultar la autorización de la DGI por punto de venta).
- **Turnos**: cada turno guarda su computadora (`cash_sessions.sync_node_id`) y solo se trabaja allí
  (`app.turno_de_aqui`, usado por todas las RPC de caja y por `my_cash_session`). Cada caja queda asignada a la
  computadora de su primer turno; en otra no se abre. Si dos la abren a la vez sin conexión, queda la del turno abierto
  más antiguo (se recalcula igual en todas) y el aviso `caja_duplicada`; un cajero con turnos en dos computadoras da
  `turno_duplicado`. Revocar o reemplazar una computadora libera sus cajas.
- **Misma fila cambiada en dos computadoras**: gana la última que llegó a la nube, en todas: `sync_pull` entrega a cada
  computadora solo la versión más reciente de cada fila (si la última es suya, se queda con la suya).
- Pendiente: costo promedio, estados de cotizaciones y
  apartados, crédito repartido entre cajas, precios solo desde administración, avisos visibles en la aplicación.

### 11.1d Códigos repetidos, avisos y estado de cada computadora (etapa 4)

Migración `20261229000001_sync_codigos_repetidos_y_avisos.sql`, prueba `24_sync_codigos_repetidos.sql` y
`e2e/varias_computadoras.sh`.

- **Mismo código creado sin conexión en dos computadoras** (producto, código de barras, cliente, proveedor, marca,
  categoría, departamento, categoría de finanzas, impuesto, unidad, bodega, caja, sucursal, forma de pago, rol, lote,
  factura de proveedor): antes la nube rechazaba el segundo y lo que dependía de él (sus ventas) tampoco llegaba.
  `app.sync_apply_change` atrapa la violación única, busca la regla en `app.sync_unicos` y la resuelve con
  `app.sync_resolver_unico`: se queda con el código el registro de **id menor** y al otro se le agrega un sufijo con el
  inicio de su id (`MART-3F2A`; respeta el largo y los caracteres permitidos de cada columna). Es la misma regla en la
  nube y en cada computadora, sin importar el orden en que lleguen, así que todas quedan iguales. Marcas de
  «predeterminado» repetidas (cliente, impuesto, bodega, sucursal principal): queda la del id menor. Deja el aviso
  `codigo_repetido` / `factura_repetida` / `predeterminado_repetido`.
- **Avisos visibles**: `public.sync_avisos_list(empresa)` (solo `empresa.editar`) devuelve cada aviso con un texto claro
  y si se quita solo. En la aplicación: tarjeta «Avisos de las computadoras» en Configuración y una línea en ¡AVISOS!
  del panel. Los que se quitan solos desaparecen al corregir la causa (conteo, cerrar turno…); los de códigos se dan por
  revisados con `public.sync_aviso_revisado` (queda en la bitácora). Los avisos se calculan en cada base; la lista del
  sistema en línea es la de la nube.
- **Estado de cada computadora**: `sync_nodes_list` devuelve además número, último envío y recepción y cuántos cambios le
  faltan por recibir. En Configuración se ve «Conectada y al día» o «Sin conexión desde …» (más de 10 minutos sin
  comunicarse).

### 11.1e Límite de 7 días sin internet

- Sin internet se puede iniciar sesión con la última contraseña conocida, pero solo mientras la última sincronización correcta (`local_srv.sync_estado.ultimo_ok`) tenga 7 días o menos (`limiteSinInternet` en `servidor/auth.go`). Así un usuario dado de baja o una contraseña cambiada en la nube no siguen sirviendo indefinidamente en una computadora desconectada.
- Pasado el límite, el inicio de sesión y la renovación del token responden `sin_internet_7_dias` con un mensaje en español: la cajera que está trabajando sale al renovarse el token (cada hora). Lo vendido ya está guardado en la tienda y se envía al volver el internet.
- `/servidor/api/estado` devuelve `sync.dias_sin_internet` y `sync.limite_dias`; desde 2 días antes del límite la app muestra un aviso rojo (`LimiteSinInternetAviso`). Una computadora que nunca se sincronizó (sin `ultimo_ok`) no se bloquea.
- Prueba: `e2e/servidor_local.mjs` (8 días bloquea, 6 días entra con aviso).

### 11.2 Respaldos, restauración y actualización automática (etapa 3)

- **Respaldos** (`servidor/respaldo.go`, dentro del servicio): `pg_dump -Fc` de la base de la tienda, verificado con
  `pg_restore --list` (debe contener ventas, bitácora y cuentas). Uno **diario** (si el último tiene más de 20 h), uno
  **antes de cada actualización**, uno **antes de cada restauración** y los **manuales** del botón del panel. Se
  conservan 14 diarios, 10 manuales, 3 y 3. Carpeta `<datos>\respaldos`; opcionalmente una copia más en otra carpeta
  o memoria USB (`<carpeta>\MonteMart respaldos`, se configura en el panel; si falla se avisa en el panel).
- **Restaurar** (administrador): menú Inicio → *Servidor de la tienda (restaurar respaldo)*, o
  `montemart-servidor restaurar [-si] [archivo]`. Pide escribir RESTAURAR, detiene el servicio, respalda lo actual,
  recrea la base con el respaldo y deja `recuperacion.json`. Al arrancar, el servidor **se recupera desde la nube**:
  la nube guarda hasta qué cambio de la tienda recibió (`sync_nodes.push_local_id`, `sync_node_status`); la tienda no
  reenvía lo que la nube ya tiene, vuelve a bajar también sus propios cambios (`sync_pull(…, p_propios => true)`) y
  adelanta sus secuencias (`local_srv.adelantar_secuencias`). La numeración de cambios locales salta 10⁸ para no
  reutilizar números ya enviados. Lo hecho después del respaldo **que nunca llegó a la nube** sí se pierde.
- **Actualización automática** (`servidor/actualizar.go`): tarea programada `MonteMartServidorActualizar` (SYSTEM,
  cada 15 min) ejecuta `montemart-servidor actualizar`: lee `descargas/servidor.json` de la página oficial (dirección
  fija en el programa), y si hay versión mayor la instala **de 22:00 a 6:00** o enseguida si se pidió con *Actualizar
  ahora* en el panel. Descarga, **verifica el SHA-256**, hace el respaldo previo (si falla, no actualiza), ejecuta el
  instalador en silencio y espera hasta 4 min a que el servidor responda con la versión nueva. Si no, reinstala la
  versión anterior (`<datos>\actualizaciones\anterior.exe`) y no reintenta esa versión sola. La carpeta
  `actualizaciones` solo la escriben el sistema y los administradores (el servicio solo lee). Estado en el panel y en
  `registros\actualizar.log`.

### 11.3 Fotos de productos

- La fila del producto (`products.image_url` = `<empresa>/<producto>-<marca>.<ext>`) viaja con la sincronización; el
  **archivo** lo iguala `servidor/imagenes.go` en cada ciclo, después de enviar los cambios. Cada ruta es única y
  nunca se modifica (cambiar la foto crea otra), así que basta con copiar las que faltan.
- **Nube → tienda:** el depósito `product-images` es público; la tienda descarga las fotos que usa y no tiene
  (también tras la copia inicial). Comprueba que el contenido sea una imagen (webp/jpg/png) de hasta 512 KB.
- **Tienda → nube:** Edge Function `sync-imagen` (sin `verify_jwt`: se identifica con el token del servidor en
  `x-montemart-nodo`). `public.sync_image_check` (solo `service_role`) exige servidor activo, ruta de su empresa y
  que un producto de esa empresa la use; la función revisa que sea imagen y ≤ 512 KB, la guarda con la clave
  service_role (que solo existe en la función) y borra las fotos viejas del mismo producto que nadie usa hace más de
  1 hora.
- `local_srv.imagenes_nube` anota lo igualado; los errores se reintentan solos (cada vez más espaciado). El panel
  muestra las fotos por igualar. La tienda borra sus fotos que ningún producto usa desde hace más de un día.
- La prueba `e2e/servidor_local.sh` corre la función real con Deno (`DENO_BIN`, p. ej. `npm i -g deno`).

### 11.4 Las cajas encuentran el servidor (sin internet)

- El servidor informa a la nube sus direcciones en la red del local (`sync_report_urls`, con su token; al cambiar o
  cada hora). Solo se aceptan `http://` de redes privadas con puerto (`app.lan_url_ok`), nunca un sitio de internet.
- La nube se las da a los miembros (`sync_store_status` → `direcciones`) y la aplicación las recuerda en la computadora
  (`src/lib/tienda.ts`, preferencia de la computadora, no dato del negocio).
- **Sin internet** en la aplicación de la nube: si la empresa tiene servidor, pantalla «pasando al servidor de la
  tienda» (8 s, «Ir ahora» / «Quedarme aquí»); si no lo tiene, el ingreso y la franja roja explican que solo se puede
  seguir vendiendo en un turno ya abierto y cómo instalar el servidor. Con sesión pero sin datos de la empresa se
  muestra una pantalla de «sin internet» en vez de quedarse cargando.
- Con internet, el aviso de la nube ofrece «Abrir desde el servidor de la tienda» y «Abrir siempre desde el servidor
  en esta computadora» (para las cajas: también el programa de Windows, que abre la página de la nube).
- Tener en cuenta: desde la página de internet (https) no se puede comprobar antes si el servidor responde; si está
  apagado, el navegador muestra su error y se vuelve atrás con «Quedarme aquí».

### 11.5 Un solo programa: primera configuración con usuario y contraseña (versión 3)

- **Sin código de vinculación.** La primera vez que se abre el programa en la computadora principal se ve «Primera
  configuración» (`servidor/panel.go`): la dueña escribe su usuario y contraseña de la nube. El programa
  (`servidor/primera.go`, solo desde la propia computadora) inicia sesión en la nube (`/auth/v1/token`), lista sus
  empresas (`my_context`; si hay varias, pide elegir) y llama con la sesión de ESE usuario a
  `public.sync_link_auto(p_company, p_name, p_reemplazar)` (migración `20261226000001`, prueba
  `21_servidor_local_vinculo_automatico.sql`): exige `empresa.editar` (`app.deny` y bitácora si no), crea y canjea el
  vínculo en una sola transacción y devuelve el token del nodo. Nombre del nodo = nombre de la computadora.
- **Una sola principal por empresa.** Si ya hay una activa responde `ya_hay_principal` (nombre, último contacto); solo
  con confirmación expresa («Usar esta computadora como la principal») revoca la anterior (token anulado, bitácora con
  el motivo) y vincula la nueva con su propio `id_base`.
- **Sin internet al configurar:** el panel muestra «Sin internet. En cuanto vuelva la conexión, esta computadora se
  configura sola». Usuario y contraseña quedan **solo en memoria** (nunca en disco) y se reintenta cada 30 s. Si la copia
  inicial se corta a mitad, se reintenta sola con el token ya guardado. Un reinicio de la computadora mientras espera
  obliga a escribirlos de nuevo. La primera configuración necesita internet una vez (para copiar usuarios y datos).
- **Las cajas encuentran la principal solas:** la principal contesta en UDP 8089 (`servidor/descubrir.go`, solo si ya
  está configurada, solo a direcciones privadas) con `{montemart, puerto, nodo_id, nodo, empresa_id, empresa}`. El
  lanzador de la caja (`servidor/lanzador/`) prueba primero la última principal usada (`%LOCALAPPDATA%\MonteMart\caja.json`),
  si no pregunta por difusión (general y dirigida a cada red), prefiere la principal conocida por `nodo_id` y comprueba
  `/auth/v1/health`. Si no la encuentra pero hay internet abre el sistema en línea (`?escritorio=3`); si tampoco, un
  aviso con «Reintentar». En la principal el lanzador espera hasta 90 s a que arranque el servicio y abre
  `http://127.0.0.1:8080/` (`-estado` abre la página de estado).
- **La ventana abre al instante** (3.0.1): el lanzador sirve en `127.0.0.1:<puerto al azar>` una pantalla «Iniciando… /
  Buscando la computadora principal…» y la ventana pasa sola al sistema cuando sabe qué abrir. Si falla lo explica con
  «Reintentar» y, en la principal, muestra el final de `registros\servidor.log` en «Detalles para soporte».
- **Arranque en Windows** (3.0.2): los programas auxiliares (`pg_ctl`, `initdb`) escriben su salida en un archivo
  temporal, no en una tubería: `pg_ctl start` deja a PostgreSQL con la tubería heredada y esperar su cierre colgaba el
  servicio para siempre en «iniciando». El servicio ya no se borra al actualizar: `instalar` lo crea o lo actualiza en
  su lugar (espera si Windows aún lo tiene «marcado para eliminación») y el instalador solo lo detiene. El lanzador
  espera mientras el servicio esté iniciando (la primera vez crea la base de datos) y, si falla, muestra el estado del
  servicio y el final de `servidor.log` y `postgresql.log` con «Copiar detalles».
- **3.0.3:** PostgREST para Windows importa `LIBPQ.dll`: el instalador pone `libpq.dll` y sus librerías (OpenSSL,
  libintl, libiconv, libwinpthread) junto a `postgrest.exe` y el servidor además le antepone `pgsql\bin` al PATH. Sin
  esto PostgREST no arrancaba y el servicio terminaba con error. El registro (`servidor.log`) se escribe aunque el
  servicio no tenga consola (antes `io.MultiWriter` se detenía en la consola y el archivo quedaba vacío).
- **3.0.6 — cajas que siguen vendiendo sin la principal:** una caja abre el sistema desde la principal
  (`http://<ip>:8080`, `enCaja` en `src/lib/servidor.ts`). Con el POS abierto guarda la misma copia de trabajo que la
  venta sin internet de la nube (`offline_snapshot`, IndexedDB del origen de la principal). La caja revisa cada 20 s
  `/auth/v1/health` de la principal (`connectivity.ts`); si deja de contestar (se fue la luz, router apagado) pasa sola
  al POS sin conexión, guarda las ventas con número provisional `SC-<caja>-NNNN` y, al volver la principal, las envía
  solas con `sync_offline_sale` (luego suben a la nube con la sincronización normal). Límite: sin la principal la
  ventana que ya estaba abierta sigue vendiendo, pero si se cierra o recarga no puede volver a abrirse hasta que la
  principal regrese (la página viene de ella y por `http` no hay copia del navegador).
- **3.0.6 — arranque automático:** el instalador pone el acceso en el Inicio de Windows para todos los usuarios
  (`$SMSTARTUP`, se quita al desinstalar). Al encender, una caja que ya conoce su principal la espera hasta 3 minutos
  («Esperando a la computadora principal…», `MONTEMART_ESPERA_PRINCIPAL` en segundos) antes de abrir el sistema en
  línea, y si no la encuentra vuelve a buscar sola cada 30 s.
- **Instalador** (`servidor/windows/installer.nsi`, administrador): página «¿Qué computadora es esta?». Antes de
  copiar archivos cierra todo lo que los usa (tarea de actualización, lanzador, servicio, PostgreSQL con `pg_ctl stop`,
  y a la fuerza cualquier proceso que siga corriendo desde la carpeta del programa), para que Windows no rechace la
  escritura («Error al abrir el archivo para escritura»). Un solo instalador a la vez. Principal = todo
  lo de §11 + regla de firewall UDP 8089 + accesos «estado» y «restaurar respaldo» en el menú Inicio. Caja = solo el
  lanzador + regla de firewall para recibir la respuesta. Desde la 3.0.9 todas se instalan con copia propia («principal»);
  solo con `/ROL=caja` (casos especiales) se instala únicamente el lanzador, y nunca se le quita la copia a una
  computadora que ya la tiene. Una caja de versiones anteriores que se reinstale pasa a tener su copia (la primera vez
  pide el usuario y la contraseña de la dueña). Silencioso: `/S` (la actualización automática lo usa sin `/ROL`).
  `descargas/servidor.json` y `escritorio.json` apuntan al mismo instalador.
- Prueba: `e2e/servidor_local.sh` configura con usuario y contraseña (cajera rechazada, contraseña equivocada
  rechazada, sin internet queda esperando y se configura sola al volver), y comprueba que el lanzador encuentra la
  principal (`montemart-lanzador -buscar`); una caja por la dirección de red sigue cobrando con la principal apagada
  y la venta llega sola al volver. `nube_proxy.cjs` simula `/auth/v1/token` (contraseña verificada con
  `crypt`, JWT firmado con el secreto local de la prueba).

## 12. Copia local dentro del programa, sin servidor (versión 4)

Sustituye al servidor de la tienda (§11) por algo más simple: **Supabase es la base madre** y cada computadora lleva, dentro del programa, una copia de la base de la empresa para seguir trabajando cuando se va el internet. No hay PostgreSQL instalado, ni servicio, ni computadora principal. Con internet se trabaja en la nube como siempre (celulares incluidos).

- **Motor:** PGlite (PostgreSQL compilado a WebAssembly) en un hilo aparte (`src/modules/local/worker.ts`; con varias pestañas, una sola tiene la base). Los datos se guardan en IndexedDB (`idb://montemart-copia`, `relaxedDurability`: cada operación se escribe apenas termina, sin hacer esperar a la pantalla). El esquema es el mismo de la nube: `servidor/sql/base` (lo que en la nube da Supabase), todas las migraciones de `supabase/migrations` (cada una una sola vez) y `servidor/sql/post` (funciones internas de la copia). Ver `src/modules/local/esquema.ts`. Tras la copia inicial se hace `vacuum (freeze, analyze)`: sin eso cada consulta tardaba ~2 s escribiendo las marcas de las filas copiadas.
- **Activación:** en Configuración, tarjeta «Trabajar sin internet en esta computadora» (solo `empresa.editar`): nombre de la computadora y contraseña. Vincula con `sync_link_programa` (nodo de tipo `programa`) y copia los datos. Marca en `localStorage` (`montemart.copia_local`, solo empresa/nombre/fecha); los datos están en la base local. Los archivos de PGlite (~16 MB) solo los guarda el trabajador de servicio en las computadoras activadas (caché `montemart-copia-archivos`, mensaje `GUARDAR_COPIA_LOCAL`).
- **La nube sigue abierta:** `app.sync_store_guard` y `sync_store_status` solo cuentan los nodos de tipo `servidor` (versión 3). Un programa no bloquea nada en la nube.
- **Sincronización:** `src/modules/local/motor.ts` usa el mismo mecanismo que el servidor de la tienda (§11.1–11.1d): copia con `sync_start`/`sync_export`, recibe con `sync_pull` (aplicado con `local_srv.sync_aplicar_nube`) y envía con `sync_push`, cada 15 s y al volver el internet (`src/modules/local/servicio.ts`; una pestaña a la vez con `navigator.locks`). Si la copia inicial se cortó, el siguiente ciclo la repite. Cada computadora tiene su número, su serie de documentos (TA1-…) y su bloque de turnos; las reglas contra descuadres (saldos por movimientos, códigos repetidos, avisos) son las mismas.
- **Qué atiende a la app** (`src/modules/local/enrutador.ts`, el `fetch` del cliente de Supabase):
  - sin copia activada: la nube, como siempre;
  - sin internet: la copia;
  - con internet pero con operaciones de esta computadora sin enviar (o con sesión iniciada sin internet): la copia, para no ver datos atrasados (se envían en segundos);
  - si no, la nube. Si la red falla en una lectura, responde la copia; una escritura cortada no se repite sola.
- **La copia responde como Supabase** (`src/modules/local/servidor.ts`): `rest/v1` (tablas con `postgrest.ts`, que emula selects con relaciones, filtros, orden, conteos, `single`, inserciones, actualizaciones y errores de PostgREST; y `rpc/`, que ejecuta la misma función de la nube como ese usuario, con rol `authenticated`, `auth.uid()`, RLS y permisos iguales) y `auth/v1` (entrada, renovación, usuario y salida). Fotos y funciones dan «necesita internet». La bitácora sigue siendo inmutable. Depuración: `localStorage['montemart.depurar_copia'] = '1'` muestra cada petición en la consola.
- **Entrar sin internet** (`src/modules/local/sesiones.ts`): la copia guarda los usuarios **sin** `encrypted_password` (la nube no se los envía a los nodos `programa`). Al entrar con internet en esa computadora se guarda una huella de la contraseña (PBKDF2-SHA256, 210 000 iteraciones, sal propia) y el token de renovación de la nube. Sin internet solo entran esos usuarios, con tokens firmados por la computadora (`iss montemart-local`, 1 h) y hasta 7 días sin conectarse (`ultimo_ok`). Al volver el internet la sesión se cambia por una de la nube (`AuthProvider`); si la nube ya no la acepta (contraseña cambiada, usuario de baja), se cierra.
- **Pantallas:** aviso arriba sin internet (y mientras se envía lo pendiente, y el límite de 7 días), estado en la barra de abajo para todos («Lista para trabajar sin internet» / «N por enviar a la nube»), y la tarjeta en Configuración con la última vez al día, lo pendiente y lo rechazado.
- **Pruebas:**
  - `bash e2e/motor_local.sh` (mismas variables que `test:e2e`): dos copias contra la nube simulada (vincular, copiar, vender con y sin internet, cambios en los dos lados, quedar idénticas); 23 consultas comparadas entre la nube y la copia con supabase-js; escrituras; entrar sin internet (contraseña equivocada, usuario desconocido, renovar, 8 días bloquea, sin claves tras un cambio de contraseña).
  - `bash e2e/programa_sin_internet.sh`: el sistema compilado en Chromium (sitio y nube en direcciones distintas, como Pages y Supabase). La dueña activa la copia, se vende con internet, se corta el internet, se cierra y abre el programa, se entra sin internet, se vende y se cambia un precio; al volver el internet todo llega a la nube (venta con su número, inventario, precio) sin avisos de descuadre.
- **Programa de Windows liviano (versión 4):** `servidor/programa/` (Go, ~2 MB). Abre el sistema publicado (`?escritorio=4`) en una ventana de Edge en modo aplicación con un **perfil propio** (`%LOCALAPPDATA%\MonteMart\Navegador`): ahí vive la copia, aparte del Edge de siempre (borrar sus datos no la toca). La primera vez necesita internet (marca `abierto-con-internet`); después abre sin internet desde el trabajador de servicio. En el programa, mientras la computadora no trabaje sin internet, un aviso arriba explica cómo activarlo. Al activar se pide `navigator.storage.persist()`. Las actualizaciones del sistema llegan con la página (trabajador de servicio); el programa casi no cambia.
- **Instalador** (`servidor/windows/programa.nsi`, `bash servidor/windows/build-programa.sh <versión>`): genera `descargas/FerreteriaMonteMart-Programa.exe` y `descargas/programa.json`. Si la computadora tiene el servidor de la tienda (versión 3):
  1. cierra las ventanas del sistema;
  2. ejecuta `montemart.exe -retirar-servidor` (`servidor/programa/retirar.go`): lee `ProgramData\MonteMart Servidor\servidor.json` y pregunta al servidor (`/servidor/api/estado`) hasta que tenga 0 cambios y 0 fotos por enviar, con una sincronización con la nube hecha después de empezar a esperar (dos lecturas seguidas; hasta 10 minutos; si el servicio está detenido intenta arrancarlo);
  3. con todo enviado, llama a `sync_node_retirar(token)` (el servidor se revoca a sí mismo, suelta sus cajas y deja de bloquear la nube; queda en la bitácora) y deja `retirado.json`;
  4. quita el servicio, la tarea de actualización, el firewall y los programas del servidor. **Los datos (base y respaldos) quedan en ProgramData**; el detalle, en `registros\retiro.log`.
  
  Si algo falla (cambios sin enviar sin internet, servidor que no arranca, la nube no recibe el retiro), el instalador se detiene **sin cambiar nada** y lo explica. Si la nube ya había revocado ese servidor (Configuración → Computadoras de la tienda), no espera: ya no puede enviar nada.
- **Paso automático:** `descargas/servidor.json` (la fuente de actualizaciones de los servidores de la versión 3) apunta al instalador de la versión 4. Cada servidor lo baja y lo ejecuta en silencio de noche (22:00 a 6:00) o al pulsar «Actualizar ahora» en su panel. Como su actualizador vuelve a instalar la versión anterior si no ve el servidor nuevo, el instalador lo detiene (`actualizador.exe`) antes de empezar y borra sus copias (`anterior.exe`, `instalado.exe`). Si el instalador se detiene porque falta enviar algo, el servidor sigue igual y se reintenta solo.
- **Configuración → Computadoras de la tienda:** lista las computadoras (`sync_nodes_list` con `tipo`), avisa si queda alguna con el servidor anterior y permite revocar una perdida o dañada (con advertencia: lo que no envió ya no llega).
- **Pruebas del paso:** `servidor/programa/retirar_test.go` (espera, pendientes, sincronización vieja, servidor caído, nube caída, reinstalar), `supabase/tests/25_sync_programa_y_retiro.sql` y, con el servidor real, el final de `e2e/servidor_local.sh` (sin internet y con un cambio sin enviar NO se retira; con internet envía y se retira; datos conservados).
- **Fotos de productos sin internet:** las fotos están en Supabase Storage (otra dirección). En las computadoras con la copia activada, el trabajador de servicio guarda cada foto en la caché `montemart-copia-fotos` y la sirve desde ahí. Después de cada sincronización, como mucho cada 20 minutos, la app le manda la lista completa (`GUARDAR_FOTOS`, sacada de `products.image_url` en la copia): baja las que faltan (4 a la vez) y borra las que ningún producto usa. Cada foto nueva tiene un nombre nuevo, así que la guardada nunca queda vieja. Solo se aceptan direcciones de `/storage/v1/object/public/product-images/`.
- **Desactivar en una computadora** (Configuración, quien tenga `empresa.editar`): solo con internet y con 0 operaciones por enviar. La nube revoca el nodo (`sync_node_revoke`, con el permiso de quien lo pide) y luego se borran la base local, sus archivos y las fotos guardadas (también las huellas de las contraseñas). El borrado se hace al recargar, cuando la página ya no tiene la base abierta.
- **Respaldo al cerrar el programa** (`servidor/programa/respaldo.go`): el programa espera a que se cierre su ventana y a que el navegador suelte el perfil (el archivo `lockfile`, que Windows no deja borrar mientras Edge corre; si se abrió una segunda ventana en el mismo navegador, respalda el primero al cerrarse). Luego guarda `Navegador\Default\IndexedDB` (la copia, con las ventas del modo de emergencia) en un `.zip` de `Respaldos MonteMart`:
  - la carpeta es la de `carpeta-respaldos.txt` (en `%LOCALAPPDATA%\MonteMart`), si existe; si no, la primera unidad fija que no sea la de Windows (D:, E:…); y si no hay, Documentos;
  - el archivo es `MonteMart-AAAA-MM-DD_HH-MM-SS.zip`. Se escribe como `.tmp`, se relee entero y se renombra, así que un apagón no deja respaldos a medias. Se guardan los últimos 30;
  - el registro queda en `respaldos.log`.
  
  **Restaurar:** menú Inicio → «Ferretería MonteMart - Restaurar respaldo» (`montemart.exe -restaurar [archivo]`). Con el programa cerrado, se elige el `.zip` y se confirma. El archivo se revisa entero (solo `IndexedDB/…`, sin rutas que salgan de la carpeta) antes de reemplazar nada. Lo que había queda en `IndexedDB.antes-FECHA` (se guardan los últimos 3).
  
  **Al abrir con internet, la copia se pone al día sola** (`motor.ts`, `revisarRespaldo`): la nube anota hasta qué cambio recibió de cada computadora (`sync_node_status.push_local_id`).
  - Si la copia restaurada tiene todos esos cambios, solo se adelanta su contador. Se envía lo que la nube no tenía y nada se manda dos veces.
  - Si es más vieja que lo que la nube ya recibió, se rehace desde la nube. Lo suyo ya está allá, y así no se repiten números de ticket ni se pisan datos más nuevos.
  - Al rehacer cualquier copia, sus cambios nuevos se numeran después de los ya recibidos.
  
  Pruebas: `servidor/programa/respaldo_test.go` y, en `e2e/motor_local.sh`, la restauración con ventas que no llegaron a la nube y la de un respaldo más viejo que la nube.
