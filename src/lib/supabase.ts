import { createClient } from '@supabase/supabase-js'
import { configureProbe, trackedFetch } from '@/modules/offline/connectivity'
import { servidorLocal } from '@/lib/servidor'
import { enrutar } from '@/modules/local/enrutador'
import { configurarCopia } from '@/modules/local/servicio'

// Proyecto Supabase "FERRETERIA MONTEMART".
// La URL y la clave PUBLICABLE son públicas por diseño (van dentro del sitio
// compilado); la seguridad la imponen RLS y las funciones del servidor.
// Se pueden sobrescribir con VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY.
// La clave service_role NUNCA debe aparecer en el frontend.
const DEFAULT_URL = 'https://tygpjsdbferfkohjsyji.supabase.co'
const DEFAULT_PUBLISHABLE_KEY = 'sb_publishable_q-8C4s47zgzNGyKfiUv9iQ_ejm_mi7q'

// En el servidor de la tienda se usa esa computadora (misma base, reglas y permisos).
const url = servidorLocal?.url || (import.meta.env.VITE_SUPABASE_URL as string | undefined) || DEFAULT_URL
const anonKey = servidorLocal?.anonKey || (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined) || DEFAULT_PUBLISHABLE_KEY

export const supabaseConfigured = Boolean(url && anonKey)

// Con la copia local activada en esta computadora, sin internet las peticiones las atiende
// la copia (ver src/modules/local). En el servidor de la tienda (versión 3) no se usa.
const fetchApp = servidorLocal ? trackedFetch : enrutar(trackedFetch, url)
if (!servidorLocal) configurarCopia(url, anonKey)

export const supabase = createClient(url, anonKey, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce' },
  global: { fetch: fetchApp },
})
configureProbe(`${url}/auth/v1/health`, { apikey: anonKey })

/**
 * Cliente aislado (sin guardar sesión) para comprobar el usuario y la contraseña de
 * otra persona —por ejemplo, el cajero que abre un turno— sin tocar la sesión del equipo.
 */
export function isolatedClient() {
  return createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: 'montemart-verificacion' },
    global: { fetch: fetchApp },
  })
}

/** Cierra en el servidor una sesión concreta (solo esa), con su token de acceso. */
export async function revokeSession(accessToken: string) {
  await fetch(`${url}/auth/v1/logout?scope=local`, { method: 'POST', headers: { apikey: anonKey, Authorization: `Bearer ${accessToken}` } }).catch(() => undefined)
}
