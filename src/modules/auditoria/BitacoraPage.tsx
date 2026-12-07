import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useActiveCompany } from '@/context/CompanyProvider'
import { supabase } from '@/lib/supabase'
import { friendlyError } from '@/lib/errors'
import { formatDateTime } from '@/lib/money'
import { Badge, Button, Card, DataTable, ErrorBox, Field, Input, Modal, PageHeader, Pagination, Select, Spinner } from '@/components/ui'

type Log = { id: number; created_at: string; user_id: string | null; event_type: string; module: string; action: string; entity: string | null; entity_id: string | null; data: Record<string, unknown> }
const PAGE = 25
const TONES: Record<string, 'red' | 'amber' | 'green' | 'blue' | 'slate'> = { security: 'red', delete: 'red', update: 'amber', create: 'green', auth: 'blue' }

export default function BitacoraPage() {
  const { companyId, timezone } = useActiveCompany()
  const [page, setPage] = useState(0)
  const [params] = useSearchParams()
  const [filters, setFilters] = useState({ event: params.get('tipo') ?? '', module: '', from: '', to: '' })
  const [detail, setDetail] = useState<Log | null>(null)

  const users = useQuery({
    queryKey: ['members_min', companyId],
    queryFn: async () => {
      const { data } = await supabase.rpc('list_members', { p_company: companyId })
      return new Map(((data ?? []) as { user_id: string; full_name: string; email: string }[]).map((m) => [m.user_id, m.full_name || m.email]))
    },
  })

  const q = useQuery({
    queryKey: ['audit', companyId, page, filters],
    placeholderData: keepPreviousData,
    queryFn: async () => {
      let qb = supabase.from('audit_logs').select('*', { count: 'exact' }).eq('company_id', companyId)
        .order('created_at', { ascending: false }).range(page * PAGE, page * PAGE + PAGE - 1)
      if (filters.event) qb = qb.eq('event_type', filters.event)
      if (filters.module) qb = qb.eq('module', filters.module)
      if (filters.from) qb = qb.gte('created_at', `${filters.from}T00:00:00`)
      if (filters.to) qb = qb.lte('created_at', `${filters.to}T23:59:59`)
      const { data, error, count } = await qb
      if (error) throw error
      return { rows: data as Log[], count: count ?? 0 }
    },
  })
  const setF = (k: keyof typeof filters) => (e: { target: { value: string } }) => { setPage(0); setFilters({ ...filters, [k]: e.target.value }) }

  return (
    <>
      <PageHeader title="Bitácora de auditoría" subtitle="Registro inmutable de operaciones y eventos de seguridad" />
      <Card>
        <div className="mb-4 grid gap-3 sm:grid-cols-4">
          <Field label="Tipo">{(id) => (
            <Select id={id} value={filters.event} onChange={setF('event')}>
              <option value="">Todos</option><option value="security">Seguridad</option><option value="auth">Sesiones</option>
              <option value="create">Altas</option><option value="update">Cambios</option><option value="delete">Bajas</option><option value="operation">Operaciones</option>
            </Select>
          )}</Field>
          <Field label="Módulo">{(id) => <Input id={id} placeholder="ej. usuarios" value={filters.module} onChange={setF('module')} />}</Field>
          <Field label="Desde">{(id) => <Input id={id} type="date" value={filters.from} onChange={setF('from')} />}</Field>
          <Field label="Hasta">{(id) => <Input id={id} type="date" value={filters.to} onChange={setF('to')} />}</Field>
        </div>
        {q.isLoading ? <Spinner /> : q.error ? <ErrorBox error={friendlyError(q.error)} /> : (
          <>
            <DataTable rows={q.data?.rows ?? []} rowKey={(r) => String(r.id)} onRowClick={setDetail}
              columns={[
                { key: 'date', header: 'Fecha', cell: (r) => formatDateTime(r.created_at, timezone) },
                { key: 'user', header: 'Usuario', cell: (r) => (r.user_id ? users.data?.get(r.user_id) ?? r.user_id.slice(0, 8) : 'Sistema') },
                { key: 'type', header: 'Tipo', cell: (r) => <Badge tone={TONES[r.event_type] ?? 'slate'}>{r.event_type}</Badge> },
                { key: 'module', header: 'Módulo', cell: (r) => r.module },
                { key: 'action', header: 'Acción', cell: (r) => r.action.replace(/_/g, ' ') },
                { key: 'entity', header: 'Registro', cell: (r) => r.entity ?? '—', hideOnCard: true },
              ]}
            />
            <Pagination page={page} pageSize={PAGE} total={q.data?.count ?? 0} onPage={setPage} />
          </>
        )}
      </Card>
      <Modal open={!!detail} onClose={() => setDetail(null)} title="Detalle del evento" size="lg" footer={<Button variant="secondary" onClick={() => setDetail(null)}>Cerrar</Button>}>
        {detail && (
          <div className="flex flex-col gap-2 text-sm">
            <p><b>Fecha:</b> {formatDateTime(detail.created_at, timezone)}</p>
            <p><b>Registro:</b> {detail.entity} {detail.entity_id}</p>
            <pre className="max-h-96 overflow-auto rounded-lg bg-slate-900 p-3 text-xs text-slate-100">{JSON.stringify(detail.data, null, 2)}</pre>
          </div>
        )}
      </Modal>
    </>
  )
}
