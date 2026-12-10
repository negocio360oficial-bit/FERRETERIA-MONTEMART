// Aritmética monetaria segura: se opera en unidades mínimas (centavos) con
// enteros para evitar errores de punto flotante. La base de datos usa NUMERIC
// y es la fuente de verdad de todos los cálculos que se guardan.

export type MoneySettings = { symbol: string; decimals: number }

export const DEFAULT_MONEY: MoneySettings = { symbol: 'C$', decimals: 2 }

export function toMinor(value: number | string, decimals = 2): number {
  const n = typeof value === 'string' ? Number(value.replace(/,/g, '')) : value
  if (!Number.isFinite(n)) return 0
  const factor = 10 ** decimals
  // Redondeo half-up simétrico, corrigiendo el error binario con EPSILON.
  return Math.sign(n) * Math.round(Math.abs(n) * factor + Number.EPSILON * factor)
}

export function fromMinor(minor: number, decimals = 2): number {
  return minor / 10 ** decimals
}

export function addMoney(values: Array<number | string>, decimals = 2): number {
  return fromMinor(values.reduce<number>((acc, v) => acc + toMinor(v, decimals), 0), decimals)
}

export function roundMoney(value: number | string, decimals = 2): number {
  return fromMinor(toMinor(value, decimals), decimals)
}

export function formatMoney(value: number | string | null | undefined, s: MoneySettings = DEFAULT_MONEY): string {
  const n = roundMoney(value ?? 0, s.decimals)
  const abs = Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: s.decimals, maximumFractionDigits: s.decimals })
  return `${n < 0 ? '-' : ''}${s.symbol}${abs}`
}

/** Fecha sin hora (YYYY-MM-DD → dd/mm/aaaa) sin desfase por zona horaria. */
export function formatDate(d: string | null | undefined): string {
  if (!d) return ''
  const [y, m, day] = d.slice(0, 10).split('-')
  return `${day}/${m}/${y}`
}

export function formatDateTime(iso: string | null | undefined, timeZone = 'America/Managua'): string {
  if (!iso) return ''
  return new Date(iso).toLocaleString('es-NI', { timeZone, dateStyle: 'short', timeStyle: 'short' })
}
