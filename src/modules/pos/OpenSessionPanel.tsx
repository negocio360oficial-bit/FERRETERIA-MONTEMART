import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Lock } from 'lucide-react'
import { useActiveCompany } from '@/context/CompanyProvider'
import { isolatedClient, revokeSession, supabase } from '@/lib/supabase'
import { servidorLocal } from '@/lib/servidor'
import { assertRpcOk, friendlyError } from '@/lib/errors'
import { loginToEmail } from '@/lib/usuario'
import { useAuth } from '@/auth/AuthProvider'
import { Button, Card, ErrorBox, Field, Input, Select, Spinner } from '@/components/ui'
import { usdReady, usePosSettings } from './api'

/**
 * Apertura de turno: caja, fondo inicial y el usuario y la contraseña del cajero.
 * Las credenciales se comprueban en Supabase Auth con un cliente aislado y el turno
 * se abre CON LA SESIÓN DEL CAJERO (el servidor valida su permiso y su sucursal).
 * Si quien abre es otra persona, el equipo pasa a la sesión del cajero y la sesión
 * anterior se cierra en el servidor.
 */
export function OpenSessionPanel({ onOpened }: { onOpened: () => void }) {
  const { companyId, branch } = useActiveCompany()
  const { session } = useAuth()
  const [usuario, setUsuario] = useState('')
  const [clave, setClave] = useState('')
  const settings = usePosSettings(companyId)
  const withUsd = usdReady(settings.data)
  const [reg, setReg] = useState('')
  const [amount, setAmount] = useState('0')
  const [usd, setUsd] = useState('0')
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const regs = useQuery({
    queryKey: ['pos_registers', branch?.id],
    enabled: !!branch,
    queryFn: async () => {
      const [r, s] = await Promise.all([
        supabase.from('registers').select('id,code,name,sync_node_id,sync_node_name').eq('branch_id', branch!.id).eq('status', 'activo').order('code'),
        supabase.from('cash_sessions').select('register_id').eq('branch_id', branch!.id).eq('status', 'abierto'),
      ])
      if (r.error) throw r.error
      const busyIds = new Set((s.data ?? []).map((x) => x.register_id))
      // Varias computadoras: cada caja se trabaja en la computadora donde se abrió su primer turno.
      const aqui = servidorLocal?.nodoId
      return (r.data ?? []).map((x) => ({ ...x, busy: busyIds.has(x.id), otra: !!aqui && !!x.sync_node_id && x.sync_node_id !== aqui ? (x.sync_node_name || 'otra') : null }))
    },
  })
  async function open() {
    const n = Number(amount.replace(',', '.'))
    if (!reg) return setErr('Seleccione la caja')
    if (!Number.isFinite(n) || n < 0) return setErr('Fondo inicial no válido')
    const u = withUsd ? Number(usd.replace(',', '.')) : 0
    if (!Number.isFinite(u) || u < 0) return setErr('Fondo en dólares no válido')
    if (!usuario.trim() || !clave) return setErr('Escriba el usuario y la contraseña del cajero')
    setBusy(true); setErr(null)
    const c = isolatedClient()
    try {
      const { data: signed, error: authErr } = await c.auth.signInWithPassword({ email: loginToEmail(usuario), password: clave })
      if (authErr || !signed.session) {
        setErr(authErr?.status === 400 || !signed.session ? 'Usuario o contraseña del cajero incorrectos' : friendlyError(authErr))
        return
      }
      try {
        const { data, error } = await c.rpc('open_cash_session', { p_register: reg, p_opening_amount: n, p_opening_usd: u })
        if (error) throw error
        assertRpcOk(data)
      } catch (e) {
        await c.auth.signOut({ scope: 'local' })
        setErr(friendlyError(e))
        return
      }
      if (signed.user.id === session?.user.id) {
        await c.auth.signOut({ scope: 'local' }) // la misma persona: se queda con su sesión
        onOpened()
        return
      }
      // Otra persona: el equipo queda con la sesión del cajero dueño del turno.
      const previous = session?.access_token
      const { error: swErr } = await supabase.auth.setSession({ access_token: signed.session.access_token, refresh_token: signed.session.refresh_token })
      if (swErr) throw swErr
      if (previous) await revokeSession(previous)
    } catch (e) {
      setErr(friendlyError(e))
    } finally {
      setBusy(false); setClave('')
    }
  }
  return (
    <Card title="Abrir turno de caja" className="mx-auto mt-10 max-w-md">
      <ErrorBox error={err} />
      {regs.isLoading ? <Spinner /> : (
        <div className="flex flex-col gap-3">
          <Field label="Caja">{(id) => (
            <Select id={id} value={reg} onChange={(e) => setReg(e.target.value)}>
              <option value="">Seleccione…</option>
              {regs.data?.map((r) => <option key={r.id} value={r.id} disabled={r.busy || !!r.otra}>{r.code} · {r.name}{r.otra ? ` (en la computadora «${r.otra}»)` : r.busy ? ' (turno abierto)' : ''}</option>)}
            </Select>
          )}</Field>
          <Field label="Fondo inicial en córdobas (C$)">{(id) => <Input id={id} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} onFocus={(e) => e.target.select()} />}</Field>
          {withUsd && (
            <Field label="Fondo inicial en dólares (US$)" hint="Dólares que ya están en la gaveta al abrir; escriba 0 si no hay">
              {(id) => <Input id={id} inputMode="decimal" value={usd} onChange={(e) => setUsd(e.target.value)} onFocus={(e) => e.target.select()} />}
            </Field>
          )}
          <Field label="Usuario del cajero" hint="El turno queda a nombre de quien escriba aquí su usuario (o correo) y contraseña">
            {(id) => <Input id={id} value={usuario} autoComplete="off" autoCapitalize="none" spellCheck={false} onChange={(e) => setUsuario(e.target.value.replace(/\s/g, '').toLowerCase())} />}
          </Field>
          <Field label="Contraseña del cajero">
            {(id) => <Input id={id} type="password" value={clave} autoComplete="new-password" onChange={(e) => setClave(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void open() }} />}
          </Field>
          <Button loading={busy} icon={<Lock className="size-4" />} onClick={() => void open()}>Abrir turno</Button>
        </div>
      )}
    </Card>
  )
}
