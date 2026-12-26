import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Download, Server } from 'lucide-react'
import { WINDOWS_DOWNLOAD_URL } from '@/lib/desktop'
import { useActiveCompany } from '@/context/CompanyProvider'
import { friendlyError } from '@/lib/errors'
import { formatDateTime } from '@/lib/money'
import { servidorLocal } from '@/lib/servidor'
import { supabase } from '@/lib/supabase'
import { Button, Card, useToast } from '@/components/ui'
import { rpc } from '@/modules/pos/api'

type Node = {
  id: string; name: string; status: 'pendiente' | 'activo'; numero: number | null; created_at: string; claimed_at: string | null
  last_seen_at: string | null; last_pull_at: string | null; last_push_at: string | null; link_expires_at: string | null; por_recibir: number | null
  tipo?: 'servidor' | 'programa'
}

/** Una computadora que no se comunica hace más de 10 minutos está apagada o sin internet. */
export const SIN_CONTACTO_MS = 10 * 60_000
export function sinContacto(n: Pick<Node, 'last_seen_at'>, now = Date.now()) {
  return !n.last_seen_at || now - new Date(n.last_seen_at).getTime() > SIN_CONTACTO_MS
}

/**
 * Computadoras de la tienda. Con el programa nuevo (versión 4) cada computadora guarda su copia
 * dentro del programa (se activa en esta misma página, tarjeta «Trabajar sin internet»). Las que
 * todavía tienen el servidor de la tienda (versión 3) se ven aquí hasta que se instala el
 * programa nuevo en ellas, que las retira solo cuando ya enviaron todo a la nube.
 * (El servidor de la nube vuelve a comprobar el permiso y registra todo en la bitácora.)
 */
export function ServidorTiendaCard({ className }: { className?: string }) {
  const { companyId, can, timezone } = useActiveCompany()
  const qc = useQueryClient()
  const toast = useToast()
  const allowed = can('empresa.editar')
  const nodes = useQuery({
    queryKey: ['sync_nodes', companyId],
    enabled: allowed && !servidorLocal,
    refetchInterval: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('sync_nodes_list', { p_company: companyId })
      if (error) throw error
      return data as Node[]
    },
  })
  const revoke = useMutation({
    mutationFn: async (id: string) => rpc('sync_node_revoke', { p_node: id }),
    onSuccess: async () => {
      toast.success('Computadora revocada: ya no recibe ni envía datos')
      await qc.invalidateQueries({ queryKey: ['sync_nodes'] })
    },
    onError: (e) => toast.error(friendlyError(e)),
  })
  if (!allowed) return null

  if (servidorLocal) {
    return (
      <Card title="Servidor de la tienda" className={className}>
        <p className="flex items-center gap-2 text-sm text-emerald-800">
          <Server className="size-4" /> Está trabajando con el servidor de la tienda{servidorLocal.nodo ? ` («${servidorLocal.nodo}»)` : ''}: funciona sin internet.
        </p>
        <p className="mt-2 text-sm text-slate-600">
          Hay un programa nuevo, más liviano, que también trabaja sin internet. Al instalarlo en esta computadora, primero
          comprueba que este servidor haya enviado todo a la nube y después lo retira.
        </p>
      </Card>
    )
  }

  const active = nodes.data?.filter((n) => n.status === 'activo') ?? []
  const servidores = active.filter((n) => n.tipo !== 'programa')
  return (
    <Card title="Computadoras de la tienda" className={className}>
      <div className="space-y-3 text-sm">
        <p className="text-slate-600">
          Instale el programa <b>Ferretería MonteMart para Windows</b> en cada computadora de la ferretería. Luego, en cada una,
          active «Trabajar sin internet en esta computadora» (arriba, en esta misma página): desde entonces sigue trabajando
          aunque se vaya el internet y todo se envía solo al volver.
        </p>
        <a href={WINDOWS_DOWNLOAD_URL} rel="noopener" className="inline-flex items-center gap-1.5 font-medium text-emerald-700 hover:underline">
          <Download className="size-4" /> Descargar programa para Windows (10/11, 64 bits)
        </a>
        {servidores.length > 0 && (
          <p className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-amber-900" data-testid="aviso-servidores-anteriores">
            {servidores.length === 1 ? 'Una computadora tiene' : `${servidores.length} computadoras tienen`} todavía el servidor de la tienda
            anterior. Mientras exista, las ventas, la caja y el inventario solo se pueden hacer en ellas. Instale el programa nuevo en
            {servidores.length === 1 ? ' esa computadora' : ' todas ellas, el mismo día'}: retira el servidor solo cuando ya envió todo a la nube.
          </p>
        )}
        {active.length > 0 && (
          <ul className="divide-y divide-slate-200 rounded-lg border border-slate-200">
            {active.map((n) => (
              <li key={n.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                <span>
                  <b>{n.numero ? `Computadora ${n.numero} · ` : ''}{n.name}</b>
                  <span className="ml-2 text-xs text-slate-500">{n.tipo === 'programa' ? 'trabaja sin internet' : 'servidor de la tienda (anterior)'}</span>
                  {sinContacto(n) ? (
                    <span className="ml-2 rounded bg-amber-100 px-1.5 py-0.5 text-xs font-medium text-amber-900">
                      Sin conexión{n.last_seen_at ? ` desde ${formatDateTime(n.last_seen_at, timezone)}` : ''}
                    </span>
                  ) : (
                    <span className="ml-2 rounded bg-emerald-100 px-1.5 py-0.5 text-xs font-medium text-emerald-900">
                      {(n.por_recibir ?? 0) > 0 ? `Conectada · recibiendo ${n.por_recibir} cambios` : 'Conectada y al día'}
                    </span>
                  )}
                  <span className="block text-xs text-slate-500">
                    Vinculada {n.claimed_at ? formatDateTime(n.claimed_at, timezone) : ''}
                    {n.last_push_at && <> · último envío {formatDateTime(n.last_push_at, timezone)}</>}
                    {n.last_pull_at && <> · última recepción {formatDateTime(n.last_pull_at, timezone)}</>}
                    {sinContacto(n) && ' · lo que haga sin conexión llega solo cuando vuelva'}
                  </span>
                </span>
                <Button variant="ghost" loading={revoke.isPending && revoke.variables === n.id}
                  onClick={() => {
                    if (confirm(`¿Revocar «${n.name}»?\n\nSi esa computadora tiene ventas u otros cambios sin enviar, ya NO llegarán a la nube. `
                      + 'Úselo solo si la computadora se perdió o se dañó; para cambiar de programa, instale el programa nuevo en ella.')) revoke.mutate(n.id)
                  }}>
                  Revocar
                </Button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Card>
  )
}
