// Video 6 · Tutorial completo: cómo funciona todo el sistema, de principio a fin, con varios usuarios.
// Mismo negocio de ejemplo que el recorrido (seed_base + seed_demo); nunca datos del cliente.
import { grabar, sql } from './harness.mjs'

const tile = (ui, name) => ui.page.getByRole('link', { name, exact: true }).or(ui.page.getByRole('button', { name, exact: true }))
const tab = (ui, name) => ui.page.getByRole('tab', { name, exact: true }).or(ui.page.getByRole('button', { name, exact: true }))
const label = (ui, l) => ui.page.getByLabel(l, { exact: true })
const btn = (ui, name, exact = true) => ui.page.getByRole('button', { name, exact })
const dlg = (ui) => ui.page.getByRole('dialog')
const esc = async (ui) => { while (await dlg(ui).count()) { await ui.page.keyboard.press('Escape'); await ui.sleep(500) } }
const panel = async (ui) => { await esc(ui); if (!(await ui.page.getByText('Cajas activas').count())) await ui.click(ui.page.getByRole('link', { name: 'Panel' })); await ui.page.getByText('Cajas activas').waitFor() }
const abrir = async (ui, pestaña, boton) => { await panel(ui); await ui.click(tab(ui, pestaña)); await ui.click(tile(ui, boton)); await ui.sleep(700) }
const entrar = async (ui, usuario, clave) => {
  await ui.type(label(ui, 'Usuario o correo'), usuario)
  await ui.type(label(ui, 'Contraseña'), clave)
  await ui.click(btn(ui, 'Ingresar'))
  await ui.page.waitForURL((u) => !u.hash.startsWith('#/login'))
}
const salir = async (ui) => {
  await esc(ui)
  await ui.click(btn(ui, 'Cerrar sesión').first())
  await ui.click(dlg(ui).getByRole('button', { name: 'Cerrar sesión' }))
  await label(ui, 'Usuario o correo').waitFor()
}
const carlos = (ui) => ui.page.getByRole('row').filter({ hasText: 'Carlos Pérez' })
const buscar = (ui) => ui.page.getByPlaceholder(/Escanee o escriba/).first()
const monto = (t) => t.match(/[\d,]+\.\d{2}/)[0].replace(/,/g, '')
const ADMIN = 'admin@ferreteria.demo'
const CLAVE_CARLOS = 'Carlos2026caja'

await grabar({
  nombre: '6-tutorial-completo',
  titulo: 'Ferretería MonteMart · Tutorial completo del sistema',
  pasos: [
    // ================= QUÉ ES
    { voz: 'Bienvenido al tutorial completo del sistema de Ferretería MonteMart. Veremos cómo funciona todo, de principio a fin, con un negocio de ejemplo.' },
    { voz: 'Primero, cómo está armado. La información del negocio vive en la nube. Todas las computadoras y celulares de la tienda trabajan sobre los mismos datos, al mismo tiempo.' },
    { voz: 'Por eso, lo que vende una caja descuenta la existencia que ven las demás al instante, y dos cajas no pueden vender la misma última unidad.' },
    { voz: 'Cada persona entra con su propio usuario y contraseña, y solo puede hacer lo que su rol le permite. Todo lo que hace queda registrado a su nombre.' },

    // ================= PROGRAMA PARA WINDOWS
    { voz: 'Se puede usar desde el navegador, o con el programa para Windows. Para las computadoras de la tienda recomendamos el programa: se descarga con este botón.', accion: async (ui) => {
      await ui.highlight(ui.page.getByRole('link', { name: 'Descargar programa para Windows' }), 3500)
    } },
    { voz: 'Si Windows muestra el aviso: Windows protegió su PC, toque Más información, y luego Ejecutar de todas formas. Al terminar queda un acceso directo en el escritorio. El programa se actualiza solo.' },

    // ================= ENTRAR
    { voz: 'Para entrar, escriba su usuario o su correo, y su contraseña. Empezamos con el administrador.', accion: async (ui) => {
      await entrar(ui, ADMIN, ui.PASSWORD); await ui.page.getByText('Cajas activas').waitFor()
    } },

    // ================= PANEL
    { voz: 'Este es el panel principal. Arriba, las cajas abiertas en este momento: quién está vendiendo, desde qué hora y en qué turno.', accion: async (ui) => {
      await ui.highlight(ui.page.getByRole('table').first(), 3500)
    } },
    { voz: 'Debajo, lo vendido en los turnos abiertos, separado por forma de pago: efectivo, dólares, tarjetas, transferencias y crédito.', accion: async (ui) => {
      await ui.highlight(ui.page.getByText('Ventas de todos los turnos abiertos:').locator('xpath=..'), 3500)
    } },
    { voz: 'Y los avisos: productos que se están agotando, clientes con facturas vencidas, o intentos de hacer algo sin permiso.', accion: async (ui) => {
      await ui.highlight(ui.page.getByText('¡AVISOS!').locator('xpath=..'), 3500)
    } },
    { voz: 'A la derecha están los módulos, ordenados en pestañas: Productos, Ventas, Empresa, Usuarios y Base de datos.', accion: async (ui) => {
      await ui.highlight(tab(ui, 'Productos').locator('xpath=..'), 3000)
    } },
    { voz: 'El candado de arriba dice si el sistema está abierto. El administrador puede cerrarlo, por ejemplo durante un conteo de inventario, y nadie más podrá vender hasta que lo abra.', accion: async (ui) => {
      await ui.highlight(ui.page.getByText('Sistema abierto').first(), 3000)
    } },

    // ================= CONFIGURACIÓN
    { voz: 'Lo primero es la configuración. En la pestaña Empresa, Configuración: los datos que salen en el ticket, la moneda, el tipo de cambio del dólar, y las reglas del crédito.', accion: async (ui) => {
      await abrir(ui, 'Empresa', 'Configuración'); await ui.sleep(2500)
    } },
    { voz: 'Al final de esta página está Trabajar sin internet en esta computadora. Se activa una sola vez en cada computadora de la tienda, con internet, desde el programa para Windows. Más adelante vemos cómo funciona.', accion: async (ui) => {
      await ui.highlight(ui.page.getByText('Trabajar sin internet en esta computadora').locator('xpath=ancestor::*[contains(@class,"rounded")][1]'), 5000)
    } },
    { voz: 'En Cajas se crean las cajas de la tienda. Puede haber varias abiertas a la vez, cada una con su propio turno y su propio cajero.', accion: async (ui) => {
      await abrir(ui, 'Empresa', 'Cajas'); await ui.sleep(2500)
    } },
    { voz: 'En Series y numeración se define cómo se numeran los tickets, las facturas y los documentos de inventario.', accion: async (ui) => {
      await abrir(ui, 'Ventas', 'Series y numeración'); await ui.sleep(2500)
    } },

    // ================= USUARIOS (MULTIUSUARIO)
    { voz: 'Ahora, los usuarios. Cada empleado debe tener el suyo. Vamos a crear un cajero: en la pestaña Usuarios, toque Agregar usuario.', accion: async (ui) => {
      await panel(ui); await ui.click(tab(ui, 'Usuarios')); await ui.click(tile(ui, 'Agregar usuario')); await label(ui, 'Nombre completo').waitFor()
    } },
    { voz: 'Si el empleado no tiene correo, deje la opción Nombre de usuario, sin correo. Escriba su nombre completo, que es el que sale en los tickets y reportes.', accion: async (ui) => {
      await ui.highlight(label(ui, 'Forma de acceso'), 1500)
      await ui.type(label(ui, 'Nombre completo'), 'Carlos Pérez')
    } },
    { voz: 'Luego el nombre de usuario con el que va a entrar: corto, en minúsculas, sin espacios ni tildes. Y una contraseña inicial de al menos diez caracteres, con letras y números.', accion: async (ui) => {
      await ui.type(label(ui, 'Nombre de usuario'), 'carlos')
      await ui.type(label(ui, 'Contraseña inicial'), CLAVE_CARLOS)
    } },
    { voz: 'Elija su rol, en este caso Cajero, y la sucursal donde trabaja. Presione Agregar.', accion: async (ui) => {
      await ui.select(label(ui, 'Rol'), 'Cajero')
      await ui.check(dlg(ui).getByLabel('Sucursal Matriz'), true)
      await ui.click(dlg(ui).getByRole('button', { name: 'Agregar', exact: true })); await carlos(ui).waitFor()
    } },
    { voz: 'Listo, ya aparece en la lista. Aquí también puede cambiarle la contraseña si la olvida, cambiarle el rol, o desactivarlo cuando deje de trabajar con usted. Nunca se borra, para que su historial quede.', accion: async (ui) => {
      await ui.highlight(carlos(ui), 4500)
    } },
    { voz: 'El rol decide qué puede hacer cada persona. Hay roles listos: Superadministrador, Administrador, Supervisor, Cajero, Vendedor, Encargado de inventario, de compras, Contador y Auditor.', accion: async (ui) => {
      await abrir(ui, 'Usuarios', 'Roles y permisos'); await ui.sleep(2500)
    } },
    { voz: 'Al abrir un rol se ven sus permisos. El cajero, por ejemplo, cobra y maneja su turno, pero no puede cambiar precios, ver ganancias ni anular ventas.', accion: async (ui) => {
      const r = ui.page.getByText('Cajero', { exact: true }).first(); if (await r.count()) await ui.click(r)
      await ui.sleep(2000); await ui.scroll(400)
    } },
    { voz: 'Y esto no es solo esconder botones: la nube revisa el permiso en cada operación. Aunque alguien lo intente por otro camino, no puede, y el intento queda registrado.', accion: async (ui) => { await ui.scroll(-400) } },

    // ================= PRODUCTOS E INVENTARIO
    { voz: 'Ahora los productos. El Catálogo de productos muestra todos, con su precio y su existencia. Puede buscar por código, nombre o código de barras, y filtrar por categoría.', accion: async (ui) => {
      await abrir(ui, 'Productos', 'Catálogo de productos'); await ui.page.getByText('Martillo de uña 16 oz').first().waitFor()
      const s = ui.page.getByPlaceholder(/Buscar/).first()
      await ui.type(s, 'pintura'); await ui.sleep(1500); await ui.type(s, '')
    } },
    { voz: 'Al abrir un producto puede cambiar sus datos, su categoría, su proveedor y sus precios. Cada producto puede tener hasta cinco precios: público, mayorista, contratista y otros.', accion: async (ui) => {
      await ui.click(ui.page.getByText('Martillo de uña 16 oz').first()); await ui.page.getByText('MART-16 · Martillo de uña 16 oz').waitFor(); await ui.sleep(1500)
    } },
    { voz: 'Cada cambio de precio queda en el historial de precios: cuál era, cuál es, quién lo cambió y cuándo.', accion: async (ui) => {
      await ui.click(btn(ui, 'Historial de precios', false)); await ui.sleep(2500); await esc(ui)
    } },
    { voz: 'Con Importar y exportar puede cargar o actualizar muchos productos de una vez desde un archivo. El sistema revisa cada fila antes de guardar.', accion: async (ui) => {
      await abrir(ui, 'Productos', 'Importar / exportar'); await ui.sleep(2000)
    } },
    { voz: 'Existencias muestra cuánto hay de cada producto en cada bodega. Inventario bajo muestra lo que está por debajo del mínimo: es su lista de compras.', accion: async (ui) => {
      await abrir(ui, 'Productos', 'Inventario bajo'); await ui.sleep(2500)
    } },
    { voz: 'El kárdex es la historia de un producto: cada entrada, venta, devolución y ajuste, con la existencia antes y después. Nada se mueve sin quedar aquí.', accion: async (ui) => {
      await abrir(ui, 'Productos', 'Kárdex')
      const s = ui.page.getByPlaceholder(/Buscar|producto|código/i).first()
      if (await s.count()) { await ui.type(s, 'MART-16'); await s.press('Enter'); await ui.sleep(800); const opt = ui.page.getByText('Martillo de uña 16 oz').first(); if (await opt.count()) await ui.click(opt) }
      await ui.sleep(2000)
    } },
    { voz: 'Para mover mercancía sin vender, use los documentos: Recepción para lo que entra, Salida para lo que sale, por ejemplo algo dañado, y Traslados entre bodegas.', accion: async (ui) => {
      await abrir(ui, 'Productos', 'Salida de mercancía'); await ui.sleep(2000)
    } },
    { voz: 'Todos quedan en el Historial de entradas y salidas. Ninguno se borra: si hay un error, se anula, y el sistema regresa las existencias.', accion: async (ui) => {
      await abrir(ui, 'Productos', 'Historial E/S de mercancía'); await ui.sleep(2500)
    } },
    { voz: 'El Inventario físico sirve para contar la bodega. Se escriben las cantidades contadas y, al aplicarlo, el sistema ajusta las diferencias y las deja registradas.', accion: async (ui) => {
      await abrir(ui, 'Productos', 'Inventario físico'); await ui.sleep(2500)
    } },
    { voz: 'El Inventario valorizado dice cuánto dinero tiene en mercancía, al costo y al precio de venta.', accion: async (ui) => {
      await abrir(ui, 'Productos', 'Inventario valorizado'); await ui.sleep(3000)
    } },
    { voz: 'Y el Checador de precios sirve para que un cliente o un empleado escanee un producto y vea su precio y su existencia, sin vender.', accion: async (ui) => {
      await abrir(ui, 'Productos', 'Checador de precios')
      const s = ui.page.getByRole('textbox').first(); await ui.type(s, 'CEM-42'); await s.press('Enter'); await ui.sleep(2500)
    } },

    // ================= COMPRAS
    { voz: 'Ahora las compras. En Proveedores registra a quién le compra, con su RUC, su contacto y sus días de crédito.', accion: async (ui) => {
      await abrir(ui, 'Productos', 'Proveedores'); await ui.sleep(2000)
    } },
    { voz: 'Cuando llega la mercancía con la factura del proveedor, use Registrar compra: el proveedor, el número de factura, si es de contado o a crédito, y los productos con su costo.', accion: async (ui) => {
      await abrir(ui, 'Productos', 'Registrar compra'); await ui.sleep(2500)
    } },
    { voz: 'Al guardar, la mercancía entra al inventario y el costo promedio se actualiza. Si fue a crédito, la deuda pasa a Cuentas por pagar, donde registra los pagos.', accion: async (ui) => {
      await abrir(ui, 'Empresa', 'Cuentas por pagar'); await ui.sleep(3000)
    } },

    // ================= ABRIR TURNO CON EL CAJERO
    { voz: 'Vamos a vender. Llega el cajero Carlos a la Caja 2. En la pestaña Ventas, toque Punto de venta.', accion: async (ui) => {
      await abrir(ui, 'Ventas', 'Punto de venta'); await ui.page.getByText('Abrir turno de caja').first().waitFor()
    } },
    { voz: 'Elija la caja y escriba el dinero con que empieza, en córdobas y en dólares.', accion: async (ui) => {
      await ui.select(label(ui, 'Caja'), 'CAJA2')
      await ui.type(label(ui, 'Fondo inicial en córdobas (C$)'), '1000')
      await ui.type(label(ui, 'Fondo inicial en dólares (US$)'), '0')
    } },
    { voz: 'Ahora Carlos escribe su propio usuario y su contraseña, y presiona Abrir turno.', accion: async (ui) => {
      await ui.type(label(ui, 'Usuario del cajero'), 'carlos')
      await ui.type(label(ui, 'Contraseña del cajero'), CLAVE_CARLOS)
      await ui.click(btn(ui, 'Abrir turno')); await buscar(ui).waitFor()
      await ui.check(ui.page.getByLabel('Imprimir al cobrar'), false)
    } },
    { voz: 'Fíjese abajo: la computadora quedó con la sesión de carlos, Cajero. El turno es suyo, y todo lo que venda queda a su nombre. La sesión del administrador se cerró sola.', accion: async (ui) => {
      await ui.highlight(ui.page.getByText(/carlos · Cajero/).first(), 4000)
    } },
    { voz: 'Arriba dice: Lista para vender sin internet. La caja guarda cada pocos minutos una copia de los productos y precios, por si se va la conexión.', accion: async (ui) => {
      await ui.highlight(ui.page.getByText('Lista para vender sin internet'), 3500)
    } },

    // ================= VENDER
    { voz: 'Para vender, escanee el código de barras, o escriba parte del nombre y presione Enter. Aparece la lista con precio y existencia.', accion: async (ui) => {
      await ui.type(buscar(ui), 'cemento'); await buscar(ui).press('Enter'); await ui.sleep(1500)
      if (await dlg(ui).count()) await ui.click(ui.page.getByText('Cemento gris bolsa 42.5 kg').last())
      await ui.sleep(800)
    } },
    { voz: 'Con F3 cambia la cantidad del producto seleccionado, y con F4 lo quita. También puede escribir la cantidad, un asterisco y el código: por ejemplo, dos asterisco MART guion dieciséis.', accion: async (ui) => {
      await ui.click(btn(ui, /Cantidad/, false)); const i = dlg(ui).getByRole('textbox').first(); await ui.type(i, '3'); await i.press('Enter'); await ui.sleep(1000)
      await ui.type(buscar(ui), '2*MART-16'); await buscar(ui).press('Enter'); await ui.page.getByText('Martillo de uña 16 oz').first().waitFor(); await ui.sleep(800)
    } },
    { voz: 'Abajo a la derecha está el total, en córdobas y su equivalente en dólares.', accion: async (ui) => {
      await ui.highlight(ui.page.getByText('TOTAL', { exact: true }).locator('xpath=..'), 3000)
    } },
    { voz: 'Para cobrar presione F12. Escriba lo que entrega el cliente en la forma de pago que usa. Puede combinar: parte en efectivo, parte con tarjeta o en dólares. El sistema calcula el cambio.', accion: async (ui) => {
      await ui.page.keyboard.press('F12'); await ui.page.getByText('TOTAL A COBRAR').waitFor()
      const total = Number(monto(await ui.page.getByText('TOTAL A COBRAR').locator('xpath=..').innerText()))
      await ui.type(dlg(ui).getByLabel('Efectivo', { exact: true }), String(Math.ceil(total / 100) * 100)); await ui.sleep(1500)
    } },
    { voz: 'Presione Cobrar. La venta queda guardada, la existencia se descuenta en todas las computadoras, y sale el ticket.', accion: async (ui) => {
      await ui.click(btn(ui, /Cobrar \(Enter\)/, false)); await ui.sleep(2500)
    } },
    { voz: 'Si el cliente solo quiere saber el precio, guarde una Cotización. Si deja un adelanto, use Apartado. Y si se fue a buscar algo más, ponga la venta en espera y atienda al siguiente.', accion: async (ui) => {
      await ui.highlight(btn(ui, 'Cotización', false), 1500)
      await ui.highlight(btn(ui, 'Apartado', false), 1500)
      await ui.highlight(btn(ui, /Poner en espera|Vent. espera/, false), 1500)
    } },
    { voz: 'Con F9 y F10 registra entradas y salidas de efectivo que no son ventas, por ejemplo un pago al repartidor del agua. Quedan en el corte de caja.', accion: async (ui) => {
      await ui.highlight(btn(ui, /Entradas/, false), 1800)
      await ui.highlight(btn(ui, /Salidas/, false), 1800)
    } },

    // ================= SIN INTERNET
    { voz: 'Ahora, ¿qué pasa si se va el internet? Simulamos la caída. Al buscar un producto, la caja se da cuenta y cambia sola al modo sin conexión.', accion: async (ui) => {
      ui.internet(false)
      await ui.type(buscar(ui), 'MART-16'); await ui.page.keyboard.press('Enter')
      await ui.page.getByText('SIN CONEXIÓN · Ventas de contado').waitFor({ timeout: 20000 })
    } },
    { voz: 'La barra se pone naranja. En este modo de emergencia se vende de contado: efectivo, tarjeta, transferencia o dólares.', accion: async (ui) => {
      await ui.highlight(ui.page.getByText('SIN CONEXIÓN · Ventas de contado'), 3000)
    } },
    { voz: 'Se vende igual que siempre. Dos martillos, Cobrar, el efectivo recibido, y cobrar.', accion: async (ui) => {
      await ui.type(label(ui, 'Buscar producto'), '2*MART-16'); await ui.page.keyboard.press('Enter')
      await ui.page.getByText('Martillo de uña 16 oz').first().waitFor()
      await ui.click(btn(ui, 'COBRAR'))
      await ui.type(dlg(ui).getByLabel('Efectivo', { exact: true }), '600')
      await ui.click(dlg(ui).getByRole('button', { name: 'Cobrar' }))
      await ui.page.getByText(/Venta guardada: SC-/).waitFor()
    } },
    { voz: 'La venta queda guardada en esta computadora con un número provisional. Arriba se ve cuántas faltan por enviar.', accion: async (ui) => {
      await ui.highlight(ui.page.getByText(/Venta guardada: SC-/), 2000)
      await ui.highlight(ui.page.getByText(/Pendientes de enviar/), 2500)
    } },
    { voz: 'Mientras tanto, en otra caja se vendieron casi todos los martillos. No importa: el sistema lo resuelve al volver la conexión.', accion: async () => {
      sql("update public.inventory_stock set quantity = 1 where product_id = (select id from public.products where code = 'MART-16')")
    } },
    { voz: 'Vuelve el internet. Puede esperar, o presionar Revisar conexión. Las ventas guardadas se envían solas y reciben su número oficial.', accion: async (ui) => {
      ui.internet(true)
      await ui.click(btn(ui, 'Revisar conexión'))
      await ui.page.getByText('Volvió el internet').waitFor({ timeout: 25000 })
      await ui.page.waitForFunction(() => document.querySelector('[aria-label="Ventas pendientes de enviar"]')?.textContent === '0', null, { timeout: 25000 })
      await ui.highlight(ui.page.getByLabel('Ventas pendientes de enviar'), 1500)
    } },
    { voz: 'Cuando el contador llega a cero, presione Volver al sistema normal. Importante: no cierre el turno mientras haya ventas sin enviar; el sistema no lo permite, para que ninguna se pierda.', accion: async (ui) => {
      await ui.click(btn(ui, 'Volver al sistema normal'))
      await buscar(ui).waitFor({ timeout: 20000 })
    } },
    { voz: 'En las computadoras donde se activó Trabajar sin internet, con el programa para Windows, se puede hacer mucho más que este modo de emergencia: se trabaja con todo el sistema, incluso entrar sin internet, con usuarios que ya hayan entrado antes en esa computadora.' },
    { voz: 'Cada computadora guarda su propia copia y numera sus ventas con su propia serie, así nunca chocan entre ellas. Al volver el internet, todo se envía solo a la nube.' },

    // ================= CORTE DE CAJA
    { voz: 'Al terminar el día, el cajero hace el corte. Toque Cerrar turno.', accion: async (ui) => {
      await ui.click(btn(ui, 'Cerrar turno', false)); await ui.page.getByText('Efectivo esperado').or(ui.page.getByText('Córdobas esperados')).first().waitFor()
      await ui.sleep(800)
    } },
    { voz: 'El sistema calcula cuánto debe haber: el fondo inicial, más las ventas en efectivo, más las entradas, menos las salidas y devoluciones. También muestra lo cobrado por cada forma de pago.', accion: async (ui) => {
      await ui.highlight(ui.page.getByText('Córdobas esperados').or(ui.page.getByText('Efectivo esperado')).first().locator('xpath=..'), 4000)
    } },
    { voz: 'El cajero cuenta el dinero y escribe lo que contó. No ve antes la cifra esperada en el campo: escribe lo que realmente hay.', accion: async (ui) => {
      const esperado = monto(await ui.page.getByText('Córdobas esperados').or(ui.page.getByText('Efectivo esperado')).first().locator('xpath=..').innerText())
      const c = label(ui, 'Córdobas contados (C$)').or(label(ui, 'Efectivo contado en caja'))
      await ui.type(c, esperado)
      const usd = label(ui, 'Dólares contados (US$)'); if (await usd.count()) await ui.type(usd, '0')
    } },
    { voz: 'Presione Cerrar turno y confirme. El sistema muestra la diferencia: si sobra o si falta. El cierre no se puede deshacer, y queda impreso.', accion: async (ui) => {
      await ui.click(ui.page.getByRole('button', { name: 'Cerrar turno' }).last())
      await ui.click(dlg(ui).getByRole('button', { name: 'Cerrar turno' })); await ui.sleep(2500); await esc(ui)
    } },

    // ================= EL ADMINISTRADOR REVISA
    { voz: 'Ahora el administrador revisa el día. Cierre la sesión del cajero y entre con el usuario del administrador.', accion: async (ui) => {
      await salir(ui); await entrar(ui, ADMIN, ui.PASSWORD); await ui.page.getByText('Cajas activas').waitFor()
    } },
    { voz: 'En Cortes de caja están todos los turnos: de quién, de qué caja, y la diferencia de cada uno. El supervisor también puede cortar un turno que quedó abierto.', accion: async (ui) => {
      await abrir(ui, 'Ventas', 'Cortes de caja'); await ui.sleep(3000)
    } },
    { voz: 'En Ventas sin conexión se revisan las que se hicieron sin internet. Como solo quedaba un martillo, el sistema aceptó la venta, dejó la existencia en cero, y avisa que falta uno.', accion: async (ui) => {
      await abrir(ui, 'Ventas', 'Ventas sin conexión'); await ui.page.getByText('Ventas hechas sin conexión').first().waitFor()
      await ui.highlight(ui.page.getByText(/Faltante: Martillo/).first(), 3500)
    } },
    { voz: 'Se revisa el inventario, se ajusta si hace falta, y se marca como revisada, escribiendo qué se hizo.', accion: async (ui) => {
      await ui.click(btn(ui, 'Marcar revisada'))
      await ui.type(label(ui, '¿Qué se hizo?'), 'Se contaron los martillos')
      await ui.click(dlg(ui).getByRole('button', { name: 'Marcar revisada' }))
      await ui.page.getByText('Marcada como revisada').waitFor()
    } },
    { voz: 'En Catálogo de ventas están todas las ventas. Al abrir una ve sus productos y pagos, y puede reimprimir el ticket, hacer una devolución, o anularla si tiene permiso. Nada se borra: queda quién lo hizo y por qué.', accion: async (ui) => {
      await abrir(ui, 'Ventas', 'Catálogo de ventas'); await ui.sleep(1500)
      await ui.click(ui.page.getByRole('row').nth(1)); await ui.sleep(3500); await esc(ui)
    } },
    { voz: 'En la devolución elige qué productos regresan y si vuelven al inventario. El dinero sale de la caja, o se descuenta de la cuenta del cliente si fue a crédito.', accion: async (ui) => {
      await abrir(ui, 'Ventas', 'Devoluciones'); await ui.sleep(2500)
    } },
    { voz: 'En Cotizaciones guardadas y en Tickets de apartados están las cotizaciones vigentes, y lo que cada cliente ha abonado a su apartado.', accion: async (ui) => {
      await abrir(ui, 'Ventas', 'Tickets de apartados'); await ui.sleep(2500)
    } },

    // ================= CLIENTES Y CRÉDITO
    { voz: 'En Clientes se registra cada cliente: su RUC, su lista de precios, su límite y sus días de crédito. Al venderle, el punto de venta usa sus precios.', accion: async (ui) => {
      await abrir(ui, 'Ventas', 'Clientes'); await ui.sleep(2500)
    } },
    { voz: 'Para vender a crédito, se elige el cliente en el punto de venta y, al cobrar, se escribe el monto en la línea Crédito. El sistema no deja pasar el límite ni venderle si tiene facturas vencidas.' },
    { voz: 'Clientes con crédito muestra cuánto debe cada uno, y cuánto está vencido por antigüedad.', accion: async (ui) => {
      await abrir(ui, 'Ventas', 'Clientes con crédito'); await ui.sleep(3000)
    } },
    { voz: 'Al abrir un cliente ve su estado de cuenta. Para registrar un pago, presione Registrar abono, escriba el monto y la forma de pago. El abono se aplica primero a la factura más vieja.', accion: async (ui) => {
      await ui.click(ui.page.getByText('José Martínez (maestro de obra)').first()); await ui.sleep(1500)
      const b = btn(ui, 'Registrar abono'); if (await b.count()) await ui.click(b)
      if (await dlg(ui).count()) {
        await ui.type(dlg(ui).getByLabel('Monto'), '300'); await ui.sleep(800)
        await ui.click(dlg(ui).getByRole('button', { name: 'Registrar abono' })); await ui.sleep(2000)
      }
    } },

    // ================= DINERO Y REPORTES
    { voz: 'En la pestaña Empresa están los gastos e ingresos generales: alquiler, luz, salarios, o un aporte del dueño.', accion: async (ui) => {
      await abrir(ui, 'Empresa', 'Gastos generales'); await ui.sleep(2500)
    } },
    { voz: 'El Flujo de efectivo muestra el dinero que entró y salió, y el Estado de resultados dice si el negocio ganó o perdió en el período.', accion: async (ui) => {
      await abrir(ui, 'Empresa', 'Estado de resultados'); await ui.sleep(3000)
    } },
    { voz: 'Productos vendidos muestra qué se vendió en un período, y Ganancias de ventas compara el precio de venta con el costo de cada producto.', accion: async (ui) => {
      await abrir(ui, 'Ventas', 'Ganancias de ventas'); await ui.sleep(3000)
    } },
    { voz: 'Y el Centro de reportes reúne todos los reportes en un solo lugar. Todos se pueden imprimir o descargar en Excel.', accion: async (ui) => {
      await abrir(ui, 'Empresa', 'Centro de reportes'); await ui.sleep(2500)
    } },

    // ================= CONTROL
    { voz: 'Por último, el control. La bitácora guarda todo lo que pasa: quién vendió, quién anuló, quién cambió un precio o abrió una caja. Nadie la puede modificar ni borrar, ni el administrador.', accion: async (ui) => {
      await abrir(ui, 'Usuarios', 'Bitácora movimientos'); await ui.sleep(3500)
    } },
    { voz: 'El registro de eventos de seguridad muestra los intentos de hacer algo sin permiso, y los cambios de usuarios, roles y contraseñas.', accion: async (ui) => {
      await abrir(ui, 'Usuarios', 'Registro de eventos de seguridad'); await ui.sleep(2500)
    } },
    { voz: 'La nube guarda copias automáticas todos los días. Además, en la pestaña Base de datos puede descargar un respaldo completo. Hágalo cada semana y guárdelo fuera de la computadora.', accion: async (ui) => {
      await abrir(ui, 'Base de datos', 'Respaldar base de datos'); await ui.sleep(2500)
    } },

    // ================= RESUMEN
    { voz: 'Resumen. Todos trabajan sobre los mismos datos en la nube. Cada persona tiene su usuario y su rol. Cada caja tiene su turno y su corte. Si se va el internet, se sigue vendiendo. Y todo queda registrado: nada se borra.', accion: async (ui) => { await panel(ui) } },
    { voz: 'Gracias por ver este tutorial.' },
  ],
})
