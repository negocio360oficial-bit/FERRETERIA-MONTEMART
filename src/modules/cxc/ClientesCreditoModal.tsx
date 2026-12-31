import { useMemo, useState } from 'react'
import { ArrowLeft, FileText, HandCoins } from 'lucide-react'
import { useActiveCompany } from '@/context/CompanyProvider'
import { friendlyError } from '@/lib/errors'
import { addMoney, formatDate, formatMoney } from '@/lib/money'
import { Badge, Button, DataTable, ErrorBox, Input, Modal, Spinner } from '@/components/ui'
import { useCustomerCredit } from '@/modules/pos/api'
import { AbonoModal } from './AbonoModal'
import { VoidPaymentModal } from './VoidPaymentModal'
import { EstadoCuenta } from './EstadoCuentaPage'
import { useCartera, useCustomer, useRefrescarCuenta, type CarteraRow, type CustomerPayment } from './api'

/**
 * Clientes a crédito desde el punto de venta (F7): buscar al cliente, ver su estado de cuenta
 * y registrar el abono sin salir de la caja (la venta en curso no se pierde). El abono en
 * efectivo entra al turno abierto de quien lo recibe y sale en su corte.
 */
export function ClientesCreditoModal({ onClose }: { onClose: () => void }) {
  const [cuenta, setCuenta] = useState<string | null>(null)
  const [abono, setAbono] = useState<{ id: string; name: string } | null>(null)
  const [anular, setAnular] = useState<CustomerPayment | null>(null)
  const cartera = useCartera(useActiveCompany().companyId, false)
  const refrescar = useRefrescarCuenta(abono?.id ?? cuenta ?? '')
  const listo = () => { refrescar(); void cartera.refetch() }

  // Un solo cuadro a la vez: Esc cierra el abono y vuelve a la lista o al estado de cuenta.
  if (abono) return <AbonoModal customer={abono} onClose={() => setAbono(null)} onDone={listo} />
  if (anular) return <VoidPaymentModal payment={anular} onClose={() => setAnular(null)} onDone={listo} />
  if (cuenta) return <Cuenta id={cuenta} onBack={() => setCuenta(null)} onClose={onClose} onAbonar={setAbono} onAnular={setAnular} />
  return <Lista q={cartera} onClose={onClose} onCuenta={setCuenta} onAbonar={setAbono} />
}

function Lista({ q, onClose, onCuenta, onAbonar }: {
  q: ReturnType<typeof useCartera>; onClose: () => void; onCuenta: (id: string) => void; onAbonar: (c: { id: string; name: string }) => void
}) {
  const { money, can } = useActiveCompany()
  const [t, setT] = useState('')
  const rows = useMemo(() => {
    const s = t.trim().toLowerCase()
    return (q.data ?? []).filter((r) => !s || r.name.toLowerCase().includes(s) || (r.code ?? '').toLowerCase().includes(s) || (r.phone ?? '').includes(s))
  }, [q.data, t])
  const total = addMoney(rows.map((r) => Number(r.balance ?? 0)))
  return (
    <Modal open size="xl" title="Clientes a crédito" onClose={onClose}
      footer={<Button variant="secondary" onClick={onClose}>Cerrar (Esc)</Button>}>
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <Input autoFocus className="max-w-md" placeholder="Buscar cliente, código o teléfono…" value={t} onChange={(e) => setT(e.target.value)} />
        <p className="ml-auto text-sm">Por cobrar: <b className="text-lg">{formatMoney(total, money)}</b></p>
      </div>
      {q.isLoading ? <Spinner /> : q.error ? <ErrorBox error={friendlyError(q.error)} /> : (
        <DataTable rows={rows} rowKey={(r: CarteraRow) => r.id} onRowClick={(r) => onCuenta(r.id)}
          empty={t ? 'Ningún cliente con crédito coincide con la búsqueda' : 'No hay clientes con crédito. Asigne límite de crédito en Clientes.'}
          actions={(r) => <>
            <Button variant="secondary" className="min-h-8! py-1!" icon={<FileText className="size-4" />} onClick={(e) => { e.stopPropagation(); onCuenta(r.id) }}>Estado de cuenta</Button>
            {can('cxc.abonar') && Number(r.balance) > 0 && (
              <Button variant="success" className="min-h-8! py-1!" icon={<HandCoins className="size-4" />} onClick={(e) => { e.stopPropagation(); onAbonar(r) }}>Abonar</Button>
            )}
          </>}
          columns={[
            { key: 'n', header: 'Cliente', cell: (r) => <><b>{r.name}</b>{r.code && <span className="ml-1 text-xs text-slate-500">{r.code}</span>}</> },
            { key: 'p', header: 'Teléfono', cell: (r) => r.phone },
            { key: 'b', header: 'Saldo', cell: (r) => <b>{formatMoney(r.balance, money)}</b> },
            { key: 'v', header: 'Vencido', cell: (r) => Number(r.overdue) > 0 ? <Badge tone="red">{formatMoney(r.overdue, money)}</Badge> : <span className="text-slate-400">—</span> },
            { key: 'u', header: 'Último abono', cell: (r) => r.last_payment ? formatDate(r.last_payment) : '' },
          ]} />
      )}
    </Modal>
  )
}

function Cuenta({ id, onBack, onClose, onAbonar, onAnular }: {
  id: string; onBack: () => void; onClose: () => void; onAbonar: (c: { id: string; name: string }) => void; onAnular: (p: CustomerPayment) => void
}) {
  const { can } = useActiveCompany()
  const cust = useCustomer(id)
  const credit = useCustomerCredit(id)
  const c = cust.data
  return (
    <Modal open size="xl" title={c ? `Estado de cuenta · ${c.name}` : 'Estado de cuenta'} onClose={onBack}
      footer={<>
        <Button variant="secondary" icon={<ArrowLeft className="size-4" />} onClick={onBack}>Volver a la lista (Esc)</Button>
        <Button variant="secondary" onClick={onClose}>Cerrar</Button>
        {c && can('cxc.abonar') && Number(credit.data?.balance ?? 0) > 0 && (
          <Button variant="success" icon={<HandCoins className="size-4" />} onClick={() => onAbonar(c)}>Registrar abono</Button>
        )}
      </>}>
      {cust.isLoading ? <Spinner /> : cust.error || !c ? <ErrorBox error={friendlyError(cust.error)} /> : <EstadoCuenta id={id} onAnular={onAnular} />}
    </Modal>
  )
}
