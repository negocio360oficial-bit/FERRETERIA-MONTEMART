// Usuarios sin correo: la cuenta de Auth usa una dirección interna con el dominio
// reservado «.invalid» (nunca existe un buzón real). La persona solo ve y escribe
// su nombre de usuario. Debe coincidir con supabase/functions/admin-users.
export const USER_DOMAIN = 'usuarios.montemart.invalid'
export const USERNAME_RE = /^[a-z0-9][a-z0-9._-]{2,29}$/

/** Convierte lo que se escribe al entrar (usuario o correo) en la dirección de la cuenta. */
export function loginToEmail(value: string): string {
  const v = value.trim().toLowerCase()
  return v.includes('@') ? v : `${v}@${USER_DOMAIN}`
}

/** ¿La cuenta es de un usuario sin correo? */
export const isUsernameAccount = (email?: string | null) => !!email && email.toLowerCase().endsWith(`@${USER_DOMAIN}`)

/** Lo que se muestra de una cuenta: el nombre de usuario o el correo. */
export function displayLogin(email?: string | null): string {
  if (!email) return ''
  return isUsernameAccount(email) ? email.slice(0, email.indexOf('@')) : email
}
