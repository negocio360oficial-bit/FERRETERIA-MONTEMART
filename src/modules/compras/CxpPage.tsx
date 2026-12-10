import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Banknote } from 'lucide-react'
import { useActiveCompany } from '@/context/CompanyProvider'
import { friendlyError } from '@/lib/errors'
import { addMoney, formatDate, formatMoney } from '@/lib/money'
import { Badge, Button, Card, DataTable, ErrorBox, Input, PageHeader, Spinner, Toggle } from '@/components/ui'
import { PagoProveedorModal } from './PagoProveedorModal'
import { usePayablesOverview, type PayablesRow } from './api'

/** Cuentas por pagar por proveedor (saldos calculados en el servidor). */
export default function CxpPage() {
  const { companyId, money, can } = useActiveCompany()
  const nav = useNavigate()
  const [onlyOverdue, setOnlyOverdue] = useState(false)
  const [t, setT] = useState('')
  const [pay, setPay] = useState<PayablesRow | null>(null)
  const q = usePayablesOverview(companyId, onlyOverdue)
  const rows = useMemo(() => {
    const s = t.trim().toLowerCase()
    return (q.data ?? []).filter((r) => !s || r.name.toLowerCase().includes(s) || (r.code ?? '').toLowerCase().includes(s))
  }, [q.data, t])
  const sum = (k: keyof PayablesRow) => addMoney(rows.map((r) => Number(r[k] ?? 0)))

  return (
    <>
      <PageHeader title="Cuentas por pagar" subtitle="Saldos con proveedores" />
      <div className="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
        <Kpi label="Por pagar" value={formatMoney(sum('balance'), money)} />
        <Kpi label="Vencido" value={formatMoney(sum('overdue'), money)} tone="text-red-700" />
        <Kpi label="Vence en 7 días" value={formatMoney(sum('due_7'), money)} tone="text-amber-700" />
      </div>
      <Card>
        <div className="mb-3 flex flex-wrap items-center gap-3">
          <Input className="max-w-md" placeholder="Buscar proveedor…" value={t} onChange={(e) => setT(e.target.value)} />
          <Toggle checked={onlyOverdue} onChange={setOnlyOverdue} label="Solo con saldo vencido" />
        </div>
        {q.isLoading ? <Spinner /> : q.error ? <ErrorBox error={friendlyError(q.error)} /> : (
          <DataTable rows={rows} rowKey={(r) => r.id} onRowClick={(r) => nav(`/cxp/${r.id}`)} empty="No hay saldos pendientes con proveedores"
            actions={can('cxp.abonar') ? (r) => (
              <Button variant="secondary" className="min-h-8! py-1!" icon={<Banknote className="size-4" />} onClick={(e) => { e.stopPropagation(); setPay(r) }}>Pagar</Button>
            ) : undefined}
            columns={[
              { key: 'n', header: 'Proveedor', cell: (r) => <><b>{r.name}</b>{r.code && <span className="ml-1 text-xs text-slate-500">{r.code}</span>}</> },
              { key: 'p', header: 'Teléfono', cell: (r) => r.phone },
              { key: 'c', header: 'Facturas', cell: (r) => r.open_count },
              { key: 'b', header: 'Saldo', cell: (r) => <b>{formatMoney(r.balance, money)}</b> },
              { key: 'v', header: 'Vencido', cell: (r) => Number(r.overdue) > 0 ? <Badge tone="red">{formatMoney(r.overdue, money)}</Badge> : <span className="text-slate-400">—</span> },
              { key: 'd', header: 'Vence primero', cell: (r) => formatDate(r.oldest_due) },
            ]} />
        )}
      </Card>
      {pay && <PagoProveedorModal supplier={pay} onClose={() => setPay(null)} />}
    </>
  )
}

function Kpi({ label, value, tone = 'text-slate-800' }: { label: string; value: string; tone?: string }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-white p-3 shadow-sm">
      <p className="text-xs uppercase text-slate-500">{label}</p>
      <p className={`text-lg font-bold ${tone}`}>{value}</p>
    </div>
  )
}
