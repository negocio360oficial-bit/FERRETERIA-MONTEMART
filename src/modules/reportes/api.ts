import { useQuery } from '@tanstack/react-query'
import { supabase } from '@/lib/supabase'

type Num = number | string
export type ProductSalesRow = {
  product_id: string | null; code: string; description: string; unit_code: string | null; category: string | null
  sales: number; qty: Num; returned: Num; net_qty: Num; revenue: Num; tax: Num; total: Num; cost: Num | null; profit: Num | null; margin: Num | null
}
export type ProductSales = {
  show_costs: boolean; rows: ProductSalesRow[]
  totals: { net_qty: Num; revenue: Num; tax: Num; total: Num; cost: Num | null; profit: Num | null; margin: Num | null }
}
export type SummaryGroup = 'day' | 'month' | 'user' | 'register' | 'branch' | 'category' | 'customer'
export type SummaryRow = { key: string; label: string | null; sales: number; revenue: Num; tax: Num; total: Num; cost: Num | null; profit: Num | null; margin: Num | null }
export type SalesSummary = {
  group: SummaryGroup; show_costs: boolean; rows: SummaryRow[]
  totals: { sales: number; revenue: Num; tax: Num; total: Num; cost: Num | null; profit: Num | null }
}
export type ProfitReport = {
  sales_count: number; net_sales: Num; tax: Num; cost_of_sales: Num; gross_profit: Num; gross_margin: Num | null
  other_income: Num; expenses: Num; net_profit: Num; net_margin: Num | null
  expenses_by_category: Array<{ category: string; amount: Num }>; income_by_category: Array<{ category: string; amount: Num }>
  months: Array<{ month: string; net_sales: Num; cost_of_sales: Num; gross_profit: Num; expenses: Num; other_income: Num; net_profit: Num }>
}
export type InventoryValueRow = {
  product_id: string; code: string; name: string; category: string | null; unit_code: string | null
  qty: Num; min_stock: Num; price1: Num; retail_value: Num; avg_cost: Num | null; cost_value: Num | null
}
export type InventoryValue = {
  show_costs: boolean; rows: InventoryValueRow[]
  totals: { products: number; units: Num; negative: number; below_min: number; retail_value: Num; cost_value: Num | null }
}

async function call<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args)
  if (error) throw error
  return data as T
}

export const useSalesByProduct = (companyId: string, from: string, to: string, branch: string, enabled = true) => useQuery({
  queryKey: ['report_sales_by_product', companyId, from, to, branch],
  enabled: enabled && !!from && !!to,
  queryFn: () => call<ProductSales>('report_sales_by_product', { p_company: companyId, p_from: from, p_to: to, p_branch: branch || null }),
})

export const useSalesSummary = (companyId: string, from: string, to: string, branch: string, group: SummaryGroup, enabled = true) => useQuery({
  queryKey: ['report_sales_summary', companyId, from, to, branch, group],
  enabled: enabled && !!from && !!to,
  queryFn: () => call<SalesSummary>('report_sales_summary', { p_company: companyId, p_from: from, p_to: to, p_branch: branch || null, p_group: group }),
})

export const useProfit = (companyId: string, from: string, to: string, branch: string, enabled = true) => useQuery({
  queryKey: ['report_profit', companyId, from, to, branch],
  enabled: enabled && !!from && !!to,
  queryFn: () => call<ProfitReport>('report_profit', { p_company: companyId, p_from: from, p_to: to, p_branch: branch || null }),
})

export const useInventoryValue = (companyId: string, warehouse: string) => useQuery({
  queryKey: ['report_inventory_value', companyId, warehouse],
  queryFn: () => call<InventoryValue>('report_inventory_value', { p_company: companyId, p_warehouse: warehouse || null }),
})

export const GROUP_LABEL: Record<SummaryGroup, string> = {
  day: 'Día', month: 'Mes', user: 'Vendedor / cajero', register: 'Caja', branch: 'Sucursal', category: 'Categoría', customer: 'Cliente',
}
