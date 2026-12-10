import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Lock } from 'lucide-react'
import { useActiveCompany } from '@/context/CompanyProvider'
import { supabase } from '@/lib/supabase'
import { friendlyError } from '@/lib/errors'
import { Button, Card, ErrorBox, Field, Input, Select, Spinner } from '@/components/ui'
import { rpc, usdReady, usePosSettings } from './api'

/** Apertura de turno: elegir caja de la sucursal y fondo inicial. */
export function OpenSessionPanel({ onOpened }: { onOpened: () => void }) {
  const { companyId, branch, can } = useActiveCompany()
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
        supabase.from('registers').select('id,code,name').eq('branch_id', branch!.id).eq('status', 'activo').order('code'),
        supabase.from('cash_sessions').select('register_id').eq('branch_id', branch!.id).eq('status', 'abierto'),
      ])
      if (r.error) throw r.error
      const busyIds = new Set((s.data ?? []).map((x) => x.register_id))
      return (r.data ?? []).map((x) => ({ ...x, busy: busyIds.has(x.id) }))
    },
  })
  if (!can('caja.abrir')) {
    return <Card className="mx-auto mt-10 max-w-lg"><p>No tiene un turno de caja abierto y su rol no permite abrir turnos. Pida a un cajero o supervisor que abra la caja.</p></Card>
  }
  async function open() {
    const n = Number(amount.replace(',', '.'))
    if (!reg) return setErr('Seleccione la caja')
    if (!Number.isFinite(n) || n < 0) return setErr('Fondo inicial no válido')
    const u = withUsd ? Number(usd.replace(',', '.')) : 0
    if (!Number.isFinite(u) || u < 0) return setErr('Fondo en dólares no válido')
    setBusy(true); setErr(null)
    try { await rpc('open_cash_session', { p_register: reg, p_opening_amount: n, p_opening_usd: u }); onOpened() } catch (e) { setErr(friendlyError(e)) } finally { setBusy(false) }
  }
  return (
    <Card title="Abrir turno de caja" className="mx-auto mt-10 max-w-md">
      <ErrorBox error={err} />
      {regs.isLoading ? <Spinner /> : (
        <div className="flex flex-col gap-3">
          <Field label="Caja">{(id) => (
            <Select id={id} value={reg} onChange={(e) => setReg(e.target.value)}>
              <option value="">Seleccione…</option>
              {regs.data?.map((r) => <option key={r.id} value={r.id} disabled={r.busy}>{r.code} · {r.name}{r.busy ? ' (turno abierto)' : ''}</option>)}
            </Select>
          )}</Field>
          <Field label="Fondo inicial en córdobas (C$)">{(id) => <Input id={id} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} onFocus={(e) => e.target.select()} />}</Field>
          {withUsd && (
            <Field label="Fondo inicial en dólares (US$)" hint="Dólares que ya están en la gaveta al abrir; escriba 0 si no hay">
              {(id) => <Input id={id} inputMode="decimal" value={usd} onChange={(e) => setUsd(e.target.value)} onFocus={(e) => e.target.select()} />}
            </Field>
          )}
          <Button loading={busy} icon={<Lock className="size-4" />} onClick={() => void open()}>Abrir turno</Button>
        </div>
      )}
    </Card>
  )
}
