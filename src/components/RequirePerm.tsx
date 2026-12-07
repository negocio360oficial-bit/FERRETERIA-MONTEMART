import type { ReactNode } from 'react'
import { ShieldAlert } from 'lucide-react'
import { useCompany } from '@/context/CompanyProvider'

/** Protección de ruta en la interfaz. La autorización real se aplica en el servidor (RLS/RPC). */
export function RequirePerm({ perms, children }: { perms: string[]; children: ReactNode }) {
  const { can, loading } = useCompany()
  if (loading) return null
  if (!can(perms)) {
    return (
      <div className="mx-auto mt-16 flex max-w-md flex-col items-center gap-2 text-center text-slate-600">
        <ShieldAlert className="size-10 text-red-500" />
        <h1 className="text-lg font-semibold">Acceso restringido</h1>
        <p className="text-sm">Su rol no tiene permiso para este módulo. Solicite acceso al administrador.</p>
      </div>
    )
  }
  return <>{children}</>
}
