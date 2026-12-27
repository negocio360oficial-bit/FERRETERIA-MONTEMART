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
- Programa de Windows liviano (versión 4, `servidor/programa/`; al cerrar guarda un respaldo de la copia en «Respaldos MonteMart», ARQUITECTURA §12): instalador con `bash servidor/windows/build-programa.sh <versión>` (genera `descargas/FerreteriaMonteMart-Programa.exe` y `programa.json`); no lleva migraciones. Ver `docs/ARQUITECTURA.md` §12.
- Programa anterior (versión 3, `servidor/`, Go: servidor de la tienda + lanzador `servidor/lanzador/`): ya no se publica: NO reconstruir su instalador (`servidor/windows/build-windows.sh`). `descargas/servidor.json` (lo leen los servidores que queden para actualizarse solos, de noche) apunta al instalador de la versión 4, que retira el servidor: al publicar una versión nueva del programa, copiar ahí lo de `programa.json`. No cambiar `FerreteriaMonteMart-Setup.exe` ni `escritorio.json`. Prueba: `bash e2e/servidor_local.sh` (mismas variables que `test:e2e`, más `DENO_BIN` para la función `sync-imagen`) y `bash e2e/varias_computadoras.sh` (dos computadoras a la vez). Ver `docs/ARQUITECTURA.md` §11.
- Sincronización tienda↔nube: una migración que cree tablas o disparadores debe terminar con `select app.sync_install_capture(); select app.sync_wrap_triggers();` (ver ARQUITECTURA §11.1).
- Verificar antes de commit: `npx tsc -b && npm test && npm run build` y `npm run test:db` (PostgreSQL local). Copia local dentro del programa (ARQUITECTURA §12): `bash e2e/motor_local.sh` y `bash e2e/programa_sin_internet.sh`.
