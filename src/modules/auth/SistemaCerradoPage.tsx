import { useState } from 'react'
import { Lock } from 'lucide-react'
import { useAuth } from '@/auth/AuthProvider'
import { useCompany } from '@/context/CompanyProvider'
import { Button } from '@/components/ui'
import { AuthLayout } from './AuthLayout'

/**
 * Pantalla para usuarios no superadministradores cuando el sistema está cerrado.
 * El bloqueo real lo aplica el servidor (RLS/RPC); esta pantalla solo informa.
 */
export default function SistemaCerradoPage({ message }: { message?: string | null }) {
  const { signOut } = useAuth()
  const { refresh } = useCompany()
  const [busy, setBusy] = useState(false)

  async function retry() {
    setBusy(true)
    try { await refresh() } finally { setBusy(false) }
  }

  return (
    <AuthLayout title="Acceso suspendido">
      <div className="flex flex-col items-center gap-4 text-center">
        <span className="grid size-14 place-items-center rounded-full bg-red-100 text-red-600"><Lock className="size-7" /></span>
        <h2 className="text-lg font-semibold text-slate-800">Sistema cerrado por el administrador</h2>
        <p className="text-sm text-slate-600">{message?.trim() || 'El administrador cerró el sistema. Vuelva a intentarlo cuando se lo indiquen.'}</p>
        <div className="flex w-full flex-col gap-2">
          <Button variant="secondary" loading={busy} onClick={retry}>Reintentar</Button>
          <Button variant="danger" onClick={() => { sessionStorage.clear(); void signOut() }}>Cerrar sesión</Button>
        </div>
      </div>
    </AuthLayout>
  )
}
