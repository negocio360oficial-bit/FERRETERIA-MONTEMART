import { createClient } from '@supabase/supabase-js'

// Proyecto Supabase "FERRETERIA MONTEMART".
// La URL y la clave PUBLICABLE son públicas por diseño (van dentro del sitio
// compilado); la seguridad la imponen RLS y las funciones del servidor.
// Se pueden sobrescribir con VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY.
// La clave service_role NUNCA debe aparecer en el frontend.
const DEFAULT_URL = 'https://tygpjsdbferfkohjsyji.supabase.co'
const DEFAULT_PUBLISHABLE_KEY = 'sb_publishable_q-8C4s47zgzNGyKfiUv9iQ_ejm_mi7q'

const url = (import.meta.env.VITE_SUPABASE_URL as string | undefined) || DEFAULT_URL
const anonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined) || DEFAULT_PUBLISHABLE_KEY

export const supabaseConfigured = Boolean(url && anonKey)

export const supabase = createClient(url, anonKey, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce' },
})
