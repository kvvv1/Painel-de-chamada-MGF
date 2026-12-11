import { LogOut } from 'lucide-react'
import { NavLink, Outlet } from 'react-router'

import { Button } from '@/components/ui/button'
import { emIframe, useSessao } from '@/lib/sessao'
import { cn } from '@/lib/utils'

/**
 * Estrutura das telas internas (atendimento, cadastros, relatórios).
 * Dentro do iframe do Gestcom a barra de navegação é omitida: o menu do Gestcom abre cada rota diretamente.
 */
export function LayoutInterno() {
  const { usuario, sair } = useSessao()
  const admin = usuario?.perfil === 'ADMIN'
  const itens = [
    { para: '/atendimento', rotulo: 'Atendimento' },
    ...(admin ? [{ para: '/admin', rotulo: 'Cadastros' }, { para: '/relatorios', rotulo: 'Relatórios' }] : []),
  ]
  return (
    <div className="min-h-svh">
      {!emIframe && (
        <header className="border-b bg-card">
          <div className="mx-auto flex h-12 max-w-[1400px] items-center gap-6 px-4">
            <span className="text-sm font-semibold">Painel de Chamada</span>
            <nav className="flex h-full items-stretch gap-1" aria-label="Módulos">
              {itens.map((item) => (
                <NavLink
                  key={item.para}
                  to={item.para}
                  className={({ isActive }) =>
                    cn(
                      'flex items-center border-b-2 px-3 text-sm text-muted-foreground hover:text-foreground',
                      isActive ? 'border-primary font-medium text-foreground' : 'border-transparent',
                    )
                  }
                >
                  {item.rotulo}
                </NavLink>
              ))}
            </nav>
            <div className="ml-auto flex items-center gap-2 text-sm text-muted-foreground">
              <span>{usuario?.nome}</span>
              <Button variant="ghost" size="sm" onClick={sair}>
                <LogOut /> Sair
              </Button>
            </div>
          </div>
        </header>
      )}
      <main className={cn('mx-auto max-w-[1400px]', emIframe ? 'p-3' : 'p-4')}>
        <Outlet />
      </main>
    </div>
  )
}
