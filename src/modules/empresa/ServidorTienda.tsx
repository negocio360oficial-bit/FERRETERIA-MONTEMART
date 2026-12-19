import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Download, Server } from 'lucide-react'
import { WINDOWS_DOWNLOAD_URL } from '@/lib/desktop'
import { useActiveCompany } from '@/context/CompanyProvider'
import { friendlyError } from '@/lib/errors'
import { formatDateTime } from '@/lib/money'
import { servidorLocal } from '@/lib/servidor'
import { supabase } from '@/lib/supabase'
import { Button, Card, Field, Input, useToast } from '@/components/ui'
import { rpc } from '@/modules/pos/api'

type Node = { id: string; name: string; status: 'pendiente' | 'activo'; created_at: string; claimed_at: string | null; last_seen_at: string | null; link_expires_at: string | null }

/**
 * Servidor de la tienda: la computadora principal del local, con el sistema completo para trabajar sin internet.
 * Se vincula sola cuando la dueña entra en el programa con su usuario; aquí se ve, se puede revocar
 * y, como alternativa, generar un código de un solo uso
 * (el servidor de la nube vuelve a comprobar el permiso y registra todo en la bitácora).
 */
export function ServidorTiendaCard({ className }: { className?: string }) {
  const { companyId, can, timezone } = useActiveCompany()
  const qc = useQueryClient()
  const toast = useToast()
  const [name, setName] = useState('Computadora principal')
  const [code, setCode] = useState<{ code: string; expires_at: string } | null>(null)
  const allowed = can('empresa.editar')
  const nodes = useQuery({
    queryKey: ['sync_nodes', companyId],
    enabled: allowed && !servidorLocal,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('sync_nodes_list', { p_company: companyId })
      if (error) throw error
      return data as Node[]
    },
  })
  const create = useMutation({
    mutationFn: async () => rpc<{ code: string; expires_at: string }>('sync_link_create', { p_company: companyId, p_name: name.trim() }),
    onSuccess: async (r) => {
      setCode(r)
      await qc.invalidateQueries({ queryKey: ['sync_nodes'] })
    },
    onError: (e) => toast.error(friendlyError(e)),
  })
  const revoke = useMutation({
    mutationFn: async (id: string) => rpc('sync_node_revoke', { p_node: id }),
    onSuccess: async () => {
      toast.success('Servidor revocado: ya no puede descargar datos')
      setCode(null)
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
      </Card>
    )
  }

  const active = nodes.data?.filter((n) => n.status === 'activo') ?? []
  return (
    <Card title="Servidor de la tienda" className={className}>
      <div className="space-y-3 text-sm">
        <p className="text-slate-600">
          Instale el programa <b>Ferretería MonteMart para Windows</b> en la computadora de la ferretería que quede encendida
          y elija <b>Computadora principal</b>. Al abrirlo, entre con su usuario y contraseña de siempre: se vincula sola
          (si no hay internet en ese momento, se vincula cuando vuelva). En las demás computadoras instale el mismo programa
          y elija <b>Caja</b>: encuentran solas a la principal y trabajan aunque no haya internet.
        </p>
        <a href={WINDOWS_DOWNLOAD_URL} rel="noopener" className="inline-flex items-center gap-1.5 font-medium text-emerald-700 hover:underline">
          <Download className="size-4" /> Descargar programa para Windows (10/11, 64 bits)
        </a>
        {active.length > 0 && (
          <ul className="divide-y divide-slate-200 rounded-lg border border-slate-200">
            {active.map((n) => (
              <li key={n.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                <span>
                  <b>{n.name}</b> · vinculado {n.claimed_at ? formatDateTime(n.claimed_at, timezone) : ''}
                  {n.last_seen_at && <span className="text-slate-500"> · última conexión {formatDateTime(n.last_seen_at, timezone)}</span>}
                </span>
                <Button variant="ghost" loading={revoke.isPending && revoke.variables === n.id}
                  onClick={() => { if (confirm(`¿Revocar «${n.name}»? Ya no podrá descargar datos de la nube.`)) revoke.mutate(n.id) }}>
                  Revocar
                </Button>
              </li>
            ))}
          </ul>
        )}
        <details className="rounded-lg border border-slate-200 px-3 py-2">
          <summary className="cursor-pointer text-slate-600">Vincular con un código (opcional)</summary>
          {code ? (
            <div className="mt-2 rounded-lg border border-emerald-300 bg-emerald-50 p-3">
              <p>En el programa de la computadora principal, abra «Tengo un código de vinculación» y escriba:</p>
              <p className="my-2 font-mono text-3xl font-bold tracking-widest text-emerald-900" data-testid="codigo-vinculacion">{code.code}</p>
              <p className="text-slate-600">Vale una sola vez, hasta las {formatDateTime(code.expires_at, timezone)}.</p>
            </div>
          ) : (
            <div className="mt-2 flex flex-wrap items-end gap-3">
              <Field label="Nombre de la computadora">{(id) => <Input id={id} value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />}</Field>
              <Button loading={create.isPending} disabled={name.trim().length < 2} onClick={() => create.mutate()}>Generar código de vinculación</Button>
            </div>
          )}
        </details>
      </div>
    </Card>
  )
}
