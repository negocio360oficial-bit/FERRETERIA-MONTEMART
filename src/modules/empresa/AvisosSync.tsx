import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, CheckCircle2 } from 'lucide-react'
import { useActiveCompany } from '@/context/CompanyProvider'
import { friendlyError } from '@/lib/errors'
import { formatDateTime } from '@/lib/money'
import { supabase } from '@/lib/supabase'
import { Button, Card, useToast } from '@/components/ui'
import { rpc } from '@/modules/pos/api'

export type AvisoSync = { id: number; tipo: string; texto: string; creado: string; actualizado: string; se_quita_solo: boolean }

/**
 * Avisos que deja la sincronización entre computadoras (existencia negativa, cobros de más,
 * turnos repetidos, códigos repetidos…). Los calcula la base de datos; solo quien administra la
 * empresa los ve (el servidor vuelve a comprobar el permiso).
 */
export function useSyncAvisos() {
  const { companyId, can } = useActiveCompany()
  return useQuery({
    queryKey: ['sync_avisos', companyId],
    enabled: can('empresa.editar'),
    refetchInterval: 120_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('sync_avisos_list', { p_company: companyId })
      if (error) throw error
      return (data ?? []) as AvisoSync[]
    },
  })
}

export function AvisosSyncCard({ className }: { className?: string }) {
  const { can, timezone } = useActiveCompany()
  const qc = useQueryClient()
  const toast = useToast()
  const avisos = useSyncAvisos()
  const revisado = useMutation({
    mutationFn: async (id: number) => rpc('sync_aviso_revisado', { p_aviso: id }),
    onSuccess: async () => {
      toast.success('Aviso marcado como revisado')
      await qc.invalidateQueries({ queryKey: ['sync_avisos'] })
    },
    onError: (e) => toast.error(friendlyError(e)),
  })
  if (!can('empresa.editar')) return null
  const list = avisos.data ?? []
  return (
    <Card title="Avisos de las computadoras" className={className}>
      <div id="avisos" className="space-y-2 text-sm">
        <p className="text-slate-600">
          Cuando varias computadoras trabajan sin internet y después se juntan, nada se pierde: lo que no cuadra queda aquí para
          revisarlo. La mayoría se quita solo al corregirlo (por ejemplo, con un conteo de inventario o cerrando un turno).
        </p>
        {avisos.isLoading && <p className="text-slate-400">Revisando…</p>}
        {avisos.isError && <p className="text-red-700">{friendlyError(avisos.error)}</p>}
        {!avisos.isLoading && !avisos.isError && list.length === 0 && (
          <p className="flex items-center gap-2 text-emerald-800"><CheckCircle2 className="size-4" /> Sin avisos: todo cuadra.</p>
        )}
        {list.length > 0 && (
          <ul className="divide-y divide-slate-200 rounded-lg border border-amber-300 bg-amber-50/50" data-testid="avisos-sync">
            {list.map((a) => (
              <li key={a.id} className="flex flex-wrap items-start justify-between gap-2 px-3 py-2">
                <span className="flex min-w-0 flex-1 gap-2">
                  <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600" />
                  <span>
                    {a.texto}
                    <span className="block text-xs text-slate-500">Desde {formatDateTime(a.creado, timezone)}{a.se_quita_solo ? ' · se quita solo al corregirlo' : ''}</span>
                  </span>
                </span>
                {!a.se_quita_solo && (
                  <Button variant="ghost" loading={revisado.isPending && revisado.variables === a.id} onClick={() => revisado.mutate(a.id)}>
                    Ya lo revisé
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </Card>
  )
}
