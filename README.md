# Ferretería MonteMart · ERP / Punto de venta web

Sistema propio de gestión empresarial: punto de venta, inventario, compras, clientes, caja,
finanzas, reportes y auditoría. Funciona en computadora, tablet y celular.

**Tecnologías:** React 19 + TypeScript + Vite + Tailwind CSS · Supabase (PostgreSQL, Auth, RLS, Edge Functions) · GitHub Pages.

> Arquitectura, modelo de datos, seguridad y plan de fases: [`docs/ARQUITECTURA.md`](docs/ARQUITECTURA.md)

## Estado

| Fase | Contenido | Estado |
|---|---|---|
| 1 | Autenticación, empresa, sucursales, departamentos, cajas, usuarios, roles y permisos, RLS, bitácora, numeración | ✅ |
| 2 | Productos, inventarios, lotes, inventario físico, proveedores, importación CSV y panel de administración | ✅ |
| 3 | Punto de venta, turnos y cortes de caja, cobro mixto, tickets 58/80 mm, ventas, anulaciones, devoluciones, cotizaciones, ventas en espera, clientes e imágenes de productos | ✅ |
| 4 | Crédito a clientes, cuentas por cobrar, compras, cuentas por pagar y finanzas | ⏳ |
| 5 | Reportes, dashboard, facturación | ⏳ |
| 6 | Pruebas finales y producción | ⏳ |

## Puesta en marcha

**Sitio:** <https://negocio360oficial-bit.github.io/FERRETERIA-MONTEMART/>
**Supabase:** proyecto `FERRETERIA MONTEMART` (ref `tygpjsdbferfkohjsyji`). Las migraciones de las Fases 1, 2 y 3 y la Edge Function `admin-users` ya están aplicadas.

### Primer usuario (una sola vez)

1. Supabase → **Authentication → Users → Add user → Create new user**: correo + contraseña, marcar *Auto Confirm User*.
2. Entrar al sitio con ese usuario → registrar la empresa → queda como **Superadministrador**.
3. Desde **Usuarios** se crean los demás (cajeros, vendedores…).
4. Recomendado: **Authentication → Sign In / Providers → Email → desactivar "Allow new users to sign up"**.
5. **Authentication → URL Configuration**: *Site URL* y *Redirect URLs* = la URL del sitio (para recuperación de contraseña e invitaciones).

### Cómo se publica

GitHub Pages sirve la **raíz de la rama `main`**. El código fuente vive en `src/` y la compilación
se escribe en la raíz (`index.html`, `assets/`, `brand/`, `favicon.svg`). Para publicar cambios:

```bash
npm install
npm run build
git add -A && git commit -m "..." && git push
```

La URL y la clave **publicable** de Supabase van incluidas en `src/lib/supabase.ts` (son públicas por diseño;
la seguridad la dan RLS y las funciones del servidor). Para apuntar a otro proyecto: `.env.local` (ver `.env.example`).

### Desarrollo local

```bash
npm install
npm run dev
```

## Pruebas

```bash
npm test            # pruebas unitarias (cálculos monetarios)
npm run test:db     # migraciones + pruebas de seguridad RLS sobre PostgreSQL local
```
`test:db` necesita un PostgreSQL vacío accesible (`PGHOST`, `PGPORT`, `PGUSER`). En CI corre automáticamente.

## Estructura

```
src/              código fuente (index.html de desarrollo, main.tsx)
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
