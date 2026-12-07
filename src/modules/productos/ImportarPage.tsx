import { useEffect, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { ArrowLeft, Download, FileUp } from 'lucide-react'
import { useActiveCompany } from '@/context/CompanyProvider'
import { supabase } from '@/lib/supabase'
import { assertRpcOk, friendlyError } from '@/lib/errors'
import { Button, Card, ErrorBox, Field, PageHeader, Select, useToast } from '@/components/ui'
import { downloadCsv, parseCsv, pickWarehouse, useWarehouses, warehouseLabel } from '@/modules/inventario/api'

const COLUMNS = ['code', 'name', 'barcode', 'category', 'brand', 'unit', 'cost', 'price1', 'price2', 'price3', 'price4', 'price5', 'min_stock', 'max_stock', 'initial_stock', 'description']
const ALIASES: Record<string, string> = {
  codigo: 'code', 'código': 'code', clave: 'code', nombre: 'name', descripcion: 'name', 'descripción': 'name', producto: 'name',
  codigo_barras: 'barcode', 'código de barras': 'barcode', 'c. barras': 'barcode', categoria: 'category', 'categoría': 'category',
  marca: 'brand', unidad: 'unit', costo: 'cost', precio: 'price1', precio1: 'price1', precio2: 'price2', precio3: 'price3',
  minimo: 'min_stock', 'mínimo': 'min_stock', maximo: 'max_stock', 'máximo': 'max_stock', existencia: 'initial_stock', existencia_inicial: 'initial_stock', notas: 'description',
}
const BATCH = 500
type Result = { created: number; updated: number; errors: Array<{ fila: number; codigo?: string; error: string }>; docs: string[] }

export default function ImportarPage() {
  const { companyId, can, branch } = useActiveCompany()
  const qc = useQueryClient()
  const toast = useToast()
  const whs = useWarehouses(companyId)
  const [rows, setRows] = useState<Record<string, string>[]>([])
  const [fileErr, setFileErr] = useState<string | null>(null)
  const [wh, setWh] = useState('')
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState(0)
  const [result, setResult] = useState<Result | null>(null)
  useEffect(() => { if (!wh && whs.data) setWh(pickWarehouse(whs.data, branch?.id)?.id ?? '') }, [whs.data, wh, branch?.id])

  async function onFile(file: File | undefined) {
    setFileErr(null); setResult(null); setRows([])
    if (!file) return
    if (!/\.(csv|txt)$/i.test(file.name)) return setFileErr('Use un archivo CSV. En Excel: Archivo › Guardar como › CSV UTF-8.')
    if (file.size > 5 * 1024 * 1024) return setFileErr('El archivo supera 5 MB')
    const table = parseCsv(await file.text())
    if (table.length < 2) return setFileErr('El archivo no tiene filas de datos')
    const header = table[0].map((h) => { const k = h.trim().toLowerCase(); return COLUMNS.includes(k) ? k : ALIASES[k] ?? '' })
    if (!header.includes('code') || !header.includes('name')) return setFileErr('Faltan las columnas obligatorias "code" y "name" (o "codigo" y "nombre")')
    const NUMERIC = new Set(['cost', 'price1', 'price2', 'price3', 'price4', 'price5', 'min_stock', 'max_stock', 'initial_stock'])
    // Excel en español usa coma decimal (12,50) y a veces símbolo de moneda.
    const clean = (h: string, v: string) => (NUMERIC.has(h) ? v.replace(/^C\$\s*/i, '').replace(/^(\d+),(\d+)$/, '$1.$2') : v)
    setRows(table.slice(1).map((r) => Object.fromEntries(header.map((h, i) => [h, clean(h, (r[i] ?? '').trim())]).filter(([h]) => h))))
  }

  async function run() {
    setBusy(true); setProgress(0)
    const acc: Result = { created: 0, updated: 0, errors: [], docs: [] }
    try {
      for (let i = 0; i < rows.length; i += BATCH) {
        const { data, error } = await supabase.rpc('import_products', { p_company: companyId, p_rows: rows.slice(i, i + BATCH), p_warehouse: wh || null })
        if (error) throw error
        const r = assertRpcOk(data) as unknown as { created: number; updated: number; errors: Result['errors']; initial_document: string | null }
        acc.created += r.created; acc.updated += r.updated
        acc.errors.push(...r.errors.map((e) => ({ ...e, fila: e.fila ? e.fila + i : 0 })))
        if (r.initial_document) acc.docs.push(r.initial_document)
        setProgress(Math.min(rows.length, i + BATCH))
      }
      toast.success(`Importación terminada: ${acc.created} nuevos, ${acc.updated} actualizados`)
    } catch (e) {
      acc.errors.push({ fila: 0, error: friendlyError(e) })
    } finally {
      setResult(acc); setBusy(false)
      await qc.invalidateQueries({ queryKey: ['products', companyId] })
    }
  }

  return (
    <>
      <PageHeader title="Importar productos" subtitle="Alta y actualización masiva desde Excel (CSV)"
        actions={<Link to="/productos" className="inline-flex min-h-10 items-center gap-2 rounded-lg px-3 text-sm text-slate-600 hover:bg-slate-100"><ArrowLeft className="size-4" /> Catálogo</Link>} />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="1. Prepare el archivo">
          <ul className="list-disc space-y-1 pl-5 text-sm text-slate-600">
            <li>Columnas obligatorias: <b>code</b> (código interno) y <b>name</b> (descripción).</li>
            <li>Opcionales: barcode, category, brand, unit (UND, KG, MT…), cost, price1 a price5, min_stock, max_stock, initial_stock, description.</li>
            <li>Si el código ya existe, se actualizan sus datos y precios (el costo de productos existentes no se cambia).</li>
            <li>Las categorías y marcas que no existan se crean automáticamente.</li>
            <li>initial_stock crea una entrada de «Inventario inicial» solo para productos nuevos.</li>
          </ul>
          <Button className="mt-3" variant="secondary" icon={<Download className="size-4" />}
            onClick={() => downloadCsv('plantilla_productos.csv', COLUMNS, [['MART-16', 'Martillo de uña 16 oz', '7501234567890', 'Herramientas', 'Truper', 'UND', '180', '250', '235', '', '', '', '5', '50', '20', '']])}>
            Descargar plantilla
          </Button>
        </Card>
        <Card title="2. Cargue e importe">
          <div className="flex flex-col gap-3">
            <label className="flex cursor-pointer items-center justify-center gap-2 rounded-lg border-2 border-dashed border-slate-300 p-6 text-sm text-slate-600 hover:bg-slate-50">
              <FileUp className="size-5" /> Seleccionar archivo CSV
              <input type="file" accept=".csv,.txt,text/csv" className="hidden" onChange={(e) => void onFile(e.target.files?.[0])} />
            </label>
            <ErrorBox error={fileErr} />
            {rows.length > 0 && <p className="text-sm">Filas leídas: <b>{rows.length}</b></p>}
            {can('inventario.entradas') && (
              <Field label="Bodega para existencia inicial">{(i) => (
                <Select id={i} value={wh} onChange={(e) => setWh(e.target.value)}>
                  <option value="">No cargar existencias</option>
                  {whs.data?.filter((w) => w.status === 'activo').map((w) => <option key={w.id} value={w.id}>{warehouseLabel(w)}</option>)}
                </Select>
              )}</Field>
            )}
            <Button disabled={rows.length === 0 || busy} loading={busy} onClick={run}>
              {busy ? `Importando ${progress} de ${rows.length}…` : 'Importar'}
            </Button>
          </div>
        </Card>
      </div>
      {rows.length > 0 && !result && (
        <Card title="Vista previa (primeras 10 filas)" className="mt-4">
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead><tr>{COLUMNS.filter((c) => rows.some((r) => r[c])).map((c) => <th key={c} className="px-2 py-1 text-left">{c}</th>)}</tr></thead>
              <tbody>{rows.slice(0, 10).map((r, i) => <tr key={i} className="border-t">{COLUMNS.filter((c) => rows.some((x) => x[c])).map((c) => <td key={c} className="px-2 py-1">{r[c]}</td>)}</tr>)}</tbody>
            </table>
          </div>
        </Card>
      )}
      {result && (
        <Card title="Resultado" className="mt-4">
          <p className="text-sm">Nuevos: <b>{result.created}</b> · Actualizados: <b>{result.updated}</b> · Con error: <b className={result.errors.length ? 'text-red-600' : ''}>{result.errors.length}</b>
            {result.docs.length > 0 && <> · Entradas de inventario inicial: {result.docs.join(', ')}</>}</p>
          {result.errors.length > 0 && (
            <ul className="mt-2 max-h-80 overflow-y-auto text-sm text-red-700">
              {result.errors.map((e, i) => <li key={i}>{e.fila ? `Fila ${e.fila + 1}` : 'General'}{e.codigo ? ` (${e.codigo})` : ''}: {e.error}</li>)}
            </ul>
          )}
        </Card>
      )}
    </>
  )
}
