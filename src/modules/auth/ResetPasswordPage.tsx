import { useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '@/auth/AuthProvider'
import { Button, ErrorBox, Field, Input, useToast } from '@/components/ui'
import { friendlyError } from '@/lib/errors'
import { AuthLayout } from './AuthLayout'

export function validatePassword(p: string): string | null {
  if (p.length < 10) return 'Mínimo 10 caracteres'
  if (!/[A-Za-z]/.test(p) || !/\d/.test(p)) return 'Debe incluir letras y números'
  return null
}

export default function ResetPasswordPage() {
  const { updatePassword } = useAuth()
  const toast = useToast()
  const nav = useNavigate()
  const [p1, setP1] = useState('')
  const [p2, setP2] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    const v = validatePassword(p1)
    if (v) return setError(v)
    if (p1 !== p2) return setError('Las contraseñas no coinciden')
    setBusy(true)
    try {
      await updatePassword(p1)
      toast.success('Contraseña actualizada')
      nav('/')
    } catch (err) {
      setError(friendlyError(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <AuthLayout title="Defina su nueva contraseña">
      <form onSubmit={submit} className="flex flex-col gap-4">
        <Field label="Nueva contraseña" hint="Mínimo 10 caracteres, con letras y números">{(id) => <Input id={id} type="password" autoComplete="new-password" value={p1} onChange={(e) => setP1(e.target.value)} />}</Field>
        <Field label="Confirmar contraseña">{(id) => <Input id={id} type="password" autoComplete="new-password" value={p2} onChange={(e) => setP2(e.target.value)} />}</Field>
        <ErrorBox error={error} />
        <Button type="submit" loading={busy}>Guardar contraseña</Button>
      </form>
    </AuthLayout>
  )
}
