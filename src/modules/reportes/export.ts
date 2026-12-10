import { downloadCsv } from '@/modules/inventario/api'
import { printHtml } from '@/modules/pos/ticket'

/** Columna exportable: `kind` define el formato en Excel/PDF. */
export type ExportCol = { header: string; kind?: 'text' | 'money' | 'qty' | 'pct' | 'int' }
export type ExportCell = string | number | null | undefined
export type ExportSpec = { title: string; subtitle?: string; filename: string; cols: ExportCol[]; rows: ExportCell[][]; totals?: ExportCell[] }

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
const isNum = (k?: ExportCol['kind']) => k === 'money' || k === 'qty' || k === 'pct' || k === 'int'

export function exportCsv(s: ExportSpec) {
  downloadCsv(`${s.filename}.csv`, s.cols.map((c) => c.header), s.totals ? [...s.rows, s.totals] : s.rows)
}

/** Libro de Excel en formato XML 2003 (SpreadsheetML): números reales, sin librerías. */
export function spreadsheetXml(s: ExportSpec): string {
  const style = (k?: ExportCol['kind']) => (k === 'money' ? 'm' : k === 'qty' ? 'q' : k === 'pct' ? 'p' : k === 'int' ? 'i' : 't')
  const cell = (v: ExportCell, c: ExportCol, bold = false) => {
    const n = typeof v === 'number' ? v : v != null && v !== '' && isNum(c.kind) ? Number(v) : NaN
    const st = `${style(c.kind)}${bold ? 'b' : ''}`
    if (isNum(c.kind) && Number.isFinite(n)) return `<Cell ss:StyleID="${st}"><Data ss:Type="Number">${n}</Data></Cell>`
    return `<Cell ss:StyleID="${bold ? 'tb' : 't'}"><Data ss:Type="String">${esc(v)}</Data></Cell>`
  }
  const styles = ['t', 'm', 'q', 'p', 'i'].flatMap((id) => {
    const fmt = id === 'm' ? '#,##0.00' : id === 'q' ? '#,##0.###' : id === 'p' ? '0.00' : id === 'i' ? '0' : ''
    const f = fmt ? `<NumberFormat ss:Format="${fmt}"/>` : ''
    return [`<Style ss:ID="${id}">${f}</Style>`, `<Style ss:ID="${id}b"><Font ss:Bold="1"/>${f}</Style>`]
  })
  const sheet = esc(s.title.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31))
  return `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
<Styles>${styles.join('')}<Style ss:ID="h"><Font ss:Bold="1"/><Interior ss:Color="#E2E8F0" ss:Pattern="Solid"/></Style></Styles>
<Worksheet ss:Name="${sheet}"><Table>
<Row><Cell ss:StyleID="tb"><Data ss:Type="String">${esc(s.title)}</Data></Cell></Row>
${s.subtitle ? `<Row><Cell ss:StyleID="t"><Data ss:Type="String">${esc(s.subtitle)}</Data></Cell></Row>` : ''}
<Row>${s.cols.map((c) => `<Cell ss:StyleID="h"><Data ss:Type="String">${esc(c.header)}</Data></Cell>`).join('')}</Row>
${s.rows.map((r) => `<Row>${s.cols.map((c, i) => cell(r[i], c)).join('')}</Row>`).join('\n')}
${s.totals ? `<Row>${s.cols.map((c, i) => cell(s.totals![i], c, true)).join('')}</Row>` : ''}
</Table></Worksheet></Workbook>`
}

export function exportExcel(s: ExportSpec) {
  const blob = new Blob([spreadsheetXml(s)], { type: 'application/vnd.ms-excel' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = `${s.filename}.xls`
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}

/** Reporte imprimible en hoja carta; el navegador permite guardarlo como PDF. */
export function reportHtml(s: ExportSpec & { company: string; fmt: (v: ExportCell, c: ExportCol) => string }) {
  const td = (v: ExportCell, c: ExportCol) => `<td class="${isNum(c.kind) ? 'r' : ''}">${esc(s.fmt(v, c))}</td>`
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(s.title)}</title><style>
    @page { size: letter; margin: 12mm; }
    body { font: 11px/1.35 system-ui, sans-serif; color: #0f172a; margin: 0; }
    h1 { font-size: 16px; margin: 0; } .sub { color: #475569; margin: 2px 0 10px; }
    table { width: 100%; border-collapse: collapse; } th { text-align: left; background: #e2e8f0; }
    th, td { padding: 3px 5px; border-bottom: 1px solid #e2e8f0; } .r { text-align: right; font-variant-numeric: tabular-nums; }
    tfoot td { font-weight: bold; border-top: 2px solid #0f172a; } thead { display: table-header-group; }
    .foot { margin-top: 8px; color: #64748b; font-size: 10px; }
  </style></head><body>
  <h1>${esc(s.company)} · ${esc(s.title)}</h1><p class="sub">${esc(s.subtitle ?? '')}</p>
  <table><thead><tr>${s.cols.map((c) => `<th class="${isNum(c.kind) ? 'r' : ''}">${esc(c.header)}</th>`).join('')}</tr></thead>
  <tbody>${s.rows.map((r) => `<tr>${s.cols.map((c, i) => td(r[i], c)).join('')}</tr>`).join('')}</tbody>
  ${s.totals ? `<tfoot><tr>${s.cols.map((c, i) => td(s.totals![i], c)).join('')}</tr></tfoot>` : ''}</table>
  <p class="foot">Generado el ${esc(new Date().toLocaleString('es-NI'))}</p></body></html>`
}

export function printReport(s: Parameters<typeof reportHtml>[0]) {
  printHtml(reportHtml(s))
}
