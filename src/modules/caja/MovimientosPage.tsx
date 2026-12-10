import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ArrowDownCircle, ArrowUpCircle } from 'lucide-react'
import { useAuth } from '@/auth/AuthProvider'
import { useActiveCompany } from '@/context/CompanyProvider'
import { supabase } from '@/lib/supabase'
import { friendlyError } from '@/lib/errors'
import { formatDateTime, formatMoney } from '@/lib/money'
import { Badge, Button, Card, DataTable, ErrorBox, PageHeader, Spinner } from '@/components/ui'
import { USD, useMySession } from '@/modules/pos/api'
import { CashMovementModal } from '@/modules/pos/CashMovementModal'

export default function MovimientosPage() {
  const { companyId, branch, money, timezone, can } = useActiveCompany()
  const { user } = useAuth()
  const session = useMySession(companyId, user?.id)
  const [open, setOpen] = useState<'entrada' | 'salida' | null>(null)
  const list = useQuery({
    queryKey: ['cash_movements', companyId, branch?.id],
    queryFn: async () => {
      let q = supabase.from('cash_movements').select('*, cash_sessions(number)').eq('company_id', companyId).order('created_at', { ascending: false }).limit(100)
      if (branch) q = q.eq('branch_id', branch.id)
      const { data, error } = await q
      if (error) throw error
      return data as Array<{ id: string; type: string; amount: number; currency: string; reason: string; created_at: string; cash_sessions: { number: number } | null }>
    },
  })
  const ok = !!session.data && can('caja.movimientos')
  return (
    <>
      <PageHeader title="Entradas y salidas de efectivo" subtitle={session.data ? `Turno ${session.data.number}` : 'Necesita un turno abierto para registrar movimientos'}
        actions={ok && <>
          <Button variant="success" icon={<ArrowDownCircle className="size-4" />} onClick={() => setOpen('entrada')}>Entrada</Button>
          <Button variant="danger" icon={<ArrowUpCircle className="size-4" />} onClick={() => setOpen('salida')}>Salida</Button>
        </>} />
      <Card>
        {list.isLoading ? <Spinner /> : list.error ? <ErrorBox error={friendlyError(list.error)} /> : (
          <DataTable rows={list.data ?? []} rowKey={(r) => r.id} columns={[
            { key: 'f', header: 'Fecha', cell: (r) => formatDateTime(r.created_at, timezone) },
            { key: 't', header: 'Turno', cell: (r) => r.cash_sessions?.number },
            { key: 'y', header: 'Tipo', cell: (r) => <Badge tone={r.type === 'entrada' ? 'green' : r.type === 'salida' ? 'red' : 'amber'}>{r.type}</Badge> },
            { key: 'm', header: 'Monto', cell: (r) => formatMoney(r.amount, r.currency === 'USD' ? USD : money) },
            { key: 'r', header: 'Motivo', cell: (r) => r.reason },
          ]} />
        )}
      </Card>
      {open && session.data && <CashMovementModal sessionId={session.data.id} type={open} money={money} onClose={() => { setOpen(null); void list.refetch() }} />}
    </>
  )
}
