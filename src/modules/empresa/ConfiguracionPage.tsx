import { useEffect, useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useActiveCompany } from '@/context/CompanyProvider'
import { supabase } from '@/lib/supabase'
import { friendlyError } from '@/lib/errors'
import { TipoCambioCard } from '@/modules/caja/TipoCambio'
import { ServidorTiendaCard } from '@/modules/empresa/ServidorTienda'
import { AvisosSyncCard } from '@/modules/empresa/AvisosSync'
import { CopiaLocalCard } from '@/modules/local/CopiaLocal'
import { Button, Card, ErrorBox, Field, Input, PageHeader, Select, Spinner, Textarea, Toggle, useToast } from '@/components/ui'

type Settings = {
  currency_symbol: string; currency_decimals: number; rounding_mode: string; rounding_increment: number
  default_tax_rate: number; prices_include_tax: boolean; allow_negative_stock: boolean; allow_sales_without_shift: boolean
  require_customer_for_credit: boolean; timezone: string; ticket_header: string | null; ticket_footer: string | null
  ticket_width_mm: number; fiscal_notes: string | null
  tax_mode: 'siempre' | 'opcional' | 'nunca'; tax_default_on: boolean
  usd_enabled: boolean; usd_rate: number | null; usd_rate_updated_at: string | null
  credit_default_days: number; credit_default_limit: number; credit_block_overdue: boolean; credit_grace_days: number
}

const TAX_HELP: Record<string, string> = {
  opcional: 'En caja aparece la casilla «Cobrar IVA» y el cajero la marca cuando el cliente pide la factura con IVA.',
  siempre: 'Todas las ventas calculan IVA según la tasa de cada producto.',
  nunca: 'Ninguna venta calcula IVA; el precio de venta es el total.',
}

export default function ConfiguracionPage() {
  const { companyId, can, money } = useActiveCompany()
  const qc = useQueryClient()
  const toast = useToast()
  const editable = can('configuracion.editar')
  const q = useQuery({
    queryKey: ['company_settings_full', companyId],
    queryFn: async () => {
      const { data, error } = await supabase.from('company_settings').select('*').eq('company_id', companyId).single()
      if (error) throw error
      return data as Settings
    },
  })
  const [f, setF] = useState<Settings | null>(null)
  useEffect(() => { if (q.data) setF(q.data) }, [q.data])

  const save = useMutation({
    mutationFn: async (s: Settings) => {
      const { error } = await supabase.from('company_settings').update({
        currency_symbol: s.currency_symbol, currency_decimals: Number(s.currency_decimals), rounding_mode: s.rounding_mode,
        rounding_increment: Number(s.rounding_increment), default_tax_rate: Number(s.default_tax_rate),
        prices_include_tax: s.prices_include_tax, tax_mode: s.tax_mode, tax_default_on: s.tax_default_on,
        usd_enabled: s.usd_enabled, credit_default_days: Number(s.credit_default_days) || 0, credit_default_limit: Number(s.credit_default_limit) || 0,
        credit_block_overdue: s.credit_block_overdue, credit_grace_days: Number(s.credit_grace_days) || 0,
        allow_sales_without_shift: s.allow_sales_without_shift, require_customer_for_credit: s.require_customer_for_credit,
        timezone: s.timezone, ticket_header: s.ticket_header, ticket_footer: s.ticket_footer,
        ticket_width_mm: Number(s.ticket_width_mm), fiscal_notes: s.fiscal_notes,
      }).eq('company_id', companyId).select('company_id').single()
      if (error) throw error
    },
    onSuccess: async () => {
      toast.success('Configuración guardada')
      await qc.invalidateQueries({ queryKey: ['company_settings'] })
      await qc.invalidateQueries({ queryKey: ['company_settings_full'] })
      await qc.invalidateQueries({ queryKey: ['pos_settings'] })
    },
    onError: (e) => toast.error(friendlyError(e)),
  })

  if (q.isLoading || !f) return <Spinner />
  if (q.error) return <ErrorBox error={friendlyError(q.error)} />
  const set = (k: keyof Settings) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value })

  return (
    <>
      <PageHeader title="Configuración general" subtitle={editable ? 'Los cambios quedan registrados en la bitácora' : 'Solo lectura'} />
      <form onSubmit={(e: FormEvent) => { e.preventDefault(); save.mutate(f) }} className="flex flex-col gap-4">
        <fieldset disabled={!editable} className="flex flex-col gap-4">
          <Card title="Moneda y redondeo">
            <div className="grid gap-4 sm:grid-cols-4">
              <Field label="Símbolo">{(id) => <Input id={id} value={f.currency_symbol} onChange={set('currency_symbol')} />}</Field>
              <Field label="Decimales">{(id) => <Input id={id} type="number" min={0} max={4} value={f.currency_decimals} onChange={set('currency_decimals')} />}</Field>
              <Field label="Regla de redondeo">{(id) => (
                <Select id={id} value={f.rounding_mode} onChange={set('rounding_mode')}>
                  <option value="half_up">Al más cercano (0.5 hacia arriba)</option>
                  <option value="half_even">Bancario</option>
                  <option value="down">Hacia abajo</option>
                  <option value="up">Hacia arriba</option>
                </Select>
              )}</Field>
              <Field label="Incremento" hint="Ej. 0.01, 0.50, 1">{(id) => <Input id={id} type="number" step="0.0001" min="0.0001" value={f.rounding_increment} onChange={set('rounding_increment')} />}</Field>
            </div>
          </Card>
          <Card title="IVA">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="¿Cuándo se cobra el IVA?" className="sm:col-span-2" hint={TAX_HELP[f.tax_mode]}>{(id) => (
                <Select id={id} value={f.tax_mode} onChange={(e) => setF({ ...f, tax_mode: e.target.value as Settings['tax_mode'] })}>
                  <option value="opcional">Opcional: el cajero decide en cada venta</option>
                  <option value="siempre">Siempre: todas las ventas llevan IVA</option>
                  <option value="nunca">Nunca: ninguna venta lleva IVA</option>
                </Select>
              )}</Field>
              {f.tax_mode === 'opcional' && (
                <div className="sm:col-span-2"><Toggle label="La casilla «Cobrar IVA» aparece marcada al empezar cada venta" checked={f.tax_default_on} onChange={(v) => setF({ ...f, tax_default_on: v })} /></div>
              )}
              <Field label="Tasa de impuesto por defecto (%)" hint="IVA Nicaragua: 15%">{(id) => <Input id={id} type="number" step="0.001" min={0} max={100} value={f.default_tax_rate} onChange={set('default_tax_rate')} />}</Field>
              <div className="flex flex-col justify-end pb-2">
                <Toggle label="Los precios de venta ya incluyen el IVA" checked={f.prices_include_tax} onChange={(v) => setF({ ...f, prices_include_tax: v })} />
                <p className="mt-1 text-xs text-slate-500">
                  {f.prices_include_tax ? 'Ej.: producto de C$ 115 → con IVA cobra C$ 115 (C$ 15 son IVA); sin IVA cobra C$ 115.' : 'Ej.: producto de C$ 100 → con IVA cobra C$ 115; sin IVA cobra C$ 100.'}
                </p>
              </div>
              <Field label="Notas fiscales" className="sm:col-span-2" hint="Los comprobantes internos no equivalen a facturas fiscales autorizadas por la DGI">{(id) => <Textarea id={id} value={f.fiscal_notes ?? ''} onChange={set('fiscal_notes')} />}</Field>
            </div>
          </Card>
          <Card title="Dólares">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <Toggle label="Aceptar pagos en dólares en caja" checked={f.usd_enabled} onChange={(v) => setF({ ...f, usd_enabled: v })} />
                <p className="mt-1 text-xs text-slate-500">
                  El cajero escribe los dólares que recibe y el sistema los convierte con el tipo de cambio. El cambio se entrega siempre en córdobas.
                  La caja lleva dos cuentas (córdobas y dólares) y al cerrar se cuentan por separado, así no hay descuadres por el tipo de cambio.
                  Los abonos, apartados y pagos a proveedores se registran en córdobas.
                </p>
              </div>
            </div>
          </Card>
          <Card title="Crédito a clientes">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Días de crédito para clientes nuevos" hint="Plazo que se propone al crear un cliente; cada cliente puede tener el suyo">{(id) => <Input id={id} type="number" min={0} max={365} value={f.credit_default_days} onChange={set('credit_default_days')} />}</Field>
              <Field label={`Límite de crédito para clientes nuevos (${money.symbol})`} hint="0 = sin crédito hasta que se le asigne un límite">{(id) => <Input id={id} type="number" min={0} step="0.01" value={f.credit_default_limit} onChange={set('credit_default_limit')} />}</Field>
              <div className="sm:col-span-2">
                <Toggle label="No dar más crédito a clientes con facturas vencidas" checked={f.credit_block_overdue} onChange={(v) => setF({ ...f, credit_block_overdue: v })} />
                <p className="mt-1 text-xs text-slate-500">Al contado siempre pueden comprar. Un supervisor (permiso «autorizar exceso de crédito») puede hacer la excepción y queda en la bitácora.</p>
              </div>
              {f.credit_block_overdue && (
                <Field label="Días de gracia después del vencimiento" hint="Ej.: 5 = se bloquea a partir del sexto día de atraso">{(id) => <Input id={id} type="number" min={0} max={90} value={f.credit_grace_days} onChange={set('credit_grace_days')} />}</Field>
              )}
            </div>
          </Card>
          <Card title="Reglas operativas (candados)">
            <div className="flex flex-col gap-3">
              <p className="text-sm text-slate-600">No se vende sin existencia: el sistema no deja vender ni sacar más de lo que hay en bodega.</p>
              <Toggle label="Permitir ventas sin turno de caja abierto" checked={f.allow_sales_without_shift} onChange={(v) => setF({ ...f, allow_sales_without_shift: v })} />
              <Toggle label="Exigir cliente registrado en ventas a crédito" checked={f.require_customer_for_credit} onChange={(v) => setF({ ...f, require_customer_for_credit: v })} />
            </div>
          </Card>
          <Card title="Impresión de tickets">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Ancho del ticket">{(id) => (
                <Select id={id} value={f.ticket_width_mm} onChange={set('ticket_width_mm')}>
                  <option value={80}>80 mm</option><option value={58}>58 mm</option>
                </Select>
              )}</Field>
              <Field label="Zona horaria">{(id) => <Input id={id} value={f.timezone} onChange={set('timezone')} />}</Field>
              <Field label="Encabezado">{(id) => <Textarea id={id} value={f.ticket_header ?? ''} onChange={set('ticket_header')} />}</Field>
              <Field label="Pie de ticket">{(id) => <Textarea id={id} value={f.ticket_footer ?? ''} onChange={set('ticket_footer')} />}</Field>
            </div>
          </Card>
        </fieldset>
        {editable && <div className="flex justify-end"><Button type="submit" loading={save.isPending}>Guardar configuración</Button></div>}
      </form>
      <TipoCambioCard className="mt-4" />
      <CopiaLocalCard className="mt-4" />
      <ServidorTiendaCard className="mt-4" />
      <AvisosSyncCard className="mt-4" />
    </>
  )
}
