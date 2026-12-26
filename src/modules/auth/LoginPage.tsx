import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '@/auth/AuthProvider'
import { Button, ErrorBox, Field, Input } from '@/components/ui'
import { friendlyError } from '@/lib/errors'
import { loginToEmail } from '@/lib/usuario'
import { AuthLayout } from './AuthLayout'
import { DownloadWindowsLink } from '@/lib/desktop'
import { useOnline } from '@/modules/offline/connectivity'
import { LoginSinInternet } from '@/modules/empresa/TiendaConexion'
import { activacion } from '@/modules/local/servicio'

export default function LoginPage() {
  const { signIn } = useAuth()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const online = useOnline()

  async function submit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    setBusy(true)
    try {
      await signIn(loginToEmail(email), password)
    } catch (err) {
      setError(friendlyError(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <AuthLayout title="Ingrese con su usuario">
      <form onSubmit={submit} className="flex flex-col gap-4">
        <Field label="Usuario o correo" hint="Los cajeros sin correo escriben solo su nombre de usuario">{(id) => <Input id={id} type="text" autoComplete="username" autoCapitalize="none" spellCheck={false} required value={email} onChange={(e) => setEmail(e.target.value)} />}</Field>
        <Field label="Contraseña">{(id) => <Input id={id} type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />}</Field>
        {online ? <ErrorBox error={error} /> : activacion() ? (
          <>
            <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900" data-testid="login-copia-local">Sin internet: pueden entrar los usuarios que ya entraron antes en esta computadora.</p>
            <ErrorBox error={error} />
          </>
        ) : <LoginSinInternet />}
        <Button type="submit" loading={busy} className="w-full">Ingresar</Button>
        <Link to="/recuperar" className="text-center text-sm text-brand-700 hover:underline">¿Olvidó su contraseña?</Link>
      </form>
      <div className="mt-5 border-t border-slate-200 pt-4 text-center">
        <DownloadWindowsLink className="text-sm font-medium text-emerald-700" />
      </div>
    </AuthLayout>
  )
}
