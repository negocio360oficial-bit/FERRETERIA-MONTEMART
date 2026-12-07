import { lazy, Suspense, type ReactNode } from 'react'
import { HashRouter, Navigate, Route, Routes } from 'react-router-dom'
import { useAuth } from '@/auth/AuthProvider'
import { useCompany } from '@/context/CompanyProvider'
import { AppShell } from '@/layout/AppShell'
import { RequirePerm } from '@/components/RequirePerm'
import { ErrorBox, Spinner } from '@/components/ui'
import { friendlyError } from '@/lib/errors'
import { supabaseConfigured } from '@/lib/supabase'
import LoginPage from '@/modules/auth/LoginPage'
import ForgotPasswordPage from '@/modules/auth/ForgotPasswordPage'
import ResetPasswordPage from '@/modules/auth/ResetPasswordPage'
import CreateCompanyPage from '@/modules/onboarding/CreateCompanyPage'

const DashboardPage = lazy(() => import('@/modules/dashboard/DashboardPage'))
const EmpresaPage = lazy(() => import('@/modules/empresa/EmpresaPage'))
const ConfiguracionPage = lazy(() => import('@/modules/empresa/ConfiguracionPage'))
const SucursalesPage = lazy(() => import('@/modules/empresa/SucursalesPage'))
const DepartamentosPage = lazy(() => import('@/modules/empresa/DepartamentosPage'))
const CajasPage = lazy(() => import('@/modules/empresa/CajasPage'))
const UsuariosPage = lazy(() => import('@/modules/usuarios/UsuariosPage'))
const RolesPage = lazy(() => import('@/modules/usuarios/RolesPage'))
const BitacoraPage = lazy(() => import('@/modules/auditoria/BitacoraPage'))
const SeriesPage = lazy(() => import('@/modules/facturacion/SeriesPage'))

const guard = (perms: string[], el: ReactNode) => <RequirePerm perms={perms}>{el}</RequirePerm>

function Private() {
  const { loading, companies } = useCompany()
  if (loading) return <Spinner label="Cargando su empresa…" />
  if (companies.length === 0) return <CreateCompanyPage />
  return (
    <AppShell>
      <Suspense fallback={<Spinner />}>
        <Routes>
          <Route path="/" element={<DashboardPage />} />
          <Route path="/empresa" element={guard(['empresa.ver', 'empresa.editar'], <EmpresaPage />)} />
          <Route path="/configuracion" element={guard(['configuracion.editar', 'empresa.ver'], <ConfiguracionPage />)} />
          <Route path="/sucursales" element={guard(['sucursales.ver', 'sucursales.administrar'], <SucursalesPage />)} />
          <Route path="/departamentos" element={guard(['departamentos.administrar', 'sucursales.ver'], <DepartamentosPage />)} />
          <Route path="/cajas" element={guard(['cajas.administrar', 'sucursales.ver'], <CajasPage />)} />
          <Route path="/usuarios" element={guard(['usuarios.ver'], <UsuariosPage />)} />
          <Route path="/roles" element={guard(['usuarios.ver', 'roles.administrar'], <RolesPage />)} />
          <Route path="/bitacora" element={guard(['auditoria.ver'], <BitacoraPage />)} />
          <Route path="/facturacion/series" element={guard(['facturacion.ver'], <SeriesPage />)} />
          <Route path="/restablecer" element={<ResetPasswordPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    </AppShell>
  )
}

export default function App() {
  const { session, loading, recovering } = useAuth()
  if (!supabaseConfigured) {
    return (
      <div className="mx-auto mt-20 max-w-lg p-4">
        <ErrorBox error={friendlyError({ message: 'Falta configurar VITE_SUPABASE_URL y VITE_SUPABASE_ANON_KEY (ver .env.example).' })} />
      </div>
    )
  }
  if (loading) return <Spinner />
  return (
    <HashRouter>
      {recovering ? (
        <ResetPasswordPage />
      ) : session ? (
        <Private />
      ) : (
        <Routes>
          <Route path="/recuperar" element={<ForgotPasswordPage />} />
          <Route path="*" element={<LoginPage />} />
        </Routes>
      )}
    </HashRouter>
  )
}
