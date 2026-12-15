// Video 1 · Primeros pasos: configurar el sistema y hacer la primera venta.
// Cada paso: «voz» (narración y subtítulo; «texto» si el subtítulo debe decir otra cosa)
// y «accion» (lo que se hace en pantalla mientras se narra).
import { grabar } from './harness.mjs'

const tile = (ui, name) => ui.page.getByRole('link', { name, exact: true }).or(ui.page.getByRole('button', { name, exact: true }))
const tab = (ui, name) => ui.page.getByRole('tab', { name, exact: true }).or(ui.page.getByRole('button', { name, exact: true }))
const label = (ui, l) => ui.page.getByLabel(l, { exact: true })
const panel = async (ui) => { if (await ui.page.getByRole('dialog').count()) { await ui.page.keyboard.press('Escape'); await ui.sleep(500) } await ui.click(ui.page.getByRole('link', { name: 'Panel' })); await ui.page.getByText('Cajas activas').waitFor() }

await grabar({
  nombre: '1-primeros-pasos',
  titulo: 'Ferretería MonteMart · Primeros pasos',
  pasos: [
    { voz: 'Bienvenido al sistema de Ferretería MonteMart. En este video vamos a dejar el sistema listo para trabajar, paso a paso, y al final haremos la primera venta.' },
    { voz: 'Para entrar, escriba el correo y la contraseña de su cuenta, y presione Ingresar.', accion: async (ui) => {
      await ui.type(label(ui, 'Usuario o correo'), 'admin@ferreteria.demo')
      await ui.type(label(ui, 'Contraseña'), ui.PASSWORD)
      await ui.click(ui.page.getByRole('button', { name: 'Ingresar' }))
      await ui.page.getByText('Cajas activas').waitFor()
    } },
    { voz: 'Este es el panel principal. A la izquierda se ven las cajas abiertas y lo vendido en los turnos abiertos.', accion: async (ui) => {
      await ui.highlight(ui.page.getByText('Cajas activas').locator('xpath=ancestor::section[1] | ancestor::div[contains(@class,"rounded")][1]').first(), 2500)
    } },
    { voz: 'A la derecha están los botones de cada parte del sistema, ordenados en pestañas: Productos, Ventas, Empresa, Usuarios y Base de datos.', accion: async (ui) => {
      for (const t of ['Ventas', 'Empresa', 'Usuarios', 'Productos']) { await ui.click(tab(ui, t)); await ui.sleep(700) }
    } },
    { voz: 'Abajo siempre verá el nombre de la empresa, la sucursal, el usuario conectado y si hay conexión a internet.', accion: async (ui) => {
      await ui.highlight(ui.page.getByText('En línea').locator('xpath=ancestor::footer[1]').or(ui.page.locator('footer')).first(), 3000)
    } },

    // ---------------- Datos de la empresa
    { voz: 'Empecemos por los datos de la empresa. En la pestaña Empresa, toque el botón Empresa.', accion: async (ui) => {
      await ui.click(tab(ui, 'Empresa')); await ui.click(tile(ui, 'Empresa')); await ui.page.getByLabel('Nombre comercial').waitFor()
    } },
    { voz: 'Complete el RUC, el teléfono y la dirección. Estos datos salen impresos en los tickets.', texto: 'Complete el RUC, el teléfono y la dirección. Estos datos salen impresos en los tickets.', accion: async (ui) => {
      await ui.type(label(ui, 'RUC / Identificación fiscal'), 'J0310000123456')
      await ui.type(label(ui, 'Teléfono'), '2255-0000')
      await ui.type(label(ui, 'Dirección'), 'Del semáforo 2 cuadras al sur, Managua')
    } },
    { voz: 'Presione Guardar cambios.', accion: async (ui) => {
      await ui.click(ui.page.getByRole('button', { name: 'Guardar cambios' })); await ui.sleep(800)
    } },

    // ---------------- Configuración
    { voz: 'Ahora la Configuración. Aquí se deciden las reglas del negocio: el IVA, los dólares y el crédito.', accion: async (ui) => {
      await panel(ui); await ui.click(tab(ui, 'Empresa')); await ui.click(tile(ui, 'Configuración')); await ui.page.getByText('¿Cuándo se cobra el IVA?').waitFor()
    } },
    { voz: 'Primero, el IVA. Con la opción Opcional, el cajero decide en cada venta si lleva IVA o no. También puede elegir que siempre se cobre, o que nunca se cobre.', accion: async (ui) => {
      await ui.scroll(250); await ui.highlight(label(ui, '¿Cuándo se cobra el IVA?'), 1500)
      await ui.select(label(ui, '¿Cuándo se cobra el IVA?'), 'Opcional: el cajero decide en cada venta')
    } },
    { voz: 'Si sus precios ya incluyen el IVA, deje marcada esta opción. Así el precio que ve el cliente es el precio final.', accion: async (ui) => {
      await ui.highlight(label(ui, 'Los precios de venta ya incluyen el IVA'), 2500)
    } },
    { voz: 'Luego, los dólares. Active esta opción para poder cobrar en dólares en la caja. El cambio siempre se entrega en córdobas.', accion: async (ui) => {
      await ui.check(label(ui, 'Aceptar pagos en dólares en caja'), true); await ui.highlight(label(ui, 'Aceptar pagos en dólares en caja'), 1500)
    } },
    { voz: 'Y el crédito. Escriba cuántos días de crédito y qué límite tendrá cada cliente nuevo. Después puede cambiarlo para cada cliente.', accion: async (ui) => {
      await ui.type(label(ui, 'Días de crédito para clientes nuevos'), '30')
      await ui.type(label(ui, 'Límite de crédito para clientes nuevos (C$)'), '10000')
    } },
    { voz: 'Con esta opción, el sistema no le da más crédito a un cliente que tiene facturas vencidas. Los días de gracia le dan unos días de tolerancia.', accion: async (ui) => {
      await ui.check(label(ui, 'No dar más crédito a clientes con facturas vencidas'), true)
      await ui.type(label(ui, 'Días de gracia después del vencimiento'), '5')
    } },
    { voz: 'Presione Guardar configuración.', accion: async (ui) => {
      await ui.click(ui.page.getByRole('button', { name: 'Guardar configuración' })); await ui.sleep(900)
    } },
    { voz: 'Muy importante: el tipo de cambio del dólar. Escríbalo cada día, antes de abrir la caja, y presione Actualizar. Sin tipo de cambio, la caja no acepta dólares.', accion: async (ui) => {
      const tc = label(ui, 'Nuevo tipo de cambio')
      await tc.scrollIntoViewIfNeeded(); await ui.type(tc, '36.62')
      await ui.click(ui.page.getByRole('button', { name: 'Actualizar' })); await ui.sleep(900)
      await ui.highlight(ui.page.getByText('Tipo de cambio del dólar').first(), 1500)
    } },
    { voz: 'También puede actualizar el tipo de cambio desde Cortes de caja, sin entrar a la configuración.' },

    // ---------------- Cajas
    { voz: 'En Cajas puede ver las cajas registradoras de la sucursal. Ya viene una creada, la Caja 1. Si tiene más computadoras cobrando, agregue una caja por cada una.', accion: async (ui) => {
      await panel(ui); await ui.click(tab(ui, 'Empresa')); await ui.click(tile(ui, 'Cajas')); await ui.sleep(500)
      await ui.highlight(ui.page.getByRole('button', { name: 'Nueva caja' }), 1500)
    } },

    // ---------------- Usuarios
    { voz: 'Ahora creamos el usuario de la cajera. Cada persona debe tener su propio usuario: así el sistema sabe quién hizo cada venta.', accion: async (ui) => {
      await panel(ui); await ui.click(tab(ui, 'Usuarios')); await ui.click(tile(ui, 'Agregar usuario')); await label(ui, 'Nombre completo').waitFor()
    } },
    { voz: 'Escriba el nombre completo y un nombre de usuario corto, sin espacios. No hace falta correo. Luego, una contraseña inicial de al menos diez letras y números.', accion: async (ui) => {
      await ui.type(label(ui, 'Nombre completo'), 'María López')
      await ui.type(label(ui, 'Nombre de usuario'), 'maria')
      await ui.type(label(ui, 'Contraseña inicial'), 'Cajera2026mm')
    } },
    { voz: 'Elija el rol. El rol decide qué puede hacer la persona. Una cajera puede vender y cerrar su caja, pero no puede cambiar precios ni ver la configuración.', accion: async (ui) => {
      await ui.select(label(ui, 'Rol'), 'Cajero'); await ui.highlight(label(ui, 'Rol'), 1500)
    } },
    { voz: 'Marque la sucursal donde va a trabajar.', accion: async (ui) => {
      await ui.check(ui.page.getByRole('dialog').getByLabel('Sucursal Matriz'), true)
    } },
    { voz: 'Presione Agregar. La cajera ya puede entrar con su usuario, maria, y esa contraseña.', accion: async (ui) => {
      await ui.click(ui.page.getByRole('dialog').getByRole('button', { name: 'Agregar', exact: true })); await ui.page.getByText('María López').first().waitFor()
      await ui.highlight(ui.page.getByText('María López').first(), 1500)
    } },
    { voz: 'Los permisos de cada rol se pueden revisar y cambiar en Roles y permisos.' },

    // ---------------- Productos
    { voz: 'Ahora el primer producto. En la pestaña Productos, toque Nuevo producto.', accion: async (ui) => {
      await panel(ui); await ui.click(tab(ui, 'Productos')); await ui.click(tile(ui, 'Nuevo producto')); await label(ui, 'Código interno *').waitFor()
    } },
    { voz: 'Escriba el código interno y el nombre del producto. Elija la unidad de medida y el impuesto.', accion: async (ui) => {
      await ui.type(label(ui, 'Código interno *'), 'MART-16')
      await ui.type(label(ui, 'Descripción / nombre del producto *'), 'Martillo de uña 16 oz')
      await ui.highlight(label(ui, 'Impuesto'), 1200)
    } },
    { voz: 'Escriba la existencia mínima. Cuando quede menos, el sistema le avisa que debe comprar.', accion: async (ui) => {
      await ui.type(label(ui, 'Existencia mínima'), '5')
    } },
    { voz: 'Más abajo, los precios de venta. Puede tener precio público, mayorista y para contratistas.', accion: async (ui) => {
      await ui.type(label(ui, '1. Público'), '250')
      await ui.type(label(ui, '2. Mayorista'), '230')
      await ui.type(label(ui, '3. Contratista'), '220')
    } },
    { voz: 'Si el producto tiene código de barras, escanéelo aquí y presione el botón más.', accion: async (ui) => {
      await ui.type(ui.page.getByLabel('Nuevo código de barras'), '7401234567890')
      await ui.click(ui.page.getByRole('button', { name: 'Agregar código' }))
    } },
    { voz: 'Presione Guardar. Si tiene muchos productos, puede cargarlos todos juntos desde Excel con el botón Importar.', accion: async (ui) => {
      await ui.page.evaluate(() => window.scrollTo({ top: 0, behavior: 'smooth' })); await ui.sleep(600)
      await ui.click(ui.page.getByRole('button', { name: 'Guardar', exact: true })); await ui.sleep(1200)
    } },

    // ---------------- Inventario inicial
    { voz: 'El producto existe, pero todavía tiene cero en existencia. El sistema no permite vender sin existencia, así que vamos a registrar lo que hay en la bodega.', accion: async (ui) => {
      await panel(ui); await ui.click(tab(ui, 'Productos')); await ui.click(tile(ui, 'Recepción de mercancía')); await label(ui, 'Motivo').waitFor()
    } },
    { voz: 'En Recepción de mercancía, elija el motivo Inventario inicial.', accion: async (ui) => {
      await ui.select(label(ui, 'Motivo'), 'Inventario inicial')
    } },
    { voz: 'Escanee o escriba el producto, y ponga la cantidad y el costo.', accion: async (ui) => {
      const s = ui.page.getByPlaceholder(/Escanee o escriba/)
      await ui.type(s, 'MART-16'); await s.press('Enter'); await ui.page.getByLabel('Cantidad de MART-16').waitFor()
      await ui.type(ui.page.getByLabel('Cantidad de MART-16'), '20')
      await ui.type(ui.page.getByLabel('Costo de MART-16'), '160')
    } },
    { voz: 'Presione Aplicar entrada y confirme. Ahora hay veinte martillos disponibles para la venta.', accion: async (ui) => {
      await ui.click(ui.page.getByRole('button', { name: 'Aplicar entrada' }))
      await ui.click(ui.page.getByRole('dialog').getByRole('button', { name: 'Aplicar', exact: true })); await ui.sleep(1500)
    } },
    { voz: 'El documento queda guardado con su número, y se puede imprimir. Si hubo un error, no se borra: se anula, y queda el registro.', accion: async (ui) => {
      await ui.page.getByText('ENA-000001').first().waitFor(); await ui.highlight(ui.page.getByRole('dialog').getByRole('table'), 2500)
    } },

    // ---------------- Cliente
    { voz: 'Ahora un cliente con crédito. En la pestaña Ventas, toque Clientes y luego Nuevo cliente.', accion: async (ui) => {
      await panel(ui); await ui.click(tab(ui, 'Ventas')); await ui.click(tile(ui, 'Clientes')); await ui.click(ui.page.getByRole('button', { name: 'Nuevo cliente' }))
      await label(ui, 'Nombre *').waitFor()
    } },
    { voz: 'Escriba el nombre y el RUC. Fíjese que el límite y los días de crédito ya vienen llenos con lo que configuramos. Puede cambiarlos para este cliente.', accion: async (ui) => {
      await ui.type(label(ui, 'Nombre *'), 'Constructora El Roble')
      await ui.type(label(ui, 'RUC / cédula'), 'J0310000654321')
      await ui.highlight(label(ui, 'Límite de crédito'), 1500)
      await ui.highlight(label(ui, 'Días de crédito'), 1200)
    } },
    { voz: 'Presione Guardar.', accion: async (ui) => {
      await ui.click(ui.page.getByRole('dialog').getByRole('button', { name: 'Guardar', exact: true })); await ui.sleep(1200)
    } },

    // ---------------- Primera venta
    { voz: 'Todo listo para vender. Toque Punto de venta. Lo primero es abrir el turno de caja.', accion: async (ui) => {
      await panel(ui); await ui.click(tab(ui, 'Ventas')); await ui.click(tile(ui, 'Punto de venta')); await ui.page.getByText('Abrir turno de caja').first().waitFor()
    } },
    { voz: 'Elija la caja y cuente el dinero con que empieza: los córdobas y los dólares por separado.', accion: async (ui) => {
      await ui.select(label(ui, 'Caja'), 'CAJA1')
      await ui.type(label(ui, 'Fondo inicial en córdobas (C$)'), '1000')
      await ui.type(label(ui, 'Fondo inicial en dólares (US$)'), '20')
    } },
    { voz: 'Abajo, quien va a atender la caja escribe su usuario y su contraseña: el turno queda a su nombre. Si es un cajero distinto, el sistema pasa a su sesión. Hoy la abre el administrador. Presione Abrir turno.', accion: async (ui) => {
      await ui.type(label(ui, 'Usuario del cajero'), 'admin@ferreteria.demo')
      await ui.type(label(ui, 'Contraseña del cajero'), ui.PASSWORD)
      await ui.click(ui.page.getByRole('button', { name: 'Abrir turno' }))
      await ui.page.getByPlaceholder(/Escanee o escriba/).waitFor()
    } },
    { voz: 'Escanee el producto o escriba su código. Para vender varios, escriba la cantidad, un asterisco y el código. Por ejemplo: dos asterisco MART-16.', texto: 'Escanee el producto o escriba su código. Para vender varios: cantidad * código. Ejemplo: 2*MART-16', accion: async (ui) => {
      const s = ui.page.getByPlaceholder(/Escanee o escriba/)
      await ui.type(s, '2*MART-16'); await s.press('Enter'); await ui.page.getByText('Martillo de uña 16 oz').first().waitFor()
      await ui.check(ui.page.getByLabel('Imprimir al cobrar'), false)
    } },
    { voz: 'Como el IVA es opcional, aquí decide si esta venta lleva IVA. El total se ve en córdobas y, debajo, su equivalente en dólares.', accion: async (ui) => {
      await ui.highlight(ui.page.getByLabel('Cobrar IVA en esta venta'), 2000)
      await ui.highlight(ui.page.locator('p.text-4xl').first(), 2000)
    } },
    { voz: 'Presione la tecla F12, o el botón Cobrar.', accion: async (ui) => {
      await ui.page.keyboard.press('F12'); await ui.page.getByText('En dólares:').waitFor()
    } },
    { voz: 'El cliente paga con dólares. Escriba los dólares que recibe: por ejemplo, veinte. El sistema muestra cuánto equivale en córdobas y cuánto cambio debe entregar, siempre en córdobas.', texto: 'El cliente paga con dólares: escriba los dólares recibidos (US$ 20). El sistema muestra el equivalente y el cambio, siempre en córdobas.', accion: async (ui) => {
      await ui.type(ui.page.getByLabel('Efectivo dólares'), '20')
      await ui.highlight(ui.page.getByText(/El cambio se entrega en córdobas/).first(), 2500)
    } },
    { voz: 'Presione Cobrar. La venta queda registrada y la existencia baja sola.', accion: async (ui) => {
      await ui.click(ui.page.getByRole('button', { name: /Cobrar \(Enter\)/ })); await ui.sleep(1500)
    } },

    // ---------------- Corte de caja
    { voz: 'Al final del día se hace el corte de caja. En la pestaña Ventas, toque Cortes de caja.', accion: async (ui) => {
      await panel(ui); await ui.click(tab(ui, 'Ventas')); await ui.click(tile(ui, 'Cortes de caja')); await ui.sleep(800)
      const t = ui.page.getByRole('button', { name: /CAJA1/ })
      if (await t.count()) await ui.click(t)
      await ui.page.getByText('Córdobas esperados').first().waitFor()
    } },
    { voz: 'El sistema le dice cuántos córdobas y cuántos dólares debe haber en la gaveta.', accion: async (ui) => {
      await ui.highlight(ui.page.getByText('Córdobas esperados').first().locator('xpath=..'), 2000)
      await ui.highlight(ui.page.getByText('Dólares esperados').first().locator('xpath=..'), 2000)
    } },
    { voz: 'Cuente el dinero y escriba lo que contó: los córdobas y los dólares por separado. Si algo no cuadra, el sistema le muestra la diferencia.', accion: async (ui) => {
      const esperado = (txt) => ui.page.getByText(txt).first().locator('xpath=..').innerText().then((t) => (t.match(/[\d,]+\.\d{2}/g) ?? ['0']).at(-1).replace(/,/g, ''))
      const nio = await esperado('Córdobas esperados'); const usd = await esperado('Dólares esperados')
      await ui.type(label(ui, 'Córdobas contados (C$)'), nio)
      await ui.type(label(ui, 'Dólares contados (US$)'), usd)
    } },
    { voz: 'Presione Cerrar turno. El corte queda guardado y se puede imprimir.', accion: async (ui) => {
      await ui.click(ui.page.getByRole('button', { name: 'Cerrar turno' }))
      const ok = ui.page.getByRole('dialog').getByRole('button', { name: /Cerrar turno|Confirmar|Sí/ })
      if (await ok.count().catch(() => 0)) await ui.click(ok)
      await ui.sleep(1500)
    } },
    { voz: 'Listo. Ya configuró la empresa, creó un usuario, un producto con su existencia, un cliente, hizo una venta en dólares y cerró la caja. En el siguiente video verá cada parte del sistema con más detalle.', accion: async (ui) => { await panel(ui) } },
  ],
})
