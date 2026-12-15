// Bandeja de ventas hechas sin conexión: el supervisor ve avisos (faltantes, precios, tipo de cambio)
// y las que no se pudieron registrar, las reintenta o las marca como revisadas.
import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useActiveCompany } from '@/context/CompanyProvider'
import { supabase } from '@/lib/supabase'
import { friendlyError } from '@/lib/errors'
import { formatDateTime } from '@/lib/money'
import { Badge, Button, DataTable, ErrorBox, Field, Modal, PageHeader, Spinner, Textarea, useToast } from '@/components/ui'
import { rpc } from '@/modules/pos/api'

type Warning = { tipo: string; producto?: string; codigo?: string; vendido?: number; existencia?: number; faltante?: number; cobrado?: number; vigente?: number; usado?: number }
type Row = {
  id: string; offline_number: string; sold_at: string; received_at: string; status: 'registrada' | 'con_problema'
  sale_id: string | null; error: string | null; warnings: Warning[] | null; attempts: number
  reviewed_at: string | null; review_note: string | null; user_id: string
  sales: { number: string; total: number } | null; registers: { code: string } | null
}

const n = (v: unknown) => Number(v ?? 0).toLocaleString('es-NI', { maximumFractionDigits: 3 })

export function warningText(w: Warning) {
  switch (w.tipo) {
    case 'faltante': return `Faltante: ${w.producto ?? w.codigo ?? 'producto'} — vendido ${n(w.vendido)}, había ${n(w.existencia)} (faltan ${n(w.faltante)})`
    case 'precio': return `Precio distinto: ${w.producto ?? w.codigo ?? 'producto'} — cobrado ${n(w.cobrado)}, vigente ${n(w.vigente)}`
    case 'tipo_cambio': return `Tipo de cambio distinto: usado ${n(w.usado)}, vigente ${n(w.vigente)}`
    default: return w.tipo
  }
}

export const useOfflineInbox = (companyId: string, enabled = true) => useQuery({
  queryKey: ['offline_sales', companyId],
  enabled,
  queryFn: async () => {
    const { data, error } = await supabase.from('offline_sales')
      .select('id,offline_number,sold_at,received_at,status,sale_id,error,warnings,attempts,reviewed_at,review_note,user_id,sales(number,total),registers(code)')
      .eq('company_id', companyId).order('received_at', { ascending: false }).limit(500)
    if (error) throw error
    return (data ?? []) as unknown as Row[]
  },
})

/** Necesita revisión: no se registró, o se registró con avisos, y nadie la ha revisado. */
export const needsReview = (r: Pick<Row, 'status' | 'warnings' | 'reviewed_at'>) =>
  !r.reviewed_at && (r.status === 'con_problema' || (r.warnings?.length ?? 0) > 0)

export default function SinConexionPage() {
  const { companyId, can } = useActiveCompany()
  const qc = useQueryClient()
  const toast = useToast()
  const inbox = useOfflineInbox(companyId)
  const [only, setOnly] = useState(true)
  const [reviewing, setReviewing] = useState<Row | null>(null)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const canAct = can('ventas.anular')

  const refresh = () => qc.invalidateQueries({ queryKey: ['offline_sales'] })

  async function retry(r: Row) {
    setBusy(true)
    try {
      const res = await rpc<{ status: string; error?: string | null; number?: string | null }>('retry_offline_sale', { p_id: r.id })
      if (res.status === 'registrada') toast.success(`Registrada como ${res.number}`)
      else toast.error(res.error ?? 'Sigue sin poder registrarse')
      await refresh()
    } catch (e) { toast.error(friendlyError(e)) } finally { setBusy(false) }
  }

  async function review() {
    if (!reviewing) return
    setBusy(true); setErr(null)
    try {
      await rpc('review_offline_sale', { p_id: reviewing.id, p_note: note })
      toast.success('Marcada como revisada')
      setReviewing(null); setNote('')
      await refresh()
    } catch (e) { setErr(friendlyError(e)) } finally { setBusy(false) }
  }

  if (inbox.isLoading) return <Spinner label="Cargando ventas sin conexión…" />
  if (inbox.error) return <ErrorBox error={friendlyError(inbox.error)} />
  const rows = (inbox.data ?? []).filter((r) => !only || needsReview(r))

  return (
    <div>
      <PageHeader title="Ventas hechas sin conexión"
        subtitle="Ventas que las cajas hicieron sin internet y enviaron al volver la conexión. Revise faltantes de existencia, precios distintos y las que no se pudieron registrar."
        actions={<label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={only} onChange={(e) => setOnly(e.target.checked)} /> Solo las que necesitan revisión</label>} />
      <DataTable rows={rows} rowKey={(r) => r.id}
        empty={only ? 'No hay ventas sin conexión por revisar' : 'Todavía no hay ventas hechas sin conexión'}
        columns={[
          { key: 'n', header: 'Número provisional', cell: (r) => <div><div className="font-mono font-medium">{r.offline_number}</div><div className="text-xs text-slate-500">Caja {r.registers?.code ?? '—'}</div></div> },
          { key: 'f', header: 'Vendida / recibida', cell: (r) => <div className="text-xs">{formatDateTime(r.sold_at)}<br /><span className="text-slate-500">{formatDateTime(r.received_at)}</span></div> },
          { key: 's', header: 'Estado', cell: (r) => r.status === 'registrada'
            ? <div><Badge tone="green">Registrada</Badge> {r.sales && <span className="font-mono">{r.sales.number}</span>}</div>
            : <div><Badge tone="red">Con problema</Badge><div className="mt-1 max-w-xs text-xs text-red-700">{r.error}</div></div> },
          { key: 'w', header: 'Avisos', cell: (r) => (r.warnings?.length ?? 0) === 0 ? <span className="text-slate-400">—</span>
            : <ul className="max-w-md list-disc pl-4 text-xs text-amber-800">{r.warnings!.map((w, i) => <li key={i}>{warningText(w)}</li>)}</ul> },
          { key: 'r', header: 'Revisión', cell: (r) => r.reviewed_at
            ? <div className="text-xs"><Badge tone="slate">Revisada</Badge><div className="mt-1 text-slate-600">{r.review_note}</div></div>
            : needsReview(r) ? <Badge tone="amber">Pendiente</Badge> : <span className="text-slate-400">—</span> },
        ]}
        actions={canAct ? (r) => (
          <div className="flex gap-1">
            {r.status === 'con_problema' && <Button variant="secondary" disabled={busy} onClick={() => void retry(r)}>Reintentar</Button>}
            {needsReview(r) && <Button disabled={busy} onClick={() => { setReviewing(r); setNote(''); setErr(null) }}>Marcar revisada</Button>}
          </div>
        ) : undefined} />

      <Modal open={!!reviewing} onClose={() => setReviewing(null)} title={`Revisar ${reviewing?.offline_number ?? ''}`}>
        <div className="space-y-3">
          {reviewing?.status === 'con_problema' && <p className="text-sm text-red-700">Esta venta no quedó registrada en el sistema: {reviewing.error}. Si el dinero se cobró, regístrelo por el medio que corresponda y anote aquí qué se hizo.</p>}
          <Field label="¿Qué se hizo?">{(id) => <Textarea id={id} value={note} onChange={(e) => setNote(e.target.value)} rows={3} placeholder="Ej.: se contó el inventario y se ajustó el faltante" />}</Field>
          {err && <ErrorBox error={err} />}
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setReviewing(null)}>Cancelar</Button>
            <Button disabled={busy || note.trim().length < 3} onClick={() => void review()}>Marcar revisada</Button>
          </div>
        </div>
      </Modal>
    </div>
  )
}
