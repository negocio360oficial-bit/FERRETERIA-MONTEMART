# Ferretería MonteMart · ERP / Punto de venta web

Sistema propio de gestión empresarial: punto de venta, inventario, compras, clientes, caja,
finanzas, reportes y auditoría. Funciona en computadora, tablet y celular.

**Tecnologías:** React 19 + TypeScript + Vite + Tailwind CSS · Supabase (PostgreSQL, Auth, RLS, Edge Functions) · GitHub Pages.

> Arquitectura, modelo de datos, seguridad y plan de fases: [`docs/ARQUITECTURA.md`](docs/ARQUITECTURA.md)

## Estado

| Fase | Contenido | Estado |
|---|---|---|
| 1 | Autenticación, empresa, sucursales, departamentos, cajas, usuarios, roles y permisos, RLS, bitácora, numeración | ✅ |
| 2 | Productos e inventarios | ⏳ |
| 3 | Punto de venta y caja | ⏳ |
| 4 | Clientes, crédito, compras y finanzas | ⏳ |
| 5 | Reportes, dashboard, facturación | ⏳ |
| 6 | Pruebas finales y producción | ⏳ |

## Puesta en marcha

### 1. Supabase

1. Crear un proyecto en <https://supabase.com> (región `us-east-1`).
2. **SQL Editor** → pegar y ejecutar, en orden, los archivos de `supabase/migrations/`.
3. **Authentication → Sign In / Providers → Email**: desactivar *Allow new users to sign up* después de crear su usuario administrador (los demás usuarios los crea el sistema).
4. **Authentication → URL Configuration**: agregar la URL pública (ej. `https://negocio360oficial-bit.github.io/FERRETERIA-MONTEMART/`) en *Site URL* y *Redirect URLs*.
5. Desplegar la Edge Function de alta de usuarios (requiere la [CLI de Supabase](https://supabase.com/docs/guides/cli)):
   ```bash
   supabase login
   supabase link --project-ref <REF_DEL_PROYECTO>
   supabase functions deploy admin-users
   ```
   La clave `service_role` la inyecta Supabase en la función; **nunca** se coloca en el frontend ni en el repositorio.

### 2. Primer usuario

En Supabase → **Authentication → Users → Add user** (correo + contraseña, marcar *Auto confirm*).
Ingrese al sistema con ese usuario: le pedirá registrar la empresa y quedará como **Superadministrador**.

### 3. Desarrollo local

```bash
cp .env.example .env.local   # completar URL y clave anon
npm install
npm run dev
```

### 4. Publicación en GitHub Pages

1. Repositorio → **Settings → Pages → Source: GitHub Actions**.
2. **Settings → Secrets and variables → Actions → Variables**: crear `VITE_SUPABASE_URL` y `VITE_SUPABASE_ANON_KEY`.
3. Cada push a `main` compila, prueba y publica (`.github/workflows/deploy-pages.yml`).

## Pruebas

```bash
npm test            # pruebas unitarias (cálculos monetarios)
npm run test:db     # migraciones + pruebas de seguridad RLS sobre PostgreSQL local
```
`test:db` necesita un PostgreSQL vacío accesible (`PGHOST`, `PGPORT`, `PGUSER`). En CI corre automáticamente.

## Estructura

```
src/
  auth/            sesión, recuperación de contraseña
  context/         empresa y sucursal activas, permisos efectivos
  components/      UI reutilizable (tablas → tarjetas en móvil, modales, toasts)
  layout/          menú lateral / menú móvil, mapa de módulos
  lib/             cliente Supabase, dinero, errores
  modules/         un directorio por módulo (pantallas + acceso a datos)
supabase/
  migrations/      SQL versionado (esquema, RLS, funciones)
  functions/       Edge Functions
  tests/           pruebas SQL de seguridad
docs/              arquitectura y decisiones
```
