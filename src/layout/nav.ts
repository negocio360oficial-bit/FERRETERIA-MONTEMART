import {
  ArrowLeftRight, BadgeCheck, BarChart3, Boxes, Building2, Calculator, CalendarClock, CalendarX, ClipboardList, Coins,
  DollarSign, FileSpreadsheet, FileText, HandCoins, History, Landmark, LayoutGrid, MonitorSmartphone, Package, PackageMinus,
  PackagePlus, Percent, Printer, Receipt, ReceiptText, RotateCcw, Ruler, ScanBarcode, ScrollText, Settings, ShieldAlert,
  ShieldCheck, ShoppingBag, ShoppingCart, SlidersHorizontal, Store, Tags, TrendingDown, TrendingUp, Truck, UserCog, UserPlus,
  Users, Wallet, Warehouse, type LucideIcon, CloudOff } from 'lucide-react'

/** Fase del plan que ya está en producción. Los botones de fases posteriores se muestran deshabilitados. */
export const CURRENT_PHASE = 5

export type Tile = {
  label: string
  icon: LucideIcon
  /** Color del icono (clase de Tailwind). */
  color: string
  to?: string
  /** Permisos que habilitan el botón (cualquiera de ellos). Sin permisos, el botón no se muestra. */
  perms: string[]
  phase: number
}
export type PanelTab = { key: string; label: string; tiles: Tile[] }

export const PANEL: PanelTab[] = [
  {
    key: 'productos', label: 'Productos', tiles: [
      { label: 'Catálogo de productos', icon: Package, color: 'text-orange-500', to: '/productos', perms: ['productos.ver'], phase: 2 },
      { label: 'Productos con Lot/Cad', icon: CalendarClock, color: 'text-red-500', to: '/lotes', perms: ['inventario.ver', 'productos.ver'], phase: 2 },
      { label: 'Nuevo producto', icon: PackagePlus, color: 'text-emerald-600', to: '/productos/nuevo', perms: ['productos.crear'], phase: 2 },
      { label: 'Nuevo producto kit', icon: Boxes, color: 'text-amber-500', to: '/productos/nuevo?kit=1', perms: ['productos.crear'], phase: 2 },
      { label: 'Recepción de mercancía', icon: Truck, color: 'text-amber-600', to: '/inventario/nuevo/entrada', perms: ['inventario.entradas'], phase: 2 },
      { label: 'Salida de mercancía', icon: PackageMinus, color: 'text-rose-600', to: '/inventario/nuevo/salida', perms: ['inventario.salidas'], phase: 2 },
      { label: 'Historial E/S de mercancía', icon: History, color: 'text-fuchsia-600', to: '/inventario/documentos', perms: ['inventario.ver'], phase: 2 },
      { label: 'Existencias', icon: Warehouse, color: 'text-sky-600', to: '/inventario/existencias', perms: ['inventario.ver', 'productos.ver'], phase: 2 },
      { label: 'Ajuste de inventario', icon: SlidersHorizontal, color: 'text-indigo-600', to: '/inventario/nuevo/ajuste', perms: ['inventario.ajustes'], phase: 2 },
      { label: 'Traslados', icon: ArrowLeftRight, color: 'text-teal-600', to: '/inventario/nuevo/traslado', perms: ['inventario.traslados'], phase: 2 },
      { label: 'Inventario físico', icon: ClipboardList, color: 'text-red-600', to: '/inventario/fisico', perms: ['inventario.fisico'], phase: 2 },
      { label: 'Kárdex', icon: ScrollText, color: 'text-slate-600', to: '/inventario/kardex', perms: ['inventario.ver'], phase: 2 },
      { label: 'Inventario bajo', icon: TrendingDown, color: 'text-orange-600', to: '/inventario/existencias?f=bajo', perms: ['inventario.ver', 'productos.ver'], phase: 2 },
      { label: 'Productos caducados', icon: CalendarX, color: 'text-blue-600', to: '/lotes?f=vencidos', perms: ['inventario.ver', 'productos.ver'], phase: 2 },
      { label: 'Catálogo de unidades', icon: Ruler, color: 'text-amber-700', to: '/catalogos?tab=unidades', perms: ['productos.ver'], phase: 2 },
      { label: 'Catálogo de impuestos', icon: Percent, color: 'text-emerald-600', to: '/catalogos?tab=impuestos', perms: ['productos.ver'], phase: 2 },
      { label: 'Categorías', icon: Tags, color: 'text-sky-500', to: '/catalogos?tab=categorias', perms: ['productos.ver'], phase: 2 },
      { label: 'Marcas', icon: BadgeCheck, color: 'text-violet-600', to: '/catalogos?tab=marcas', perms: ['productos.ver'], phase: 2 },
      { label: 'Listas de precios', icon: DollarSign, color: 'text-green-700', to: '/catalogos?tab=listas', perms: ['productos.ver'], phase: 2 },
      { label: 'Checador de precios', icon: ScanBarcode, color: 'text-slate-700', to: '/checador', perms: ['productos.ver', 'pos.vender'], phase: 2 },
      { label: 'Importar / exportar', icon: FileSpreadsheet, color: 'text-green-600', to: '/productos/importar', perms: ['productos.importar'], phase: 2 },
      { label: 'Proveedores', icon: Users, color: 'text-blue-600', to: '/proveedores', perms: ['proveedores.ver'], phase: 2 },
      { label: 'Órdenes de compra', icon: ShoppingBag, color: 'text-orange-500', to: '/compras/ordenes', perms: ['compras.ver'], phase: 4 },
      { label: 'Compras a proveedores', icon: Truck, color: 'text-blue-700', to: '/compras', perms: ['compras.ver', 'cxp.ver'], phase: 4 },
      { label: 'Registrar compra', icon: PackagePlus, color: 'text-green-700', to: '/compras/nueva', perms: ['compras.recibir'], phase: 4 },
      { label: 'Promoción de productos', icon: Percent, color: 'text-red-600', to: '/promociones', perms: ['precios.modificar'], phase: 4 },
      { label: 'Etiquetas de código de barras', icon: Printer, color: 'text-slate-600', to: '/etiquetas', perms: ['productos.ver'], phase: 5 },
      { label: 'Inventario valorizado', icon: Warehouse, color: 'text-emerald-700', to: '/reportes/inventario', perms: ['reportes.inventario', 'inventario.ver'], phase: 5 },
    ],
  },
  {
    key: 'ventas', label: 'Ventas', tiles: [
      { label: 'Punto de venta', icon: ShoppingCart, color: 'text-emerald-600', to: '/pos', perms: ['pos.vender'], phase: 3 },
      { label: 'Catálogo de ventas', icon: Receipt, color: 'text-blue-600', to: '/ventas', perms: ['ventas.ver'], phase: 3 },
      { label: 'Tickets de apartados', icon: ShoppingBag, color: 'text-green-600', to: '/apartados', perms: ['apartados.crear', 'ventas.ver_todas'], phase: 4 },
      { label: 'Cotizaciones guardadas', icon: FileText, color: 'text-orange-600', to: '/cotizaciones', perms: ['pos.cotizar'], phase: 3 },
      { label: 'Cortes de caja', icon: Calculator, color: 'text-blue-700', to: '/caja/corte', perms: ['caja.cerrar'], phase: 3 },
      { label: 'Entradas y salidas de efectivo', icon: Coins, color: 'text-indigo-600', to: '/caja/movimientos', perms: ['caja.movimientos'], phase: 3 },
      { label: 'Ventas sin conexión', icon: CloudOff, color: 'text-amber-600', to: '/ventas/sin-conexion', perms: ['ventas.ver_todas'], phase: 3 },
      { label: 'Devoluciones', icon: RotateCcw, color: 'text-rose-600', to: '/ventas?devolver=1', perms: ['devoluciones.crear'], phase: 3 },
      { label: 'Reimpresión de tickets', icon: Printer, color: 'text-sky-600', to: '/ventas', perms: ['ventas.reimprimir'], phase: 3 },
      { label: 'Clientes', icon: Users, color: 'text-orange-500', to: '/clientes', perms: ['clientes.ver'], phase: 3 },
      { label: 'Clientes con crédito', icon: HandCoins, color: 'text-emerald-700', to: '/cxc', perms: ['cxc.ver'], phase: 4 },
      { label: 'Catálogo de abonos', icon: Wallet, color: 'text-amber-600', to: '/cxc/abonos', perms: ['cxc.ver'], phase: 4 },
      { label: 'Productos vendidos', icon: BarChart3, color: 'text-amber-700', to: '/reportes/productos', perms: ['reportes.ventas'], phase: 5 },
      { label: 'Ganancias de ventas', icon: TrendingUp, color: 'text-yellow-600', to: '/reportes/ganancias', perms: ['reportes.ventas'], phase: 5 },
      { label: 'Catálogo de facturas', icon: ReceiptText, color: 'text-blue-500', to: '/facturas', perms: ['facturacion.ver'], phase: 5 },
      { label: 'Series y numeración', icon: ScrollText, color: 'text-slate-600', to: '/facturacion/series', perms: ['facturacion.ver'], phase: 1 },
    ],
  },
  {
    key: 'empresa', label: 'Empresa', tiles: [
      { label: 'Empresa', icon: Store, color: 'text-orange-500', to: '/empresa', perms: ['empresa.ver', 'empresa.editar'], phase: 1 },
      { label: 'Sucursales', icon: Building2, color: 'text-red-500', to: '/sucursales', perms: ['sucursales.ver', 'sucursales.administrar'], phase: 1 },
      { label: 'Departamentos', icon: LayoutGrid, color: 'text-amber-600', to: '/departamentos', perms: ['departamentos.administrar', 'sucursales.ver'], phase: 1 },
      { label: 'Cajas', icon: MonitorSmartphone, color: 'text-indigo-600', to: '/cajas', perms: ['cajas.administrar', 'sucursales.ver'], phase: 1 },
      { label: 'Configuración', icon: Settings, color: 'text-slate-600', to: '/configuracion', perms: ['configuracion.editar', 'empresa.ver'], phase: 1 },
      { label: 'Gastos generales', icon: Wallet, color: 'text-green-600', to: '/gastos', perms: ['gastos.registrar', 'finanzas.ver'], phase: 4 },
      { label: 'Ingresos generales', icon: Coins, color: 'text-amber-500', to: '/ingresos', perms: ['ingresos.registrar', 'finanzas.ver'], phase: 4 },
      { label: 'Cuentas por pagar', icon: Landmark, color: 'text-rose-600', to: '/cxp', perms: ['cxp.ver'], phase: 4 },
      { label: 'Flujo de efectivo', icon: BarChart3, color: 'text-blue-600', to: '/flujo', perms: ['finanzas.ver', 'reportes.financieros'], phase: 4 },
      { label: 'Estado de resultados', icon: TrendingUp, color: 'text-emerald-600', to: '/reportes/resultados', perms: ['reportes.financieros', 'finanzas.ver'], phase: 5 },
      { label: 'Centro de reportes', icon: FileSpreadsheet, color: 'text-emerald-700', to: '/reportes', perms: ['reportes.ventas', 'reportes.inventario', 'reportes.financieros', 'finanzas.ver'], phase: 5 },
    ],
  },
  {
    key: 'usuarios', label: 'Usuarios', tiles: [
      { label: 'Catálogo de usuarios', icon: UserCog, color: 'text-orange-600', to: '/usuarios', perms: ['usuarios.ver'], phase: 1 },
      { label: 'Agregar usuario', icon: UserPlus, color: 'text-emerald-600', to: '/usuarios?nuevo=1', perms: ['usuarios.administrar'], phase: 1 },
      { label: 'Roles y permisos', icon: ShieldCheck, color: 'text-blue-600', to: '/roles', perms: ['usuarios.ver', 'roles.administrar'], phase: 1 },
      { label: 'Bitácora movimientos', icon: ScrollText, color: 'text-green-700', to: '/bitacora', perms: ['auditoria.ver'], phase: 1 },
      { label: 'Registro de eventos de seguridad', icon: ShieldAlert, color: 'text-red-600', to: '/bitacora?tipo=security', perms: ['auditoria.ver'], phase: 1 },
    ],
  },
  {
    key: 'datos', label: 'Base de datos', tiles: [
      { label: 'Exportar productos', icon: FileSpreadsheet, color: 'text-green-600', to: '/productos', perms: ['productos.exportar'], phase: 2 },
      { label: 'Respaldar base de datos', icon: ShieldCheck, color: 'text-indigo-600', to: '/respaldo', perms: ['respaldo.ejecutar'], phase: 5 },
    ],
  },
]

export const tileEnabled = (t: Tile) => !!t.to && t.phase <= CURRENT_PHASE
