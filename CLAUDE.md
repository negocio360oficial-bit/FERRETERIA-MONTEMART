# Guía del repositorio

- ERP/POS para Ferretería MonteMart. Idioma de UI, mensajes, commits y documentación: español.
- Leer `docs/ARQUITECTURA.md` antes de cambiar el modelo de datos.
- Reglas no negociables:
  - Toda tabla en `public` con RLS. Escrituras de negocio (ventas, pagos, inventario, caja) solo por RPC transaccional.
  - Funciones `SECURITY DEFINER` con `set search_path = ''` y nombres calificados; helpers en el esquema `app`.
  - Las RPC que deben dejar rastro de intentos denegados usan `return app.deny(...)` (no `raise`, que revierte la bitácora).
  - Dinero en `numeric`; nunca borrar registros comerciales (usar estados/anulaciones).
  - Nunca usar la clave service_role en el frontend; `.env*` no se versiona.
- Migraciones nuevas: `supabase/migrations/AAAAMMDDHHMMSS_descripcion.sql` (no editar migraciones ya aplicadas en producción).
- GitHub Pages publica la raíz de `main`: después de cambiar `src/`, ejecutar `npm run build` y commitear `index.html` + `assets/` de la raíz.
- Supabase: proyecto `tygpjsdbferfkohjsyji`. Aplicar cada migración nueva también en el proyecto.
- Verificar antes de commit: `npx tsc -b && npm test && npm run build` y `npm run test:db` (PostgreSQL local).
