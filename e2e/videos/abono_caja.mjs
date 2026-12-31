// Video 8 · Abonos de clientes desde el punto de venta (F7): estado de cuenta, abono y corte.
// Negocio de ejemplo (seed_base + seed_demo): la cajera María con su turno abierto; nunca datos del cliente.
import { grabar } from './harness.mjs'

const label = (ui, l) => ui.page.getByLabel(l, { exact: true })
const btn = (ui, name, exact = true) => ui.page.getByRole('button', { name, exact })
const lista = (ui) => ui.page.getByRole('dialog', { name: 'Clientes a crédito' })
const cuenta = (ui) => ui.page.getByRole('dialog', { name: 'Estado de cuenta · Constructora El Roble' })
const abono = (ui) => ui.page.getByRole('dialog', { name: 'Abono de Constructora El Roble' })
const buscar = (ui) => ui.page.getByPlaceholder(/Escanee o escriba/).first()
const tarjeta = (dlg, titulo) => dlg.getByText(titulo, { exact: true }).locator('xpath=ancestor::section[1]')

await grabar({
  nombre: '8-abonos-desde-la-caja',
  titulo: 'Ferretería MonteMart · Abonos desde la caja',
  pasos: [
    { voz: 'En este video verá cómo recibir el abono de un cliente a crédito directamente en el punto de venta, para que el dinero quede registrado en el turno de caja.' },
    { voz: 'La cajera María entra con su usuario y abre el punto de venta. Su turno ya está abierto.', accion: async (ui) => {
      await ui.type(label(ui, 'Usuario o correo'), 'maria')
      await ui.type(label(ui, 'Contraseña'), ui.PASSWORD)
      await ui.click(btn(ui, 'Ingresar'))
      await ui.page.waitForURL((u) => !u.hash.startsWith('#/login'))
      await ui.page.evaluate(() => { location.hash = '#/pos' })
      await buscar(ui).waitFor()
    } },
    { voz: 'Supongamos que está atendiendo una venta, y llega un cliente a dejar un abono.', accion: async (ui) => {
      await ui.type(buscar(ui), 'MART-16'); await buscar(ui).press('Enter')
      await ui.page.getByText('Martillo de uña 16 oz').first().waitFor(); await ui.sleep(1200)
    } },
    { voz: 'No hace falta salir de la caja. Presione F7, o el botón Clientes a crédito, a la izquierda.', accion: async (ui) => {
      await ui.highlight(btn(ui, /Clientes a crédito/, false), 2500)
      await buscar(ui).focus(); await ui.page.keyboard.press('F7'); await lista(ui).waitFor(); await ui.sleep(1500)
    } },
    { voz: 'Aquí están todos los clientes con crédito: lo que deben, lo vencido y la fecha de su último abono. Arriba, el total por cobrar.', accion: async (ui) => {
      await ui.highlight(lista(ui).getByRole('table').or(lista(ui).locator('ul')).first(), 4000)
    } },
    { voz: 'Busque al cliente por su nombre, código o teléfono.', accion: async (ui) => {
      await ui.type(lista(ui).getByPlaceholder('Buscar cliente, código o teléfono…'), 'Roble'); await ui.sleep(1200)
    } },
    { voz: 'Con Estado de cuenta ve sus facturas pendientes, cuándo vence cada una, y el historial de todos sus abonos.', accion: async (ui) => {
      await ui.click(lista(ui).getByRole('button', { name: 'Estado de cuenta' }).first())
      await cuenta(ui).waitFor(); await ui.sleep(1500)
      await ui.highlight(tarjeta(cuenta(ui), 'Cuentas por cobrar'), 3500)
      await ui.highlight(tarjeta(cuenta(ui), 'Abonos'), 2500)
    } },
    { voz: 'Para recibir el pago, presione Registrar abono.', accion: async (ui) => {
      await ui.click(cuenta(ui).getByRole('button', { name: 'Registrar abono' })); await abono(ui).waitFor(); await ui.sleep(1000)
    } },
    { voz: 'Elija la forma de pago y escriba el monto. Por ejemplo, dos mil córdobas en efectivo.', accion: async (ui) => {
      await ui.highlight(abono(ui).getByLabel('Forma de pago'), 1800)
      await ui.type(abono(ui).getByLabel('Monto'), '2000'); await ui.sleep(800)
    } },
    { voz: 'El abono se aplica primero a la factura más vieja, o puede elegir a qué factura va. Y sale el recibo para el cliente.', accion: async (ui) => {
      await ui.highlight(abono(ui).getByLabel('Aplicar a'), 2500)
      await ui.highlight(abono(ui).getByText('Imprimir recibo'), 1500)
    } },
    { voz: 'Presione Registrar abono.', accion: async (ui) => {
      await ui.click(abono(ui).getByRole('button', { name: 'Registrar abono' }))
      await ui.page.getByText(/Abono .* registrado/).first().waitFor({ timeout: 15000 })
      await cuenta(ui).waitFor(); await ui.sleep(1500)
    } },
    { voz: 'Listo. El saldo bajó, y el abono ya aparece en el historial, con su número de recibo, la fecha y la forma de pago.', accion: async (ui) => {
      await ui.highlight(tarjeta(cuenta(ui), 'Abonos'), 4000)
    } },
    { voz: 'Presione Escape para volver. La venta que estaba atendiendo sigue ahí, tal como la dejó.', accion: async (ui) => {
      await ui.page.keyboard.press('Escape'); await lista(ui).waitFor(); await ui.sleep(700)
      await ui.page.keyboard.press('Escape'); await ui.sleep(1200)
      await ui.highlight(ui.page.getByText('Martillo de uña 16 oz').first(), 2500)
      if (await ui.page.getByRole('dialog').count()) throw new Error('Debía volver a la caja')
    } },
    { voz: 'Lo más importante: el abono en efectivo entra al turno de quien lo recibió. En el corte de caja aparece en su propia línea, Abonos de clientes, y se suma al efectivo que debe haber en la gaveta.', accion: async (ui) => {
      await ui.click(btn(ui, 'Cerrar turno', false).first())
      const fila = ui.page.getByText('Abonos de clientes (efectivo)').first()
      await fila.waitFor({ timeout: 15000 }); await ui.sleep(800)
      await ui.highlight(fila.locator('xpath=..'), 5000)
    } },
    { voz: 'Así, aunque el dueño no esté en la tienda, todo abono queda registrado en la venta del día, con el nombre de quien lo recibió. Los abonos con tarjeta o transferencia también quedan registrados, pero no se suman al efectivo.' },
    { voz: 'Y funciona igual sin internet: el abono se guarda en la computadora y se envía solo a la nube cuando vuelve la conexión, una sola vez. Gracias por ver este video.' },
  ],
})
