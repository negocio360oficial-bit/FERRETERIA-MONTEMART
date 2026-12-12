import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import type { Session, User } from '@supabase/supabase-js'
import { supabase } from '@/lib/supabase'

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

  // Al cambiar de usuario (cierre de sesión o entrada de otra persona en el mismo equipo)
  // se descarta la caché de consultas y se vuelve al inicio: así nadie ve datos,
  // permisos ni la última pantalla de la sesión anterior.
  useEffect(() => {
    const id = session?.user?.id ?? null
    if (loading) return
    // Solo cuando sale (o cambia) un usuario con sesión: limpiar al entrar cortaría
    // las consultas en curso del nuevo usuario.
    if (userIdRef.current && userIdRef.current !== id) {
      queryClient.clear()
      if (window.location.hash !== '#/') window.location.hash = '#/'
    }
    userIdRef.current = id
  }, [session?.user?.id, loading, queryClient])

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session)
      setLoading(false)
    })
    const { data: sub } = supabase.auth.onAuthStateChange((event, s) => {
      if (event === 'PASSWORD_RECOVERY') setRecovering(true)
      setSession(s)
    })
    return () => sub.subscription.unsubscribe()
  }, [])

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
