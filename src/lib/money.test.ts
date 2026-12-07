import { describe, expect, it } from 'vitest'
import { addMoney, formatMoney, roundMoney, toMinor } from './money'

describe('money', () => {
  it('suma sin errores de punto flotante', () => {
    expect(addMoney([0.1, 0.2])).toBe(0.3)
    expect(addMoney([380, 120.15, '0.05'])).toBe(500.2)
  })
  it('redondea half-up', () => {
    expect(roundMoney(1.005)).toBe(1.01)
    expect(roundMoney(2.675)).toBe(2.68)
    expect(roundMoney(-1.005)).toBe(-1.01)
  })
  it('convierte a unidades mínimas', () => {
    expect(toMinor('1,234.56')).toBe(123456)
    expect(toMinor('abc')).toBe(0)
  })
  it('formatea córdobas', () => {
    expect(formatMoney(10190)).toBe('C$10,190.00')
    expect(formatMoney(-2850)).toBe('-C$2,850.00')
  })
})
