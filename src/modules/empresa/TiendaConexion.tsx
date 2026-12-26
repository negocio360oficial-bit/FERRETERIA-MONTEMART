// Sin internet en la NUBE: llevar la caja al servidor de la tienda (si la empresa lo tiene)
// o explicar claramente qué se puede hacer (si no lo tiene).
import { useEffect, useState } from 'react'
import { Server, WifiOff } from 'lucide-react'
import { servidorLocal } from '@/lib/servidor'
import { leerTienda, setQuedarseEnNube, urlServidor } from '@/lib/tienda'
import { checkNow } from '@/modules/offline/connectivity'

const ESPERA = 8

/** Pantalla completa: «pasando al servidor de la tienda» con cuenta regresiva y opción de quedarse. */
export function IrAlServidor({ url, motivo, onQuedarse }: { url: string; motivo: 'sin_internet' | 'siempre'; onQuedarse: () => void }) {
  const [seg, setSeg] = useState(ESPERA)
  useEffect(() => {
    if (seg <= 0) { location.href = url; return }
    const t = setTimeout(() => setSeg((s) => s - 1), 1000)
    return () => clearTimeout(t)
  }, [seg, url])
  const nombre = leerTienda()?.nombre
  return (
    <div className="grid min-h-dvh place-items-center bg-slate-100 p-4" data-testid="ir-al-servidor">
      <div className="w-full max-w-md rounded-xl border border-slate-300 bg-white p-6 text-center shadow">
        {motivo === 'sin_internet' ? <WifiOff className="mx-auto size-10 text-amber-600" /> : <Server className="mx-auto size-10 text-emerald-700" />}
        <h1 className="mt-3 text-xl font-semibold">
          {motivo === 'sin_internet' ? 'Sin internet: pasando al servidor de la tienda' : 'Abriendo el servidor de la tienda'}
        </h1>
        <p className="mt-2 text-sm text-slate-600">
          {motivo === 'sin_internet'
            ? 'El servidor de la tienda tiene el sistema completo y funciona sin internet. Ingrese ahí con su mismo usuario y contraseña.'
            : 'En esta computadora el sistema se abre desde el servidor de la tienda.'}
        </p>
        <p className="mt-2 font-mono text-sm text-slate-700">{nombre ? `${nombre} · ` : ''}{url}</p>
        <a href={url} className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-700 px-4 py-2.5 font-medium text-white hover:bg-emerald-800">
          <Server className="size-4" /> Ir ahora ({seg})
        </a>
        <button type="button" className="mt-2 w-full rounded-lg border border-slate-300 px-4 py-2 text-sm hover:bg-slate-50"
          onClick={() => { setQuedarseEnNube(); onQuedarse() }}>
          Quedarme aquí
        </button>
        <p className="mt-3 text-xs text-slate-500">Si el servidor no abre, revise que esa computadora esté encendida y en el mismo router.</p>
      </div>
    </div>
  )
}

/** Qué hacer sin conexión, según dónde se esté trabajando. */
function mensaje(): { texto: string; url: string | null } {
  if (servidorLocal) {
    return { texto: 'No responde el servidor de la tienda. Revise que la computadora servidor esté encendida y conectada al mismo router.', url: null }
  }
  const t = leerTienda()
  const url = urlServidor(t)
  if (url) return { texto: 'Sin internet. Esta empresa tiene servidor de la tienda: ábralo para trabajar completo (iniciar sesión, abrir caja, vender…).', url }
  if (t?.activo) {
    return { texto: 'Sin internet. Abra el sistema desde el servidor de la tienda (la dirección aparece en la página del servidor, en esa computadora).', url: null }
  }
  return {
    texto: 'Sin internet no se puede iniciar sesión ni abrir caja desde la nube; solo se puede seguir vendiendo en un turno que ya estaba abierto en esta computadora. '
      + 'Para trabajar completo sin internet, instale el programa para Windows y active «Trabajar sin internet en esta computadora» (con internet: Configuración).',
    url: null,
  }
}

/** Recuadro en la pantalla de ingreso cuando no hay conexión. */
export function LoginSinInternet() {
  const { texto, url } = mensaje()
  return (
    <div role="alert" data-testid="login-sin-internet" className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
      <p className="flex gap-2"><WifiOff className="mt-0.5 size-4 shrink-0" /><span>{texto}</span></p>
      {url && (
        <a href={url} className="mt-2 inline-flex items-center gap-1.5 font-medium text-emerald-800 underline">
          <Server className="size-4" /> Abrir el servidor de la tienda
        </a>
      )}
    </div>
  )
}

/** Franja bajo el encabezado, dentro del sistema, mientras no hay conexión. */
export function SinInternetAviso() {
  const { texto, url } = mensaje()
  return (
    <div role="alert" data-testid="aviso-sin-internet" className="no-print flex shrink-0 flex-wrap items-center gap-2 border-b border-red-300 bg-red-50 px-3 py-1.5 text-xs text-red-900">
      <WifiOff className="size-4 shrink-0" />
      <span className="flex-1">{texto}</span>
      {url && <a href={url} className="font-semibold text-emerald-800 underline">Abrir el servidor de la tienda</a>}
    </div>
  )
}

/** Pantalla completa cuando ya se había iniciado sesión pero no hay conexión para cargar la empresa. */
export function SinInternetPantalla() {
  const { texto, url } = mensaje()
  const [probando, setProbando] = useState(false)
  return (
    <div className="grid min-h-dvh place-items-center bg-slate-100 p-4" data-testid="pantalla-sin-internet">
      <div className="w-full max-w-md rounded-xl border border-slate-300 bg-white p-6 text-center shadow">
        <WifiOff className="mx-auto size-10 text-amber-600" />
        <h1 className="mt-3 text-xl font-semibold">{servidorLocal ? 'Sin conexión con el servidor de la tienda' : 'Sin internet'}</h1>
        <p className="mt-2 text-sm text-slate-600">{texto}</p>
        {url && (
          <a href={url} className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-700 px-4 py-2.5 font-medium text-white hover:bg-emerald-800">
            <Server className="size-4" /> Abrir el servidor de la tienda
          </a>
        )}
        <button type="button" disabled={probando} className="mt-2 w-full rounded-lg border border-slate-300 px-4 py-2 text-sm hover:bg-slate-50 disabled:opacity-60"
          onClick={async () => { setProbando(true); await checkNow(); setProbando(false) }}>
          {probando ? 'Revisando…' : 'Revisar la conexión'}
        </button>
      </div>
    </div>
  )
}
