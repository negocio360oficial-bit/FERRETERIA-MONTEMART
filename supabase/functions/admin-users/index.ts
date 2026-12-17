// Edge Function: alta de usuarios de la empresa y cambio de contraseña por el administrador.
// - Verifica el JWT del administrador que llama.
// - Crea (o reutiliza) la cuenta en Supabase Auth con la clave service_role,
//   que SOLO existe en el servidor (variable SUPABASE_SERVICE_ROLE_KEY).
// - Asigna rol y sucursales llamando a public.add_member CON EL TOKEN DEL
//   ADMINISTRADOR: la autorización la decide PostgreSQL, no esta función.
// - Usuarios sin correo: la cuenta usa «usuario@usuarios.montemart.invalid»
//   (dominio reservado, sin buzón). Siempre con contraseña; nunca invitación.
// - action 'set_password': public.authorize_password_change (con el token del
//   administrador) decide y registra; solo entonces se cambia con service_role.
import { createClient } from 'npm:@supabase/supabase-js@2'

const ALLOWED_ORIGIN = Deno.env.get('ALLOWED_ORIGIN') ?? '*'
const cors = {
  'Access-Control-Allow-Origin': ALLOWED_ORIGIN,
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

const USER_DOMAIN = 'usuarios.montemart.invalid' // igual que src/lib/usuario.ts
const USERNAME_RE = /^[a-z0-9][a-z0-9._-]{2,29}$/
const strongPassword = (p: string) => p.length >= 10 && /[A-Za-z]/.test(p) && /\d/.test(p)

type Body = {
  action?: 'create' | 'set_password'
  member_id?: string
  company_id: string
  email: string
  full_name: string
  password?: string
  role_id: string
  all_branches: boolean
  branch_ids: string[]
  redirect_to?: string
}

const UUID = /^[0-9a-f-]{36}$/i

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ ok: false, message: 'Método no permitido' }, 405)

  const url = Deno.env.get('SUPABASE_URL')!
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  const authHeader = req.headers.get('Authorization') ?? ''
  if (!authHeader.startsWith('Bearer ')) return json({ ok: false, message: 'Sesión no válida' }, 401)

  // Cliente con la identidad del administrador (respeta RLS).
  const asCaller = createClient(url, anonKey, { global: { headers: { Authorization: authHeader } }, auth: { persistSession: false } })
  const { data: caller, error: callerErr } = await asCaller.auth.getUser()
  if (callerErr || !caller.user) return json({ ok: false, message: 'Sesión no válida' }, 401)

  let body: Body
  try { body = await req.json() } catch { return json({ ok: false, message: 'Solicitud inválida' }, 400) }

  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } })

  if (body.action === 'set_password') {
    if (!UUID.test(body.member_id ?? '')) return json({ ok: false, message: 'Datos inválidos' }, 400)
    if (!strongPassword(String(body.password ?? ''))) {
      return json({ ok: false, message: 'La contraseña debe tener mínimo 10 caracteres, con letras y números' }, 400)
    }
    const { data: auth, error: authErr } = await asCaller.rpc('authorize_password_change', { p_member_id: body.member_id })
    if (authErr) return json({ ok: false, message: authErr.message }, 400)
    if (!auth?.ok) return json(auth, 200)
    const { error } = await admin.auth.admin.updateUserById(auth.user_id, { password: body.password })
    if (error) return json({ ok: false, message: error.message }, 400)
    return json({ ok: true })
  }

  const email = String(body.email ?? '').trim().toLowerCase()
  const isUsername = email.endsWith('@' + USER_DOMAIN)
  const fullName = String(body.full_name ?? '').trim()
  if (!UUID.test(body.company_id ?? '') || !UUID.test(body.role_id ?? '')) return json({ ok: false, message: 'Datos inválidos' }, 400)
  if (!/^\S+@\S+\.\S+$/.test(email)) return json({ ok: false, message: 'Correo no válido' }, 400)
  if (isUsername && !USERNAME_RE.test(email.slice(0, email.indexOf('@')))) return json({ ok: false, message: 'Nombre de usuario no válido' }, 400)
  if (isUsername && !body.password) return json({ ok: false, message: 'Asigne una contraseña inicial al usuario' }, 400)
  if (fullName.length < 2) return json({ ok: false, message: 'El nombre es obligatorio' }, 400)
  if (body.password && !strongPassword(body.password)) {
    return json({ ok: false, message: 'La contraseña debe tener mínimo 10 caracteres, con letras y números' }, 400)
  }
  const branchIds = Array.isArray(body.branch_ids) ? body.branch_ids.filter((b) => UUID.test(b)) : []

  // Verificación previa de permiso (la definitiva la hace add_member).
  const { data: perms, error: permErr } = await asCaller.rpc('my_permissions', { p_company: body.company_id })
  if (permErr) return json({ ok: false, message: permErr.message }, 400)
  if (!(perms as string[]).includes('usuarios.administrar')) {
    return json({ ok: false, message: 'No tiene permiso para administrar usuarios' }, 403)
  }

  // ¿Ya existe la cuenta? (p. ej., usuario de otra empresa o reinvitado)
  let userId: string | null = null
  let createdHere = false // cuenta creada en esta llamada: se borra si no se puede asignar
  const { data: existing } = await admin.schema('public').from('profiles').select('id').eq('email', email).maybeSingle()
  if (existing?.id && isUsername) {
    // Un nombre de usuario identifica a una sola persona: no se reutiliza,
    // salvo una cuenta huérfana (sin membresía en ninguna empresa, p. ej. de un
    // alta que falló antes de esta corrección), que no tiene acceso a nada.
    const { count, error: cntErr } = await admin.schema('public').from('company_members')
      .select('id', { count: 'exact', head: true }).eq('user_id', existing.id)
    if (cntErr) return json({ ok: false, message: cntErr.message }, 400)
    if ((count ?? 0) > 0) return json({ ok: false, message: 'Ese nombre de usuario ya está en uso; elija otro' }, 400)
    const { error } = await admin.auth.admin.updateUserById(existing.id, {
      password: body.password, user_metadata: { full_name: fullName },
    })
    if (error) return json({ ok: false, message: error.message }, 400)
    await admin.schema('public').from('profiles').update({ full_name: fullName }).eq('id', existing.id)
    userId = existing.id
  } else if (existing?.id) {
    userId = existing.id
  } else if (body.password) {
    const { data, error } = await admin.auth.admin.createUser({
      email, password: body.password, email_confirm: true, user_metadata: { full_name: fullName },
    })
    if (error) return json({ ok: false, message: error.message }, 400)
    userId = data.user.id
    createdHere = true
  } else {
    // URL de la app (Supabase solo la acepta si está en Authentication > URL Configuration).
    const redirectTo = /^https?:\/\//.test(body.redirect_to ?? '') ? body.redirect_to : undefined
    const { data, error } = await admin.auth.admin.inviteUserByEmail(email, { data: { full_name: fullName }, redirectTo })
    if (error) return json({ ok: false, message: error.message }, 400)
    userId = data.user.id
    createdHere = true
  }

  const { data: result, error: addErr } = await asCaller.rpc('add_member', {
    p_company: body.company_id, p_user: userId, p_role_id: body.role_id,
    p_all_branches: !!body.all_branches, p_branch_ids: branchIds,
  })
  if (addErr || !result?.ok) {
    // Sin membresía la cuenta quedaría huérfana y bloquearía el nombre: se deshace.
    if (createdHere && userId) await admin.auth.admin.deleteUser(userId)
    return addErr ? json({ ok: false, message: addErr.message }, 400) : json(result)
  }
  return json(result)
})
