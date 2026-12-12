// Video 3 · Cajeros sin correo: crear el usuario, cómo entra y qué hacer si olvida la contraseña.
import { grabar } from './harness.mjs'

const tile = (ui, name) => ui.page.getByRole('link', { name, exact: true }).or(ui.page.getByRole('button', { name, exact: true }))
const tab = (ui, name) => ui.page.getByRole('tab', { name, exact: true }).or(ui.page.getByRole('button', { name, exact: true }))
const label = (ui, l) => ui.page.getByLabel(l, { exact: true })
const dlg = (ui) => ui.page.getByRole('dialog')
const panel = async (ui) => { if (!(await ui.page.getByText('Cajas activas').count())) await ui.click(ui.page.getByRole('link', { name: 'Panel' })); await ui.page.getByText('Cajas activas').waitFor() }
const entrar = async (ui, usuario, clave) => {
  await ui.type(label(ui, 'Usuario o correo'), usuario)
  await ui.type(label(ui, 'Contraseña'), clave)
  await ui.click(ui.page.getByRole('button', { name: 'Ingresar' }))
}
const salir = async (ui) => {
  await ui.click(ui.page.getByRole('button', { name: 'Cerrar sesión' }).first())
  await ui.click(dlg(ui).getByRole('button', { name: 'Cerrar sesión' }))
  await label(ui, 'Usuario o correo').waitFor()
}
const carlos = (ui) => ui.page.getByRole('row').filter({ hasText: 'Carlos Pérez' })

await grabar({
  nombre: '3-cajeros-sin-correo',
  titulo: 'Ferretería MonteMart · Cajeros sin correo',
  pasos: [
    { voz: 'En este video verá cómo crear cajeros que no tienen correo electrónico, cómo entran al sistema, y qué hacer si olvidan su contraseña.' },
    { voz: 'Primero entra el administrador, con su correo y su contraseña.', accion: async (ui) => {
      await entrar(ui, 'admin@ferreteria.demo', ui.PASSWORD); await ui.page.getByText('Cajas activas').waitFor()
    } },
    { voz: 'En la pestaña Usuarios, toque Agregar usuario.', accion: async (ui) => {
      await ui.click(tab(ui, 'Usuarios')); await ui.click(tile(ui, 'Agregar usuario')); await label(ui, 'Nombre completo').waitFor()
    } },
    { voz: 'En Forma de acceso, deje la opción Nombre de usuario, sin correo. Es la que viene marcada.', accion: async (ui) => {
      await ui.highlight(label(ui, 'Forma de acceso'), 2500)
    } },
    { voz: 'Escriba el nombre completo del cajero. Así aparecerá en los tickets y en los reportes.', accion: async (ui) => {
      await ui.type(label(ui, 'Nombre completo'), 'Carlos Pérez')
    } },
    { voz: 'Ahora el nombre de usuario: es lo que el cajero va a escribir para entrar. Use algo corto y fácil, en minúsculas, sin espacios ni tildes. Por ejemplo: carlos.', accion: async (ui) => {
      await ui.type(label(ui, 'Nombre de usuario'), 'carlos')
    } },
    { voz: 'Escriba una contraseña inicial de al menos diez caracteres, con letras y números. Anótela para entregársela al cajero.', accion: async (ui) => {
      await ui.type(label(ui, 'Contraseña inicial'), 'Carlos2026caja')
    } },
    { voz: 'Elija el rol Cajero y la sucursal donde va a trabajar.', accion: async (ui) => {
      await ui.select(label(ui, 'Rol'), 'Cajero')
      await ui.check(dlg(ui).getByLabel('Sucursal Matriz'), true)
    } },
    { voz: 'Presione Agregar.', accion: async (ui) => {
      await ui.click(dlg(ui).getByRole('button', { name: 'Agregar', exact: true })); await carlos(ui).waitFor()
    } },
    { voz: 'Listo. En la lista dice: Usuario carlos, sin correo. Si ese nombre ya lo tiene otra persona, el sistema le pide elegir otro, por ejemplo carlos punto p.', accion: async (ui) => {
      await ui.highlight(carlos(ui), 3500)
    } },

    // ---- El cajero entra
    { voz: 'Ahora veamos cómo entra el cajero. Cerramos la sesión del administrador.', accion: async (ui) => { await salir(ui) } },
    { voz: 'En la pantalla de entrada, donde dice Usuario o correo, el cajero escribe solo su nombre de usuario, sin arroba. Luego su contraseña, y presiona Ingresar.', accion: async (ui) => {
      await entrar(ui, 'carlos', 'Carlos2026caja'); await ui.page.getByText('Cajas activas').or(ui.page.getByText('Abrir turno de caja')).first().waitFor()
    } },
    { voz: 'Ya entró. Abajo se ve su usuario, carlos, y su rol, Cajero. Solo ve lo que su rol le permite.', accion: async (ui) => {
      await ui.highlight(ui.page.getByText(/carlos · Cajero/).first(), 3000)
    } },
    { voz: 'Recomiende al cajero no compartir su contraseña: todo lo que haga queda registrado a su nombre.', accion: async (ui) => { await salir(ui) } },

    // ---- Olvidó la contraseña
    { voz: '¿Y si el cajero olvida su contraseña? Como no tiene correo, la opción ¿Olvidó su contraseña? no le sirve. El sistema se lo indica.', accion: async (ui) => {
      await ui.click(ui.page.getByRole('link', { name: '¿Olvidó su contraseña?' }))
      await ui.type(label(ui, 'Correo electrónico'), 'carlos')
      await ui.click(ui.page.getByRole('button', { name: 'Enviar enlace' }))
      await ui.highlight(ui.page.getByText(/pida al administrador/).first(), 2500)
    } },
    { voz: 'En ese caso, el administrador le pone una contraseña nueva. Entra el administrador.', accion: async (ui) => {
      await ui.click(ui.page.getByRole('link', { name: 'Volver al inicio de sesión' }))
      await entrar(ui, 'admin@ferreteria.demo', ui.PASSWORD); await ui.page.getByText('Cajas activas').waitFor()
    } },
    { voz: 'En Usuarios, Catálogo de usuarios, busque al cajero y toque Cambiar contraseña.', accion: async (ui) => {
      await ui.click(tab(ui, 'Usuarios')); await ui.click(tile(ui, 'Catálogo de usuarios'))
      await ui.click(carlos(ui).getByRole('button', { name: 'Cambiar contraseña' }))
    } },
    { voz: 'Escriba la contraseña nueva dos veces y presione Cambiar contraseña. Entréguesela al cajero.', accion: async (ui) => {
      await ui.type(label(ui, 'Nueva contraseña'), 'Carlos2027nueva')
      await ui.type(label(ui, 'Repita la contraseña'), 'Carlos2027nueva')
      await ui.click(dlg(ui).getByRole('button', { name: 'Cambiar contraseña' })); await ui.page.getByText(/Contraseña cambiada/).first().waitFor()
    } },
    { voz: 'El cambio queda registrado en los eventos de seguridad: quién cambió la contraseña de quién, y cuándo.', accion: async (ui) => {
      await panel(ui); await ui.click(tab(ui, 'Usuarios')); await ui.click(tile(ui, 'Registro de eventos de seguridad')); await ui.sleep(800)
      await ui.highlight(ui.page.getByRole('row').filter({ hasText: /contrase/i }).first(), 3000)
    } },
    { voz: 'Por seguridad, un administrador no puede cambiar su propia contraseña desde aquí, y solo el superadministrador puede cambiar la de otro superadministrador.' },
    { voz: 'El cajero ya puede entrar con su contraseña nueva.', accion: async (ui) => {
      await salir(ui)
      await entrar(ui, 'carlos', 'Carlos2027nueva'); await ui.page.getByText(/carlos · Cajero/).first().waitFor()
    } },
    { voz: 'Resumen: los cajeros sin correo entran con un nombre de usuario. Si olvidan la contraseña, el administrador se la cambia en Usuarios. Gracias por ver este video.' },
  ],
})
