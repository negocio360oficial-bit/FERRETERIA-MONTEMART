// Video 4 · Abrir turno con el usuario y la contraseña del cajero.
import { grabar, sql } from './harness.mjs'

// Segundo cajero de la demostración (José), con acceso a la Sucursal Matriz.
sql(`
  insert into auth.users(id, email, raw_user_meta_data)
  values ('d1d00000-0000-0000-0000-000000000003', 'jose@usuarios.montemart.invalid', '{"full_name":"José Martínez"}') on conflict do nothing;
  select set_config('request.jwt.claim.sub', (select m.user_id::text from public.company_members m join public.roles r on r.id = m.role_id where r.code = 'superadmin' limit 1), false);
  select public.add_member((select id from public.companies limit 1), 'd1d00000-0000-0000-0000-000000000003',
    (select r.id from public.roles r where r.code = 'cajero' limit 1), false,
    array[(select b.id from public.branches b order by b.created_at limit 1)]);
`)

const tile = (ui, name) => ui.page.getByRole('link', { name, exact: true }).or(ui.page.getByRole('button', { name, exact: true }))
const tab = (ui, name) => ui.page.getByRole('tab', { name, exact: true }).or(ui.page.getByRole('button', { name, exact: true }))
const label = (ui, l) => ui.page.getByLabel(l, { exact: true })

await grabar({
  nombre: '4-abrir-turno',
  titulo: 'Ferretería MonteMart · Abrir turno con usuario del cajero',
  pasos: [
    { voz: 'En este video verá cómo se abre la caja: ahora el sistema pide el usuario y la contraseña del cajero que la va a atender, y el turno queda a su nombre.' },
    { voz: 'Supongamos que en la computadora de la caja está la sesión del administrador.', accion: async (ui) => {
      await ui.type(label(ui, 'Usuario o correo'), 'admin@ferreteria.demo')
      await ui.type(label(ui, 'Contraseña'), ui.PASSWORD)
      await ui.click(ui.page.getByRole('button', { name: 'Ingresar' })); await ui.page.getByText('Cajas activas').waitFor()
    } },
    { voz: 'Llega el cajero José. En la pestaña Ventas, toque Punto de venta.', accion: async (ui) => {
      await ui.click(tab(ui, 'Ventas')); await ui.click(tile(ui, 'Punto de venta')); await ui.page.getByText('Abrir turno de caja').first().waitFor()
    } },
    { voz: 'Elija la caja y escriba el dinero con que empieza, en córdobas y en dólares.', accion: async (ui) => {
      await ui.select(label(ui, 'Caja'), 'CAJA2')
      await ui.type(label(ui, 'Fondo inicial en córdobas (C$)'), '1000')
      await ui.type(label(ui, 'Fondo inicial en dólares (US$)'), '0')
    } },
    { voz: 'Ahora lo nuevo: el cajero escribe su usuario y su contraseña. Si no tiene correo, solo su nombre de usuario, por ejemplo: jose.', accion: async (ui) => {
      await ui.type(label(ui, 'Usuario del cajero'), 'jose')
      await ui.highlight(label(ui, 'Contraseña del cajero'), 1500)
    } },
    { voz: 'Si la contraseña está mal, el turno no se abre.', accion: async (ui) => {
      await ui.type(label(ui, 'Contraseña del cajero'), 'otra-clave-123')
      await ui.click(ui.page.getByRole('button', { name: 'Abrir turno' }))
      await ui.highlight(ui.page.getByText('Usuario o contraseña del cajero incorrectos').first(), 2500)
    } },
    { voz: 'Con la contraseña correcta, presione Abrir turno.', accion: async (ui) => {
      await ui.type(label(ui, 'Contraseña del cajero'), ui.PASSWORD)
      await ui.click(ui.page.getByRole('button', { name: 'Abrir turno' }))
      await ui.page.getByPlaceholder(/Escanee o escriba/).waitFor()
    } },
    { voz: 'Listo. Fíjese abajo: ahora la computadora está con la sesión de jose, cajero. Todo lo que venda queda a su nombre, y la sesión del administrador se cerró.', accion: async (ui) => {
      await ui.highlight(ui.page.getByText(/jose · Cajero/).first(), 4000)
    } },
    { voz: 'Si el que abre la caja es el mismo administrador, escribe su propio usuario y contraseña, y sigue con su sesión.' },
    { voz: 'Al terminar el día, el cajero hace su corte de caja y cierra sesión. Para entrar el administrador, use Cerrar sesión y entre con su usuario. Recuerde: cada cajero debe usar solo su propia contraseña.' },
  ],
})
