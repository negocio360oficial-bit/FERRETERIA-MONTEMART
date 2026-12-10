# Prompt para la Fase 6 (pruebas y producción)

Repositorio negocio360oficial-bit/FERRETERIA-MONTEMART (ERP/POS Ferretería MonteMart, Nicaragua, C$).
Stack: React 19, TypeScript, Vite, Tailwind v4 y Supabase (proyecto tygpjsdbferfkohjsyji).
GitHub Pages publica la raíz de `main`.

Estado: fases 1 a 5 en producción. La Fase 5 agregó `20261216000001_reportes.sql` (reportes,
estado de resultados, inventario valorizado y respaldo) y la prueba `10_reportes.sql`.
Ver docs/ARQUITECTURA.md §4.6.

Antes de empezar:
- Lee CLAUDE.md, docs/ARQUITECTURA.md (secciones 4, 5, 6, 7 y 8) y README.md.
- Avance: concurrencia, rendimiento y restauración verificada ya están hechos (§4.7).
- Trabaja en la rama `claude/fase-6-produccion`. Migraciones nuevas con fecha posterior a `20261216000001`.

Implementa y verifica:
1. Pruebas E2E con Playwright (usar el Chromium preinstalado; `--trace off`) contra un proyecto
   de prueba o datos sembrados, nunca contra datos reales del cliente sin su permiso:
   inicio de sesión, venta de contado y a crédito, devolución, corte de caja, compra,
   apartado, gasto, reporte de productos vendidos y respaldo.
2. Concurrencia: dos ventas simultáneas del último artículo (solo una debe pasar), dos cierres
   del mismo turno, numeración sin huecos bajo carga.
3. Responsive e impresión: POS en tableta, tickets 80/58 mm, etiquetas 50×25 mm y hoja carta,
   reportes en PDF.
4. Seguridad: revisar `get_advisors` (seguridad y rendimiento), activar la protección de
   contraseñas filtradas en Supabase Auth, revisar índices sugeridos.
5. Restauración verificada: script o RPC (solo superadmin, con bitácora) que valide un archivo
   de respaldo JSON (`format: montemart-respaldo`) y lo cargue en un proyecto vacío de prueba.
   No sobrescribir datos de producción.
6. Migración de datos desde Akasia (CSV de productos, clientes y saldos) con vista previa y
   validación antes de aplicar.

Criterio de terminado: la lista completa de 15 pruebas obligatorias pasa y queda documentada.
Verificar antes de commit: `npx tsc -b && npm test && npm run build` y `npm run test:db`.

## Estado (dic. 2026)

- Hecho: 1 (E2E en navegador, `npm run test:e2e`, base y PostgREST locales con datos ficticios),
  2 (concurrencia), 4 (advisors e índices), 5 (restauración verificada). Ver `docs/ARQUITECTURA.md` §4.7.
- Descartado por el cliente: protección de contraseñas filtradas (punto 4) y migración desde Akasia (punto 6).
- A cargo del cliente: pruebas en el local con tableta e impresoras reales (punto 3).
