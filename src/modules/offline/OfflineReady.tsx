// En el POS en línea: mantiene al día la copia para vender sin conexión y muestra su estado.
import { useEffect, useState } from 'react'
import { CloudOff, RefreshCw } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { enCaja, servidorLocal } from '@/lib/servidor'
import { displayLogin } from '@/lib/usuario'
import type { CashSession } from '@/modules/pos/api'
import { useOnline } from './connectivity'
import { snapshotUsable } from './logic'
import { retrySale, syncPending, takeSnapshot, useOfflineSales, useSnapshot } from './sync'

const EVERY_MS = 10 * 60_000

type Props = {
  companyId: string; companyName: string; branchId: string; branchName: string
  userId: string; email: string | null | undefined; session: CashSession
}

/** Descarga la copia al abrir el POS y cada 10 minutos mientras hay internet. */
export function useKeepSnapshot(p: Props | null) {
  const online = useOnline()
  const key = p ? `${p.companyId}|${p.branchId}|${p.userId}|${p.session.id}` : null
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => {
    if (!p || !online || typeof indexedDB === 'undefined') return
    let alive = true
    const take = async () => {
      try {
        const { data } = await supabase.from('profiles').select('full_name').eq('id', p.userId).maybeSingle()
        const label = (data?.full_name as string | undefined) || displayLogin(p.email)
        await takeSnapshot({ ...p, userLabel: label })
        if (alive) setErr(null)
      } catch (e) {
        if (alive) setErr(e instanceof Error ? e.message : 'No se pudo preparar el modo sin conexión')
      }
    }
    void take()
    const t = setInterval(() => void take(), EVERY_MS)
    return () => { alive = false; clearInterval(t) }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- se renueva cuando cambia la clave (empresa, sucursal, usuario, turno)
  }, [key, online])
  return err
}

/** Indicador para la barra del POS: si la caja puede seguir vendiendo sin internet y si quedan ventas por enviar. */
export function OfflineChip({ userId, sessionId, error }: { userId: string; sessionId: string; error: string | null }) {
  const snap = useSnapshot()
  const sales = useOfflineSales().filter((s) => s.user_id === userId)
  const pending = sales.filter((s) => s.status === 'pendiente')
  const failed = sales.filter((s) => s.status === 'error')
  const [busy, setBusy] = useState(false)
  const ready = snapshotUsable(snap) && snap.session.id === sessionId

  async function sendNow() {
    setBusy(true)
    try {
      for (const s of failed) await retrySale(s)
      await syncPending(userId)
    } finally { setBusy(false) }
  }

  return (
    <span className="flex flex-wrap items-center gap-2 text-xs">
      <span title={error ?? (ready ? `Copia actualizada ${new Date(snap.taken_at).toLocaleTimeString()}` : 'Preparando la copia…')}
        className={ready ? 'rounded bg-emerald-600/80 px-1.5 py-0.5' : 'rounded bg-amber-500/90 px-1.5 py-0.5 text-slate-900'}>
        {ready ? (enCaja ? 'Lista para vender sin la principal' : servidorLocal ? 'Lista para vender sin conexión' : 'Lista para vender sin internet') : error ? 'Sin modo sin conexión' : 'Preparando modo sin conexión…'}
      </span>
      {(pending.length > 0 || failed.length > 0) && (
        <button type="button" onClick={() => void sendNow()} disabled={busy}
          className="flex items-center gap-1 rounded bg-amber-400 px-1.5 py-0.5 font-semibold text-slate-900 hover:bg-amber-300 disabled:opacity-60">
          {busy ? <RefreshCw className="size-3.5 animate-spin" /> : <CloudOff className="size-3.5" />}
          {pending.length + failed.length} venta(s) sin conexión por enviar · Enviar ahora
        </button>
      )}
    </span>
  )
}
