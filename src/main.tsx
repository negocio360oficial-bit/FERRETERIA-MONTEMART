import '@/lib/desktop' // detecta el programa de Windows antes de cambiar de página
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import './index.css'
import App from './App'
import { AuthProvider } from './auth/AuthProvider'
import { CompanyProvider } from './context/CompanyProvider'
import { UiProvider } from './components/ui'
import { registerServiceWorker } from './lib/pwa'

const queryClient = new QueryClient({
  defaultOptions: {
    // «always»: las consultas no se pausan por el aviso «sin red» del navegador. La conexión
    // la decide el propio sistema (modules/offline/connectivity): con el servidor de la tienda
    // se trabaja sin internet, y una consulta en pausa se confundía con «no tiene empresa».
    queries: { staleTime: 30_000, retry: 1, refetchOnWindowFocus: false, networkMode: 'always' },
    mutations: { retry: 0, networkMode: 'always' },
  },
})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <UiProvider>
        <AuthProvider>
          <CompanyProvider>
            <App />
          </CompanyProvider>
        </AuthProvider>
      </UiProvider>
    </QueryClientProvider>
  </StrictMode>,
)
registerServiceWorker()
