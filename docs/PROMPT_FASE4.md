# Prompt para la Fase 4 (clientes con crédito, compras y finanzas)

Repositorio negocio360oficial-bit/FERRETERIA-MONTEMART (ERP/POS Ferretería MonteMart, Nicaragua, C$).
Stack: React 19, TypeScript, Vite, Tailwind v4 y Supabase (proyecto tygpjsdbferfkohjsyji).
GitHub Pages publica la raíz de `main`.

Antes de empezar:
- Lee CLAUDE.md, docs/ARQUITECTURA.md (secciones 4.1–4.4, 5, 6 y 7) y README.md.
- Las fases 1, 2 y 3 están en producción, junto con el cierre general del sistema (`20261210000001_bloqueo_sistema.sql`, prueba `04_bloqueo_sistema.sql`).

Trabaja en la rama `claude/fase-4-credito-finanzas`. Usa una migración nueva: `supabase/migrations/20261211000001_credito_finanzas.sql`. No edites migraciones ya aplicadas.

Estado: **Fase 4 completa en producción.** Migraciones `20261211000001_credito_abonos.sql`,
`20261212000001_compras.sql`, `20261213000001_apartados.sql`, `20261214000001_finanzas.sql` y
`20261215000001_promociones.sql`; pruebas `05` a `09`. Ver docs/ARQUITECTURA.md §4.4–4.5.
Lo siguiente es la Fase 5 (reportes, facturación, utilidades, respaldo y etiquetas).

Implementa:
1. Venta a crédito.
   - Habilitar la forma de pago `credito`. Hoy `create_sale` la rechaza; para cambiarlo, haz `create or replace` de la función en la migración nueva.
   - Al vender a crédito se crea una cuenta en `accounts_receivable` (total, saldo, vencimiento según `customers.credit_days`).
   - Requiere `pos.venta_credito` y un cliente que no sea el de por defecto.
   - Rechazar si se excede el límite de crédito, salvo con `pos.credito_exceder_limite`.
2. Abonos.
   - Tablas `customer_payments` y `payment_allocations`.
   - RPC de abono (`cxc.abonar`): si es en efectivo, cuenta en el turno abierto (agregarlo a `app.session_summary` y al corte).
   - Estado de cuenta del cliente, lista de clientes con crédito y morosos.
   - Activar en `src/layout/nav.ts` los botones «Clientes con crédito» y «Catálogo de abonos».
3. Compras.
   - `purchase_orders` (sin efecto en inventario) y `purchases` / recepciones.
   - La recepción genera entradas con `app.apply_movement`, crea lotes y actualiza el costo promedio.
   - `accounts_payable` y `supplier_payments` para las compras a crédito.
4. Finanzas.
   - Gastos e ingresos generales con categorías y anulación documentada (nunca borrar).
   - Flujo de efectivo.
5. Apartados: tickets de apartado con anticipo, que reservan existencia y se liquidan o cancelan.
6. Promociones de productos: precio especial por fecha o cantidad, aplicado en `app.price_lines`.
7. Pruebas: crea `supabase/tests/05_credito_finanzas.sql` con permisos, límites, saldos, concurrencia de abonos y aislamiento entre empresas.
   - Ejecuta `npm run test:db` con un PostgreSQL 16 local en el puerto 5433 y socket en `/tmp`. El script `supabase/tests/run_local.sh` corre las pruebas de todas las fases.
8. Interfaz.
   - Páginas responsive con el estilo del panel actual.
   - Usa `useActiveCompany().can()` para mostrar u ocultar botones, pero los permisos se validan siempre en el servidor.
   - Pon `CURRENT_PHASE = 4` en `nav.ts`.
9. Cierre.
   - Verificar con `npx tsc -b && npm test && npm run build`.
   - Aplicar la migración en Supabase (MCP `apply_migration`; si es muy grande, dividirla en partes) y revisar `get_advisors`.
   - Documentar en ARQUITECTURA.md y README.md.
   - Commit en español, `git checkout main && git merge --ff-only`, push de main y de la rama.
   - Confirmar que GitHub Pages sirve el nuevo `assets/index-*.js`.

Reglas obligatorias:
- Sin la clave service_role en el frontend.
- Escrituras de negocio solo por RPC SECURITY DEFINER con `search_path = ''`. Los intentos denegados usan `return app.deny(...)`.
- Dinero en numeric.
- Nunca borrar registros comerciales: se anulan.
- La bitácora es inmutable.
- Nada de datos falsos ni botones decorativos.
- Trabaja por módulos y verifica cada uno.
