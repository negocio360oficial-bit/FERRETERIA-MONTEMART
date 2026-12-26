// Pantallas de la copia local: tarjeta para activarla en Configuración y aviso arriba
// cuando se trabaja sin internet (o hay operaciones esperando para enviarse).
import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { CloudOff, HardDrive, RefreshCw } from 'lucide-react'
import { useAuth } from '@/auth/AuthProvider'
import { useActiveCompany, useCompany } from '@/context/CompanyProvider'
import { Button, Card, ErrorBox, Field, Input, useConfirm, useToast } from '@/components/ui'
import { friendlyError } from '@/lib/errors'
import { formatDateTime } from '@/lib/money'
import { isolatedClient, revokeSession, supabase } from '@/lib/supabase'
import { useOnline } from '@/modules/offline/connectivity'
import { isProgramaLiviano } from '@/lib/desktop'
import { LIMITE_DIAS_SIN_INTERNET } from './sesiones'
import { activacion, activarCopia, desactivarCopia, sincronizarYa, useCopiaLocal } from './servicio'
import { rpc } from '@/modules/pos/api'

const dias = (desde: string | null | undefined) => (desde ? (Date.now() - new Date(desde).getTime()) / 86_400_000 : 0)

export function CopiaLocalCard({ className }: { className?: string }) {
  const { can, companyId, timezone } = useActiveCompany()
  const { user } = useAuth()
  const online = useOnline()
  const copia = useCopiaLocal()
  const toast = useToast()
  const act = activacion()
  const [nombre, setNombre] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const [quitando, setQuitando] = useState(false)
  const confirmar = useConfirm()
  const st = copia.local

  async function activar(e: FormEvent) {
    e.preventDefault()
    setError(null)
    setBusy(true)
    try {
      // Se confirma la contraseña con la nube: queda guardada (solo su huella) para entrar sin internet.
      const email = user?.email ?? ''
      const { data, error: err } = await isolatedClient().auth.signInWithPassword({ email, password })
      if (err || !data.session) throw err ?? new Error('No se pudo confirmar la contraseña')
      try {
        await activarCopia({ sesion: data.session.access_token, refresh: null, empresa: companyId, nombre: nombre.trim(),
          userId: data.session.user.id, email, password })
      } finally {
        void revokeSession(data.session.access_token)
      }
      // La sesión abierta en la app también queda lista para seguir sin internet.
      await supabase.auth.refreshSession()
      setPassword('')
      toast.success('Listo: esta computadora ya puede trabajar sin internet')
    } catch (err) {
      setError(err)
    } finally {
      setBusy(false)
    }
  }

  if (!act) {
    if (!can('empresa.editar')) return null
    return (
      <Card className={className} title={<span className="flex items-center gap-2"><HardDrive className="size-5" /> Trabajar sin internet en esta computadora</span>}>
        <p className="text-sm text-slate-600">
          Al activarlo, esta computadora guarda una copia de los datos de la empresa. Si se va el internet, se sigue trabajando
          con todo el sistema (vender, cobrar, cambiar precios, inventario…) y al volver el internet todo se envía solo.
          Actívelo en cada computadora de la tienda; en celulares no hace falta.
        </p>
        <form onSubmit={activar} className="mt-3 grid gap-3 sm:grid-cols-2">
          <Field label="Nombre de esta computadora" hint="Por ejemplo: Caja 1, Bodega, Oficina">
            {(id) => <Input id={id} required minLength={2} maxLength={40} value={nombre} onChange={(e) => setNombre(e.target.value)} />}
          </Field>
          <Field label="Su contraseña" hint="Para confirmar que es usted">
            {(id) => <Input id={id} type="password" required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />}
          </Field>
          <div className="sm:col-span-2"><ErrorBox error={error ? friendlyError(error) : null} /></div>
          <div className="sm:col-span-2 flex justify-end">
            <Button type="submit" loading={busy} disabled={!online}>{busy ? 'Copiando los datos…' : 'Activar en esta computadora'}</Button>
          </div>
          {!online && <p className="sm:col-span-2 text-sm text-amber-700">Para activarlo hace falta internet.</p>}
        </form>
      </Card>
    )
  }

  return (
    <Card className={className} title={<span className="flex items-center gap-2"><HardDrive className="size-5" /> Esta computadora trabaja sin internet</span>}
      actions={<Button variant="secondary" icon={<RefreshCw className="size-4" />} disabled={!online || !copia.lista} onClick={() => void sincronizarYa()}>Poner al día ahora</Button>}>
      {copia.abriendo && <p className="text-sm text-slate-600">Abriendo la copia de esta computadora…</p>}
      {copia.error && <ErrorBox error={copia.error} />}
      {st && (
        <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2" data-testid="estado-copia-local">
          <dt className="text-slate-500">Nombre</dt><dd>{act.nombre}{st.numero ? ` (computadora n.º ${st.numero})` : ''}</dd>
          <dt className="text-slate-500">Última vez al día con la nube</dt><dd>{st.ultimo_ok ? formatDateTime(st.ultimo_ok, timezone) : 'Nunca'}</dd>
          <dt className="text-slate-500">Operaciones por enviar</dt><dd data-testid="copia-pendientes">{st.pendientes}</dd>
          {st.errores > 0 && <><dt className="text-slate-500">Rechazadas por la nube</dt><dd className="text-red-700">{st.errores}</dd></>}
          {st.error && st.error !== 'Sin conexión con la nube' && <><dt className="text-slate-500">Último problema</dt><dd className="text-red-700">{st.error}</dd></>}
        </dl>
      )}
      <p className="mt-3 text-xs text-slate-500">
        Sin internet pueden entrar los usuarios que ya entraron antes en esta computadora, hasta {LIMITE_DIAS_SIN_INTERNET} días
        sin conectarse. No borre los datos del navegador de esta computadora: ahí está la copia.
      </p>
      {can('empresa.editar') && (
        <div className="mt-3 border-t border-slate-100 pt-3">
          <Button variant="ghost" loading={quitando} disabled={!online || !copia.lista || (st?.pendientes ?? 1) > 0}
            title={st && st.pendientes > 0 ? 'Primero deben enviarse las operaciones pendientes' : undefined}
            onClick={async () => {
              if (!(await confirmar({ title: 'Dejar de trabajar sin internet', danger: true, confirmText: 'Desactivar',
                message: 'Esta computadora dejará de guardar la copia y ya no se podrá usar sin internet. Todo lo que hizo ya está en la nube. ¿Desactivar?' }))) return
              setQuitando(true)
              try {
                await desactivarCopia(async (nodo) => { await rpc('sync_node_revoke', { p_node: nodo }) })
              } catch (e) {
                toast.error(friendlyError(e))
                setQuitando(false)
              }
            }}>
            Desactivar en esta computadora
          </Button>
        </div>
      )}
    </Card>
  )
}

/** Franja arriba: sin internet con la copia, o enviando lo pendiente. */
export function CopiaLocalAviso() {
  const online = useOnline()
  const copia = useCopiaLocal()
  if (!copia.activa) return null
  const st = copia.local
  const d = dias(st?.ultimo_ok)
  const quedan = Math.max(0, Math.ceil(LIMITE_DIAS_SIN_INTERNET - d))
  if (online && !(st && st.pendientes > 0) && d < LIMITE_DIAS_SIN_INTERNET - 2) return null
  return (
    <div role="status" data-testid="aviso-copia-local" className={`no-print flex shrink-0 flex-wrap items-center gap-2 border-b px-3 py-1.5 text-xs ${online ? 'border-sky-200 bg-sky-50 text-sky-900' : 'border-amber-300 bg-amber-50 text-amber-900'}`}>
      {online ? <RefreshCw className="size-4 shrink-0" /> : <CloudOff className="size-4 shrink-0" />}
      <span className="flex-1">
        {online
          ? (st && st.pendientes > 0 ? `Enviando a la nube lo hecho sin internet (${st.pendientes} operaciones)…` : 'Conectado.')
          : `Sin internet: se trabaja con la copia de esta computadora. Todo se envía solo al volver el internet${st && st.pendientes > 0 ? ` (${st.pendientes} operaciones por enviar)` : ''}.`}
        {d >= LIMITE_DIAS_SIN_INTERNET - 2 && (
          <strong className="ml-1 text-red-700" data-testid="aviso-limite-sin-internet">
            {quedan > 0 ? `Conecte esta computadora a internet: en ${quedan} día(s) ya no se podrá iniciar sesión sin internet.` : 'Ya no se puede iniciar sesión sin internet: conecte esta computadora.'}
          </strong>
        )}
      </span>
    </div>
  )
}

/** En la barra de abajo, para todos: si esta computadora puede trabajar sin internet y qué falta enviar. */
export function CopiaLocalPie() {
  const copia = useCopiaLocal()
  if (!copia.activa) return null
  const st = copia.local
  const texto = copia.error ? 'Copia sin internet con problema'
    : !copia.lista || !st?.copia_inicial ? 'Preparando la copia sin internet…'
    : st.pendientes > 0 ? `${st.pendientes} por enviar a la nube`
    : 'Lista para trabajar sin internet'
  return (
    <span data-testid="copia-local-pie" data-pendientes={copia.lista && st ? st.pendientes : ''}
      className={`flex items-center gap-1 ${copia.error ? 'font-semibold text-red-600' : st && st.pendientes > 0 ? 'text-amber-700' : 'text-emerald-700'}`}
      title={st?.ultimo_ok ? `Al día con la nube: ${new Date(st.ultimo_ok).toLocaleString('es-NI')}` : copia.error ?? undefined}>
      <HardDrive className="size-3" /> {texto}
    </span>
  )
}

/** En el programa de Windows, mientras esta computadora no trabaje sin internet: cómo activarlo. */
export function ActivarCopiaAviso() {
  const copia = useCopiaLocal()
  const { company, can } = useCompany()
  if (!isProgramaLiviano() || copia.activa || !company) return null
  return (
    <div role="status" data-testid="aviso-activar-copia" className="no-print flex shrink-0 flex-wrap items-center gap-2 border-b border-sky-200 bg-sky-50 px-3 py-1.5 text-xs text-sky-900">
      <HardDrive className="size-4 shrink-0" />
      <span className="flex-1">
        Esta computadora todavía no trabaja sin internet.{' '}
        {can('empresa.editar') ? 'Actívelo una vez y seguirá trabajando aunque se vaya el internet.' : 'Pida a la dueña o a un administrador que lo active en Configuración.'}
      </span>
      {can('empresa.editar') && <Link to="/configuracion" className="font-semibold text-sky-800 underline">Activar ahora</Link>}
    </div>
  )
}
