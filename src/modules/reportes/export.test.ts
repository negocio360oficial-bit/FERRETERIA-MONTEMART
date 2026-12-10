import { describe, expect, it } from 'vitest'
import { reportHtml, spreadsheetXml } from './export'

const spec = {
  title: 'Productos vendidos', subtitle: 'Del 01/12 al 10/12', filename: 'x',
  cols: [{ header: 'Producto' }, { header: 'Cantidad', kind: 'qty' as const }, { header: 'Venta', kind: 'money' as const }],
  rows: [['Clavo <2">', 3, '30.50'], ['Martillo & Co', 1.5, null]],
  totals: ['Total', 4.5, 30.5],
}

describe('exportación de reportes', () => {
  it('Excel: números como Number y texto escapado', () => {
    const x = spreadsheetXml(spec)
    expect(x).toContain('<Data ss:Type="Number">30.5</Data>')
    expect(x).toContain('<Data ss:Type="Number">1.5</Data>')
    expect(x).toContain('Clavo &lt;2&quot;&gt;')
    expect(x).toContain('Martillo &amp; Co')
    expect(x).not.toContain('<2">')
    expect(x).toContain('ss:StyleID="mb"')
  })
  it('PDF/impresión: escapa HTML y alinea números', () => {
    const h = reportHtml({ ...spec, company: 'Ferretería <script>', fmt: (v) => String(v ?? '') })
    expect(h).not.toContain('<script>')
    expect(h).toContain('<td class="r">30.50</td>')
    expect(h).toContain('<tfoot>')
  })
})
