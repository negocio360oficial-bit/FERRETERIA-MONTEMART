# Restaurar un respaldo

El archivo que descarga «Respaldar base de datos» (`respaldo_*.json`) contiene
todas las tablas de la empresa. No contiene usuarios ni contraseñas (Supabase Auth).

## Cuándo usarlo
- Pérdida total del proyecto de Supabase o migración a un proyecto nuevo.
- Para errores puntuales NO se restaura: se corrigen con anulaciones y ajustes
  (los registros comerciales nunca se borran ni se sobrescriben).

## Pasos
1. Crear un proyecto nuevo de Supabase **vacío** y aplicar todas las migraciones de
   `supabase/migrations/` en orden.
2. Generar el script SQL (valida el archivo y rechaza respaldos incompletos,
   manipulados o con datos de otra empresa):
   ```bash
   node scripts/restaurar-respaldo.mjs respaldo.json > restaurar.sql
   ```
3. Ejecutarlo como propietario de la base (cadena de conexión `postgres` del
   proyecto destino, en Configuración → Base de datos):
   ```bash
   psql "<cadena de conexión>" -v ON_ERROR_STOP=1 -f restaurar.sql
   ```
   Corre en una sola transacción: si algo falla no queda nada a medias. Se
   detiene si la empresa ya existe (nunca sobrescribe). Al final debe mostrar
   `RESTAURACIÓN VERIFICADA` (filas por tabla y existencias = kárdex).
4. Volver a crear los usuarios con el mismo correo e invitarlos; reasignar sus
   roles en «Catálogo de usuarios» si sus identificadores cambiaron.
5. Actualizar `VITE_SUPABASE_URL` y `VITE_SUPABASE_ANON_KEY` del sitio si el
   proyecto cambió, compilar y publicar.

## Verificación automática
`supabase/tests/12_respaldo_restauracion.sh` (parte de `npm run test:db`) genera
un respaldo con las mismas funciones que la pantalla, lo restaura en una base
nueva y compara las 56 tablas registro por registro.
