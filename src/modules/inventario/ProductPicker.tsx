import { useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Barcode, Loader2, Search } from 'lucide-react'
import { cx } from '@/components/ui'
import { friendlyError } from '@/lib/errors'
import { formatQty, searchProducts, type ProductRow } from './api'

/**
 * Buscador por nombre, código interno o código de barras. Con lector: el
 * lector escribe el código + Enter y, si hay coincidencia exacta, se agrega directo.
 */
export function ProductPicker({ companyId, warehouseId, onPick, exclude, placeholder, autoFocus, filter }: {
  companyId: string
  warehouseId?: string
  onPick: (p: ProductRow) => void
  exclude?: (p: ProductRow) => string | null
  placeholder?: string
  autoFocus?: boolean
  filter?: (p: ProductRow) => boolean
}) {
  const [text, setText] = useState('')
  const [q, setQ] = useState('')
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const [msg, setMsg] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const t = setTimeout(() => setQ(text.trim()), 250)
    return () => clearTimeout(t)
  }, [text])

  const res = useQuery({
    queryKey: ['product_search', companyId, warehouseId, q],
    enabled: q.length > 0,
    queryFn: () => searchProducts(companyId, q, { warehouse: warehouseId, limit: 12 }),
  })
  const items = (res.data ?? []).filter((p) => !filter || filter(p))

  function pick(p: ProductRow) {
    const why = exclude?.(p)
    if (why) { setMsg(why); return }
    onPick(p)
    setText(''); setQ(''); setOpen(false); setActive(0); setMsg(null)
    inputRef.current?.focus()
  }

  async function onEnter() {
    const term = text.trim()
    if (!term) return
    // Coincidencia exacta (código o código de barras) sin esperar la búsqueda diferida.
    const list = q === term && res.data ? items : (await searchProducts(companyId, term, { warehouse: warehouseId, limit: 12 })).filter((p) => !filter || filter(p))
    const exact = list.find((p) => p.code === term.toUpperCase() || p.barcodes.includes(term.toUpperCase()))
    if (exact) return pick(exact)
    if (open && list[active]) return pick(list[active])
    if (list.length === 1) return pick(list[0])
    setQ(term); setOpen(true)
    if (list.length === 0) setMsg(`No se encontró «${term}»`)
  }

  return (
    <div className="relative">
      <div className="flex items-center gap-2 rounded-lg border-2 border-blue-600 bg-white px-3 focus-within:ring-2 focus-within:ring-blue-200">
        <Barcode className="size-5 shrink-0 text-slate-500" />
        <input
          ref={inputRef}
          autoFocus={autoFocus}
          value={text}
          placeholder={placeholder ?? 'Escanee o escriba código, código de barras o nombre…'}
          className="min-h-11 w-full bg-transparent text-base outline-none"
          onChange={(e) => { setText(e.target.value); setOpen(true); setActive(0); setMsg(null) }}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') { e.preventDefault(); void onEnter() }
            else if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(a + 1, items.length - 1)) }
            else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)) }
            else if (e.key === 'Escape') setOpen(false)
          }}
          aria-label="Buscar producto"
        />
        {res.isFetching ? <Loader2 className="size-4 animate-spin text-slate-400" /> : <Search className="size-4 text-blue-600" />}
      </div>
      {msg && <p className="mt-1 text-xs text-red-600">{msg}</p>}
      {res.error && <p className="mt-1 text-xs text-red-600">{friendlyError(res.error)}</p>}
      {open && q && items.length > 0 && (
        <ul className="absolute z-30 mt-1 max-h-80 w-full overflow-y-auto rounded-lg border border-slate-200 bg-white shadow-lg">
          {items.map((p, i) => (
            <li key={p.id}>
              <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => pick(p)}
                className={cx('flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm', i === active ? 'bg-blue-50' : 'hover:bg-slate-50')}>
                <span className="min-w-0">
                  <span className="block truncate font-medium">{p.name}</span>
                  <span className="text-xs text-slate-500">{p.code}{p.barcodes[0] ? ` · ${p.barcodes[0]}` : ''} · {p.unit_code}{p.tracks_lots ? ' · Lotes' : ''}{p.is_kit ? ' · Kit' : ''}</span>
                </span>
                {p.quantity != null && <span className={cx('shrink-0 text-xs font-semibold', Number(p.quantity) <= 0 ? 'text-red-600' : 'text-slate-600')}>Exist. {formatQty(p.quantity)}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
