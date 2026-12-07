import { useQuery } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase'

export type Unit = { id: string; code: string; name: string; allow_decimals: boolean; status: string }
export type TaxRate = { id: string; name: string; rate: number; kind: string; is_default: boolean; status: string }
export type Category = { id: string; name: string; parent_id: string | null; status: string }
export type Brand = { id: string; name: string; status: string }
export type PriceList = { id: string; position: number; name: string; status: string }
export type Supplier = {
  id: string; code: string | null; trade_name: string; legal_name: string | null; tax_id: string | null; phone: string | null
  email: string | null; address: string | null; contact_name: string | null; payment_terms_days: number; notes: string | null; status: string
}
export type Warehouse = { id: string; branch_id: string; code: string; name: string; is_default: boolean; status: string; branches?: { name: string } | null }

export type ProductRow = {
  id: string; code: string; name: string; category_name: string | null; brand_name: string | null; unit_code: string
  allow_decimals: boolean; barcodes: string[]; price1: number | null; quantity: number | null; min_stock: number
  is_kit: boolean; tracks_lots: boolean; is_service: boolean; status: string; total_count: number
}

export const DOC_TYPES = {
  entrada: { label: 'Entrada de mercancía', short: 'Entrada', perm: 'inventario.entradas' },
  salida: { label: 'Salida de mercancía', short: 'Salida', perm: 'inventario.salidas' },
  ajuste: { label: 'Ajuste de inventario', short: 'Ajuste', perm: 'inventario.ajustes' },
  traslado: { label: 'Traslado entre bodegas', short: 'Traslado', perm: 'inventario.traslados' },
} as const
export type DocType = keyof typeof DOC_TYPES

export const REASONS: Record<DocType, Array<[string, string]>> = {
  entrada: [['compra_directa', 'Compra directa a proveedor'], ['inventario_inicial', 'Inventario inicial'], ['devolucion_cliente', 'Devolución de cliente'], ['sobrante', 'Sobrante'], ['otro', 'Otro']],
  salida: [['merma', 'Merma'], ['danado', 'Producto dañado'], ['vencido', 'Producto vencido'], ['consumo_interno', 'Consumo interno'], ['devolucion_proveedor', 'Devolución a proveedor'], ['robo', 'Robo o extravío'], ['otro', 'Otro']],
  ajuste: [['correccion', 'Corrección de existencias'], ['otro', 'Otro']],
  traslado: [['traslado', 'Traslado']],
}
export const REASON_LABEL: Record<string, string> = Object.fromEntries(
  [...Object.values(REASONS).flat(), ['inventario_fisico', 'Inventario físico']],
)

export const MOVEMENT_LABEL: Record<string, string> = {
  entrada: 'Entrada', salida: 'Salida', ajuste: 'Ajuste', traslado_salida: 'Traslado (sale)', traslado_entrada: 'Traslado (entra)',
  venta: 'Venta', devolucion_venta: 'Devolución de venta', compra: 'Compra', devolucion_compra: 'Devolución a proveedor', anulacion: 'Anulación',
}

function catalog<T>(table: string, companyId: string, order: string, select = '*') {
  return {
    queryKey: [table, companyId],
    queryFn: async () => {
      const { data, error } = await supabase.from(table).select(select).eq('company_id', companyId).order(order)
      if (error) throw error
      return data as unknown as T[]
    },
    staleTime: 60_000,
  }
}

export const useUnits = (c: string) => useQuery(catalog<Unit>('product_units', c, 'code'))
export const useTaxRates = (c: string) => useQuery(catalog<TaxRate>('tax_rates', c, 'name'))
export const useCategories = (c: string) => useQuery(catalog<Category>('product_categories', c, 'name'))
export const useBrands = (c: string) => useQuery(catalog<Brand>('product_brands', c, 'name'))
export const usePriceLists = (c: string) => useQuery(catalog<PriceList>('price_lists', c, 'position'))
export const useSuppliers = (c: string, enabled = true) => useQuery({ ...catalog<Supplier>('suppliers', c, 'trade_name'), enabled })
export const useWarehouses = (c: string) => useQuery(catalog<Warehouse>('warehouses', c, 'name', '*, branches(name)'))

/** Bodega preferida: la principal de la sucursal activa, si es visible. */
export function pickWarehouse(list: Warehouse[] | undefined, branchId: string | undefined) {
  const active = (list ?? []).filter((w) => w.status === 'activo')
  return active.find((w) => w.branch_id === branchId && w.is_default) ?? active.find((w) => w.branch_id === branchId) ?? active[0]
}

export const warehouseLabel = (w: Warehouse) => `${w.branches?.name ?? ''} · ${w.name}`

export async function searchProducts(companyId: string, q: string, opts: { warehouse?: string; limit?: number; offset?: number; status?: string | null; category?: string; kind?: string } = {}) {
  const { data, error } = await supabase.rpc('search_products', {
    p_company: companyId, p_query: q || null, p_warehouse: opts.warehouse ?? null, p_category: opts.category || null,
    p_status: opts.status === undefined ? 'activo' : opts.status, p_kind: opts.kind || null, p_limit: opts.limit ?? 25, p_offset: opts.offset ?? 0,
  })
  if (error) throw error
  return (data ?? []) as ProductRow[]
}

export function formatQty(n: number | string | null | undefined, decimals = true) {
  if (n == null) return '—'
  return Number(n).toLocaleString('es-NI', { maximumFractionDigits: decimals ? 3 : 0 })
}

/** Exporta filas a CSV (UTF-8 con BOM para que Excel lo abra con acentos). */
export function downloadCsv(filename: string, header: string[], rows: Array<Array<string | number | null | undefined>>) {
  const esc = (v: string | number | null | undefined) => {
    const s = v == null ? '' : String(v)
    return /[",;\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  const body = [header, ...rows].map((r) => r.map(esc).join(',')).join('\r\n')
  const blob = new Blob(['﻿' + body], { type: 'text/csv;charset=utf-8' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = filename
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}

/** Lector CSV (comillas, separador coma o punto y coma). */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^﻿/, '')
  const firstLine = src.split(/\r?\n/, 1)[0] ?? ''
  const sep = (firstLine.match(/;/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0) ? ';' : ','
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') { cell += '"'; i++ }
      else if (ch === '"') quoted = false
      else cell += ch
    } else if (ch === '"') quoted = true
    else if (ch === sep) { row.push(cell); cell = '' }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++
      row.push(cell); cell = ''
      if (row.some((c) => c.trim() !== '')) rows.push(row)
      row = []
    } else cell += ch
  }
  row.push(cell)
  if (row.some((c) => c.trim() !== '')) rows.push(row)
  return rows
}
