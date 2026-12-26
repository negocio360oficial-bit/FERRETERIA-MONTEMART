import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import type { Session, User } from '@supabase/supabase-js'
import { supabase } from '@/lib/supabase'
import { useOnline } from '@/modules/offline/connectivity'
import { deactivateSnapshot } from '@/modules/offline/storage'
import { servidorLocal } from '@/lib/servidor'
import { esTokenLocal } from '@/modules/local/sesiones'
import { activacion } from '@/modules/local/servicio'

type AuthState = {
  session: Session | null
  user: User | null
  loading: boolean
  recovering: boolean
  signIn: (email: string, password: string) => Promise<void>
  signOut: () => Promise<void>
  sendPasswordReset: (email: string) => Promise<void>
  updatePassword: (password: string) => Promise<void>
}

const AuthContext = createContext<AuthState | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [loading, setLoading] = useState(true)
  const [recovering, setRecovering] = useState(false)
  const queryClient = useQueryClient()
  const userIdRef = useRef<string | null | undefined>(undefined)

  useEffect(() => {
    // Al cambiar de usuario (cierre de sesión, o el cajero que abre turno en el mismo
    // equipo) se descarta la caché ANTES de mostrar al nuevo usuario: nadie ve datos,
    // permisos ni pantallas del anterior, y las consultas del nuevo no se interrumpen.
    const track = (s: Session | null) => {
      const id = s?.user?.id ?? null
      if (userIdRef.current && userIdRef.current !== id) {
        queryClient.clear()
        // La copia para vender sin conexión era del usuario anterior: ya no sirve.
        void deactivateSnapshot().catch(() => undefined)
        // Al cerrar sesión se vuelve al inicio; si pasa directo a otro usuario, se queda.
        if (!id && window.location.hash !== '#/') window.location.hash = '#/'
      }
      userIdRef.current = id
    }
    supabase.auth.getSession().then(({ data }) => {
      if (userIdRef.current === undefined) track(data.session)
      setSession(data.session)
      setLoading(false)
    })
    const { data: sub } = supabase.auth.onAuthStateChange((event, s) => {
      if (event === 'PASSWORD_RECOVERY') setRecovering(true)
      track(s)
      setSession(s)
    })
    return () => sub.subscription.unsubscribe()
  }, [queryClient])

  // Si la sesión no se pudo recuperar sin internet, se vuelve a intentar al regresar la conexión.
  const online = useOnline()
  useEffect(() => {
    if (!online || session || loading) return
    void supabase.auth.getSession().then(({ data }) => { if (data.session) setSession(data.session) })
  }, [online, session, loading])

  // Sesión iniciada sin internet (la dio la copia de esta computadora): al volver el
  // internet se cambia por una de la nube. Si la nube ya no la acepta (contraseña
  // cambiada, usuario dado de baja…), se cierra y se pide entrar de nuevo.
  useEffect(() => {
    if (servidorLocal || !activacion() || !online || !session || !esTokenLocal(session.access_token)) return
    void supabase.auth.refreshSession().then(({ error }) => { if (error) void supabase.auth.signOut({ scope: 'local' }) })
  }, [online, session])

  const value = useMemo<AuthState>(
    () => ({
      session,
      user: session?.user ?? null,
      loading,
      recovering,
      async signIn(email, password) {
        const { error } = await supabase.auth.signInWithPassword({ email: email.trim().toLowerCase(), password })
        if (error) throw error
      },
      async signOut() {
        await supabase.auth.signOut()
      },
      async sendPasswordReset(email) {
        const redirectTo = `${window.location.origin}${window.location.pathname}#/restablecer`
        const { error } = await supabase.auth.resetPasswordForEmail(email.trim().toLowerCase(), { redirectTo })
        if (error) throw error
      },
      async updatePassword(password) {
        const { error } = await supabase.auth.updateUser({ password })
        if (error) throw error
        setRecovering(false)
      },
    }),
    [session, loading, recovering],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth debe usarse dentro de AuthProvider')
  return ctx
}
