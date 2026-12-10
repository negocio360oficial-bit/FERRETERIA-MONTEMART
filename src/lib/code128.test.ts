import { describe, expect, it } from 'vitest'
import { code128Values, code128Widths, PATTERNS } from './code128'

describe('Code 128', () => {
  it('codifica texto con el juego B y su dígito verificador', () => {
    // 104 + 48·1 + 42·2 + 42·3 + 17·4 + 18·5 + 19·6 + 35·7 = 879 → 879 mod 103 = 55
    const v = code128Values('PJJ123C')
    expect(v[0]).toBe(104)
    expect(v.at(-2)).toBe(55)
    expect(v.at(-1)).toBe(106)
  })
  it('usa el juego C para códigos numéricos (EAN/UPC)', () => {
    const v = code128Values('7501234567890')
    expect(v[0]).toBe(105)
    // 6 pares en C, cambio a B para el último dígito
    expect(v.slice(1, 7)).toEqual([75, 1, 23, 45, 67, 89])
    expect(v[7]).toBe(100)
  })
  it('cada símbolo suma 11 módulos (13 el de fin)', () => {
    const w = code128Widths('MART-16OZ')
    const symbols = code128Values('MART-16OZ').length
    expect(w.reduce((a, b) => a + b, 0)).toBe((symbols - 1) * 11 + 13)
  })
  it('rechaza caracteres fuera de ASCII imprimible', () => {
    expect(() => code128Values('Ñandú')).toThrow()
    expect(() => code128Values('')).toThrow()
  })
})

describe('tabla de patrones Code 128', () => {
  it('107 patrones únicos, 11 módulos (13 el de fin) y barras con paridad par', () => {
    expect(PATTERNS).toHaveLength(107)
    expect(new Set(PATTERNS).size).toBe(107)
    PATTERNS.forEach((p, i) => {
      const w = p.split('').map(Number)
      expect(w.reduce((a, b) => a + b, 0)).toBe(i === 106 ? 13 : 11)
      if (i < 106) expect((w[0] + w[2] + w[4]) % 2).toBe(0)
    })
    // Valores de referencia del estándar
    expect(PATTERNS[0]).toBe('212222')
    expect(PATTERNS[16]).toBe('123122')
    expect(PATTERNS[104]).toBe('211214')
    expect(PATTERNS[105]).toBe('211232')
  })
})
