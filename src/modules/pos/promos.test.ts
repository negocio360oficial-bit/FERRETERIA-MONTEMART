import { describe, expect, it } from 'vitest'
import { applyPromos, cartTotals, type ActivePromo, type CartLine } from './api'

const line = (over: Partial<CartLine> = {}): CartLine => ({
  key: 'k', product_id: 'p1', code: 'CLAVO', name: 'Clavo', unit_code: 'UND', allow_decimals: false, quantity: 1,
  list_price: 10, unit_price: null, discount_pct: 0, tax_rate: 0, stock: null, image_url: null, ...over,
})
const promos: ActivePromo[] = [
  { product_id: 'p1', min_qty: 1, promo_price: 9, name: 'Diciembre', ends_on: '2026-12-31' },
  { product_id: 'p1', min_qty: 100, promo_price: 7, name: 'Mayoreo', ends_on: '2026-12-31' },
]

describe('applyPromos (misma regla que el servidor)', () => {
  it('aplica la promoción vigente para la cantidad', () => {
    expect(applyPromos([line()], promos)[0]).toMatchObject({ list_price: 9, promo: 'Diciembre' })
  })
  it('gana el precio más bajo cuando se alcanza la cantidad mínima', () => {
    expect(applyPromos([line({ quantity: 100 })], promos)[0]).toMatchObject({ list_price: 7, promo: 'Mayoreo' })
  })
  it('no toca otros productos, genéricos ni sube el precio', () => {
    expect(applyPromos([line({ product_id: 'p2' })], promos)[0].list_price).toBe(10)
    expect(applyPromos([line({ product_id: null, generic: { description: 'X', price: 10 } })], promos)[0].list_price).toBe(10)
    expect(applyPromos([line({ list_price: 5 })], promos)[0].list_price).toBe(5)
  })
  it('un precio cambiado a mano prevalece sobre la promoción', () => {
    const [l] = applyPromos([line({ quantity: 2, unit_price: 10 })], promos)
    expect(cartTotals([l], true).total).toBe(20)
  })
})
