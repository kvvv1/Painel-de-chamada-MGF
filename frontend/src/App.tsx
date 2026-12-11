import { lazy, Suspense } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router'

import { Carregando } from '@/components/comuns'
import { LayoutInterno } from '@/components/LayoutInterno'
import { Toaster } from '@/components/ui/sonner'
import { TooltipProvider } from '@/components/ui/tooltip'
import { ProvedorSessao, useSessao } from '@/lib/sessao'
import { ExigirUsuario } from '@/paginas/Login'

const Totem = lazy(() => import('@/paginas/Totem'))
const Painel = lazy(() => import('@/paginas/Painel'))
const Atendimento = lazy(() => import('@/paginas/Atendimento'))
const Admin = lazy(() => import('@/paginas/admin/Admin'))
const Relatorios = lazy(() => import('@/paginas/Relatorios'))

function Inicio() {
  const { usuario } = useSessao()
  return <Navigate to={usuario?.perfil === 'ADMIN' ? '/admin' : '/atendimento'} replace />
}

export default function App() {
  return (
    <BrowserRouter>
      <TooltipProvider>
        <Suspense fallback={<Carregando />}>
          <Routes>
            {/* Dispositivos: rotas próprias, sem login de pessoa e sem rotinas administrativas */}
            <Route path="/totem" element={<Totem />} />
            <Route path="/painel" element={<Painel />} />
            {/* Telas internas: podem ser incorporadas ao Gestcom via iframe */}
            <Route
              element={
                <ProvedorSessao>
                  <ExigirUsuario>
                    <LayoutInterno />
                  </ExigirUsuario>
                </ProvedorSessao>
              }
            >
              <Route path="/" element={<Inicio />} />
              <Route path="/atendimento" element={<Atendimento />} />
              <Route path="/admin" element={<ExigirUsuario perfil="ADMIN"><Admin /></ExigirUsuario>} />
              <Route path="/admin/:aba" element={<ExigirUsuario perfil="ADMIN"><Admin /></ExigirUsuario>} />
              <Route path="/relatorios" element={<ExigirUsuario perfil="ADMIN"><Relatorios /></ExigirUsuario>} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Route>
          </Routes>
        </Suspense>
      </TooltipProvider>
      <Toaster position="top-right" richColors closeButton />
    </BrowserRouter>
  )
}
