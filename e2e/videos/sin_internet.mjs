// Video 5 · Vender sin internet y programa para Windows.
import { grabar, sql } from './harness.mjs'

const tile = (ui, name) => ui.page.getByRole('link', { name, exact: true }).or(ui.page.getByRole('button', { name, exact: true }))
const tab = (ui, name) => ui.page.getByRole('tab', { name, exact: true }).or(ui.page.getByRole('button', { name, exact: true }))
const label = (ui, l) => ui.page.getByLabel(l, { exact: true })

await grabar({
  nombre: '5-sin-internet-y-programa-windows',
  titulo: 'Ferretería MonteMart · Vender sin internet y programa para Windows',
  pasos: [
    { voz: 'En este video verá dos cosas: cómo instalar el programa para Windows, y cómo seguir vendiendo cuando se cae el internet.' },
    { voz: 'En la pantalla de ingreso está el botón Descargar programa para Windows. Descárguelo y ábralo en la computadora de la caja.', accion: async (ui) => {
      await ui.highlight(ui.page.getByRole('link', { name: 'Descargar programa para Windows' }), 3500)
    } },
    { voz: 'Si Windows muestra el aviso: Windows protegió su PC, toque Más información, y luego Ejecutar de todas formas. Siga los pasos y quedará un acceso directo en el escritorio.' },
    { voz: 'La primera vez, abra el programa con internet. Después también abre aunque no haya conexión.' },
    { voz: 'Ahora entra la cajera María, que ya tiene su turno abierto.', accion: async (ui) => {
      await ui.type(label(ui, 'Usuario o correo'), 'maria')
      await ui.type(label(ui, 'Contraseña'), ui.PASSWORD)
      await ui.click(ui.page.getByRole('button', { name: 'Ingresar' }))
      await ui.page.waitForURL((u) => !u.hash.startsWith('#/login'))
      await ui.click(tab(ui, 'Ventas')); await ui.click(tile(ui, 'Punto de venta'))
      await ui.page.getByPlaceholder(/Escanee o escriba/).first().waitFor()
    } },
    { voz: 'Arriba, junto al turno, el sistema indica: Lista para vender sin internet. Mientras hay conexión, guarda cada diez minutos una copia de los productos, precios y existencias.', accion: async (ui) => {
      await ui.highlight(ui.page.getByText('Lista para vender sin internet'), 3500)
    } },
    { voz: 'Ahora se cae el internet. Al buscar un producto, el sistema se da cuenta y cambia solo al modo sin conexión.', accion: async (ui) => {
      ui.internet(false)
      await ui.type(ui.page.getByPlaceholder(/Escanee o escriba/).first(), 'MART-16')
      await ui.page.keyboard.press('Enter')
      await ui.page.getByText('SIN CONEXIÓN · Ventas de contado').waitFor({ timeout: 20000 })
    } },
    { voz: 'La barra se pone naranja. Sin internet solo se vende de contado: efectivo, tarjeta, transferencia o dólares. No hay crédito ni descuentos.', accion: async (ui) => {
      await ui.highlight(ui.page.getByText('SIN CONEXIÓN · Ventas de contado'), 3000)
    } },
    { voz: 'Se vende igual que siempre. Por ejemplo, dos martillos: escriba 2, asterisco, y el código.', accion: async (ui) => {
      await ui.type(label(ui, 'Buscar producto'), '2*MART-16'); await ui.page.keyboard.press('Enter')
      await ui.page.getByText('Martillo de uña 16 oz').first().waitFor()
    } },
    { voz: 'Presione Cobrar, escriba el efectivo recibido, y cobre.', accion: async (ui) => {
      await ui.click(ui.page.getByRole('button', { name: 'COBRAR' }))
      await ui.type(ui.page.getByRole('dialog').getByLabel('Efectivo', { exact: true }), '600')
      await ui.click(ui.page.getByRole('dialog').getByRole('button', { name: 'Cobrar' }))
      await ui.page.getByText(/Venta guardada: SC-/).waitFor()
    } },
    { voz: 'La venta queda guardada en esta computadora con un número provisional, que empieza con S C y el nombre de la caja. El ticket sale con la leyenda: venta sin conexión.', accion: async (ui) => {
      await ui.highlight(ui.page.getByText(/Venta guardada: SC-/), 3500)
    } },
    { voz: 'Arriba se ve cuántas ventas faltan por enviar, y cuántos días quedan para trabajar así. El máximo es siete días.', accion: async (ui) => {
      await ui.highlight(ui.page.getByText(/Pendientes de enviar/), 3500)
    } },
    { voz: 'Si necesita, el botón Corte provisional imprime lo vendido sin conexión. El corte oficial se hace cuando vuelve el internet.', accion: async (ui) => {
      await ui.highlight(ui.page.getByRole('button', { name: 'Corte provisional' }), 3000)
    } },
    { voz: 'Mientras tanto, en otra caja vendieron casi todos los martillos. Eso no es problema.', accion: async () => {
      sql("update public.inventory_stock set quantity = 1 where product_id = (select id from public.products where code = 'MART-16')")
    } },
    { voz: 'Vuelve el internet. Puede esperar, o presionar Revisar conexión.', accion: async (ui) => {
      ui.internet(true)
      await ui.click(ui.page.getByRole('button', { name: 'Revisar conexión' }))
      await ui.page.getByText('Volvió el internet').waitFor({ timeout: 25000 })
    } },
    { voz: 'Las ventas guardadas se envían solas, y reciben su número oficial. Cuando el contador llega a cero, presione Volver al sistema normal.', accion: async (ui) => {
      await ui.page.waitForFunction(() => document.querySelector('[aria-label="Ventas pendientes de enviar"]')?.textContent === '0', null, { timeout: 25000 })
      await ui.highlight(ui.page.getByLabel('Ventas pendientes de enviar'), 1500)
      await ui.click(ui.page.getByRole('button', { name: 'Volver al sistema normal' }))
      await ui.page.getByText('Lista para vender sin internet').waitFor({ timeout: 20000 })
    } },
    { voz: 'Importante: no cierre sesión ni cierre el turno mientras haya ventas sin enviar. El sistema no lo permite, para que ninguna venta se pierda.' },
    { voz: 'Ahora el administrador revisa. Cierre la sesión de la cajera y entre con el usuario del administrador.', accion: async (ui) => {
      await ui.click(ui.page.getByRole('button', { name: 'Cerrar sesión' }))
      await ui.click(ui.page.getByRole('dialog').getByRole('button', { name: 'Cerrar sesión' }))
      await ui.type(label(ui, 'Usuario o correo'), 'admin@ferreteria.demo')
      await ui.type(label(ui, 'Contraseña'), ui.PASSWORD)
      await ui.click(ui.page.getByRole('button', { name: 'Ingresar' }))
      await ui.page.getByText('Cajas activas').waitFor()
    } },
    { voz: 'En el panel aparece el aviso: ventas hechas sin conexión necesitan revisión.', accion: async (ui) => {
      await ui.highlight(ui.page.getByText(/ventas hechas sin conexión necesitan revisión/), 3000)
    } },
    { voz: 'En Ventas, toque Ventas sin conexión.', accion: async (ui) => {
      await ui.click(tab(ui, 'Ventas')); await ui.click(tile(ui, 'Ventas sin conexión'))
      await ui.page.getByText('Ventas hechas sin conexión').first().waitFor()
    } },
    { voz: 'Aquí está la venta, con su número provisional y su número oficial. Como solo quedaba un martillo, el sistema aceptó la venta, dejó la existencia en cero, y avisa que falta uno.', accion: async (ui) => {
      await ui.highlight(ui.page.getByText(/Faltante: Martillo/).first(), 4000)
    } },
    { voz: 'Revise el inventario, haga el ajuste si corresponde, y marque la venta como revisada, escribiendo qué se hizo.', accion: async (ui) => {
      await ui.click(ui.page.getByRole('button', { name: 'Marcar revisada' }))
      await ui.type(label(ui, '¿Qué se hizo?'), 'Se contó el inventario de martillos')
      await ui.click(ui.page.getByRole('dialog').getByRole('button', { name: 'Marcar revisada' }))
      await ui.page.getByText('Marcada como revisada').waitFor()
    } },
    { voz: 'Listo. Todo queda en la bitácora. Recuerde: con el programa para Windows, la caja sigue vendiendo aunque se vaya el internet, y todo llega a la nube al volver la conexión.' },
  ],
})
