// Almacenamiento en la computadora para el modo sin conexión (IndexedDB).
// Excepción autorizada por el cliente: aquí solo se guardan la copia de trabajo
// para vender y las ventas pendientes de enviar. La base de datos oficial sigue
// siendo el servidor; cada venta se valida allá al volver el internet.
import { useSyncExternalStore } from 'react'
import type { OfflineSale, Snapshot } from './logic'

const DB_NAME = 'montemart-sin-conexion'
let dbp: Promise<IDBDatabase> | null = null

function db() {
  dbp ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1)
    req.onupgradeneeded = () => {
      const d = req.result
      if (!d.objectStoreNames.contains('kv')) d.createObjectStore('kv')
      if (!d.objectStoreNames.contains('sales')) d.createObjectStore('sales', { keyPath: 'offline_id' })
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
  return dbp
}

function run<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>) {
  return db().then((d) => new Promise<T>((resolve, reject) => {
    const tx = d.transaction(store, mode)
    const r = fn(tx.objectStore(store))
    tx.oncomplete = () => resolve(r.result)
    tx.onerror = () => reject(tx.error)
    tx.onabort = () => reject(tx.error ?? new Error('No se pudo guardar en esta computadora'))
  }))
}

/* ---------------- Aviso de cambios a las pantallas ---------------- */
let version = 0
const listeners = new Set<() => void>()
export const changed = () => { version++; listeners.forEach((l) => l()) }
export const useStorageVersion = () =>
  useSyncExternalStore((cb) => { listeners.add(cb); return () => listeners.delete(cb) }, () => version)

/* ---------------- Copia de trabajo ---------------- */
let snapCache: Snapshot | null | undefined
export async function getSnapshot(): Promise<Snapshot | null> {
  if (snapCache !== undefined) return snapCache
  if (typeof indexedDB === 'undefined') return (snapCache = null)
  snapCache = ((await run('kv', 'readonly', (s) => s.get('snapshot'))) as Snapshot | undefined) ?? null
  return snapCache
}
export async function saveSnapshot(s: Snapshot) {
  await run('kv', 'readwrite', (st) => st.put(s, 'snapshot'))
  snapCache = s; changed()
}
/** Al cerrar el turno o la sesión: la copia deja de servir para vender. */
export async function deactivateSnapshot() {
  const s = await getSnapshot()
  if (!s?.active) return
  await saveSnapshot({ ...s, active: false })
}

/* ---------------- Ventas sin conexión ---------------- */
export const allSales = () => run<OfflineSale[]>('sales', 'readonly', (s) => s.getAll() as IDBRequest<OfflineSale[]>)
    .then((rows) => rows.sort((a, b) => a.sold_at.localeCompare(b.sold_at) || a.offline_number.localeCompare(b.offline_number)))
export async function putSale(s: OfflineSale) { await run('sales', 'readwrite', (st) => st.put(s)); changed() }

/** Último número provisional usado por caja en esta computadora. */
export async function getSeq(registerId: string) {
  return Number((await run('kv', 'readonly', (s) => s.get('seq:' + registerId))) ?? 0)
}
export async function setSeq(registerId: string, seq: number) { await run('kv', 'readwrite', (s) => s.put(seq, 'seq:' + registerId)) }

/** Ventas de más de 30 días ya enviadas: se borran de la computadora (el servidor las tiene). */
export async function pruneSent(now = Date.now()) {
  const old = (await allSales()).filter((s) => s.status === 'enviada' && s.sent_at && now - new Date(s.sent_at).getTime() > 30 * 86_400_000)
  if (!old.length) return
  await db().then((d) => new Promise<void>((resolve, reject) => {
    const tx = d.transaction('sales', 'readwrite')
    for (const s of old) tx.objectStore('sales').delete(s.offline_id)
    tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error)
  }))
  changed()
}
