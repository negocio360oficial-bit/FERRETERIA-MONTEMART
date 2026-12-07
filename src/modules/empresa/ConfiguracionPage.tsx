import { useEffect, useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useActiveCompany } from '@/context/CompanyProvider'
import { supabase } from '@/lib/supabase'
import { friendlyError } from '@/lib/errors'
import { Button, Card, ErrorBox, Field, Input, PageHeader, Select, Spinner, Textarea, Toggle, useToast } from '@/components/ui'

type Settings = {
  currency_symbol: string; currency_decimals: number; rounding_mode: string; rounding_increment: number
  default_tax_rate: number; prices_include_tax: boolean; allow_negative_stock: boolean; allow_sales_without_shift: boolean
  require_customer_for_credit: boolean; timezone: string; ticket_header: string | null; ticket_footer: string | null
  ticket_width_mm: number; fiscal_notes: string | null
}

export default function ConfiguracionPage() {
  const { companyId, can } = useActiveCompany()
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
        prices_include_tax: s.prices_include_tax, allow_negative_stock: s.allow_negative_stock,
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
          <Card title="Impuestos">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Tasa de impuesto por defecto (%)" hint="IVA Nicaragua: 15%">{(id) => <Input id={id} type="number" step="0.001" min={0} max={100} value={f.default_tax_rate} onChange={set('default_tax_rate')} />}</Field>
              <div className="flex items-end pb-2"><Toggle label="Los precios de venta incluyen impuesto" checked={f.prices_include_tax} onChange={(v) => setF({ ...f, prices_include_tax: v })} /></div>
              <Field label="Notas fiscales" className="sm:col-span-2" hint="Los comprobantes internos no equivalen a facturas fiscales autorizadas por la DGI">{(id) => <Textarea id={id} value={f.fiscal_notes ?? ''} onChange={set('fiscal_notes')} />}</Field>
            </div>
          </Card>
          <Card title="Reglas operativas (candados)">
            <div className="flex flex-col gap-3">
              <Toggle label="Permitir existencias negativas" checked={f.allow_negative_stock} onChange={(v) => setF({ ...f, allow_negative_stock: v })} />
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
    </>
  )
}
