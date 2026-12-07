import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '@/auth/AuthProvider'
import { Button, ErrorBox, Field, Input } from '@/components/ui'
import { friendlyError } from '@/lib/errors'
import { AuthLayout } from './AuthLayout'

export default function ForgotPasswordPage() {
  const { sendPasswordReset } = useAuth()
  const [email, setEmail] = useState('')
  const [sent, setSent] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      await sendPasswordReset(email)
      setSent(true)
    } catch (err) {
      setError(friendlyError(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <AuthLayout title="Recuperar contraseña">
      {sent ? (
        <p className="text-sm text-slate-600">Si el correo está registrado, recibirá un enlace para restablecer su contraseña.</p>
      ) : (
        <form onSubmit={submit} className="flex flex-col gap-4">
          <Field label="Correo electrónico">{(id) => <Input id={id} type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />}</Field>
          <ErrorBox error={error} />
          <Button type="submit" loading={busy}>Enviar enlace</Button>
        </form>
      )}
      <Link to="/" className="mt-4 block text-center text-sm text-brand-700 hover:underline">Volver al inicio de sesión</Link>
    </AuthLayout>
  )
}
