import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { newUuid } from '@/lib/uuid'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import {
  ArrowDownCircle, ArrowUpCircle, Ban, Calculator, FileText, HandCoins, ImageOff, Lock, PauseCircle, Percent, Printer, Receipt,
  RotateCcw, ScanBarcode, Search, ShoppingBag, ShoppingCart, Tag, Trash2, UserSearch, X,
} from 'lucide-react'
import { ClientesCreditoModal } from '@/modules/cxc/ClientesCreditoModal'
import { useAuth } from '@/auth/AuthProvider'
import { useActiveCompany, useCompany } from '@/context/CompanyProvider'
import { OfflineChip, useKeepSnapshot } from '@/modules/offline/OfflineReady'
import { supabase } from '@/lib/supabase'
import { friendlyError } from '@/lib/errors'
import { formatMoney, roundMoney } from '@/lib/money'
import { productImageUrl } from '@/lib/images'
import { Button, cx, ErrorBox, Field, Input, Modal, Spinner, useConfirm, useToast } from '@/components/ui'
import { formatQty, usePriceLists } from '@/modules/inventario/api'
import {
  applyPromos, cartTotals, emptyCart, lineTotal, nioToUsdCeil, posProducts, rpc, toServerLines, USD, usdReady, useActivePromotions, useDefaultCustomer,
  useMySession, usePosSettings,
  type Cart, type CartLine, type Customer, type PosProduct,
} from './api'
import { OpenSessionPanel } from './OpenSessionPanel'
import { PaymentModal } from './PaymentModal'
import { CustomerModal } from './CustomerModal'
import { CashMovementModal } from './CashMovementModal'
import { printLayaway, printQuotation, printSale } from './ticket'
import { ApartadoModal } from '@/modules/apartados/ApartadoModal'

type Prompt = { title: string; label: string; value: string; onOk: (v: string) => string | null | void; decimals?: boolean }
type LastSale = { id: string; number: string; total: number; paid: number; change: number }

const newKey = () => newUuid()
const num = (s: string) => Number(s.replace(',', '.'))

export default function PosPage() {
  const { companyId, branch, can, money } = useActiveCompany()
  const { user } = useAuth()
  const session = useMySession(companyId, user?.id)
  const { company } = useCompany()
  const ok = !!user && !!session.data && can('pos.vender') && (!branch || session.data.branch_id === branch.id)
  const snapErr = useKeepSnapshot(ok ? {
    companyId, companyName: company?.company_name ?? '', branchId: session.data!.branch_id,
    branchName: company?.branches.find((b) => b.id === session.data!.branch_id)?.name ?? '',
    userId: user!.id, email: user!.email, session: session.data!,
  } : null)
  if (session.isLoading) return <Spinner label="Buscando su turno de caja…" />
  if (session.error) return <ErrorBox error={friendlyError(session.error)} />
  if (!session.data) return <OpenSessionPanel onOpened={() => void session.refetch()} />
  if (branch && session.data.branch_id !== branch.id) {
    return (
      <div className="mx-auto mt-10 max-w-lg rounded-xl border border-amber-300 bg-amber-50 p-5 text-amber-900">
        Su turno abierto (caja {session.data.registers?.code}) pertenece a otra sucursal. Cambie la sucursal activa en la barra superior para vender.
      </div>
    )
  }
  return <Pos sessionId={session.data.id} sessionNumber={session.data.number} registerCode={session.data.registers?.code ?? ''}
    companyId={companyId} branchId={session.data.branch_id} can={can} money={money}
    offline={user ? <OfflineChip userId={user.id} sessionId={session.data.id} error={snapErr} /> : null} />
}

function Pos({ sessionId, sessionNumber, registerCode, companyId, branchId, can, money, offline }: {
  sessionId: string; sessionNumber: number; registerCode: string; companyId: string; branchId: string; offline: ReactNode
  can: (p: string | string[]) => boolean; money: ReturnType<typeof useActiveCompany>['money']
}) {
  const toast = useToast()
  const confirm = useConfirm()
  const nav = useNavigate()
  const qc = useQueryClient()
  const [params, setParams] = useSearchParams()
  const defaultCustomer = useDefaultCustomer(companyId)
  const lists = usePriceLists(companyId)
  const settings = usePosSettings(companyId)
  const includeTax = settings.data?.prices_include_tax ?? true
  // IVA: «siempre», «nunca» u «opcional» (la casilla «Cobrar IVA» decide en cada venta; el servidor aplica la misma regla).
  const taxMode = settings.data?.tax_mode ?? 'siempre'
  const [taxChoice, setTaxChoice] = useState<boolean | null>(null)
  const applyTax = taxMode === 'siempre' ? true : taxMode === 'nunca' ? false : (taxChoice ?? settings.data?.tax_default_on ?? true)
  const usdRate = usdReady(settings.data) ? settings.data.usd_rate : null

  const [cart, setCart] = useState<Cart>(emptyCart)
  const [sel, setSel] = useState(0)
  const [text, setText] = useState('')
  const [q, setQ] = useState('')
  const [hits, setHits] = useState<PosProduct[]>([])
  const [hitIdx, setHitIdx] = useState(0)
  const [searching, setSearching] = useState(false)
  const [searchErr, setSearchErr] = useState<string | null>(null)
  const [prompt, setPrompt] = useState<Prompt | null>(null)
  const [paying, setPaying] = useState(false)
  const [layaway, setLayaway] = useState(false)
  const [custOpen, setCustOpen] = useState(false)
  const [cashMov, setCashMov] = useState<'entrada' | 'salida' | null>(null)
  const [waitOpen, setWaitOpen] = useState(false)
  const [checker, setChecker] = useState(false)
  const [credito, setCredito] = useState(false)
  const [docType, setDocType] = useState<'ticket' | 'factura'>('ticket')
  const [printOnPay, setPrintOnPay] = useState(true)
  const [last, setLast] = useState<LastSale | null>(null)
  const [busy, setBusy] = useState(false)
  const searchRef = useRef<HTMLInputElement>(null)

  const customer = cart.customer ?? defaultCustomer.data ?? null
  const promoIds = useMemo(() => [...new Set(cart.lines.flatMap((l) => (l.product_id ? [l.product_id] : [])))].sort(), [cart.lines])
  const promos = useActivePromotions(companyId, promoIds, cart.list_position)
  // Líneas con promociones aplicadas (vista previa; el servidor vuelve a calcular el precio).
  const priced = useMemo(() => applyPromos(cart.lines, promos.data), [cart.lines, promos.data])
  const totals = useMemo(() => cartTotals(priced, includeTax, applyTax), [priced, includeTax, applyTax])
  const current = priced[sel] ?? null
  const modalOpen = !!prompt || paying || layaway || custOpen || !!cashMov || waitOpen || checker || credito
  const focusSearch = useCallback(() => setTimeout(() => searchRef.current?.focus(), 0), [])

  // Búsqueda con espera corta; el lector de códigos manda Enter y se resuelve en onSearchEnter.
  useEffect(() => { const t = setTimeout(() => setQ(text.trim()), 250); return () => clearTimeout(t) }, [text])
  useEffect(() => {
    if (!q) { setHits([]); return }
    let alive = true
    setSearching(true)
    posProducts(companyId, branchId, q, cart.list_position, 15)
      .then((r) => { if (alive) { setHits(r); setHitIdx(0); setSearchErr(null) } })
      .catch((e) => alive && setSearchErr(friendlyError(e)))
      .finally(() => alive && setSearching(false))
    return () => { alive = false }
  }, [q, companyId, branchId, cart.list_position])

  const addProduct = useCallback((p: PosProduct, qty = 1) => {
    if (p.price == null) { toast.error(`${p.code} no tiene precio de venta`); return }
    setCart((c) => {
      const i = c.lines.findIndex((l) => l.product_id === p.id && l.unit_price == null && l.discount_pct === 0)
      if (i >= 0) {
        const lines = c.lines.map((l, j) => (j === i ? { ...l, quantity: l.quantity + qty } : l))
        setSel(i)
        return { ...c, lines }
      }
      setSel(c.lines.length)
      return {
        ...c, lines: [...c.lines, {
          key: newKey(), product_id: p.id, code: p.code, name: p.name, unit_code: p.unit_code, allow_decimals: p.allow_decimals, quantity: qty,
          list_price: Number(p.price), unit_price: null, discount_pct: 0, tax_rate: Number(p.tax_rate), stock: p.stock == null ? null : Number(p.stock),
          image_url: p.image_url,
        }],
      }
    })
    setText(''); setQ(''); setHits([])
    focusSearch()
  }, [toast, focusSearch])

  async function onSearchEnter() {
    const t = text.trim()
    if (!t) return
    // "3*7501234" agrega 3 piezas del código.
    const m = /^(\d+(?:[.,]\d+)?)\*(.+)$/.exec(t)
    const qty = m ? num(m[1]) : 1
    const code = m ? m[2].trim() : t
    if (hits.length && q === t && !m) { addProduct(hits[hitIdx] ?? hits[0]); return }
    setSearching(true)
    try {
      const r = await posProducts(companyId, branchId, code, cart.list_position, 15)
      const exact = r.filter((p) => p.exact)
      if (exact.length === 1) addProduct(exact[0], qty)
      else if (r.length === 1) addProduct(r[0], qty)
      else if (r.length === 0) { toast.warning(`No se encontró «${code}»`); setText('') }
      else { setHits(r); setHitIdx(0); setQ(t) }
    } catch (e) {
      setSearchErr(friendlyError(e))
    } finally {
      setSearching(false)
    }
  }

  const updateLine = (i: number, patch: Partial<CartLine>) => setCart((c) => ({ ...c, lines: c.lines.map((l, j) => (j === i ? { ...l, ...patch } : l)) }))

  const askQty = useCallback(() => {
    if (!current) return
    setPrompt({
      title: 'Cantidad', label: `${current.name} (${current.unit_code})`, value: String(current.quantity), decimals: current.allow_decimals,
      onOk: (v) => {
        const n = num(v)
        if (!Number.isFinite(n) || n <= 0) return 'Cantidad no válida'
        if (!current.allow_decimals && !Number.isInteger(n)) return `${current.unit_code}: solo cantidades enteras`
        updateLine(sel, { quantity: n })
      },
    })
  }, [current, sel])

  const removeLine = useCallback(() => {
    if (!current) return
    setCart((c) => ({ ...c, lines: c.lines.filter((_, j) => j !== sel) }))
    setSel((s) => Math.max(0, Math.min(s, cart.lines.length - 2)))
    focusSearch()
  }, [current, sel, cart.lines.length, focusSearch])

  const askDiscount = useCallback(() => {
    if (!current) return
    if (!can('pos.descuento')) { toast.error('No tiene permiso para aplicar descuentos'); return }
    setPrompt({
      title: 'Descuento individual', label: `Porcentaje de descuento para ${current.name}`, value: String(current.discount_pct || ''), decimals: true,
      onOk: (v) => {
        const n = v.trim() === '' ? 0 : num(v)
        if (!Number.isFinite(n) || n < 0 || n > 100) return 'Indique un porcentaje entre 0 y 100'
        updateLine(sel, { discount_pct: n })
      },
    })
  }, [current, sel, can, toast])

  const askPrice = useCallback(() => {
    if (!current || current.generic) return
    if (!can('pos.cambiar_precio')) { toast.error('No tiene permiso para cambiar precios'); return }
    setPrompt({
      title: 'Cambiar precio', label: `Precio unitario de ${current.name} (lista: ${formatMoney(current.list_price, money)})`,
      value: String(current.unit_price ?? current.list_price), decimals: true,
      onOk: (v) => {
        const n = roundMoney(num(v)) // 2 decimales, como lo guarda el servidor
        if (!Number.isFinite(n) || n < 0) return 'Precio no válido'
        updateLine(sel, { unit_price: n === current.list_price ? null : n })
      },
    })
  }, [current, sel, can, toast, money])

  const askGeneric = useCallback(() => {
    if (!can('pos.articulo_generico')) { toast.error('No tiene permiso para vender artículos genéricos'); return }
    let desc = ''
    setPrompt({
      title: 'Artículo genérico', label: 'Descripción del artículo', value: '',
      onOk: (v) => {
        desc = v.trim()
        if (desc.length < 2) return 'Describa el artículo'
        setTimeout(() => setPrompt({
          title: 'Artículo genérico', label: `Precio de «${desc}» (con impuesto incluido si aplica)`, value: '', decimals: true,
          onOk: (pv) => {
            const n = roundMoney(num(pv))
            if (!Number.isFinite(n) || n <= 0) return 'Precio no válido'
            const rate = Number(settings.data?.default_tax_rate ?? 15)
            setCart((c) => {
              setSel(c.lines.length)
              return { ...c, lines: [...c.lines, {
                key: newKey(), product_id: null, code: 'GENERICO', name: desc, unit_code: 'UND', allow_decimals: false, quantity: 1, list_price: n,
                unit_price: null, discount_pct: 0, tax_rate: rate, stock: null, image_url: null, generic: { description: desc, price: n },
              }] }
            })
          },
        }), 0)
      },
    })
  }, [can, toast, settings.data])

  const clearCart = useCallback(async () => {
    if (cart.lines.length && !(await confirm({ title: 'Borrar venta', message: '¿Quitar todos los productos de la venta actual?', danger: true, confirmText: 'Borrar' }))) return
    setCart(emptyCart()); setTaxChoice(null); setSel(0); setDocType('ticket'); focusSearch()
  }, [cart.lines.length, confirm, focusSearch])

  const startPay = useCallback(() => {
    if (!cart.lines.length) { toast.warning('Agregue productos a la venta'); return }
    if (docType === 'factura' && (customer?.is_default || !customer?.tax_id)) { toast.error('Para factura seleccione un cliente con RUC o cédula (F6)'); return }
    setPaying(true)
  }, [cart.lines.length, docType, customer, toast])

  const startLayaway = useCallback(() => {
    if (!cart.lines.length) { toast.warning('Agregue los productos que el cliente quiere apartar'); return }
    if (cart.lines.some((l) => l.generic)) { toast.error('Los artículos genéricos no se pueden apartar'); return }
    if (!customer || customer.is_default) { toast.error('Seleccione el cliente del apartado (F6)'); setCustOpen(true); return }
    setLayaway(true)
  }, [cart.lines, customer, toast])

  async function onLayaway(r: { id: string; number: string; sale_id: string | null }) {
    setLayaway(false)
    if (cart.suspended_id) await supabase.from('suspended_sales').delete().eq('id', cart.suspended_id)
    setCart(emptyCart()); setTaxChoice(null); setSel(0); setDocType('ticket')
    toast.success(r.sale_id ? `Apartado ${r.number} pagado completo y entregado` : `Apartado ${r.number} registrado`)
    void qc.invalidateQueries({ queryKey: ['open_sessions'] })
    void qc.invalidateQueries({ queryKey: ['layaways'] })
    printLayaway(r.id, money).catch((e) => toast.error(`No se pudo imprimir: ${friendlyError(e)}`))
    focusSearch()
  }

  async function onPaid(r: { id: string; number: string; total: number; change: number }, paid: number) {
    setPaying(false)
    setLast({ id: r.id, number: r.number, total: r.total, paid, change: r.change })
    setCart(emptyCart()); setTaxChoice(null); setSel(0); setDocType('ticket')
    toast.success(`Venta ${r.number} registrada`)
    void qc.invalidateQueries({ queryKey: ['open_sessions'] })
    if (printOnPay) printSale(r.id, money).catch((e) => toast.error(`No se pudo imprimir: ${friendlyError(e)}`))
    focusSearch()
  }

  async function saveQuotation() {
    if (!cart.lines.length) { toast.warning('Agregue productos para cotizar'); return }
    setBusy(true)
    try {
      const r = await rpc<{ id: string; number: string }>('save_quotation', {
        p_company: companyId, p_q: { branch_id: branchId, customer_id: customer?.is_default ? null : customer?.id, price_list_position: cart.list_position, lines: toServerLines(cart.lines), apply_tax: applyTax },
      })
      toast.success(`Cotización ${r.number} guardada`)
      printQuotation(r.id, money).catch((e) => toast.error(friendlyError(e)))
      setCart(emptyCart()); setTaxChoice(null); setSel(0)
    } catch (e) {
      toast.error(friendlyError(e))
    } finally {
      setBusy(false)
    }
  }

  async function suspend() {
    if (!cart.lines.length) { setWaitOpen(true); return }
    setBusy(true)
    try {
      const { error } = await supabase.from('suspended_sales').insert({
        company_id: companyId, branch_id: branchId, customer_id: customer?.is_default ? null : customer?.id ?? null,
        label: customer && !customer.is_default ? customer.name : `${cart.lines.length} productos`, cart: { ...cart, suspended_id: null }, total: totals.total,
      })
      if (error) throw error
      toast.success('Venta puesta en espera')
      setCart(emptyCart()); setTaxChoice(null); setSel(0)
      if (cart.suspended_id) await supabase.from('suspended_sales').delete().eq('id', cart.suspended_id)
    } catch (e) {
      toast.error(friendlyError(e))
    } finally {
      setBusy(false)
    }
  }

  // Cargar cotización desde ?cotizacion=<id>
  useEffect(() => {
    const qid = params.get('cotizacion')
    if (!qid) return
    setParams({}, { replace: true })
    void (async () => {
      try {
        const { data: qt, error } = await supabase.from('quotations').select('*, customers(*)').eq('id', qid).single()
        if (error) throw error
        if (qt.status !== 'vigente') { toast.warning(`La cotización ${qt.number} ya no está vigente`); return }
        const items = qt.items as Array<{ product_id: string | null; code: string; description: string; unit_code: string; quantity: number; list_price: number; unit_price: number; discount_pct: number; tax_rate: number; is_generic: boolean }>
        const ids = items.map((i) => i.product_id).filter(Boolean) as string[]
        const { data: prods } = ids.length
          ? await supabase.from('products').select('id,image_url,product_units(allow_decimals)').in('id', ids)
          : { data: [] as Array<{ id: string; image_url: string | null; product_units: { allow_decimals: boolean } | null }> }
        const info = new Map((prods ?? []).map((p) => [p.id, p as { id: string; image_url: string | null; product_units: { allow_decimals: boolean } | null }]))
        setCart({
          customer: (qt.customers as Customer) ?? null, list_position: qt.price_list_position, quotation_id: qt.id,
          lines: items.map((i) => ({
            key: newKey(), product_id: i.product_id, code: i.code, name: i.description, unit_code: i.unit_code, quantity: Number(i.quantity),
            allow_decimals: info.get(i.product_id ?? '')?.product_units?.allow_decimals ?? false, list_price: Number(i.list_price),
            unit_price: null, discount_pct: Number(i.discount_pct), tax_rate: Number(i.tax_rate), stock: null,
            image_url: info.get(i.product_id ?? '')?.image_url ?? null,
            ...(i.is_generic ? { generic: { description: i.description, price: Number(i.unit_price) } } : {}),
          })),
        })
        toast.success(`Cotización ${qt.number} cargada. Los precios se confirman al cobrar.`)
      } catch (e) {
        toast.error(friendlyError(e))
      }
    })()
  }, [params, setParams, toast])

  // Atajos de teclado (como en caja registradora).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (modalOpen) return
      const k = e.key
      const map: Record<string, () => void> = {
        F2: askGeneric, F3: askQty, F4: removeLine, F5: askDiscount, F6: () => setCustOpen(true), F7: () => can('cxc.ver') && setCredito(true), F8: () => setChecker(true),
        F9: () => can('caja.movimientos') && setCashMov('entrada'), F10: () => can('caja.movimientos') && setCashMov('salida'), F12: startPay,
      }
      if (map[k]) { e.preventDefault(); map[k](); return }
      if ((e.ctrlKey || e.metaKey) && k.toLowerCase() === 'p') { e.preventDefault(); askPrice(); return }
      if (k === 'ArrowDown' && !hits.length) { e.preventDefault(); setSel((s) => Math.min(s + 1, cart.lines.length - 1)) }
      if (k === 'ArrowUp' && !hits.length) { e.preventDefault(); setSel((s) => Math.max(s - 1, 0)) }
      if ((k === '+' || k === '-') && document.activeElement === searchRef.current && text === '' && current) {
        e.preventDefault()
        const step = k === '+' ? 1 : -1
        if (current.quantity + step > 0) updateLine(sel, { quantity: current.quantity + step })
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [modalOpen, askGeneric, askQty, removeLine, askDiscount, askPrice, startPay, hits.length, cart.lines.length, can, text, current, sel])

  const img = productImageUrl(current?.image_url)
  /** Cambia la lista de precios y recalcula el precio de lista de cada renglón (igual que lo hará el servidor al cobrar). */
  const applyList = async (position: number, patch: Partial<Cart> = {}) => {
    const items = cart.lines.filter((l) => l.product_id && !l.generic)
    setCart((c) => ({ ...c, ...patch, list_position: position }))
    if (position === cart.list_position || items.length === 0) return
    try {
      const codes = [...new Set(items.map((l) => l.code))]
      const found = (await Promise.all(codes.map((code) => posProducts(companyId, branchId, code, position, 5)))).flat()
      const price = new Map(found.filter((p) => p.price != null).map((p) => [p.id, Number(p.price)]))
      setCart((c) => c.list_position !== position ? c
        : { ...c, lines: c.lines.map((l) => l.product_id && !l.generic && price.has(l.product_id) ? { ...l, list_price: price.get(l.product_id)! } : l) })
    } catch (e) { toast.error(friendlyError(e)) }
  }

  const listName = lists.data?.find((l) => l.position === cart.list_position)?.name ?? `Lista ${cart.list_position}`

  return (
    <div className="-m-3 flex min-h-[calc(100dvh-7rem)] flex-col bg-slate-200 text-sm sm:-m-4 lg:-m-6">
      {/* Barra superior */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 bg-gradient-to-b from-sky-700 to-sky-900 px-3 py-1.5 text-white">
        <span className="font-semibold">CAJA: {registerCode}</span>
        <span className="font-semibold">TURNO: {sessionNumber}</span>
        {offline}
        <div className="ml-auto flex flex-wrap gap-1">
          {can('pos.cotizar') && <TopBtn icon={FileText} label="Cotización" onClick={() => void saveQuotation()} disabled={busy} />}
          {can('apartados.crear') && <TopBtn icon={ShoppingBag} label="Apartado" onClick={startLayaway} disabled={busy} />}
          {(can('pos.suspender') || can('pos.vender')) && <TopBtn icon={PauseCircle} label={cart.lines.length ? 'Poner en espera' : 'Vent. espera'} onClick={() => void suspend()} disabled={busy} />}
          {can('devoluciones.crear') && <TopBtn icon={RotateCcw} label="Devolución" onClick={() => nav('/ventas?devolver=1')} />}
          {can('ventas.ver') && <TopBtn icon={Receipt} label="Ventas" onClick={() => nav('/ventas')} />}
          {can('caja.cerrar') && <TopBtn icon={Lock} label="Cerrar turno" onClick={() => nav('/caja/corte')} />}
        </div>
      </div>

      <div className="flex flex-1 flex-col gap-2 p-2 lg:flex-row">
        {/* Columna izquierda: acciones */}
        <div className="flex gap-1 overflow-x-auto lg:w-36 lg:flex-col lg:overflow-visible">
          <SideBtn icon={UserSearch} label="Buscar cliente" k="F6" onClick={() => setCustOpen(true)} />
          {can('cxc.ver') && <SideBtn icon={HandCoins} label="Clientes a crédito" k="F7" onClick={() => setCredito(true)} />}
          <SideBtn icon={ScanBarcode} label="Checar precios" k="F8" onClick={() => setChecker(true)} />
          {can('caja.movimientos') && <SideBtn icon={ArrowDownCircle} label="Entradas" k="F9" onClick={() => setCashMov('entrada')} />}
          {can('caja.movimientos') && <SideBtn icon={ArrowUpCircle} label="Salidas" k="F10" onClick={() => setCashMov('salida')} />}
          <SideBtn icon={Ban} label="Borrar venta" onClick={() => void clearCart()} />
        </div>

        {/* Centro: cliente, búsqueda y renglones */}
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <div className="flex flex-wrap items-center gap-2 rounded-md border border-slate-300 bg-white px-3 py-1.5">
            <span className="text-slate-500">Cliente:</span>
            <button className="font-bold text-sky-800 hover:underline" onClick={() => setCustOpen(true)}>{customer?.name ?? '…'}</button>
            {customer && !customer.is_default && (
              <button className="text-slate-400 hover:text-red-600" aria-label="Quitar cliente" onClick={() => void applyList(1, { customer: null })}><X className="size-4" /></button>
            )}
            {cart.quotation_id && <span className="rounded bg-amber-100 px-2 text-xs text-amber-800">Desde cotización</span>}
            <span className="ml-auto text-slate-500">Precio:</span>
            <select className="rounded border border-slate-300 px-1 py-0.5" value={cart.list_position}
              disabled={!can('pos.cambiar_precio')}
              title={can('pos.cambiar_precio') ? 'Lista de precios' : 'Requiere permiso para cambiar precios'}
              onChange={(e) => void applyList(Number(e.target.value))}>
              {lists.data?.filter((l) => l.status === 'activo').map((l) => <option key={l.id} value={l.position}>{l.name}</option>)}
            </select>
          </div>

          <div className="relative">
            <div className="flex items-center gap-2 rounded-md border-2 border-sky-600 bg-white px-2">
              <Search className="size-5 text-sky-700" />
              <span className="hidden font-semibold text-sky-800 sm:inline">NOMBRE / CÓD.</span>
              <input ref={searchRef} autoFocus value={text} onChange={(e) => setText(e.target.value)}
                placeholder="Escanee o escriba el código / nombre del producto (Ej. 3*7501234)"
                className="min-h-11 flex-1 bg-transparent text-base outline-none"
                onKeyDown={(e) => {
                  if (e.key === 'Enter') { e.preventDefault(); void onSearchEnter() }
                  else if (e.key === 'ArrowDown' && hits.length) { e.preventDefault(); setHitIdx((i) => Math.min(i + 1, hits.length - 1)) }
                  else if (e.key === 'ArrowUp' && hits.length) { e.preventDefault(); setHitIdx((i) => Math.max(i - 1, 0)) }
                  else if (e.key === 'Escape') { setText(''); setHits([]) }
                }} />
              {searching && <Spinner label="" />}
            </div>
            {searchErr && <p className="mt-1 text-xs text-red-600">{searchErr}</p>}
            {hits.length > 0 && text.trim() !== '' && (
              <ul className="absolute z-30 mt-1 max-h-96 w-full overflow-y-auto rounded-md border border-slate-300 bg-white shadow-xl">
                {hits.map((p, i) => (
                  <li key={p.id}>
                    <button onMouseDown={(e) => e.preventDefault()} onClick={() => addProduct(p)}
                      className={cx('flex w-full items-center gap-3 px-3 py-2 text-left', i === hitIdx ? 'bg-sky-100' : 'hover:bg-slate-50')}>
                      <Thumb path={p.image_url} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">{p.name}</span>
                        <span className="font-mono text-xs text-slate-500">{p.code} · {p.unit_code}</span>
                      </span>
                      <span className="text-right">
                        <span className="block font-semibold">{p.price == null ? 'Sin precio' : formatMoney(p.price, money)}</span>
                        <span className={cx('text-xs', p.stock != null && Number(p.stock) <= 0 ? 'text-red-600' : 'text-slate-500')}>
                          {p.is_service ? 'Servicio' : `Exist. ${formatQty(p.stock, p.allow_decimals)}`}
                        </span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="min-h-64 flex-1 overflow-auto rounded-md border border-slate-300 bg-white">
            <table className="w-full min-w-[640px]">
              <thead className="sticky top-0 bg-sky-800 text-left text-xs text-white">
                <tr>
                  <th className="px-2 py-1.5">CÓDIGO</th><th className="px-2 text-right">CANT.</th><th className="px-2">UNIDAD</th>
                  <th className="px-2">NOMBRE</th><th className="px-2 text-center">P</th><th className="px-2 text-right">PRECIO UNI.</th>
                  <th className="px-2 text-right">DESC.</th><th className="px-2 text-right">IMPORTE</th>
                </tr>
              </thead>
              <tbody>
                {priced.map((l, i) => {
                  const t = lineTotal(l)
                  const low = l.stock != null && l.quantity > l.stock
                  return (
                    <tr key={l.key} onClick={() => setSel(i)} onDoubleClick={askQty}
                      className={cx('cursor-pointer border-b border-slate-100', i === sel ? 'bg-sky-200/70' : i % 2 ? 'bg-slate-50' : '')}>
                      <td className="px-2 py-1.5 font-mono text-xs">{l.code}</td>
                      <td className="px-2 text-right font-semibold">{formatQty(l.quantity, l.allow_decimals)}</td>
                      <td className="px-2 text-xs">{l.unit_code}</td>
                      <td className="px-2">{l.name}{l.promo && l.unit_price == null && <span className="ml-2 rounded bg-red-600 px-1 text-xs font-bold text-white" title={l.promo}>PROMO</span>}{low && <span className="ml-2 rounded bg-red-100 px-1 text-xs text-red-700">Exist. {formatQty(l.stock, l.allow_decimals)}</span>}</td>
                      <td className="px-2 text-center text-xs">{l.unit_price != null ? <Tag className="inline size-3.5 text-amber-600" aria-label="Precio cambiado" /> : cart.list_position}</td>
                      <td className="px-2 text-right">{formatMoney(t.price, money)}</td>
                      <td className="px-2 text-right text-rose-700">{l.discount_pct ? `${l.discount_pct}%` : ''}</td>
                      <td className="px-2 text-right font-semibold">{formatMoney(t.net, money)}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
            {!cart.lines.length && (
              <div className="flex flex-col items-center py-16 text-slate-400"><ShoppingCart className="size-12" /><p>Escanee un producto para comenzar</p></div>
            )}
          </div>

          <div className="flex flex-wrap gap-1">
            <BarBtn icon={Calculator} label="Cantidad" k="F3" onClick={askQty} disabled={!current} />
            <BarBtn icon={Trash2} label="Eliminar" k="F4" onClick={removeLine} disabled={!current} />
            {can('pos.descuento') && <BarBtn icon={Percent} label="Desc. indiv." k="F5" onClick={askDiscount} disabled={!current} />}
            {can('pos.cambiar_precio') && <BarBtn icon={Tag} label="Cambiar precio" k="Ctrl+P" onClick={askPrice} disabled={!current || !!current.generic} />}
            {can('pos.articulo_generico') && <BarBtn icon={ShoppingCart} label="Artículo genérico" k="F2" onClick={askGeneric} />}
            <BarBtn icon={Printer} label="Imprimir último" onClick={() => last && printSale(last.id, money, { copy: true }).catch((e) => toast.error(friendlyError(e)))} disabled={!last} />
          </div>
        </div>

        {/* Derecha: imagen, totales y cobro */}
        <div className="flex flex-col gap-2 lg:w-72">
          <div className="hidden aspect-[4/3] items-center justify-center overflow-hidden rounded-md border border-slate-300 bg-white lg:flex">
            {img ? <img src={img} alt={current?.name} className="size-full object-contain" /> : <ImageOff className="size-10 text-slate-300" />}
          </div>
          <div className="rounded-md border border-slate-300 bg-white p-3">
            <Row label="Artículos" value={formatQty(totals.items, true)} />
            <Row label="Subtotal" value={formatMoney(totals.subtotal, money)} />
            <Row label="Descuento" value={formatMoney(totals.discount, money)} />
            <Row label="IVA" value={formatMoney(totals.tax, money)} />
            {taxMode === 'opcional' && (
              <label className="mt-1 flex items-center gap-2 rounded bg-sky-50 px-2 py-1 text-sm font-medium text-sky-900">
                <input type="checkbox" checked={applyTax} onChange={(e) => setTaxChoice(e.target.checked)} /> Cobrar IVA en esta venta
              </label>
            )}
            <p className="mt-1 text-[11px] text-slate-400">
              {listName} · {!applyTax ? 'venta sin IVA' : includeTax ? 'precios con IVA incluido' : 'IVA agregado al precio'}
            </p>
          </div>
          <div className="rounded-md bg-gradient-to-b from-sky-600 to-sky-800 p-3 text-right text-white shadow-inner">
            <p className="text-xs font-semibold tracking-wide">TOTAL</p>
            <p className="text-4xl font-black tabular-nums">{formatMoney(totals.total, money)}</p>
            {usdRate && totals.total > 0 && (
              <p className="text-sm tabular-nums text-sky-100">{formatMoney(nioToUsdCeil(totals.total, usdRate), USD)} · T/C {formatMoney(usdRate, money)}</p>
            )}
          </div>
          <button onClick={startPay} disabled={!cart.lines.length}
            className="flex min-h-16 items-center justify-center gap-2 rounded-md bg-emerald-600 text-2xl font-black text-white shadow hover:bg-emerald-700 disabled:opacity-50">
            COBRAR <span className="text-sm font-normal">F12</span>
          </button>
          <div className="flex flex-col gap-1 rounded-md border border-slate-300 bg-white p-2">
            <label className="flex items-center gap-2"><input type="checkbox" checked={printOnPay} onChange={(e) => setPrintOnPay(e.target.checked)} /> Imprimir al cobrar</label>
            <label className="flex items-center gap-2">Documento:
              <select className="flex-1 rounded border border-slate-300 px-1 py-0.5" value={docType} onChange={(e) => setDocType(e.target.value as 'ticket' | 'factura')}>
                <option value="ticket">TICKET</option><option value="factura">FACTURA</option>
              </select>
            </label>
          </div>
          {last && (
            <div className="rounded-md border border-slate-300 bg-white p-2 text-xs">
              <p className="font-semibold text-slate-600">Última venta {last.number}</p>
              <Row label="Total" value={formatMoney(last.total, money)} />
              <Row label="Recibido" value={formatMoney(last.paid, money)} />
              <Row label="Cambio" value={<b className="text-base text-emerald-700">{formatMoney(last.change, money)}</b>} />
            </div>
          )}
        </div>
      </div>

      <PromptModal prompt={prompt} onClose={() => { setPrompt(null); focusSearch() }} />
      {paying && (
        <PaymentModal companyId={companyId} total={totals.total} money={money} customer={customer} canCredit={can('pos.venta_credito')} settings={settings.data}
          sale={{ lines: toServerLines(cart.lines), customer_id: customer?.is_default ? null : customer?.id ?? null, price_list_position: cart.list_position,
            doc_type: docType, apply_tax: applyTax, quotation_id: cart.quotation_id ?? null, suspended_id: cart.suspended_id ?? null }}
          onClose={() => { setPaying(false); focusSearch() }} onPaid={onPaid} />
      )}
      {layaway && customer && (
        <ApartadoModal companyId={companyId} total={totals.total} money={money} customer={customer} lines={toServerLines(cart.lines)} applyTax={applyTax}
          listPosition={cart.list_position} onClose={() => { setLayaway(false); focusSearch() }} onDone={(r) => void onLayaway(r)} />
      )}
      {custOpen && (
        <CustomerModal companyId={companyId} onClose={() => { setCustOpen(false); focusSearch() }}
          onPick={(c) => {
            void applyList(c.price_list_position || 1, { customer: c.is_default ? null : c })
            if (c.price_list_position !== cart.list_position && c.price_list_position !== 1) toast.success(`Precios de ${lists.data?.find((l) => l.position === c.price_list_position)?.name ?? 'lista del cliente'}`)
            setCustOpen(false); focusSearch()
          }} />
      )}
      {cashMov && <CashMovementModal sessionId={sessionId} type={cashMov} money={money} onClose={() => { setCashMov(null); focusSearch() }} />}
      {waitOpen && (
        <WaitingModal companyId={companyId} branchId={branchId} money={money} onClose={() => { setWaitOpen(false); focusSearch() }}
          onPick={(c, id) => { setCart({ ...c, suspended_id: id }); setSel(0); setWaitOpen(false); focusSearch() }} />
      )}
      {credito && <ClientesCreditoModal onClose={() => { setCredito(false); focusSearch() }} />}
      {checker && <PriceChecker companyId={companyId} branchId={branchId} list={cart.list_position} money={money} onClose={() => { setChecker(false); focusSearch() }} />}
    </div>
  )
}

const Row = ({ label, value }: { label: string; value: React.ReactNode }) => (
  <div className="flex items-center justify-between py-0.5"><span className="text-slate-500">{label}</span><span className="font-semibold tabular-nums">{value}</span></div>
)

function TopBtn({ icon: I, label, onClick, disabled }: { icon: typeof Lock; label: string; onClick: () => void; disabled?: boolean }) {
  return (
    <button onClick={onClick} disabled={disabled}
      className="inline-flex items-center gap-1 rounded border border-white/30 bg-white/10 px-2 py-1 text-xs font-medium hover:bg-white/25 disabled:opacity-50">
      <I className="size-4" />{label}
    </button>
  )
}

function SideBtn({ icon: I, label, k, onClick }: { icon: typeof Lock; label: string; k?: string; onClick: () => void }) {
  return (
    <button onClick={onClick}
      className="flex min-w-24 shrink-0 flex-col items-center gap-0.5 rounded-md border border-slate-300 bg-gradient-to-b from-white to-slate-100 px-2 py-2 text-xs font-medium text-slate-700 shadow-sm hover:border-sky-500 hover:text-sky-800">
      <I className="size-6 text-sky-700" />{label}{k && <span className="text-[10px] text-slate-400">{k}</span>}
    </button>
  )
}

function BarBtn({ icon: I, label, k, onClick, disabled }: { icon: typeof Lock; label: string; k?: string; onClick: () => void; disabled?: boolean }) {
  return (
    <button onClick={onClick} disabled={disabled}
      className="inline-flex min-h-10 items-center gap-1.5 rounded-md border border-slate-300 bg-gradient-to-b from-white to-slate-100 px-3 text-xs font-medium text-slate-700 shadow-sm hover:border-sky-500 disabled:opacity-40">
      <I className="size-4 text-sky-700" />{label}{k && <span className="text-[10px] text-slate-400">{k}</span>}
    </button>
  )
}

function Thumb({ path }: { path: string | null }) {
  const url = productImageUrl(path)
  return (
    <span className="flex size-10 shrink-0 items-center justify-center overflow-hidden rounded border border-slate-200 bg-slate-50">
      {url ? <img src={url} alt="" loading="lazy" className="size-full object-contain" /> : <ImageOff className="size-4 text-slate-300" />}
    </span>
  )
}

function PromptModal({ prompt, onClose }: { prompt: Prompt | null; onClose: () => void }) {
  const [v, setV] = useState('')
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => { setV(prompt?.value ?? ''); setErr(null) }, [prompt])
  if (!prompt) return null
  const ok = () => { const e = prompt.onOk(v); if (typeof e === 'string') setErr(e); else onClose() }
  return (
    <Modal open title={prompt.title} onClose={onClose}
      footer={<><Button variant="secondary" onClick={onClose}>Cancelar</Button><Button onClick={ok}>Aceptar</Button></>}>
      <Field label={prompt.label} error={err ?? undefined}>{(id) => (
        <Input id={id} autoFocus value={v} inputMode={prompt.decimals !== undefined ? 'decimal' : undefined}
          onFocus={(e) => e.target.select()} onChange={(e) => setV(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && ok()} />
      )}</Field>
    </Modal>
  )
}

function WaitingModal({ companyId, branchId, money, onClose, onPick }: {
  companyId: string; branchId: string; money: ReturnType<typeof useActiveCompany>['money']; onClose: () => void; onPick: (c: Cart, id: string) => void
}) {
  const toast = useToast()
  const list = useQuery({
    queryKey: ['suspended', branchId],
    queryFn: async () => {
      const { data, error } = await supabase.from('suspended_sales').select('id,label,total,created_at,cart').eq('company_id', companyId).eq('branch_id', branchId).order('created_at')
      if (error) throw error
      return data as unknown as Array<{ id: string; label: string | null; total: number; created_at: string; cart: Cart }>
    },
  })
  async function drop(id: string) {
    const { error } = await supabase.from('suspended_sales').delete().eq('id', id)
    if (error) toast.error(friendlyError(error)); else void list.refetch()
  }
  return (
    <Modal open title="Ventas en espera" onClose={onClose} size="lg">
      {list.isLoading ? <Spinner /> : list.error ? <ErrorBox error={friendlyError(list.error)} /> : !list.data?.length ? (
        <p className="py-6 text-center text-slate-500">No hay ventas en espera en esta sucursal. Para dejar una venta en espera use «Poner en espera» con productos en la venta.</p>
      ) : (
        <ul className="divide-y divide-slate-100">
          {list.data.map((s) => (
            <li key={s.id} className="flex items-center gap-3 py-2">
              <button className="flex-1 text-left" onClick={() => onPick(s.cart, s.id)}>
                <span className="block font-medium">{s.label ?? 'Venta'}</span>
                <span className="text-xs text-slate-500">{new Date(s.created_at).toLocaleTimeString('es-NI', { hour: '2-digit', minute: '2-digit' })} · {s.cart.lines?.length ?? 0} productos</span>
              </button>
              <b>{formatMoney(s.total, money)}</b>
              <Button variant="ghost" aria-label="Descartar" icon={<Trash2 className="size-4" />} onClick={() => void drop(s.id)} />
            </li>
          ))}
        </ul>
      )}
    </Modal>
  )
}

function PriceChecker({ companyId, branchId, list, money, onClose }: {
  companyId: string; branchId: string; list: number; money: ReturnType<typeof useActiveCompany>['money']; onClose: () => void
}) {
  const [t, setT] = useState('')
  const [q, setQ] = useState('')
  useEffect(() => { const x = setTimeout(() => setQ(t.trim()), 250); return () => clearTimeout(x) }, [t])
  const r = useQuery({ queryKey: ['checker', branchId, q, list], enabled: !!q, queryFn: () => posProducts(companyId, branchId, q, list, 10) })
  return (
    <Modal open title="Checar precios" onClose={onClose} size="lg">
      <Input autoFocus placeholder="Código o nombre…" value={t} onChange={(e) => setT(e.target.value)} />
      <ul className="mt-3 divide-y divide-slate-100">
        {r.data?.map((p) => (
          <li key={p.id} className="flex items-center gap-3 py-2">
            <Thumb path={p.image_url} />
            <span className="min-w-0 flex-1"><span className="block font-medium">{p.name}</span><span className="font-mono text-xs text-slate-500">{p.code}</span></span>
            <span className="text-right"><b className="block text-lg text-sky-800">{p.price == null ? '—' : formatMoney(p.price, money)}</b>
              <span className="text-xs text-slate-500">{p.is_service ? 'Servicio' : `Existencia ${formatQty(p.stock, p.allow_decimals)} ${p.unit_code}`}</span></span>
          </li>
        ))}
      </ul>
      {r.isFetching && <Spinner />}
      <p className="mt-3 text-xs text-slate-500">¿Necesita el detalle por lista? Use el <Link className="text-sky-700 underline" to="/checador">checador de precios</Link>.</p>
    </Modal>
  )
}
