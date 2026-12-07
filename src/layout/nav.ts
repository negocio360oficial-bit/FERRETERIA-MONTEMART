import {
  BarChart3, Boxes, Building2, ClipboardList, CreditCard, FileText, LayoutDashboard, Package, Settings,
  ShieldCheck, ShoppingCart, Truck, Users, Wallet, type LucideIcon,
} from 'lucide-react'

export type NavItem = {
  label: string
  to?: string
  /** Permisos que habilitan el acceso (cualquiera de ellos). */
  perms?: string[]
  /** Fase del plan en la que se entrega; si es > a la fase actual, se muestra como pendiente. */
  phase: number
}
export type NavGroup = { label: string; icon: LucideIcon; items: NavItem[] }

export const CURRENT_PHASE = 1

export const NAV: NavGroup[] = [
  { label: 'Panel principal', icon: LayoutDashboard, items: [{ label: 'Resumen', to: '/', phase: 1 }] },
  { label: 'Punto de venta', icon: ShoppingCart, items: [
    { label: 'Vender', perms: ['pos.vender'], phase: 3 },
    { label: 'Apertura y cierre de caja', perms: ['caja.abrir'], phase: 3 },
    { label: 'Ventas en espera', perms: ['pos.suspender'], phase: 3 },
    { label: 'Cotizaciones', perms: ['pos.cotizar'], phase: 3 },
  ] },
  { label: 'Productos', icon: Package, items: [
    { label: 'Catálogo de productos', perms: ['productos.ver'], phase: 2 },
    { label: 'Categorías y marcas', perms: ['productos.editar'], phase: 2 },
    { label: 'Unidades e impuestos', perms: ['productos.editar'], phase: 2 },
    { label: 'Kits', perms: ['productos.editar'], phase: 2 },
    { label: 'Lotes y caducidad', perms: ['productos.ver'], phase: 2 },
  ] },
  { label: 'Inventarios', icon: Boxes, items: [
    { label: 'Existencias', perms: ['inventario.ver'], phase: 2 },
    { label: 'Entradas y salidas', perms: ['inventario.entradas', 'inventario.salidas'], phase: 2 },
    { label: 'Traslados', perms: ['inventario.traslados'], phase: 2 },
    { label: 'Inventario físico', perms: ['inventario.fisico'], phase: 2 },
    { label: 'Historial de movimientos', perms: ['inventario.ver'], phase: 2 },
  ] },
  { label: 'Compras y proveedores', icon: Truck, items: [
    { label: 'Proveedores', perms: ['proveedores.ver'], phase: 2 },
    { label: 'Órdenes de compra', perms: ['compras.ver'], phase: 4 },
    { label: 'Recepción de mercancía', perms: ['compras.recibir'], phase: 4 },
    { label: 'Cuentas por pagar', perms: ['cxp.ver'], phase: 4 },
  ] },
  { label: 'Ventas', icon: ClipboardList, items: [
    { label: 'Catálogo de ventas', perms: ['ventas.ver'], phase: 3 },
    { label: 'Devoluciones', perms: ['devoluciones.crear'], phase: 3 },
    { label: 'Cortes de caja', perms: ['caja.cerrar'], phase: 3 },
  ] },
  { label: 'Clientes', icon: Users, items: [
    { label: 'Clientes', perms: ['clientes.ver'], phase: 4 },
    { label: 'Clientes con crédito', perms: ['cxc.ver'], phase: 4 },
    { label: 'Abonos', perms: ['cxc.abonar'], phase: 4 },
  ] },
  { label: 'Facturación', icon: FileText, items: [
    { label: 'Series y numeración', to: '/facturacion/series', perms: ['facturacion.ver'], phase: 1 },
    { label: 'Documentos emitidos', perms: ['facturacion.ver'], phase: 5 },
  ] },
  { label: 'Finanzas', icon: Wallet, items: [
    { label: 'Gastos generales', perms: ['gastos.registrar', 'finanzas.ver'], phase: 4 },
    { label: 'Ingresos generales', perms: ['ingresos.registrar', 'finanzas.ver'], phase: 4 },
    { label: 'Flujo de efectivo', perms: ['finanzas.ver'], phase: 4 },
  ] },
  { label: 'Empresa y sucursales', icon: Building2, items: [
    { label: 'Empresa', to: '/empresa', perms: ['empresa.ver', 'empresa.editar'], phase: 1 },
    { label: 'Sucursales', to: '/sucursales', perms: ['sucursales.ver', 'sucursales.administrar'], phase: 1 },
    { label: 'Departamentos', to: '/departamentos', perms: ['departamentos.administrar', 'sucursales.ver'], phase: 1 },
    { label: 'Cajas', to: '/cajas', perms: ['cajas.administrar', 'sucursales.ver'], phase: 1 },
  ] },
  { label: 'Usuarios y permisos', icon: CreditCard, items: [
    { label: 'Usuarios', to: '/usuarios', perms: ['usuarios.ver'], phase: 1 },
    { label: 'Roles y permisos', to: '/roles', perms: ['usuarios.ver', 'roles.administrar'], phase: 1 },
  ] },
  { label: 'Reportes', icon: BarChart3, items: [{ label: 'Centro de reportes', perms: ['reportes.ventas', 'reportes.inventario', 'reportes.financieros'], phase: 5 }] },
  { label: 'Configuración', icon: Settings, items: [{ label: 'Configuración general', to: '/configuracion', perms: ['configuracion.editar', 'empresa.ver'], phase: 1 }] },
  { label: 'Seguridad y auditoría', icon: ShieldCheck, items: [{ label: 'Bitácora', to: '/bitacora', perms: ['auditoria.ver'], phase: 1 }] },
]
