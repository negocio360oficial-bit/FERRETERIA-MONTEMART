import { Link } from 'react-router-dom'
import { BarChart3, Boxes, FileSpreadsheet, HandCoins, Landmark, ReceiptText, ScrollText, ShieldCheck, TrendingUp, Wallet, type LucideIcon } from 'lucide-react'
import { useActiveCompany } from '@/context/CompanyProvider'
import { PageHeader } from '@/components/ui'

type Rep = { to: string; title: string; text: string; icon: LucideIcon; perms: string[]; group: string }
const REPORTS: Rep[] = [
  { group: 'Ventas', to: '/reportes/ganancias', title: 'Ventas y ganancias', text: 'Por día, mes, vendedor, caja, sucursal, categoría o cliente.', icon: TrendingUp, perms: ['reportes.ventas'] },
  { group: 'Ventas', to: '/reportes/productos', title: 'Productos vendidos', text: 'Cantidades netas de devoluciones, venta, costo y margen por producto.', icon: BarChart3, perms: ['reportes.ventas'] },
  { group: 'Ventas', to: '/facturas', title: 'Catálogo de facturas', text: 'Facturas emitidas y sus notas de devolución; reimpresión.', icon: ReceiptText, perms: ['facturacion.ver'] },
  { group: 'Ventas', to: '/cxc', title: 'Cartera de clientes', text: 'Saldos, vencimientos y estados de cuenta.', icon: HandCoins, perms: ['cxc.ver'] },
  { group: 'Finanzas', to: '/reportes/resultados', title: 'Estado de resultados', text: 'Utilidad bruta y neta: ventas, costo, gastos e ingresos.', icon: FileSpreadsheet, perms: ['reportes.financieros', 'finanzas.ver'] },
  { group: 'Finanzas', to: '/flujo', title: 'Flujo de efectivo', text: 'Entradas y salidas reales de dinero por concepto y forma de pago.', icon: Wallet, perms: ['finanzas.ver', 'reportes.financieros'] },
  { group: 'Finanzas', to: '/cxp', title: 'Cuentas por pagar', text: 'Saldos con proveedores y vencimientos.', icon: Landmark, perms: ['cxp.ver'] },
  { group: 'Inventario', to: '/reportes/inventario', title: 'Inventario valorizado', text: 'Existencias con valor a costo promedio y a precio de venta.', icon: Boxes, perms: ['reportes.inventario', 'inventario.ver'] },
  { group: 'Inventario', to: '/inventario/kardex', title: 'Kárdex', text: 'Movimientos de cada producto con saldo.', icon: ScrollText, perms: ['inventario.ver'] },
  { group: 'Control', to: '/bitacora', title: 'Bitácora', text: 'Quién hizo qué y cuándo, incluidos intentos denegados.', icon: ShieldCheck, perms: ['auditoria.ver'] },
]

/** Centro de reportes: acceso a los reportes que el rol puede consultar. */
export default function CentroReportesPage() {
  const { can } = useActiveCompany()
  const list = REPORTS.filter((r) => can(r.perms))
  const groups = [...new Set(list.map((r) => r.group))]
  return (
    <>
      <PageHeader title="Centro de reportes" subtitle={can('reportes.exportar') ? 'Cada reporte se puede exportar a CSV, Excel o PDF.' : 'Su rol puede consultar los reportes; exportarlos requiere el permiso “Exportar reportes”.'} />
      {groups.map((g) => (
        <section key={g} className="mb-5">
          <h2 className="mb-2 text-sm font-semibold uppercase text-slate-500">{g}</h2>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {list.filter((r) => r.group === g).map((r) => (
              <Link key={r.to} to={r.to} className="flex gap-3 rounded-lg border border-slate-200 bg-white p-4 shadow-sm transition hover:border-blue-400 hover:bg-blue-50">
                <r.icon className="size-8 shrink-0 text-blue-700" strokeWidth={1.8} />
                <span><b className="block text-slate-900">{r.title}</b><span className="text-sm text-slate-600">{r.text}</span></span>
              </Link>
            ))}
          </div>
        </section>
      ))}
      {!list.length && <p className="text-sm text-slate-500">Su rol no tiene reportes asignados.</p>}
    </>
  )
}
