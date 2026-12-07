import { useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useActiveCompany } from '@/context/CompanyProvider'
import { supabase } from '@/lib/supabase'
import { friendlyError } from '@/lib/errors'
import { Badge, Button, Card, DataTable, ErrorBox, Field, Input, Modal, PageHeader, Spinner, StatusBadge, Toggle, useToast } from '@/components/ui'

type Seq = { id: string; branch_id: string; doc_type: string; series: string; prefix: string; next_number: number; padding: number; is_fiscal: boolean; status: string }
const DOC_LABEL: Record<string, string> = {
  ticket: 'Ticket', factura: 'Factura', cotizacion: 'Cotización', devolucion: 'Devolución', nota_credito: 'Nota de crédito', recibo: 'Recibo de abono',
  compra: 'Compra', orden_compra: 'Orden de compra', traslado: 'Traslado', ajuste: 'Ajuste de inventario', inventario_fisico: 'Inventario físico',
}

export default function SeriesPage() {
  const { companyId, branch, can } = useActiveCompany()
  const qc = useQueryClient()
  const toast = useToast()
  const admin = can('facturacion.administrar')
  const [edit, setEdit] = useState<Seq | null>(null)
  const [err, setErr] = useState<string | null>(null)

  const q = useQuery({
    queryKey: ['doc_sequences', companyId, branch?.id],
    enabled: !!branch,
    queryFn: async () => {
      const { data, error } = await supabase.from('document_sequences').select('*').eq('branch_id', branch!.id).order('doc_type')
      if (error) throw error
      return data as Seq[]
    },
  })
  const save = useMutation({
    mutationFn: async (s: Seq) => {
      if (!/^[A-Z0-9-]{1,10}$/.test(s.series)) throw new Error('Serie: mayúsculas, números o guion (máx. 10)')
      const { error } = await supabase.from('document_sequences').update({ prefix: s.prefix, next_number: Number(s.next_number), padding: Number(s.padding), is_fiscal: s.is_fiscal }).eq('id', s.id).select('id').single()
      if (error) throw error
    },
    onSuccess: async () => { toast.success('Numeración actualizada'); setEdit(null); await qc.invalidateQueries({ queryKey: ['doc_sequences'] }) },
    onError: (e) => setErr(friendlyError(e)),
  })
  const preview = (s: Seq) => `${s.prefix}${s.series}-${String(s.next_number).padStart(s.padding, '0')}`

  return (
    <>
      <PageHeader title="Series y numeración" subtitle={`Numeración de documentos de ${branch?.name ?? 'la sucursal'}`} />
      <Card>
        <p className="mb-3 rounded-lg bg-amber-50 p-3 text-xs text-amber-800">
          Un ticket o comprobante interno no equivale a una factura fiscal autorizada. Marque como “fiscal” solo las series autorizadas por la DGI.
        </p>
        {q.isLoading ? <Spinner /> : q.error ? <ErrorBox error={friendlyError(q.error)} /> : (
          <DataTable rows={q.data ?? []} rowKey={(r) => r.id}
            columns={[
              { key: 'doc', header: 'Documento', cell: (r) => <>{DOC_LABEL[r.doc_type] ?? r.doc_type} {r.is_fiscal && <Badge tone="amber">Fiscal</Badge>}</> },
              { key: 'series', header: 'Serie', cell: (r) => r.series },
              { key: 'next', header: 'Próximo número', cell: (r) => <span className="font-mono">{preview(r)}</span> },
              { key: 'status', header: 'Estado', cell: (r) => <StatusBadge status={r.status} /> },
            ]}
            actions={admin ? (r) => <Button variant="ghost" onClick={() => { setErr(null); setEdit(r) }}>Editar</Button> : undefined}
          />
        )}
      </Card>
      <Modal open={!!edit} onClose={() => setEdit(null)} title={`Numeración · ${edit ? DOC_LABEL[edit.doc_type] : ''}`}
        footer={<><Button variant="secondary" onClick={() => setEdit(null)}>Cancelar</Button><Button form="seq-form" type="submit" loading={save.isPending}>Guardar</Button></>}>
        {edit && (
          <form id="seq-form" className="grid gap-3 sm:grid-cols-3" onSubmit={(e: FormEvent) => { e.preventDefault(); setErr(null); save.mutate(edit) }}>
            <Field label="Prefijo">{(id) => <Input id={id} value={edit.prefix} onChange={(e) => setEdit({ ...edit, prefix: e.target.value.toUpperCase() })} />}</Field>
            <Field label="Próximo número">{(id) => <Input id={id} type="number" min={1} value={edit.next_number} onChange={(e) => setEdit({ ...edit, next_number: Number(e.target.value) })} />}</Field>
            <Field label="Dígitos">{(id) => <Input id={id} type="number" min={1} max={12} value={edit.padding} onChange={(e) => setEdit({ ...edit, padding: Number(e.target.value) })} />}</Field>
            <div className="sm:col-span-3"><Toggle label="Serie fiscal autorizada" checked={edit.is_fiscal} onChange={(v) => setEdit({ ...edit, is_fiscal: v })} /></div>
            <p className="text-sm sm:col-span-3">Vista previa: <span className="font-mono font-semibold">{preview(edit)}</span></p>
            <p className="text-xs text-slate-500 sm:col-span-3">La numeración solo puede avanzar (el servidor impide retrocederla). El cambio queda en la bitácora.</p>
            <div className="sm:col-span-3"><ErrorBox error={err} /></div>
          </form>
        )}
      </Modal>
    </>
  )
}
