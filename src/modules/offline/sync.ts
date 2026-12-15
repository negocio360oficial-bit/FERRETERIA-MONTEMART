// Copia de trabajo y envío de las ventas hechas sin conexión.
import { useEffect, useState } from 'react'
import { supabase } from '@/lib/supabase'
import { loadHeader } from '@/modules/pos/ticket'
import { sessionSummary, type CashSession } from '@/modules/pos/api'
import { isOnline, useOnline } from './connectivity'
import { toServer, type OfflineSale, type Snapshot } from './logic'
import { allSales, getSnapshot, pruneSent, putSale, saveSnapshot, useStorageVersion } from './storage'

type SnapInput = {
  companyId: string; companyName: string; branchId: string; branchName: string
  userId: string; userLabel: string; session: CashSession
}

/** Descarga la copia de trabajo para vender sin conexión (catálogo, precios, existencias, turno). */
export async function takeSnapshot(p: SnapInput) {
  const [{ data, error }, summary, header] = await Promise.all([
    supabase.rpc('offline_snapshot', { p_company: p.companyId, p_branch: p.branchId }),
    sessionSummary(p.session.id).catch(() => null),
    loadHeader(p.companyId, p.branchId),
  ])
  if (error) throw error
  const d = data as Omit<Snapshot, 'version' | 'active' | 'company_id' | 'company_name' | 'branch_id' | 'branch_name' | 'user_id' | 'user_label' | 'session' | 'summary' | 'header'>
  const snap: Snapshot = {
    ...d,
    version: 1, active: true,
    company_id: p.companyId, company_name: p.companyName, branch_id: p.branchId, branch_name: p.branchName,
    user_id: p.userId, user_label: p.userLabel,
    session: { id: p.session.id, number: p.session.number, register_id: p.session.register_id, register_code: p.session.registers?.code ?? 'CAJA', opened_at: p.session.opened_at },
    summary: summary ? { expected_cash: Number(summary.expected_cash ?? 0), sales_total: Number(summary.sales_total ?? 0), sales_count: Number(summary.sales_count ?? 0) } : null,
    settings: { ...d.settings, usd_rate: d.settings.usd_rate == null ? null : Number(d.settings.usd_rate) },
    products: d.products.map((x) => ({ ...x, price: x.price == null ? null : Number(x.price), tax_rate: Number(x.tax_rate), stock: x.stock == null ? null : Number(x.stock),
      kit: x.kit?.map((k) => ({ id: k.id, qty: Number(k.qty) })) ?? null })),
    promos: d.promos.map((x) => ({ ...x, min_qty: Number(x.min_qty), promo_price: Number(x.promo_price) })),
    header,
  }
  await saveSnapshot(snap)
  return snap
}

let syncing: Promise<{ sent: number; failed: number }> | null = null

/**
 * Envía, en orden, las ventas pendientes del usuario con sesión. El servidor guarda
 * cada una aunque no la pueda registrar, y no las duplica si se reenvían.
 */
export function syncPending(userId: string) {
  syncing ??= (async () => {
    let sent = 0, failed = 0
    try {
      for (const s of await allSales()) {
        if (s.status !== 'pendiente' || s.user_id !== userId) continue
        if (!isOnline()) break
        const { data, error } = await supabase.rpc('sync_offline_sale', { p_company: s.company_id, p_sale: toServer(s) })
        if (error) {
          if (!isOnline()) break // se cayó otra vez: se reintenta después
          await putSale({ ...s, status: 'error', server: { error: error.message } }); failed++
          continue
        }
        const r = data as { ok: boolean; message?: string; status?: string; number?: string | null; error?: string | null; warnings?: unknown[] }
        if (!r.ok) { await putSale({ ...s, status: 'error', server: { error: r.message ?? 'Rechazada por el servidor' } }); failed++; continue }
        await putSale({ ...s, status: 'enviada', sent_at: new Date().toISOString(), server: { status: r.status, number: r.number, error: r.error, warnings: r.warnings } })
        sent++
      }
      await pruneSent()
    } finally {
      syncing = null
    }
    return { sent, failed }
  })()
  return syncing
}

/** Vuelve a poner en la cola una venta que el servidor rechazó (p. ej., tras corregir el problema). */
export async function retrySale(s: OfflineSale) { await putSale({ ...s, status: 'pendiente', server: undefined }) }

/** Ventas guardadas en esta computadora (se actualiza sola). */
export function useOfflineSales() {
  const v = useStorageVersion()
  const [rows, setRows] = useState<OfflineSale[]>([])
  useEffect(() => {
    if (typeof indexedDB === 'undefined') return
    let alive = true
    void allSales().then((r) => { if (alive) setRows(r) }).catch(() => undefined)
    return () => { alive = false }
  }, [v])
  return rows
}

export function useSnapshot() {
  const v = useStorageVersion()
  const [snap, setSnap] = useState<Snapshot | null | undefined>(undefined)
  useEffect(() => {
    let alive = true
    void getSnapshot().then((s) => { if (alive) setSnap(s) }).catch(() => { if (alive) setSnap(null) })
    return () => { alive = false }
  }, [v])
  return snap
}

/** Envía solo lo pendiente al volver la conexión y cada minuto mientras quede algo. */
export function useAutoSync(userId: string | null | undefined) {
  const online = useOnline()
  const sales = useOfflineSales()
  const pending = sales.filter((s) => s.status === 'pendiente' && s.user_id === userId).length
  useEffect(() => {
    if (!online || !userId || !pending) return
    void syncPending(userId)
    const t = setInterval(() => void syncPending(userId), 60_000)
    return () => clearInterval(t)
  }, [online, userId, pending])
}

/**
 * Antes de cerrar sesión o el turno: intenta enviar lo pendiente y devuelve lo que
 * sigue sin llegar al servidor en esta computadora (para no perder ventas).
 */
export async function unsentBeforeLeaving(userId: string, sessionId?: string) {
  if (typeof indexedDB === 'undefined') return { pending: 0, errors: 0 }
  if (isOnline()) await syncPending(userId).catch(() => undefined)
  const mine = (await allSales().catch(() => [] as OfflineSale[]))
    .filter((s) => s.user_id === userId && (!sessionId || s.session_id === sessionId))
  return { pending: mine.filter((s) => s.status === 'pendiente').length, errors: mine.filter((s) => s.status === 'error').length }
}
