import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Lock, Printer } from 'lucide-react'
import { useAuth } from '@/auth/AuthProvider'
import { useActiveCompany } from '@/context/CompanyProvider'
import { supabase } from '@/lib/supabase'
import { friendlyError } from '@/lib/errors'
import { formatDateTime, formatMoney } from '@/lib/money'
import { Badge, Button, Card, DataTable, ErrorBox, Field, Input, PageHeader, Spinner, Textarea, useConfirm, useToast } from '@/components/ui'
import { rpc, sessionSummary, USD, usePosSettings, type CashSession, type SessionSummary } from '@/modules/pos/api'
import { printCashCut } from '@/modules/pos/ticket'
import { TipoCambioCard } from './TipoCambio'
import { unsentBeforeLeaving } from '@/modules/offline/sync'
import { deactivateSnapshot } from '@/modules/offline/storage'

/** Corte de caja: resumen del turno abierto, conteo, cierre e historial. */
export default function CortePage() {
  const { companyId, branch, money, timezone, can } = useActiveCompany()
  const { user } = useAuth()
  const qc = useQueryClient()
  const toast = useToast()
  const confirm = useConfirm()
  const [sel, setSel] = useState<string | null>(null)
  const [counted, setCounted] = useState('')
  const [countedUsd, setCountedUsd] = useState('')
  const settings = usePosSettings(companyId)
  const [notes, setNotes] = useState('')
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const sessions = useQuery({
    queryKey: ['cash_sessions', companyId, branch?.id],
    queryFn: async () => {
      let q = supabase.from('cash_sessions').select('*, registers(code,name)').eq('company_id', companyId)
        .order('opened_at', { ascending: false }).limit(60)
      if (branch) q = q.eq('branch_id', branch.id)
      const { data, error } = await q
      if (error) throw error
      // Los nombres de usuario se consultan aparte (no hay llave foránea turno → perfil).
      const ids = [...new Set((data ?? []).map((s) => s.user_id as string))]
      const { data: people } = ids.length ? await supabase.from('profiles').select('id,full_name,email').in('id', ids) : { data: [] }
      const byId = new Map((people ?? []).map((p) => [p.id as string, p as { full_name: string; email: string }]))
      return (data ?? []).map((s) => ({ ...s, profiles: byId.get(s.user_id as string) ?? null })) as Array<CashSession & { profiles: { full_name: string; email: string } | null }>
    },
  })
  const mine = sessions.data?.find((s) => s.status === 'abierto' && s.user_id === user?.id)
  const current = sessions.data?.find((s) => s.id === (sel ?? mine?.id)) ?? null
  const summary = useQuery({
    queryKey: ['session_summary', current?.id, current?.status],
    enabled: !!current,
    queryFn: async () => (current!.status === 'cerrado' && current!.summary ? current!.summary : sessionSummary(current!.id)) as Promise<SessionSummary>,
  })
  // La caja de dólares se cuenta si la empresa cobra en dólares o si el turno tuvo dólares.
  const showUsd = !!settings.data?.usd_enabled || Number(summary.data?.expected_usd ?? 0) !== 0 || Number(summary.data?.opening_usd ?? 0) !== 0
    || (current?.counted_usd != null && Number(current.counted_usd) !== 0)
  const canClose = current?.status === 'abierto' && ((current.user_id === user?.id && can('caja.cerrar')) || can('caja.cerrar_ajena'))

  async function close() {
    const n = Number(counted.replace(',', '.'))
    if (!current || !Number.isFinite(n) || n < 0) return setErr('Indique el efectivo contado')
    const diff = n - Number(summary.data?.expected_cash ?? 0)
    const u = showUsd ? Number(countedUsd.replace(',', '.')) : 0
    if (showUsd && (countedUsd.trim() === '' || !Number.isFinite(u) || u < 0)) return setErr('Indique los dólares contados (escriba 0 si no hay)')
    if (user && current.user_id === user.id) {
      const left = await unsentBeforeLeaving(user.id, current.id)
      if (left.pending) return setErr(`Hay ${left.pending} venta(s) de este turno hechas sin conexión que todavía no llegan al servidor. Cierre el turno cuando se hayan enviado (necesita internet).`)
    }
    const diffUsd = u - Number(summary.data?.expected_usd ?? 0)
    const usdText = showUsd ? ` Dólares: esperado ${formatMoney(summary.data?.expected_usd, USD)} · contado ${formatMoney(u, USD)} · diferencia ${formatMoney(diffUsd, USD)}.` : ''
    if (!(await confirm({ title: 'Cerrar turno', message: `Córdobas: esperado ${formatMoney(summary.data?.expected_cash, money)} · contado ${formatMoney(n, money)} · diferencia ${formatMoney(diff, money)}.${usdText} El cierre no se puede deshacer.`, confirmText: 'Cerrar turno' }))) return
    setBusy(true); setErr(null)
    try {
      await rpc('close_cash_session', { p_session: current.id, p_counted_cash: n, p_notes: notes, p_counted_usd: showUsd ? u : null })
      toast.success(`Turno ${current.number} cerrado`)
      if (current.user_id === user?.id) await deactivateSnapshot().catch(() => undefined) // la copia para vender sin conexión era de este turno
      await qc.invalidateQueries({ queryKey: ['cash_sessions'] }); await qc.invalidateQueries({ queryKey: ['my_session'] })
      // El panel principal (cajas activas y ventas de turnos abiertos) debe dejar de mostrar el turno cerrado.
      void qc.invalidateQueries({ queryKey: ['open_sessions'] }); void qc.invalidateQueries({ queryKey: ['dash_stats'] })
      printCashCut(current.id, money).catch(() => {})
      setCounted(''); setCountedUsd(''); setNotes('')
    } catch (e) { setErr(friendlyError(e)) } finally { setBusy(false) }
  }

  const row = (l: string, v: unknown, b = false, m = money) => (
    <div className={`flex justify-between py-0.5 ${b ? 'border-t border-slate-200 pt-1 text-base font-bold' : ''}`}><span>{l}</span><span className="tabular-nums">{formatMoney(Number(v ?? 0), m)}</span></div>
  )

  return (
    <>
      <PageHeader title="Cortes de caja" subtitle={branch?.name} />
      <TipoCambioCard className="mb-4" />
      <ErrorBox error={err} />
      {sessions.isLoading ? <Spinner /> : sessions.error ? <ErrorBox error={friendlyError(sessions.error)} /> : (
        <div className="grid gap-4 lg:grid-cols-3">
          <Card title={current ? `Turno ${current.number} · ${current.registers?.code ?? ''}` : 'Sin turno seleccionado'} className="lg:col-span-1"
            actions={current && <Button variant="secondary" icon={<Printer className="size-4" />} onClick={() => printCashCut(current.id, money).catch((e) => toast.error(friendlyError(e)))}>Imprimir</Button>}>
            {!current ? <p className="text-sm text-slate-500">No tiene un turno abierto. Seleccione uno del historial.</p>
              : summary.isLoading ? <Spinner /> : summary.error ? <ErrorBox error={friendlyError(summary.error)} /> : summary.data && (
              <div className="text-sm">
                <p className="mb-2 text-xs text-slate-500">Abierto {formatDateTime(current.opened_at, timezone)}{current.closed_at ? ` · cerrado ${formatDateTime(current.closed_at, timezone)}` : ''}</p>
                {showUsd && <p className="font-semibold text-slate-600">Córdobas (C$)</p>}
                {row('Fondo inicial', summary.data.opening_amount)}
                {showUsd && summary.data.change_given != null ? (
                  <>
                    {row('Ventas cobradas en córdobas', Number(summary.data.cash_sales) + Number(summary.data.change_given))}
                    {row('Cambio entregado (en córdobas)', -Number(summary.data.change_given))}
                  </>
                ) : row('Ventas en efectivo (neto)', summary.data.cash_sales)}
                {row('Entradas', summary.data.entradas)}
                {row('Salidas', -summary.data.salidas)}
                {row('Devoluciones', -summary.data.devoluciones)}
                {Number(summary.data.abonos_cash ?? 0) > 0 && row('Abonos de clientes (efectivo)', summary.data.abonos_cash)}
                {Number(summary.data.apartados_cash ?? 0) > 0 && row('Apartados (efectivo)', summary.data.apartados_cash)}
                {Number(summary.data.ingresos_caja ?? 0) > 0 && row('Ingresos generales', summary.data.ingresos_caja)}
                {Number(summary.data.gastos_caja ?? 0) > 0 && row('Gastos pagados de caja', -(summary.data.gastos_caja ?? 0))}
                {Number(summary.data.pagos_proveedores ?? 0) > 0 && row('Pagos a proveedores', -(summary.data.pagos_proveedores ?? 0))}
                {row(showUsd ? 'Córdobas esperados' : 'Efectivo esperado', summary.data.expected_cash, true)}
                {showUsd && (
                  <>
                    <p className="mt-3 font-semibold text-slate-600">Dólares (US$)</p>
                    {row('Fondo inicial', summary.data.opening_usd, false, USD)}
                    {row('Ventas en dólares', summary.data.usd_sales, false, USD)}
                    {Number(summary.data.usd_entradas ?? 0) > 0 && row('Entradas', summary.data.usd_entradas, false, USD)}
                    {Number(summary.data.usd_salidas ?? 0) > 0 && row('Salidas', -(summary.data.usd_salidas ?? 0), false, USD)}
                    {row('Dólares esperados', summary.data.expected_usd, true, USD)}
                    <p className="text-xs text-slate-500">El cambio de los pagos en dólares se entregó en córdobas y ya está descontado arriba.</p>
                  </>
                )}
                <p className="mt-3 font-semibold">Por forma de pago (en C$)</p>
                {summary.data.methods.map((m) => (
                  <div key={m.method_id}>{row(m.currency === 'USD' && Number(m.foreign_amount ?? 0) > 0 ? `${m.name} (${formatMoney(m.foreign_amount, USD)})` : m.name, m.amount)}</div>
                ))}
                <p className="mt-3 text-xs text-slate-500">{summary.data.sales_count} ventas · {formatMoney(summary.data.sales_total, money)} · {summary.data.voided_count} anuladas · {summary.data.returns_count} devoluciones{Number(summary.data.abonos_count ?? 0) > 0 && ` · ${summary.data.abonos_count} abonos (${formatMoney(summary.data.abonos_total ?? 0, money)})`}{Number(summary.data.apartados_count ?? 0) > 0 && ` · ${summary.data.apartados_count} pagos de apartados (${formatMoney(summary.data.apartados_total ?? 0, money)})`}</p>
                {current.status === 'cerrado' && <>{row('Córdobas contados', current.counted_cash)}{row('Diferencia en córdobas', current.difference, true)}</>}
                {current.status === 'cerrado' && current.counted_usd != null && showUsd && <>{row('Dólares contados', current.counted_usd, false, USD)}{row('Diferencia en dólares', current.difference_usd, true, USD)}</>}
                {canClose && (
                  <div className="mt-4 flex flex-col gap-2 border-t border-slate-200 pt-3">
                    <Field label={showUsd ? 'Córdobas contados (C$)' : 'Efectivo contado en caja'}>{(id) => <Input id={id} inputMode="decimal" value={counted} onChange={(e) => setCounted(e.target.value)} />}</Field>
                    {showUsd && <Field label="Dólares contados (US$)" hint="Cuente solo billetes de dólar; escriba 0 si no hay">{(id) => <Input id={id} inputMode="decimal" value={countedUsd} onChange={(e) => setCountedUsd(e.target.value)} />}</Field>}
                    <Field label="Observaciones">{(id) => <Textarea id={id} rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />}</Field>
                    <Button variant="danger" loading={busy} icon={<Lock className="size-4" />} onClick={() => void close()}>Cerrar turno</Button>
                  </div>
                )}
              </div>
            )}
          </Card>
          <Card title="Historial de turnos" className="lg:col-span-2">
            <DataTable rows={sessions.data ?? []} rowKey={(s) => s.id} onRowClick={(s) => setSel(s.id)} columns={[
              { key: 'n', header: 'Turno', cell: (s) => <b>{s.number}</b> },
              { key: 'c', header: 'Caja', cell: (s) => s.registers?.code },
              { key: 'u', header: 'Usuario', cell: (s) => s.profiles?.full_name || s.profiles?.email },
              { key: 'a', header: 'Apertura', cell: (s) => formatDateTime(s.opened_at, timezone) },
              { key: 's', header: 'Estado', cell: (s) => <Badge tone={s.status === 'abierto' ? 'green' : 'slate'}>{s.status}</Badge> },
              { key: 'd', header: 'Diferencia', cell: (s) => s.difference == null ? '' : (
                <span>
                  <span className={Number(s.difference) < 0 ? 'text-red-600' : ''}>{formatMoney(s.difference, money)}</span>
                  {s.difference_usd != null && Number(s.difference_usd) !== 0 && <span className={`block text-xs ${Number(s.difference_usd) < 0 ? 'text-red-600' : ''}`}>{formatMoney(s.difference_usd, USD)}</span>}
                </span>
              ) },
            ]} />
          </Card>
        </div>
      )}
    </>
  )
}
