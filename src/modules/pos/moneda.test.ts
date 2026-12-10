import { describe, expect, it } from 'vitest'
import { cartTotals, nioToUsdCeil, rateIsStale, usdToNio, type CartLine } from './api'

const line = (price: number, qty = 1, tax = 15): CartLine => ({
  key: 'k', product_id: 'p', code: 'C', name: 'N', unit_code: 'UND', allow_decimals: false, quantity: qty,
  list_price: price, unit_price: null, discount_pct: 0, tax_rate: tax, stock: null, image_url: null,
})

describe('dólares', () => {
  it('convierte como el servidor: US$ × tipo de cambio redondeado al centavo', () => {
    expect(usdToNio(5, 36.5)).toBe(182.5)
    expect(usdToNio(13.67, 36.6243)).toBe(500.65)
    expect(usdToNio(0.5, 36.61)).toBe(18.31) // 18.305 redondea hacia arriba, igual que NUMERIC
    expect(usdToNio(0.1, 36.6243)).toBe(3.66)
  })
  it('los dólares sugeridos siempre alcanzan el total', () => {
    for (const total of [0.01, 1, 99.99, 100, 500, 1234.56, 36.62, 73.25]) {
      for (const rate of [36.5, 36.6243, 36.7, 1, 40.1234]) {
        const usd = nioToUsdCeil(total, rate)
        expect(usdToNio(usd, rate)).toBeGreaterThanOrEqual(total)
        // Y no sobra más de un centavo de dólar.
        expect(usdToNio(usd - 0.01, rate)).toBeLessThan(total)
      }
    }
  })
  it('avisa cuando el tipo de cambio no es del día', () => {
    const now = new Date('2026-12-10T20:00:00Z') // 14:00 en Managua
    expect(rateIsStale('2026-12-10T13:00:00Z', 'America/Managua', now)).toBe(false)
    expect(rateIsStale('2026-12-10T05:00:00Z', 'America/Managua', now)).toBe(true) // 9 de diciembre en Managua
    expect(rateIsStale(null, 'America/Managua', now)).toBe(false)
  })
})

describe('IVA opcional', () => {
  it('con precios con IVA incluido, quitar el IVA no cambia el total', () => {
    expect(cartTotals([line(100)], true, true)).toMatchObject({ total: 100, tax: 13.04, subtotal: 86.96 })
    expect(cartTotals([line(100)], true, false)).toMatchObject({ total: 100, tax: 0, subtotal: 100 })
  })
  it('con precios sin IVA, cobrar IVA suma el 15 %', () => {
    expect(cartTotals([line(100, 2)], false, true)).toMatchObject({ total: 230, tax: 30 })
    expect(cartTotals([line(100, 2)], false, false)).toMatchObject({ total: 200, tax: 0 })
  })
})
