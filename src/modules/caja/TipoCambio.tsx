import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useActiveCompany } from '@/context/CompanyProvider'
import { friendlyError } from '@/lib/errors'
import { formatDateTime } from '@/lib/money'
import { Button, Card, Field, Input, useToast } from '@/components/ui'
import { rateIsStale, rpc, usePosSettings } from '@/modules/pos/api'

/**
 * Tipo de cambio del dólar: lo ve quien cobra y lo actualiza quien tenga «caja.tipo_cambio» o «configuracion.editar»
 * (el servidor vuelve a comprobar el permiso y registra el cambio en la bitácora).
 */
export function TipoCambioCard({ className }: { className?: string }) {
  const { companyId, can, money, timezone } = useActiveCompany()
  const settings = usePosSettings(companyId)
  const qc = useQueryClient()
  const toast = useToast()
  const [rate, setRate] = useState('')
  const [now] = useState(() => new Date())
  const save = useMutation({
    mutationFn: async () => {
      const n = Number(rate.replace(',', '.'))
      if (!Number.isFinite(n) || n < 1) throw new Error('Escriba el tipo de cambio, por ejemplo 36.62')
      await rpc('set_exchange_rate', { p_company: companyId, p_rate: n })
    },
    onSuccess: async () => {
      toast.success('Tipo de cambio actualizado')
      setRate('')
      await qc.invalidateQueries({ queryKey: ['pos_settings'] })
      await qc.invalidateQueries({ queryKey: ['company_settings_full'] })
    },
    onError: (e) => toast.error(friendlyError(e)),
  })
  const s = settings.data
  if (!s || !(s.usd_enabled || can('configuracion.editar'))) return null
  const editable = can(['caja.tipo_cambio', 'configuracion.editar'])
  const stale = rateIsStale(s.usd_rate_updated_at, timezone, now)
  return (
    <Card title="Tipo de cambio del dólar" className={className}>
      <div className="flex flex-wrap items-end gap-4">
        <div className="text-sm">
          <p>Vigente: <b className="text-lg">{s.usd_rate ? `${money.symbol} ${Number(s.usd_rate).toFixed(4)} por US$1` : 'sin definir'}</b></p>
          {s.usd_rate_updated_at && <p className={`text-xs ${stale ? 'font-medium text-amber-700' : 'text-slate-500'}`}>Actualizado {formatDateTime(s.usd_rate_updated_at, timezone)}{stale ? ' · no es de hoy' : ''}</p>}
          {!s.usd_enabled && <p className="text-xs text-slate-500">El cobro en dólares está apagado (Configuración → Dólares).</p>}
        </div>
        {editable && (
          <>
            <Field label="Nuevo tipo de cambio" hint="Córdobas por cada dólar, ej. 36.62">{(id) => <Input id={id} inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && save.mutate()} />}</Field>
            <Button loading={save.isPending} onClick={() => save.mutate()}>Actualizar</Button>
          </>
        )}
      </div>
    </Card>
  )
}
