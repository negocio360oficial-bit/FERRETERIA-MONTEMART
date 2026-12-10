import { useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { HandCoins } from 'lucide-react'
import { useActiveCompany } from '@/context/CompanyProvider'
import { friendlyError } from '@/lib/errors'
import { addMoney, formatDate, formatMoney } from '@/lib/money'
import { Badge, Button, Card, DataTable, ErrorBox, Input, PageHeader, Spinner, Toggle } from '@/components/ui'
import { AbonoModal } from './AbonoModal'
import { useCartera, type CarteraRow } from './api'

/** Clientes con crédito: saldos, vencidos y antigüedad de saldos (calculados en el servidor). */
export default function CarteraPage() {
  const { companyId, money, can } = useActiveCompany()
  const nav = useNavigate()
  const [params, setParams] = useSearchParams()
  const onlyOverdue = params.get('f') === 'morosos'
  const [t, setT] = useState('')
  const [abono, setAbono] = useState<CarteraRow | null>(null)
  const q = useCartera(companyId, onlyOverdue)

  const rows = useMemo(() => {
    const s = t.trim().toLowerCase()
    return (q.data ?? []).filter((r) => !s || r.name.toLowerCase().includes(s) || (r.code ?? '').toLowerCase().includes(s) || (r.phone ?? '').includes(s))
  }, [q.data, t])
  const sum = (k: keyof CarteraRow) => addMoney(rows.map((r) => Number(r[k] ?? 0)))

  return (
    <>
      <PageHeader title={onlyOverdue ? 'Clientes morosos' : 'Clientes con crédito'} subtitle="Saldos por cobrar y antigüedad de saldos" />
      <div className="mb-3 grid grid-cols-2 gap-2 lg:grid-cols-6">
        <Kpi label="Por cobrar" value={formatMoney(sum('balance'), money)} />
        <Kpi label="Al corriente" value={formatMoney(sum('current'), money)} tone="text-emerald-700" />
        <Kpi label="1–30 días" value={formatMoney(sum('d1_30'), money)} tone="text-amber-600" />
        <Kpi label="31–60 días" value={formatMoney(sum('d31_60'), money)} tone="text-orange-600" />
        <Kpi label="61–90 días" value={formatMoney(sum('d61_90'), money)} tone="text-red-600" />
        <Kpi label="Más de 90" value={formatMoney(sum('d90'), money)} tone="text-red-800" />
      </div>
      <Card>
        <div className="mb-3 flex flex-wrap items-center gap-3">
          <Input className="max-w-md" placeholder="Buscar cliente, código o teléfono…" value={t} onChange={(e) => setT(e.target.value)} />
          <Toggle checked={onlyOverdue} onChange={(v) => setParams(v ? { f: 'morosos' } : {})} label="Solo con saldo vencido" />
        </div>
        {q.isLoading ? <Spinner /> : q.error ? <ErrorBox error={friendlyError(q.error)} /> : (
          <DataTable rows={rows} rowKey={(r) => r.id} onRowClick={(r) => nav(`/cxc/${r.id}`)}
            empty={onlyOverdue ? 'No hay clientes con saldo vencido' : 'No hay clientes con crédito. Asigne límite de crédito en Clientes.'}
            actions={can('cxc.abonar') ? (r) => Number(r.balance) > 0 && (
              <Button variant="secondary" className="min-h-8! py-1!" icon={<HandCoins className="size-4" />} onClick={(e) => { e.stopPropagation(); setAbono(r) }}>Abonar</Button>
            ) : undefined}
            columns={[
              { key: 'n', header: 'Cliente', cell: (r) => <><b>{r.name}</b>{r.code && <span className="ml-1 text-xs text-slate-500">{r.code}</span>}</> },
              { key: 'p', header: 'Teléfono', cell: (r) => r.phone },
              { key: 'l', header: 'Límite', cell: (r) => formatMoney(r.credit_limit, money) },
              { key: 'b', header: 'Saldo', cell: (r) => <b>{formatMoney(r.balance, money)}</b> },
              { key: 'v', header: 'Vencido', cell: (r) => Number(r.overdue) > 0 ? <Badge tone="red">{formatMoney(r.overdue, money)}</Badge> : <span className="text-slate-400">—</span> },
              { key: 'd', header: 'Vence primero', cell: (r) => formatDate(r.oldest_due) },
              { key: 'u', header: 'Último abono', cell: (r) => r.last_payment ? formatDate(r.last_payment) : '' },
            ]} />
        )}
      </Card>
      {abono && <AbonoModal customer={abono} onClose={() => setAbono(null)} onDone={() => void q.refetch()} />}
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
