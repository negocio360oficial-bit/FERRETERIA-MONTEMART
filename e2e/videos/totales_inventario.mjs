// Video 7 · Totales del inventario en el Catálogo de productos (costo, ventas esperadas y ganancia).
import { grabar } from './harness.mjs'

const tile = (ui, name) => ui.page.getByRole('link', { name, exact: true }).or(ui.page.getByRole('button', { name, exact: true }))
const tab = (ui, name) => ui.page.getByRole('tab', { name, exact: true }).or(ui.page.getByRole('button', { name, exact: true }))
const label = (ui, l) => ui.page.getByLabel(l, { exact: true })
const tot = (ui) => ui.page.getByRole('region', { name: 'Totales del inventario' })
const kpi = (ui, l) => tot(ui).getByText(l, { exact: true }).locator('xpath=..')
const entrar = async (ui, usuario) => {
  await ui.type(label(ui, 'Usuario o correo'), usuario)
  await ui.type(label(ui, 'Contraseña'), ui.PASSWORD)
  await ui.click(ui.page.getByRole('button', { name: 'Ingresar' }))
  await ui.page.waitForURL((u) => !u.hash.startsWith('#/login'))
}

await grabar({
  nombre: '7-totales-del-inventario',
  titulo: 'Ferretería MonteMart · Totales del inventario',
  pasos: [
    { voz: 'En este video verá la nueva función del Catálogo de productos: cuánto vale su inventario y cuánto espera ganar con él.' },
    { voz: 'Entre con su usuario. En la pestaña Productos, toque Catálogo de productos.', accion: async (ui) => {
      await entrar(ui, 'admin@ferreteria.demo'); await ui.page.getByText('Cajas activas').waitFor()
      await ui.click(tab(ui, 'Productos')); await ui.click(tile(ui, 'Catálogo de productos'))
      await ui.page.getByText('Martillo de uña 16 oz').first().waitFor()
    } },
    { voz: 'Debajo de la lista de productos están los totales del inventario.', accion: async (ui) => {
      await tot(ui).waitFor(); await ui.highlight(tot(ui), 3000)
    } },
    { voz: 'Primero, cuántos productos tienen existencia, y cuántas unidades suman en total.', accion: async (ui) => {
      await ui.highlight(kpi(ui, 'Productos con existencia'), 3500)
    } },
    { voz: 'Costo del inventario: lo que le costó la mercancía que tiene en bodega. Es la existencia de cada producto por su costo promedio.', accion: async (ui) => {
      await ui.highlight(kpi(ui, 'Costo del inventario'), 5000)
    } },
    { voz: 'Ventas esperadas: lo que recibiría si vendiera todo al precio público.', accion: async (ui) => {
      await ui.highlight(kpi(ui, 'Ventas esperadas'), 4000)
    } },
    { voz: 'Y Ganancia esperada: las ventas esperadas menos el costo. Abajo dice qué porcentaje de las ventas es ganancia.', accion: async (ui) => {
      await ui.highlight(kpi(ui, 'Ganancia esperada'), 5000)
    } },
    { voz: 'Los totales se actualizan solos con cada venta, compra o ajuste. Si tiene varias bodegas, se calculan para la bodega elegida arriba.' },
    { voz: 'Un detalle si compara con el programa anterior: aquí ninguna existencia puede quedar en negativo. Un producto en negativo cuenta como cero, en lugar de restar del total. Por eso la cifra puede salir un poco más alta.' },
    { voz: 'Para el detalle producto por producto, con opción de descargarlo en Excel, use Inventario valorizado.', accion: async (ui) => {
      await ui.click(ui.page.getByRole('link', { name: 'Panel' })); await ui.page.getByText('Cajas activas').waitFor()
      await ui.click(tab(ui, 'Productos')); await ui.click(tile(ui, 'Inventario valorizado')); await ui.sleep(2500)
    } },
    { voz: 'Importante: el costo y la ganancia son información reservada. Solo los ven quienes tienen permiso de ver costos, como el dueño o el administrador.' },
    { voz: 'Por ejemplo, si entra la cajera María, en el catálogo ve los productos con su precio y existencia, pero no ve los totales.', accion: async (ui) => {
      await ui.click(ui.page.getByRole('button', { name: 'Cerrar sesión' }).first())
      await ui.click(ui.page.getByRole('dialog').getByRole('button', { name: 'Cerrar sesión' }))
      await entrar(ui, 'maria')
      await ui.page.evaluate(() => { location.hash = '#/productos' })
      await ui.page.getByText('Martillo de uña 16 oz').first().waitFor(); await ui.sleep(1500); await ui.scroll(600)
      if (await tot(ui).count()) throw new Error('La cajera no debería ver los totales')
    } },
    { voz: 'Eso lo controla el sistema en la nube, no solo la pantalla. Gracias por ver este video.' },
  ],
})
