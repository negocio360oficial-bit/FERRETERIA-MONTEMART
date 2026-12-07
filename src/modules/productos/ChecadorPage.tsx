import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ScanBarcode } from 'lucide-react'
import { useActiveCompany } from '@/context/CompanyProvider'
import { supabase } from '@/lib/supabase'
import { friendlyError } from '@/lib/errors'
import { formatMoney } from '@/lib/money'
import { Card, ErrorBox, PageHeader, Spinner } from '@/components/ui'
import { ProductPicker } from '@/modules/inventario/ProductPicker'
import { formatQty, pickWarehouse, usePriceLists, useWarehouses, type ProductRow } from '@/modules/inventario/api'

/** Checador de precios: escanear y ver precios por lista y existencia de la sucursal. */
export default function ChecadorPage() {
  const { companyId, branch, money } = useActiveCompany()
  const whs = useWarehouses(companyId)
  const lists = usePriceLists(companyId)
  const [wh, setWh] = useState('')
  const [p, setP] = useState<ProductRow | null>(null)
  useEffect(() => { if (!wh && whs.data) setWh(pickWarehouse(whs.data, branch?.id)?.id ?? '') }, [whs.data, wh, branch?.id])

  const prices = useQuery({
    queryKey: ['checador_prices', p?.id],
    enabled: !!p,
    queryFn: async () => {
      const { data, error } = await supabase.from('product_prices').select('price_list_id,price').eq('product_id', p!.id)
      if (error) throw error
      return data
    },
  })

  return (
    <>
      <PageHeader title="Checador de precios" subtitle={`Sucursal ${branch?.name ?? ''}`} />
      <Card>
        <ProductPicker companyId={companyId} warehouseId={wh || undefined} autoFocus onPick={setP} placeholder="Escanee el código de barras del producto…" />
      </Card>
      {p ? (
        <Card className="mt-4">
          <p className="font-mono text-sm text-slate-500">{p.code}{p.barcodes[0] ? ` · ${p.barcodes[0]}` : ''}</p>
          <h2 className="text-2xl font-bold text-slate-900 sm:text-3xl">{p.name}</h2>
          <p className="mt-4 text-5xl font-black text-blue-700">{p.price1 == null ? 'Sin precio' : formatMoney(p.price1, money)}</p>
          <p className="text-sm text-slate-500">Precio por {p.unit_code}</p>
          {prices.isLoading ? <Spinner /> : prices.error ? <ErrorBox error={friendlyError(prices.error)} /> : (
            <ul className="mt-4 grid gap-2 sm:grid-cols-3">
              {lists.data?.filter((l) => l.status === 'activo' && l.position > 1).map((l) => {
                const v = prices.data?.find((x) => x.price_list_id === l.id)
                return <li key={l.id} className="rounded-lg bg-slate-100 p-3 text-sm"><span className="text-slate-500">{l.name}</span><br /><b className="text-lg">{v ? formatMoney(v.price, money) : '—'}</b></li>
              })}
            </ul>
          )}
          {!p.is_kit && !p.is_service && p.quantity != null && (
            <p className={`mt-4 text-lg font-semibold ${Number(p.quantity) <= 0 ? 'text-red-600' : 'text-emerald-700'}`}>Existencia en sucursal: {formatQty(p.quantity, p.allow_decimals)} {p.unit_code}</p>
          )}
        </Card>
      ) : (
        <div className="mt-10 flex flex-col items-center text-slate-400"><ScanBarcode className="size-16" /><p>Esperando lectura…</p></div>
      )}
    </>
  )
}
