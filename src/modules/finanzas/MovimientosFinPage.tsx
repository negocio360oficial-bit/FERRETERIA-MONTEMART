import { useState } from 'react'
import { newUuid } from '@/lib/uuid'
import { useQueryClient } from '@tanstack/react-query'
import { Ban, Plus, Tags } from 'lucide-react'
import { useActiveCompany } from '@/context/CompanyProvider'
import { friendlyError } from '@/lib/errors'
import { addMoney, formatDate, formatMoney, roundMoney } from '@/lib/money'
import { Badge, Button, Card, DataTable, ErrorBox, Field, Input, Modal, PageHeader, Select, Spinner, Textarea, Toggle, useToast } from '@/components/ui'
import { rpc, usePaymentMethods } from '@/modules/pos/api'
import { useSuppliers } from '@/modules/inventario/api'
import { monthStart, todayIn, useFinCategories, useFinEntries, type FinCategory, type FinEntry, type FinKind } from './api'

const TEXT = {
  gasto: { title: 'Gastos generales', subtitle: 'Pagos de operación: alquiler, servicios, salarios, fletes…', one: 'gasto', perm: 'gastos.registrar' },
  ingreso: { title: 'Ingresos generales', subtitle: 'Dinero que entra fuera de las ventas: aportes, préstamos, intereses…', one: 'ingreso', perm: 'ingresos.registrar' },
} as const

/** Gastos o ingresos generales: registro, consulta por periodo y anulación. */
export default function MovimientosFinPage({ kind }: { kind: FinKind }) {
  const { companyId, money, can, timezone } = useActiveCompany()
  const today = todayIn(timezone)
  const [from, setFrom] = useState(monthStart(today))
  const [to, setTo] = useState(today)
  const [category, setCategory] = useState('')
  const [status, setStatus] = useState('aplicado')
  const [adding, setAdding] = useState(false)
  const [cats, setCats] = useState(false)
  const [voiding, setVoiding] = useState<FinEntry | null>(null)
  const categories = useFinCategories(companyId, kind)
  const q = useFinEntries(companyId, kind, { from, to, category, status })
  const t = TEXT[kind]
  const total = addMoney((q.data ?? []).filter((r) => r.status === 'aplicado').map((r) => Number(r.amount)))

  return (
    <>
      <PageHeader title={t.title} subtitle={t.subtitle}
        actions={can(t.perm) && <div className="flex gap-2">
          <Button variant="secondary" icon={<Tags className="size-4" />} onClick={() => setCats(true)}>Categorías</Button>
          <Button icon={<Plus className="size-4" />} onClick={() => setAdding(true)}>Registrar {t.one}</Button>
        </div>} />
      <Card>
        <div className="mb-3 flex flex-wrap items-end gap-3">
          <Field label="Desde">{(i) => <Input id={i} type="date" value={from} onChange={(e) => setFrom(e.target.value)} />}</Field>
          <Field label="Hasta">{(i) => <Input id={i} type="date" value={to} onChange={(e) => setTo(e.target.value)} />}</Field>
          <Select aria-label="Categoría" className="max-w-56" value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="">Todas las categorías</option>
            {categories.data?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
          <Select aria-label="Estado" className="max-w-40" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="aplicado">Aplicados</option><option value="anulado">Anulados</option><option value="">Todos</option>
          </Select>
          <p className="ml-auto text-sm">Total del periodo: <b className="text-lg">{formatMoney(total, money)}</b></p>
        </div>
        {q.isLoading ? <Spinner /> : q.error ? <ErrorBox error={friendlyError(q.error)} /> : (
          <DataTable rows={q.data ?? []} rowKey={(r) => r.id} empty={`No hay ${kind === 'gasto' ? 'gastos' : 'ingresos'} en el periodo`}
            actions={can('finanzas.anular') ? (r) => r.status === 'aplicado' && (
              <Button variant="ghost" className="min-h-8! py-1!" aria-label="Anular" icon={<Ban className="size-4 text-red-600" />} onClick={() => setVoiding(r)} />
            ) : undefined}
            columns={[
              { key: 'n', header: 'Número', cell: (r) => <b className="font-mono">{r.number}</b> },
              { key: 'f', header: 'Fecha', cell: (r) => formatDate(r.entry_date) },
              { key: 'c', header: 'Categoría', cell: (r) => r.finance_categories?.name },
              { key: 'd', header: 'Descripción', cell: (r) => <>{r.description}{r.counterpart && <span className="block text-xs text-slate-500">{r.counterpart}</span>}</> },
              { key: 'm', header: 'Forma de pago', cell: (r) => <>{r.payment_methods?.name}{r.reference && <span className="text-xs text-slate-500"> · {r.reference}</span>}{r.session_id && <span className="ml-1"><Badge tone="amber">Caja</Badge></span>}</> },
              { key: 'a', header: 'Monto', cell: (r) => <b>{formatMoney(r.amount, money)}</b> },
              { key: 's', header: 'Estado', cell: (r) => r.status === 'anulado' ? <span title={r.void_reason ?? ''}><Badge tone="slate">Anulado</Badge></span> : <Badge tone="green">Aplicado</Badge> },
            ]} />
        )}
      </Card>
      {adding && <EntryModal kind={kind} categories={(categories.data ?? []).filter((c) => c.status === 'activo')} onClose={() => setAdding(false)} />}
      {cats && <CategoriesModal kind={kind} list={categories.data ?? []} onClose={() => setCats(false)} />}
      {voiding && <VoidModal entry={voiding} onClose={() => setVoiding(null)} />}
    </>
  )
}

function EntryModal({ kind, categories, onClose }: { kind: FinKind; categories: FinCategory[]; onClose: () => void }) {
  const { companyId, branch, money, timezone } = useActiveCompany()
  const qc = useQueryClient()
  const toast = useToast()
  const methods = usePaymentMethods(companyId)
  const suppliers = useSuppliers(companyId, kind === 'gasto')
  const [requestId] = useState(() => newUuid())
  const [category, setCategory] = useState('')
  const [amount, setAmount] = useState('')
  const [date, setDate] = useState(todayIn(timezone))
  const [description, setDescription] = useState('')
  const [counterpart, setCounterpart] = useState('')
  const [supplier, setSupplier] = useState('')
  const [methodId, setMethodId] = useState('')
  const [reference, setReference] = useState('')
  const [fromRegister, setFromRegister] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const list = (methods.data ?? []).filter((m) => m.status === 'activo' && m.kind !== 'credito')
  const method = list.find((m) => m.id === methodId) ?? list.find((m) => m.kind === 'efectivo') ?? list[0]
  const value = roundMoney(Number(amount.replace(',', '.')) || 0)

  async function save() {
    if (!category) return setErr('Seleccione la categoría')
    if (value <= 0) return setErr('Indique el monto')
    if (description.trim().length < 3) return setErr('Indique la descripción')
    if (!method) return setErr('Seleccione la forma de pago')
    if (method.requires_reference && !reference.trim()) return setErr(`Indique la referencia del pago con ${method.name}`)
    setBusy(true); setErr(null)
    try {
      const r = await rpc<{ number: string }>('register_finance_entry', {
        p_company: companyId,
        p: { kind, category_id: category, amount: value, entry_date: date, description: description.trim(), counterpart: counterpart.trim() || null,
          supplier_id: supplier || null, method_id: method.id, reference: reference.trim() || null, from_register: method.kind === 'efectivo' && fromRegister,
          branch_id: branch?.id ?? null, client_request_id: requestId },
      })
      toast.success(`${kind === 'gasto' ? 'Gasto' : 'Ingreso'} ${r.number} registrado`)
      for (const k of ['finance_entries', 'cash_flow', 'open_sessions']) void qc.invalidateQueries({ queryKey: [k] })
      onClose()
    } catch (e) { setErr(friendlyError(e)) } finally { setBusy(false) }
  }

  return (
    <Modal open title={kind === 'gasto' ? 'Registrar gasto' : 'Registrar ingreso'} onClose={onClose}
      footer={<><Button variant="secondary" onClick={onClose}>Cancelar</Button><Button variant="success" loading={busy} onClick={() => void save()}>Guardar</Button></>}>
      {methods.isLoading ? <Spinner /> : (
        <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); void save() }}>
          <ErrorBox error={err} />
          <Field label="Categoría">{(i) => (
            <Select id={i} value={category} onChange={(e) => setCategory(e.target.value)}>
              <option value="">Seleccione…</option>
              {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </Select>
          )}</Field>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Monto">{(i) => <Input id={i} autoFocus inputMode="decimal" placeholder="0.00" value={amount} onChange={(e) => setAmount(e.target.value)} />}</Field>
            <Field label="Fecha">{(i) => <Input id={i} type="date" value={date} disabled={fromRegister} onChange={(e) => setDate(e.target.value)} />}</Field>
          </div>
          <Field label="Descripción">{(i) => <Input id={i} maxLength={300} value={description} onChange={(e) => setDescription(e.target.value)} />}</Field>
          {kind === 'gasto' && <Field label="Proveedor (opcional)">{(i) => (
            <Select id={i} value={supplier} onChange={(e) => setSupplier(e.target.value)}>
              <option value="">Ninguno</option>
              {suppliers.data?.filter((s) => s.status === 'activo').map((s) => <option key={s.id} value={s.id}>{s.trade_name}</option>)}
            </Select>
          )}</Field>}
          <Field label={kind === 'gasto' ? 'Pagado a' : 'Recibido de'}>{(i) => <Input id={i} maxLength={120} value={counterpart} onChange={(e) => setCounterpart(e.target.value)} />}</Field>
          <Field label="Forma de pago">{(i) => (
            <Select id={i} value={method?.id ?? ''} onChange={(e) => setMethodId(e.target.value)}>
              {list.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </Select>
          )}</Field>
          {method?.requires_reference && <Field label="Referencia">{(i) => <Input id={i} value={reference} onChange={(e) => setReference(e.target.value)} />}</Field>}
          {method?.kind === 'efectivo' && (
            <Toggle checked={fromRegister} onChange={(v) => { setFromRegister(v); if (v) setDate(todayIn(timezone)) }}
              label={kind === 'gasto' ? 'Se paga con el efectivo de mi caja (turno abierto)' : 'El efectivo entra a mi caja (turno abierto)'} />
          )}
          {value > 0 && <p className="text-right text-sm">Total: <b>{formatMoney(value, money)}</b></p>}
        </form>
      )}
    </Modal>
  )
}

function CategoriesModal({ kind, list, onClose }: { kind: FinKind; list: FinCategory[]; onClose: () => void }) {
  const { companyId } = useActiveCompany()
  const qc = useQueryClient()
  const toast = useToast()
  const [name, setName] = useState('')
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  async function save(p: { id?: string; name: string; status: string }) {
    setBusy(true); setErr(null)
    try {
      await rpc('save_finance_category', { p_company: companyId, p: { kind, ...p } })
      void qc.invalidateQueries({ queryKey: ['finance_categories'] })
      if (!p.id) { setName(''); toast.success('Categoría agregada') }
    } catch (e) { setErr(friendlyError(e)) } finally { setBusy(false) }
  }
  return (
    <Modal open title={`Categorías de ${kind === 'gasto' ? 'gastos' : 'ingresos'}`} onClose={onClose}>
      <form className="mb-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); if (name.trim().length >= 2) void save({ name: name.trim(), status: 'activo' }) }}>
        <Input aria-label="Nueva categoría" placeholder="Nueva categoría" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
        <Button type="submit" loading={busy} disabled={name.trim().length < 2}>Agregar</Button>
      </form>
      <ErrorBox error={err} />
      <ul className="divide-y divide-slate-100">
        {list.map((c) => (
          <li key={c.id} className="flex items-center justify-between py-2 text-sm">
            <span className={c.status === 'inactivo' ? 'text-slate-400 line-through' : ''}>{c.name}</span>
            <Toggle checked={c.status === 'activo'} disabled={busy} onChange={(v) => void save({ id: c.id, name: c.name, status: v ? 'activo' : 'inactivo' })} label={c.status === 'activo' ? 'Activa' : 'Inactiva'} />
          </li>
        ))}
      </ul>
    </Modal>
  )
}

function VoidModal({ entry, onClose }: { entry: FinEntry; onClose: () => void }) {
  const qc = useQueryClient()
  const toast = useToast()
  const [reason, setReason] = useState('')
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  async function save() {
    if (reason.trim().length < 5) return setErr('Indique el motivo de la anulación')
    setBusy(true); setErr(null)
    try {
      await rpc('void_finance_entry', { p_entry: entry.id, p_reason: reason.trim() })
      toast.success(`${entry.number} anulado`)
      for (const k of ['finance_entries', 'cash_flow', 'open_sessions']) void qc.invalidateQueries({ queryKey: [k] })
      onClose()
    } catch (e) { setErr(friendlyError(e)) } finally { setBusy(false) }
  }
  return (
    <Modal open title={`Anular ${entry.number}`} onClose={onClose}
      footer={<><Button variant="secondary" onClick={onClose}>Volver</Button><Button variant="danger" loading={busy} onClick={() => void save()}>Anular</Button></>}>
      <div className="flex flex-col gap-3">
        {entry.session_id && <p className="text-sm">Este movimiento fue de caja: solo se anula con el turno todavía abierto.</p>}
        <ErrorBox error={err} />
        <Field label="Motivo">{(i) => <Textarea id={i} rows={2} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />}</Field>
      </div>
    </Modal>
  )
}
