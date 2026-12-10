import { useState } from 'react'
import { useActiveCompany } from '@/context/CompanyProvider'
import { friendlyError } from '@/lib/errors'
import { formatDate, formatMoney } from '@/lib/money'
import { Card, ErrorBox, Field, Input, PageHeader, Select, Spinner } from '@/components/ui'
import { useBranches } from '@/modules/empresa/api'
import { KIND_LABEL } from '@/modules/pos/api'
import { monthStart, todayIn, useCashFlow } from './api'

const CONCEPTS: Array<[string, string, 'in' | 'out']> = [
  ['ventas', 'Ventas de contado', 'in'], ['abonos', 'Abonos de clientes', 'in'], ['apartados', 'Pagos de apartados', 'in'], ['ingresos', 'Ingresos generales', 'in'],
  ['pagos_proveedores', 'Pagos a proveedores', 'out'], ['gastos', 'Gastos generales', 'out'], ['devoluciones', 'Devoluciones y reembolsos', 'out'],
]

/** Flujo de efectivo: dinero que realmente entró y salió en el periodo (calculado en el servidor). */
export default function FlujoPage() {
  const { companyId, money, timezone } = useActiveCompany()
  const today = todayIn(timezone)
  const [from, setFrom] = useState(monthStart(today))
  const [to, setTo] = useState(today)
  const [branch, setBranch] = useState('')
  const branches = useBranches(companyId)
  const q = useCashFlow(companyId, from, to, branch)
  const d = q.data
  const fm = (v: number | undefined) => formatMoney(Number(v ?? 0), money)

  return (
    <>
      <PageHeader title="Flujo de efectivo" subtitle="Entradas y salidas reales de dinero (no incluye ventas a crédito hasta que se cobran)" />
      <Card className="mb-4">
        <div className="flex flex-wrap items-end gap-3">
          <Field label="Desde">{(i) => <Input id={i} type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} />}</Field>
          <Field label="Hasta">{(i) => <Input id={i} type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} />}</Field>
          <Field label="Sucursal">{(i) => (
            <Select id={i} value={branch} onChange={(e) => setBranch(e.target.value)}>
              <option value="">Todas</option>
              {branches.data?.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </Select>
          )}</Field>
        </div>
      </Card>
      {q.isLoading ? <Spinner /> : q.error ? <ErrorBox error={friendlyError(q.error)} /> : d && (
        <>
          <div className="mb-4 grid grid-cols-1 gap-2 sm:grid-cols-3">
            <Kpi label="Entradas" value={fm(d.inflow)} tone="text-emerald-700" />
            <Kpi label="Salidas" value={fm(d.outflow)} tone="text-red-700" />
            <Kpi label="Flujo neto" value={fm(d.net)} tone={Number(d.net) < 0 ? 'text-red-700' : 'text-slate-900'} />
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <Card title="Por concepto">
              <table className="w-full text-sm"><tbody className="divide-y divide-slate-100">
                {CONCEPTS.map(([k, label, dir]) => (
                  <tr key={k}><td className="py-1.5">{dir === 'in' ? '(+)' : '(−)'} {label}</td>
                    <td className={`text-right font-medium ${dir === 'in' ? 'text-emerald-700' : 'text-red-700'}`}>{fm(d.by_concept[k])}</td></tr>
                ))}
              </tbody></table>
            </Card>
            <Card title="Por forma de pago">
              <table className="w-full text-sm">
                <thead className="text-left text-xs uppercase text-slate-500"><tr><th>Forma</th><th className="text-right">Entradas</th><th className="text-right">Salidas</th><th className="text-right">Neto</th></tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {d.by_method.map((m) => (
                    <tr key={m.kind}><td className="py-1.5">{KIND_LABEL[m.kind] ?? m.kind}</td><td className="text-right">{fm(m.inflow)}</td><td className="text-right">{fm(m.outflow)}</td>
                      <td className="text-right font-semibold">{fm(Number(m.inflow) - Number(m.outflow))}</td></tr>
                  ))}
                  {!d.by_method.length && <tr><td colSpan={4} className="py-4 text-center text-slate-500">Sin movimientos</td></tr>}
                </tbody>
              </table>
            </Card>
            <Card title="Por día">
              <div className="max-h-96 overflow-y-auto">
                <table className="w-full text-sm">
                  <thead className="sticky top-0 bg-white text-left text-xs uppercase text-slate-500"><tr><th>Fecha</th><th className="text-right">Entradas</th><th className="text-right">Salidas</th><th className="text-right">Neto</th></tr></thead>
                  <tbody className="divide-y divide-slate-100">
                    {d.days.map((x) => (
                      <tr key={x.date}><td className="py-1.5">{formatDate(x.date)}</td><td className="text-right text-emerald-700">{fm(x.inflow)}</td><td className="text-right text-red-700">{fm(x.outflow)}</td>
                        <td className="text-right font-semibold">{fm(Number(x.inflow) - Number(x.outflow))}</td></tr>
                    ))}
                    {!d.days.length && <tr><td colSpan={4} className="py-4 text-center text-slate-500">Sin movimientos</td></tr>}
                  </tbody>
                </table>
              </div>
            </Card>
            <Card title="Gastos por categoría">
              <table className="w-full text-sm"><tbody className="divide-y divide-slate-100">
                {d.expenses_by_category.map((c) => <tr key={c.category}><td className="py-1.5">{c.category}</td><td className="text-right">{fm(c.amount)}</td></tr>)}
                {!d.expenses_by_category.length && <tr><td className="py-4 text-center text-slate-500">Sin gastos en el periodo</td></tr>}
              </tbody></table>
            </Card>
          </div>
        </>
      )}
    </>
  )
}

function Kpi({ label, value, tone }: { label: string; value: string; tone: string }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-white p-3 shadow-sm">
      <p className="text-xs uppercase text-slate-500">{label}</p>
      <p className={`text-2xl font-bold ${tone}`}>{value}</p>
    </div>
  )
}
