import { useState } from 'react'
import { Printer, Trash2 } from 'lucide-react'
import { useActiveCompany } from '@/context/CompanyProvider'
import { formatMoney, type MoneySettings } from '@/lib/money'
import { code128Svg } from '@/lib/code128'
import { Button, Card, ErrorBox, Field, Input, PageHeader, Select, Toggle } from '@/components/ui'
import { ProductPicker } from '@/modules/inventario/ProductPicker'
import { formatQty, type ProductRow } from '@/modules/inventario/api'
import { printHtml } from '@/modules/pos/ticket'

type Line = { p: ProductRow; code: string; copies: string }
type Layout = 'rollo50x25' | 'rollo38x25' | 'carta30'
const LAYOUTS: Record<Layout, string> = {
  rollo50x25: 'Rollo térmico 50 × 25 mm (una por etiqueta)',
  rollo38x25: 'Rollo térmico 38 × 25 mm (una por etiqueta)',
  carta30: 'Hoja carta, 30 etiquetas (3 × 10, 66 × 25 mm)',
}
const previewSvg = (code: string) => { try { return code128Svg(code).replace('<svg ', '<svg width="100%" height="100%" ') } catch { return '' } }
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

export function labelsHtml(lines: Array<{ name: string; code: string; price: number | null; copies: number }>, layout: Layout, opts: { price: boolean; name: boolean; company: string; money: MoneySettings }) {
  const roll = layout !== 'carta30'
  const [w, h] = layout === 'rollo38x25' ? [38, 25] : layout === 'rollo50x25' ? [50, 25] : [66, 25.4]
  const one = (l: (typeof lines)[number]) => `<div class="lbl">
      ${opts.name ? `<div class="n">${esc(l.name)}</div>` : `<div class="n">${esc(opts.company)}</div>`}
      <div class="bc">${code128Svg(l.code)}</div>
      <div class="row"><span class="c">${esc(l.code)}</span>${opts.price && l.price != null ? `<b class="p">${esc(formatMoney(l.price, opts.money))}</b>` : ''}</div>
    </div>`
  const all = lines.flatMap((l) => Array.from({ length: l.copies }, () => one(l))).join('')
  return `<!doctype html><html><head><meta charset="utf-8"><title>Etiquetas</title><style>
    @page { size: ${roll ? `${w}mm ${h}mm` : 'letter'}; margin: ${roll ? '0' : '12.7mm 5mm'}; }
    * { box-sizing: border-box; } body { margin: 0; font-family: Arial, sans-serif; color: #000; }
    .sheet { ${roll ? '' : `display: grid; grid-template-columns: repeat(3, ${w}mm); grid-auto-rows: ${h}mm; column-gap: 3mm;`} }
    .lbl { width: ${w}mm; height: ${h}mm; padding: 1.2mm 2mm; display: flex; flex-direction: column; overflow: hidden; ${roll ? 'page-break-after: always; break-after: page;' : ''} }
    .n { font-size: ${w < 45 ? 6.5 : 7.5}pt; line-height: 1.1; max-height: 2.3em; overflow: hidden; font-weight: bold; }
    .bc { flex: 1; min-height: 0; margin: 0.6mm 0; } .bc svg { width: 100%; height: 100%; display: block; }
    .row { display: flex; justify-content: space-between; align-items: baseline; gap: 1mm; }
    .c { font-size: 6.5pt; letter-spacing: 0.3px; } .p { font-size: ${w < 45 ? 8.5 : 10}pt; }
  </style></head><body><div class="sheet">${all}</div></body></html>`
}

/** Etiquetas con código de barras Code 128 (código de barras del producto o código interno). */
export default function EtiquetasPage() {
  const { companyId, company, money } = useActiveCompany()
  const [lines, setLines] = useState<Line[]>([])
  const [layout, setLayout] = useState<Layout>('rollo50x25')
  const [showPrice, setShowPrice] = useState(true)
  const [showName, setShowName] = useState(true)
  const [err, setErr] = useState<string | null>(null)

  function add(p: ProductRow) {
    setLines((ls) => ls.some((l) => l.p.id === p.id) ? ls : [...ls, { p, code: p.barcodes?.[0] ?? p.code, copies: String(Math.max(1, Math.min(100, Math.floor(Number(p.quantity ?? 1)) || 1))) }])
  }
  function print() {
    setErr(null)
    const list = lines.map((l) => ({ name: l.p.name, code: l.code, price: l.p.price1, copies: Math.floor(Number(l.copies)) }))
    if (!list.length) return setErr('Agregue al menos un producto')
    if (list.some((l) => !Number.isFinite(l.copies) || l.copies < 1 || l.copies > 500)) return setErr('La cantidad de etiquetas debe estar entre 1 y 500 por producto')
    if (list.reduce((t, l) => t + l.copies, 0) > 3000) return setErr('Máximo 3000 etiquetas por impresión')
    try {
      printHtml(labelsHtml(list, layout, { price: showPrice, name: showName, company: company.company_name, money }))
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)) }
  }
  const total = lines.reduce((t, l) => t + (Math.floor(Number(l.copies)) || 0), 0)

  return (
    <>
      <PageHeader title="Etiquetas de código de barras" subtitle="Code 128: se lee con cualquier lector de códigos de barras"
        actions={<Button icon={<Printer className="size-4" />} onClick={print} disabled={!lines.length}>Imprimir {total ? `${total} etiqueta(s)` : ''}</Button>} />
      <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
        <Card title="Productos">
          <ProductPicker companyId={companyId} onPick={add} placeholder="Buscar o escanear producto…" autoFocus />
          <ErrorBox error={err} />
          <table className="mt-3 w-full text-sm">
            <thead className="text-left text-xs uppercase text-slate-500"><tr><th>Producto</th><th>Código en la etiqueta</th><th className="text-right">Precio 1</th><th className="w-24 text-right">Etiquetas</th><th /></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {lines.map((l, i) => (
                <tr key={l.p.id}>
                  <td className="py-1.5">{l.p.name}<span className="block text-xs text-slate-500">Existencia {formatQty(l.p.quantity ?? 0)}</span></td>
                  <td>
                    <Select value={l.code} onChange={(e) => setLines(lines.map((x, k) => k === i ? { ...x, code: e.target.value } : x))}>
                      {[...(l.p.barcodes ?? []), l.p.code].filter((v, k, a) => a.indexOf(v) === k).map((c) => <option key={c} value={c}>{c}{c === l.p.code ? ' (código interno)' : ''}</option>)}
                    </Select>
                  </td>
                  <td className="text-right">{l.p.price1 != null ? formatMoney(l.p.price1, money) : '—'}</td>
                  <td><Input inputMode="numeric" className="text-right" aria-label="Cantidad de etiquetas" value={l.copies} onChange={(e) => setLines(lines.map((x, k) => k === i ? { ...x, copies: e.target.value.replace(/\D/g, '') } : x))} /></td>
                  <td className="text-right"><button className="p-1 text-red-600 hover:text-red-800" aria-label="Quitar" onClick={() => setLines(lines.filter((_, k) => k !== i))}><Trash2 className="size-4" /></button></td>
                </tr>
              ))}
              {!lines.length && <tr><td colSpan={5} className="py-6 text-center text-slate-500">Busque productos para agregarlos. La cantidad sugerida es la existencia actual.</td></tr>}
            </tbody>
          </table>
        </Card>
        <Card title="Formato">
          <div className="flex flex-col gap-3">
            <Field label="Papel">{(i) => (
              <Select id={i} value={layout} onChange={(e) => setLayout(e.target.value as Layout)}>
                {(Object.keys(LAYOUTS) as Layout[]).map((k) => <option key={k} value={k}>{LAYOUTS[k]}</option>)}
              </Select>
            )}</Field>
            <Toggle label="Mostrar nombre del producto" checked={showName} onChange={setShowName} />
            <Toggle label="Mostrar precio (lista 1)" checked={showPrice} onChange={setShowPrice} />
            {lines[0] && (
              <div>
                <p className="mb-1 text-xs uppercase text-slate-500">Vista previa</p>
                <div className="rounded border border-slate-300 bg-white p-2">
                  <p className="truncate text-xs font-bold">{showName ? lines[0].p.name : company.company_name}</p>
                  <div className="h-12" dangerouslySetInnerHTML={{ __html: previewSvg(lines[0].code) }} />
                  <p className="flex justify-between text-xs"><span>{lines[0].code}</span>{showPrice && lines[0].p.price1 != null && <b>{formatMoney(lines[0].p.price1, money)}</b>}</p>
                </div>
              </div>
            )}
            <p className="text-xs text-slate-500">En el diálogo de impresión elija la impresora de etiquetas y escala 100 %. Para hoja carta use papel de etiquetas adhesivas de 3 columnas.</p>
          </div>
        </Card>
      </div>
    </>
  )
}
