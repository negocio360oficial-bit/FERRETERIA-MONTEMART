import { useEffect, useState } from 'react'
import { CloudOff, RefreshCw, Store, WifiOff } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { servidorLocal } from '@/lib/servidor'
import { cx } from '@/components/ui'
import { abrirSiempre, guardarTienda, setAbrirSiempre, urlServidor, leerTienda } from '@/lib/tienda'

type EstadoSync = { ultimo_ok?: string; error?: string; pendientes?: number; conflictos?: number; errores?: number }

function haceCuanto(iso?: string) {
  if (!iso) return ''
  const min = Math.round((Date.now() - new Date(iso).getTime()) / 60000)
  if (min < 1) return 'hace un momento'
  if (min < 60) return `hace ${min} min`
  const h = Math.round(min / 60)
  return h < 48 ? `hace ${h} h` : `hace ${Math.round(h / 24)} días`
}

/** Pie de página en la tienda: cómo va el envío de datos a la nube. */
export function NubeSyncEstado() {
  const [st, setSt] = useState<EstadoSync | null>(null)
  useEffect(() => {
    if (!servidorLocal) return
    let vivo = true
    const leer = () => fetch('/servidor/api/estado', { cache: 'no-store' })
      .then((r) => r.json()).then((r: { sync?: EstadoSync }) => { if (vivo) setSt(r.sync ?? null) })
      .catch(() => { if (vivo) setSt(null) })
    void leer()
    const t = setInterval(leer, 20_000)
    return () => { vivo = false; clearInterval(t) }
  }, [])
  if (!servidorLocal || !st) return null
  const pend = st.pendientes ?? 0
  const texto = st.error
    ? `Nube: sin conexión${pend ? ` · ${pend} por enviar` : ''}`
    : pend > 0 ? `Nube: enviando ${pend}` : 'Nube: al día'
  const detalle = [
    st.error ? `${st.error}. La tienda sigue trabajando; los datos se envían cuando vuelva el internet.` : 'Los datos de la tienda se copian a la nube automáticamente.',
    st.ultimo_ok ? `Última sincronización: ${haceCuanto(st.ultimo_ok)}.` : '',
    st.errores ? `${st.errores} cambios no se pudieron aplicar (ver el panel del servidor).` : '',
  ].filter(Boolean).join(' ')
  return (
    <span data-testid="nube-sync" title={detalle}
      className={cx('flex items-center gap-1', st.error ? 'text-amber-700' : 'text-emerald-700')}>
      {st.error ? <CloudOff className="size-3" /> : <RefreshCw className="size-3" />} {texto}
    </span>
  )
}

/**
 * En la tienda: sin internet se puede entrar hasta 7 días desde la última vez que esta computadora se puso al
 * día con la nube (lo exige el servidor de la tienda). Desde 2 días antes del límite se avisa para conectarla.
 */
export function LimiteSinInternetAviso() {
  const [st, setSt] = useState<{ dias_sin_internet?: number; limite_dias?: number } | null>(null)
  useEffect(() => {
    if (!servidorLocal) return
    let vivo = true
    const leer = () => fetch('/servidor/api/estado', { cache: 'no-store' })
      .then((r) => r.json()).then((r: { sync?: { dias_sin_internet?: number; limite_dias?: number } }) => { if (vivo) setSt(r.sync ?? null) })
      .catch(() => { /* la tienda no contesta: no se cambia el aviso */ })
    void leer()
    const t = setInterval(leer, 5 * 60_000)
    return () => { vivo = false; clearInterval(t) }
  }, [])
  const dias = st?.dias_sin_internet ?? 0
  const limite = st?.limite_dias ?? 7
  if (!servidorLocal || dias < limite - 2) return null
  const quedan = Math.max(0, limite - dias)
  return (
    <div data-testid="aviso-limite-sin-internet" className="no-print flex shrink-0 items-center gap-2 border-b border-red-300 bg-red-50 px-3 py-1.5 text-xs text-red-900">
      <WifiOff className="size-4 shrink-0" />
      <span>
        Esta computadora lleva <b>{Math.floor(dias)} días sin internet</b>.
        {quedan > 0
          ? <> En {quedan < 1 ? 'menos de un día' : `${Math.ceil(quedan)} día(s)`} no se podrá iniciar sesión hasta conectarla un momento a internet (para recibir los cambios de usuarios y contraseñas).</>
          : <> Ya no se puede iniciar sesión de nuevo: conéctela un momento a internet.</>}
      </span>
    </div>
  )
}

/** Aviso en la nube cuando la empresa trabaja con el servidor de la tienda. */
export function TiendaActivaAviso({ companyId }: { companyId?: string }) {
  const [st, setSt] = useState<{ activo: boolean; nombre?: string; ultimo_contacto?: string; direcciones?: string[] } | null>(null)
  const [siempre, setSiempre] = useState(abrirSiempre)
  useEffect(() => {
    if (servidorLocal || !companyId) return
    let vivo = true
    void supabase.rpc('sync_store_status', { p_company: companyId }).then(({ data, error }) => {
      if (!vivo || error) return
      setSt(data ?? null)
      guardarTienda(companyId, data) // para encontrar el servidor cuando no haya internet
      if (!data?.activo) setAbrirSiempre(false)
    })
    return () => { vivo = false }
  }, [companyId])
  if (servidorLocal || !st?.activo) return null
  const url = urlServidor(leerTienda())
  return (
    <div data-testid="aviso-tienda" className="no-print flex shrink-0 items-center gap-2 border-b border-amber-300 bg-amber-50 px-3 py-1.5 text-xs text-amber-900">
      <Store className="size-4 shrink-0" />
      <span>
        Esta empresa trabaja con el <b>servidor de la tienda</b> ({st.nombre}). Ventas, caja, inventario, compras y cobros se hacen en la tienda;
        aquí puede consultarlos y editar catálogo, clientes y configuración.
        {st.ultimo_contacto && <> Última conexión de la tienda: {haceCuanto(st.ultimo_contacto)}.</>}
      </span>
      {url && (
        <span className="ml-auto flex shrink-0 flex-wrap items-center gap-3">
          <a href={url} className="font-semibold text-emerald-800 underline" data-testid="abrir-servidor">Abrir desde el servidor de la tienda</a>
          <label className="flex items-center gap-1">
            <input type="checkbox" checked={siempre} onChange={(e) => { setAbrirSiempre(e.target.checked); setSiempre(e.target.checked) }} />
            Abrir siempre desde el servidor en esta computadora
          </label>
        </span>
      )}
    </div>
  )
}
