import { useQuery } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { Ban, Printer, ShoppingCart } from 'lucide-react'
import { useActiveCompany } from '@/context/CompanyProvider'
import { supabase } from '@/lib/supabase'
import { friendlyError } from '@/lib/errors'
import { formatDateTime, formatMoney } from '@/lib/money'
import { Badge, Button, Card, DataTable, ErrorBox, PageHeader, Spinner, useConfirm, useToast } from '@/components/ui'
import { rpc } from '@/modules/pos/api'
import { printQuotation } from '@/modules/pos/ticket'

type Q = { id: string; number: string; customer_name: string; total: number; valid_until: string; status: string; created_at: string }

export default function CotizacionesPage() {
  const { companyId, branch, money, timezone, can } = useActiveCompany()
  const nav = useNavigate()
  const toast = useToast()
  const confirm = useConfirm()
  const list = useQuery({
    queryKey: ['quotations', companyId, branch?.id],
    queryFn: async () => {
      let r = supabase.from('quotations').select('id,number,customer_name,total,valid_until,status,created_at').eq('company_id', companyId).order('created_at', { ascending: false }).limit(100)
      if (branch) r = r.eq('branch_id', branch.id)
      const { data, error } = await r
      if (error) throw error
      return data as Q[]
    },
  })
  async function cancel(q: Q) {
    if (!(await confirm({ title: 'Anular cotización', message: `¿Anular la cotización ${q.number}?`, danger: true, confirmText: 'Anular' }))) return
    try { await rpc('cancel_quotation', { p_quotation: q.id }); void list.refetch() } catch (e) { toast.error(friendlyError(e)) }
  }
  const today = new Date().toISOString().slice(0, 10)
  return (
    <>
      <PageHeader title="Cotizaciones guardadas" subtitle="Se crean desde el punto de venta con el botón «Cotización»" />
      <Card>
        {list.isLoading ? <Spinner /> : list.error ? <ErrorBox error={friendlyError(list.error)} /> : (
          <DataTable rows={list.data ?? []} rowKey={(q) => q.id} columns={[
            { key: 'n', header: 'Número', cell: (q) => <span className="font-mono">{q.number}</span> },
            { key: 'f', header: 'Fecha', cell: (q) => formatDateTime(q.created_at, timezone) },
            { key: 'c', header: 'Cliente', cell: (q) => q.customer_name },
            { key: 't', header: 'Total', cell: (q) => formatMoney(q.total, money) },
            { key: 'v', header: 'Vigencia', cell: (q) => q.valid_until },
            { key: 's', header: 'Estado', cell: (q) => <Badge tone={q.status === 'vigente' ? (q.valid_until < today ? 'amber' : 'green') : q.status === 'convertida' ? 'blue' : 'red'}>{q.status === 'vigente' && q.valid_until < today ? 'vencida' : q.status}</Badge> },
          ]} actions={(q) => <>
            <Button variant="ghost" aria-label="Imprimir" icon={<Printer className="size-4" />} onClick={() => printQuotation(q.id, money).catch((e) => toast.error(friendlyError(e)))} />
            {q.status === 'vigente' && can('pos.vender') && <Button variant="ghost" icon={<ShoppingCart className="size-4" />} onClick={() => nav(`/pos?cotizacion=${q.id}`)}>Vender</Button>}
            {q.status === 'vigente' && <Button variant="ghost" aria-label="Anular" icon={<Ban className="size-4" />} onClick={() => void cancel(q)} />}
          </>} />
        )}
      </Card>
    </>
  )
}
