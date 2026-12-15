import { describe, expect, it } from 'vitest'
import {
  availableFor, checkPayments, localStock, nextOfflineNumber, offlineTotals, parseQuery, priceCart, provisionalCut,
  searchProducts, snapshotUsable, taxOn, type OfflineSale, type Snapshot, type SnapProduct,
} from './logic'

const P = (o: Partial<SnapProduct> & { id: string; code: string }): SnapProduct => ({
  name: o.code, unit_code: 'UND', allow_decimals: false, price: 100, tax_rate: 15, is_kit: false, is_service: false, stock: 5, kit: null, barcodes: null, ...o,
})
const mart = P({ id: 'm', code: 'MART-16', name: 'Martillo 16 oz', stock: 3, barcodes: ['7401234567890'] })
const clavo = P({ id: 'c', code: 'CLAVO', name: 'Clavo 2"', price: 2, stock: 100 })
const kit = P({ id: 'k', code: 'KIT', name: 'Kit martillo y clavos', is_kit: true, stock: null, kit: [{ id: 'm', qty: 1 }, { id: 'c', qty: 10 }] })
const products = [mart, clavo, kit]
const byId = new Map(products.map((p) => [p.id, p]))
const sale = (lines: Array<[string, number]>, sold_at: string, extra: Partial<OfflineSale> = {}): OfflineSale => ({
  offline_id: crypto.randomUUID(), offline_number: 'SC-CAJA1-0001', company_id: 'co', branch_id: 'br', session_id: 't1', register_code: 'CAJA1',
  user_id: 'u', user_label: 'ana', sold_at, apply_tax: true, usd_rate: null, status: 'pendiente',
  lines: lines.map(([id, q]) => ({ product_id: id, code: id, name: id, unit_code: 'UND', quantity: q, unit_price: 100, list_price: 100, tax_rate: 15 })),
  payments: [{ method_id: 'efe', name: 'Efectivo', kind: 'efectivo', currency: 'NIO', amount: 500 }],
  totals: { subtotal: 0, tax: 0, total: 300, paid: 500, change: 200, items: 1 }, ...extra,
})

describe('ventas sin conexión', () => {
  it('copia válida solo si está activa y tiene 7 días o menos', () => {
    const s = { active: true, taken_at: '2026-12-01T12:00:00Z' } as Snapshot
    expect(snapshotUsable(s, new Date('2026-12-08T11:00:00Z'))).toBe(true)
    expect(snapshotUsable(s, new Date('2026-12-08T13:00:00Z'))).toBe(false)
    expect(snapshotUsable({ ...s, active: false }, new Date('2026-12-02T00:00:00Z'))).toBe(false)
  })
  it('números provisionales: no repiten los de la computadora ni los del servidor', () => {
    expect(nextOfflineNumber('CAJA 1', 0, 0).number).toBe('SC-CAJA1-0001')
    expect(nextOfflineNumber('CAJA1', 4, 9).number).toBe('SC-CAJA1-0010')
    expect(nextOfflineNumber('CAJA1', 12, 9).number).toBe('SC-CAJA1-0013')
  })
  it('busca por código, código de barras, nombre y cantidad*código', () => {
    expect(parseQuery('3*MART-16')).toEqual({ qty: 3, text: 'MART-16' })
    expect(searchProducts(products, 'mart-16').exact?.id).toBe('m')
    expect(searchProducts(products, '7401234567890').exact?.id).toBe('m')
    expect(searchProducts(products, 'clavo').list.map((p) => p.id)).toEqual(['c', 'k'])
  })
  it('existencia local: resta lo vendido sin conexión después de la copia (kits incluidos)', () => {
    const st = localStock(products, [sale([['m', 1]], '2026-12-02T10:00:00Z'), sale([['k', 1]], '2026-12-02T11:00:00Z'), sale([['m', 1]], '2026-12-01T09:00:00Z')], '2026-12-01T12:00:00Z')
    expect(st.get('m')).toBe(1) // 3 - 1 - 1 (la venta anterior a la copia ya estaba descontada)
    expect(st.get('c')).toBe(90)
    expect(availableFor(mart, st, [], byId)).toBe(1)
    expect(availableFor(kit, st, [], byId)).toBe(1)
    expect(availableFor(kit, st, [{ product_id: 'm', code: 'm', name: 'm', unit_code: 'UND', quantity: 1, unit_price: 100, list_price: 100, tax_rate: 15 }], byId)).toBe(0)
  })
  it('IVA: siempre, nunca u opcional según la casilla', () => {
    expect(taxOn('siempre', false)).toBe(true)
    expect(taxOn('nunca', true)).toBe(false)
    expect(taxOn('opcional', false)).toBe(false)
  })
  it('precios con promociones vigentes y totales como el servidor', () => {
    const lines = priceCart([{ product_id: 'm', code: 'MART-16', name: 'M', unit_code: 'UND', quantity: 2, unit_price: 0, list_price: 0, tax_rate: 0 }], byId,
      [{ product_id: 'm', min_qty: 2, promo_price: 90, name: '2x', ends_on: '2026-12-31' }, { product_id: 'm', min_qty: 1, promo_price: 50, name: 'vencida', ends_on: '2026-11-30' }], '2026-12-15')
    expect(lines[0].unit_price).toBe(90)
    expect(offlineTotals(lines, true, true)).toMatchObject({ total: 180, tax: 23.48 })
    expect(offlineTotals(lines, true, false)).toMatchObject({ total: 180, tax: 0 })
  })
  it('cobro: mismas reglas que el servidor (dólares, cambio solo en efectivo)', () => {
    const efe = { method_id: 'e', name: 'Efectivo', kind: 'efectivo', currency: 'NIO' }
    const usd = { method_id: 'u', name: 'Dólares', kind: 'efectivo', currency: 'USD' }
    const tar = { method_id: 't', name: 'Tarjeta', kind: 'tarjeta_credito', currency: 'NIO' }
    expect(checkPayments(250, [{ ...efe, amount: 500 }], null)).toMatchObject({ paid: 500, change: 250 })
    expect(checkPayments(250, [{ ...usd, amount: 0, foreign_amount: 7 }], 36.5)).toMatchObject({ paid: 255.5, change: 5.5 })
    expect(checkPayments(250, [{ ...tar, amount: 300 }], null).error).toMatch(/no son en efectivo/)
    expect(checkPayments(250, [{ ...efe, amount: 200 }], null).error).toMatch(/Falta por cobrar C\$ 50.00/)
    expect(checkPayments(250, [{ ...efe, amount: 250, kind: 'credito' }], null).error).toMatch(/contado/)
  })
  it('corte provisional: total, efectivo neto de cambio y dólares', () => {
    const s1 = sale([['m', 3]], '2026-12-02T10:00:00Z')
    const s2 = sale([['m', 1]], '2026-12-02T10:00:00Z', { totals: { subtotal: 0, tax: 0, total: 250, paid: 255.5, change: 5.5, items: 1 },
      payments: [{ method_id: 'usd', name: 'Dólares', kind: 'efectivo', currency: 'USD', amount: 255.5, foreign_amount: 7 }] })
    const c = provisionalCut([s1, s2, { ...s1, session_id: 'otro' }], 't1')
    expect(c).toMatchObject({ count: 2, total: 550, cashNio: 294.5, usd: 7, pending: 2 })
  })
})
