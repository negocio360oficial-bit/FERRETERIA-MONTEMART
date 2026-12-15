// Video 2 · Recorrido completo: cada parte del sistema explicada con un negocio de ejemplo.
import { grabar } from './harness.mjs'

const tile = (ui, name) => ui.page.getByRole('link', { name, exact: true }).or(ui.page.getByRole('button', { name, exact: true }))
const tab = (ui, name) => ui.page.getByRole('tab', { name, exact: true }).or(ui.page.getByRole('button', { name, exact: true }))
const label = (ui, l) => ui.page.getByLabel(l, { exact: true })
const btn = (ui, name, exact = true) => ui.page.getByRole('button', { name, exact })
const dlg = (ui) => ui.page.getByRole('dialog')
const esc = async (ui) => { while (await dlg(ui).count()) { await ui.page.keyboard.press('Escape'); await ui.sleep(500) } }
const panel = async (ui) => { await esc(ui); if (!(await ui.page.getByText('Cajas activas').count())) await ui.click(ui.page.getByRole('link', { name: 'Panel' })); await ui.page.getByText('Cajas activas').waitFor() }
const abrir = async (ui, pestaña, boton) => { await panel(ui); await ui.click(tab(ui, pestaña)); await ui.click(tile(ui, boton)); await ui.sleep(700) }
const row = (ui, text) => ui.page.getByRole('row').filter({ hasText: text }).first()

await grabar({
  nombre: '2-recorrido-completo',
  titulo: 'Ferretería MonteMart · Recorrido completo del sistema',
  pasos: [
    { voz: 'En este video recorremos cada parte del sistema de Ferretería MonteMart, con un negocio de ejemplo que ya tiene productos, clientes y ventas del día.', accion: async (ui) => {
      await ui.type(label(ui, 'Usuario o correo'), 'admin@ferreteria.demo')
      await ui.type(label(ui, 'Contraseña'), ui.PASSWORD)
      await ui.click(btn(ui, 'Ingresar')); await ui.page.getByText('Cajas activas').waitFor()
    } },

    // ================= PANEL
    { voz: 'El panel principal muestra el día en curso. Arriba, las cajas abiertas: quién está vendiendo, desde qué hora y en qué turno.', accion: async (ui) => {
      await ui.highlight(ui.page.getByRole('table').first(), 3000)
    } },
    { voz: 'Debajo, lo vendido en los turnos abiertos, separado por forma de pago: efectivo, dólares, tarjetas, transferencias y crédito.', accion: async (ui) => {
      await ui.highlight(ui.page.getByText('Ventas de todos los turnos abiertos:').locator('xpath=..'), 3500)
    } },
    { voz: 'Y los avisos: productos con poca existencia, clientes con facturas vencidas o intentos de hacer algo sin permiso.', accion: async (ui) => {
      await ui.highlight(ui.page.getByText('¡AVISOS!').locator('xpath=..'), 3500)
    } },
    { voz: 'El candado de arriba dice si el sistema está abierto. El administrador puede cerrarlo, por ejemplo durante un inventario, y nadie más podrá vender hasta que lo abra.', accion: async (ui) => {
      await ui.highlight(ui.page.getByText('Sistema abierto').first(), 3000)
    } },

    // ================= PRODUCTOS
    { voz: 'Empecemos con la pestaña Productos. El Catálogo de productos muestra todos los productos con su precio y su existencia.', accion: async (ui) => {
      await abrir(ui, 'Productos', 'Catálogo de productos'); await ui.page.getByText('Martillo de uña 16 oz').first().waitFor()
    } },
    { voz: 'Puede buscar por código, nombre o código de barras, y filtrar por categoría o marca.', accion: async (ui) => {
      const s = ui.page.getByPlaceholder(/Buscar/).first()
      await ui.type(s, 'pintura'); await ui.sleep(1500); await ui.type(s, '')
    } },
    { voz: 'Al abrir un producto puede cambiar sus datos y sus precios. Cada cambio de precio queda guardado en el historial de precios.', accion: async (ui) => {
      await ui.click(ui.page.getByText('Martillo de uña 16 oz').first()); await ui.page.getByText('MART-16 · Martillo de uña 16 oz').waitFor()
      await ui.click(btn(ui, 'Historial de precios', false)); await ui.sleep(1500); await esc(ui)
    } },
    { voz: 'Las categorías, marcas, unidades de medida, impuestos y listas de precios se administran en sus propios catálogos.', accion: async (ui) => {
      await abrir(ui, 'Productos', 'Categorías'); await ui.sleep(1500)
    } },
    { voz: 'Con Importar y exportar puede cargar o actualizar muchos productos desde un archivo de Excel. Descargue la plantilla, llénela y súbala. El sistema revisa cada fila antes de guardar.', accion: async (ui) => {
      await abrir(ui, 'Productos', 'Importar / exportar'); await ui.sleep(1500)
    } },
    { voz: 'Existencias muestra cuánto hay de cada producto en cada bodega. Con el filtro de inventario bajo, ve qué productos están por debajo del mínimo y debe comprar.', accion: async (ui) => {
      await abrir(ui, 'Productos', 'Inventario bajo'); await ui.sleep(2500)
    } },
    { voz: 'El kárdex es la historia de un producto: cada entrada, venta, devolución y ajuste, con la existencia antes y después. Nada se mueve sin quedar aquí.', accion: async (ui) => {
      await abrir(ui, 'Productos', 'Kárdex')
      const s = ui.page.getByPlaceholder(/Buscar|producto|código/i).first()
      if (await s.count()) { await ui.type(s, 'MART-16'); await s.press('Enter'); await ui.sleep(800); const opt = ui.page.getByText('Martillo de uña 16 oz').first(); if (await opt.count()) await ui.click(opt) }
      await ui.sleep(2000)
    } },
    { voz: 'Para mover mercancía use los documentos: Recepción para lo que entra, Salida para lo que sale sin venderse, por ejemplo un producto dañado, y Traslados entre bodegas.', accion: async (ui) => {
      await abrir(ui, 'Productos', 'Salida de mercancía'); await ui.sleep(2000)
    } },
    { voz: 'Todos esos documentos quedan en el Historial de entradas y salidas. Ninguno se borra: si hay un error, se anula y el sistema devuelve las existencias.', accion: async (ui) => {
      await abrir(ui, 'Productos', 'Historial E/S de mercancía'); await ui.sleep(2500)
    } },
    { voz: 'El Inventario físico sirve para contar la bodega. Se crea un conteo, se escriben las cantidades contadas y, al aplicarlo, el sistema ajusta las diferencias y las deja registradas.', accion: async (ui) => {
      await abrir(ui, 'Productos', 'Inventario físico'); await ui.sleep(2500)
    } },
    { voz: 'Los productos con lote y fecha de caducidad, como pinturas o químicos, se controlan aquí. El sistema avisa de lo que está por vencer.', accion: async (ui) => {
      await abrir(ui, 'Productos', 'Productos con Lot/Cad'); await ui.sleep(2000)
    } },
    { voz: 'En Etiquetas de código de barras puede imprimir etiquetas para los productos que no traen código.', accion: async (ui) => {
      await abrir(ui, 'Productos', 'Etiquetas de código de barras'); await ui.sleep(2000)
    } },
    { voz: 'El Checador de precios sirve para que un cliente o un empleado escanee un producto y vea su precio y existencia, sin vender.', accion: async (ui) => {
      await abrir(ui, 'Productos', 'Checador de precios')
      const s = ui.page.getByRole('textbox').first(); await ui.type(s, 'CEM-42'); await s.press('Enter'); await ui.sleep(2500)
    } },

    // ================= COMPRAS
    { voz: 'Ahora las compras. En Proveedores registra a quién le compra, con su RUC, contacto y días de crédito.', accion: async (ui) => {
      await abrir(ui, 'Productos', 'Proveedores'); await ui.sleep(2000)
    } },
    { voz: 'Puede hacer una orden de compra para pedir mercancía. La orden no cambia el inventario: solo sirve de pedido.', accion: async (ui) => {
      await abrir(ui, 'Productos', 'Órdenes de compra'); await ui.sleep(2000)
    } },
    { voz: 'Cuando llega la mercancía con la factura del proveedor, use Registrar compra. Elija el proveedor, el número de factura, si es de contado o a crédito, y los productos con su costo.', accion: async (ui) => {
      await abrir(ui, 'Productos', 'Registrar compra'); await ui.sleep(2500)
    } },
    { voz: 'Al guardar, la mercancía entra al inventario, el costo promedio se actualiza, y si fue a crédito, la deuda pasa a Cuentas por pagar.', accion: async (ui) => {
      await abrir(ui, 'Productos', 'Compras a proveedores'); await ui.sleep(2500)
    } },
    { voz: 'En Cuentas por pagar ve cuánto le debe a cada proveedor y cuándo vence. Desde ahí registra los pagos.', accion: async (ui) => {
      await abrir(ui, 'Empresa', 'Cuentas por pagar'); await ui.sleep(3000)
    } },
    { voz: 'En Promociones puede crear descuentos por tiempo limitado. El punto de venta los aplica solo, sin que el cajero tenga que acordarse.', accion: async (ui) => {
      await abrir(ui, 'Productos', 'Promoción de productos'); await ui.sleep(2500)
    } },

    // ================= PUNTO DE VENTA
    { voz: 'Ahora el punto de venta con más detalle. Abrimos un turno en la Caja 2: se elige la caja, el fondo, y quien la atiende escribe su usuario y contraseña.', accion: async (ui) => {
      await abrir(ui, 'Ventas', 'Punto de venta'); await ui.page.getByText('Abrir turno de caja').first().waitFor()
      await ui.select(label(ui, 'Caja'), 'CAJA2')
      await ui.type(label(ui, 'Fondo inicial en córdobas (C$)'), '500')
      await ui.type(label(ui, 'Fondo inicial en dólares (US$)'), '0')
      await ui.type(label(ui, 'Usuario del cajero'), 'admin@ferreteria.demo')
      await ui.type(label(ui, 'Contraseña del cajero'), ui.PASSWORD)
      await ui.click(btn(ui, 'Abrir turno')); await ui.page.getByPlaceholder(/Escanee o escriba/).waitFor()
      await ui.check(ui.page.getByLabel('Imprimir al cobrar'), false)
    } },
    { voz: 'Puede buscar productos escribiendo parte del nombre. Aparece la lista con precio y existencia.', accion: async (ui) => {
      const s = ui.page.getByPlaceholder(/Escanee o escriba/)
      await ui.type(s, 'cemento'); await s.press('Enter'); await ui.sleep(1500)
      const opt = ui.page.getByText('Cemento gris bolsa 42.5 kg').last()
      if (await dlg(ui).count()) await ui.click(opt)
      await ui.sleep(800)
    } },
    { voz: 'Con la tecla F3 cambia la cantidad del producto seleccionado. Con F4 lo quita de la venta.', accion: async (ui) => {
      await ui.click(btn(ui, /Cantidad/, false)); const i = dlg(ui).getByRole('textbox').first(); await ui.type(i, '5'); await i.press('Enter'); await ui.sleep(1200)
    } },
    { voz: 'Para vender a un cliente registrado, presione F6 o Buscar cliente. Al elegirlo, se usa su lista de precios. Este cliente es contratista y tiene precio especial.', accion: async (ui) => {
      await ui.click(btn(ui, /Buscar cliente/, false)); const s = dlg(ui).getByRole('textbox').first(); await ui.type(s, 'Roble'); await ui.sleep(1200)
      await ui.click(dlg(ui).getByText('Constructora El Roble').first()); await ui.sleep(1500)
    } },
    { voz: 'Si el cliente solo quiere el precio, guarde una Cotización. Se puede imprimir y después convertir en venta.', accion: async (ui) => {
      await ui.highlight(btn(ui, 'Cotización', false), 2500)
    } },
    { voz: 'Si el cliente deja un adelanto y se lleva la mercancía después, use Apartado. La mercancía queda reservada hasta que termine de pagar.', accion: async (ui) => {
      await ui.highlight(btn(ui, 'Apartado', false), 2500)
    } },
    { voz: 'Si un cliente se fue a buscar algo más, ponga la venta en espera y atienda al siguiente. Luego la recupera con el mismo botón.', accion: async (ui) => {
      await ui.highlight(btn(ui, /Poner en espera|Vent. espera/, false), 2500)
    } },
    { voz: 'Ahora cobramos a crédito. Presione F12 y escriba el monto en la línea Crédito. El sistema revisa que no pase el límite del cliente ni tenga facturas vencidas.', accion: async (ui) => {
      await ui.page.keyboard.press('F12'); await ui.page.getByText('TOTAL A COBRAR').waitFor()
      const total = (await ui.page.getByText('TOTAL A COBRAR').locator('xpath=..').innerText()).match(/[\d,]+\.\d{2}/)[0].replace(/,/g, '')
      await ui.type(dlg(ui).getByLabel('Crédito', { exact: true }), total); await ui.sleep(1200)
    } },
    { voz: 'Presione Cobrar. La venta queda en la cuenta del cliente.', accion: async (ui) => {
      await ui.click(btn(ui, /Cobrar \(Enter\)/, false)); await ui.sleep(2000)
    } },
    { voz: 'Con F9 y F10 registra entradas y salidas de efectivo que no son ventas, por ejemplo un pago al repartidor del agua. Quedan en el corte de caja.', accion: async (ui) => {
      await ui.click(btn(ui, /Salidas/, false)); await ui.sleep(2000); await esc(ui)
    } },

    // ================= VENTAS
    { voz: 'En Catálogo de ventas están todas las ventas. Puede buscar por número de ticket o por cliente.', accion: async (ui) => {
      await abrir(ui, 'Ventas', 'Catálogo de ventas'); await ui.sleep(2000)
    } },
    { voz: 'Al abrir una venta ve sus productos y pagos. Desde aquí puede reimprimir el ticket, hacer una devolución, o anularla si tiene permiso. Nada se borra: queda el registro de quién lo hizo y por qué.', accion: async (ui) => {
      await ui.click(ui.page.getByRole('row').nth(1)); await ui.sleep(3500); await esc(ui)
    } },
    { voz: 'En la devolución elige qué productos regresan y si vuelven al inventario. El dinero se devuelve desde la caja, o se descuenta de la cuenta del cliente si fue a crédito.', accion: async (ui) => {
      await abrir(ui, 'Ventas', 'Devoluciones'); await ui.sleep(2500)
    } },
    { voz: 'En Cotizaciones guardadas están las cotizaciones vigentes. Puede imprimirlas o pasarlas a venta.', accion: async (ui) => {
      await abrir(ui, 'Ventas', 'Cotizaciones guardadas'); await ui.sleep(2500)
    } },
    { voz: 'En Tickets de apartados ve lo que cada cliente ha abonado, cuánto le falta y cuándo vence. Ahí registra los siguientes abonos.', accion: async (ui) => {
      await abrir(ui, 'Ventas', 'Tickets de apartados'); await ui.sleep(2500)
    } },

    // ================= CRÉDITO
    { voz: 'Clientes con crédito muestra cuánto debe cada cliente, y cuánto está vencido por antigüedad: al corriente, de uno a treinta días, y así.', accion: async (ui) => {
      await abrir(ui, 'Ventas', 'Clientes con crédito'); await ui.sleep(3000)
    } },
    { voz: 'El estado de cuenta muestra cada factura, sus abonos y el saldo. Para registrar un pago, presione Registrar abono.', accion: async (ui) => {
      await ui.click(ui.page.getByText('José Martínez (maestro de obra)').first()); await ui.sleep(1500)
      const b = btn(ui, 'Registrar abono'); if (await b.count()) await ui.click(b)
    } },
    { voz: 'Escriba el monto y la forma de pago. El abono se aplica primero a la factura más vieja. Al guardar, puede imprimir el recibo para el cliente.', accion: async (ui) => {
      if (await dlg(ui).count()) {
        await ui.type(dlg(ui).getByLabel('Monto'), '300'); await ui.sleep(800)
        await ui.click(dlg(ui).getByRole('button', { name: 'Registrar abono' })); await ui.sleep(2000)
      }
    } },
    { voz: 'Y en Clientes administra los datos de cada cliente: su RUC, su lista de precios, su límite y sus días de crédito.', accion: async (ui) => {
      await abrir(ui, 'Ventas', 'Clientes'); await ui.sleep(2500)
    } },

    // ================= CAJA
    { voz: 'En Entradas y salidas de efectivo ve todos los movimientos de caja que no son ventas, con quién los hizo y el motivo.', accion: async (ui) => {
      await abrir(ui, 'Ventas', 'Entradas y salidas de efectivo'); await ui.sleep(2500)
    } },
    { voz: 'En Cortes de caja, el supervisor puede ver cualquier turno abierto, hacer su corte, e imprimir los cortes anteriores.', accion: async (ui) => {
      await abrir(ui, 'Ventas', 'Cortes de caja'); await ui.sleep(2500)
    } },

    // ================= REPORTES
    { voz: 'Ahora los reportes. Productos vendidos muestra qué se vendió en un período, por cantidad e importe.', accion: async (ui) => {
      await abrir(ui, 'Ventas', 'Productos vendidos'); await ui.sleep(3000)
    } },
    { voz: 'Ganancias de ventas compara el precio de venta con el costo y muestra la utilidad de cada producto.', accion: async (ui) => {
      await abrir(ui, 'Ventas', 'Ganancias de ventas'); await ui.sleep(3000)
    } },
    { voz: 'En la pestaña Empresa están los gastos e ingresos generales: alquiler, luz, salarios, o un aporte del dueño. Cada uno con su comprobante.', accion: async (ui) => {
      await abrir(ui, 'Empresa', 'Gastos generales'); await ui.sleep(3000)
    } },
    { voz: 'El Flujo de efectivo muestra todo el dinero que entró y salió en el período, y el Estado de resultados, si el negocio ganó o perdió.', accion: async (ui) => {
      await abrir(ui, 'Empresa', 'Estado de resultados'); await ui.sleep(3000)
    } },
    { voz: 'Y el Centro de reportes reúne todos los reportes en un solo lugar. Todos se pueden imprimir o descargar en Excel.', accion: async (ui) => {
      await abrir(ui, 'Empresa', 'Centro de reportes'); await ui.sleep(2500)
    } },
    { voz: 'El Inventario valorizado dice cuánto dinero tiene en mercancía, al costo y al precio de venta.', accion: async (ui) => {
      await abrir(ui, 'Productos', 'Inventario valorizado'); await ui.sleep(3000)
    } },

    // ================= EMPRESA
    { voz: 'En Sucursales y Departamentos organiza el negocio si abre otro local. Cada sucursal tiene su bodega, sus cajas y su numeración.', accion: async (ui) => {
      await abrir(ui, 'Empresa', 'Sucursales'); await ui.sleep(2500)
    } },
    { voz: 'En Series y numeración se define cómo se numeran los tickets y las facturas.', accion: async (ui) => {
      await abrir(ui, 'Ventas', 'Series y numeración'); await ui.sleep(2500)
    } },

    // ================= USUARIOS
    { voz: 'En la pestaña Usuarios, el Catálogo de usuarios muestra quién tiene acceso, con qué rol y en qué sucursales. Puede desactivar a alguien que ya no trabaja con usted.', accion: async (ui) => {
      await abrir(ui, 'Usuarios', 'Catálogo de usuarios'); await ui.sleep(2500)
    } },
    { voz: 'En Roles y permisos decide qué puede hacer cada rol: por ejemplo, si el cajero puede dar descuentos, anular ventas o vender a crédito por encima del límite.', accion: async (ui) => {
      await abrir(ui, 'Usuarios', 'Roles y permisos'); await ui.sleep(1000)
      const r = ui.page.getByText('Cajero', { exact: true }).first(); if (await r.count()) await ui.click(r)
      await ui.sleep(2000); await ui.scroll(400)
    } },
    { voz: 'La bitácora guarda todo lo que pasa en el sistema: quién vendió, quién anuló, quién cambió un precio. Nadie la puede modificar ni borrar, ni siquiera el administrador.', accion: async (ui) => {
      await abrir(ui, 'Usuarios', 'Bitácora movimientos'); await ui.sleep(3000)
    } },
    { voz: 'El registro de eventos de seguridad muestra los intentos de hacer algo sin permiso, y los cambios de usuarios y permisos.', accion: async (ui) => {
      await abrir(ui, 'Usuarios', 'Registro de eventos de seguridad'); await ui.sleep(2500)
    } },

    // ================= RESPALDO
    { voz: 'Por último, en la pestaña Base de datos puede descargar un respaldo completo de su información. Hágalo una vez por semana y guárdelo fuera de la computadora.', accion: async (ui) => {
      await abrir(ui, 'Base de datos', 'Respaldar base de datos'); await ui.sleep(2500)
    } },
    { voz: 'Recuerde: cada persona entra con su propio usuario, cada movimiento queda registrado, y nada se borra. Así siempre sabrá qué pasó en su negocio. Gracias por ver este video.', accion: async (ui) => { await panel(ui) } },
  ],
})
