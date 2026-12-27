import { describe, expect, it } from 'vitest'
import { norm, saleTicketHtml, type Header } from './ticket'

const h: Header = {
  company: { name: 'FERRETERIA MONTEMART', legal_name: 'Ferretería  MonteMart', tax_id: '6100204900002C', address: 'Bonanza', phone: '5818', logo_url: null },
  branch: {},
  settings: { ticket_header: 'FERRETERÍA MONTEMART\nAbierto de 7 a 6', timezone: 'America/Managua' },
}
const sale = {
  number: 'TA-000001', registers: { code: 'CAJA1' }, created_at: '2026-12-07T19:50:00-06:00', customer_name: 'Público en general',
  doc_type: 'ticket', status: 'completada', subtotal: 30, tax_total: 0, total: 30, discount_total: 0, change_amount: 20,
  sale_items: [{ line_no: 1, code: 'A', description: 'APAGADOR', quantity: 1, unit_price: 30, discount_amount: 0, line_total: 30, unit_code: 'UND' }],
  sale_payments: [{ amount: 50, reference: null, kind: 'efectivo', currency: 'NIO', payment_methods: { name: 'Efectivo' } }],
}

describe('ticket', () => {
  ;(globalThis as { window?: unknown }).window = { location: { href: 'http://x/' } }
  it('usa el logo ya descargado para no esperar a la red al imprimir', () => {
    const logo = 'data:image/svg+xml;base64,PHN2Zy8+'
    const html = saleTicketHtml({ ...h, company: { ...h.company, logo_data: logo } }, sale, null, { symbol: 'C$', decimals: 2 } as never)
    expect(html).toContain(`src="${logo}"`)
    const sin = saleTicketHtml(h, sale, null, { symbol: 'C$', decimals: 2 } as never)
    expect(sin).toContain('src="http://x/brand/logo-ticket.svg"')
  })
  it('compara sin tildes ni mayúsculas', () => {
    expect(norm(' Ferretería  MonteMart ')).toBe('FERRETERIA MONTEMART')
  })
  it('no repite el nombre de la empresa en el encabezado', () => {
    const html = saleTicketHtml(h, sale, null, { symbol: 'C$', decimals: 2 } as never)
    const veces = html.match(/>[^<]*FERRETER[IÍ]A\s+MONTEMART[^<]*</gi) ?? []
    expect(veces).toHaveLength(1)
    expect(html).toContain('Abierto de 7 a 6')
  })
  it('el cajero sin correo aparece con su nombre de usuario, nunca la dirección interna', () => {
    const html = saleTicketHtml(h, sale, { full_name: '', email: 'carlos@usuarios.montemart.invalid' }, { symbol: 'C$', decimals: 2 } as never)
    expect(html).toContain('CAJERO: carlos')
    expect(html).not.toContain('.invalid')
  })
})
