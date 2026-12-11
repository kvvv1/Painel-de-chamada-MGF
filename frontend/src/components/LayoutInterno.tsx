import { ArrowUpRight, ChartNoAxesCombined, FolderCog, Headset, LogOut, Menu, Monitor, Tablet, X } from 'lucide-react'
import { Dialog as DialogPrimitive } from 'radix-ui'
import { useState } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router'

import { Button } from '@/components/ui/button'
import { emIframe, useSessao } from '@/lib/sessao'

const atendimento = { para: '/atendimento', rotulo: 'Atendimento', icone: Headset }
const cadastros = { para: '/admin', rotulo: 'Cadastros', icone: FolderCog }
const relatorios = { para: '/relatorios', rotulo: 'Relatórios', icone: ChartNoAxesCombined }
const telas = [
  { para: '/totem', rotulo: 'Totem de senhas', icone: Tablet },
  { para: '/painel', rotulo: 'Painel da TV', icone: Monitor },
]

function Navegacao({ itens, aoNavegar }: { itens: (typeof atendimento)[]; aoNavegar?: () => void }) {
  return (
    <nav aria-label="Módulos" className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-3 py-4">
      <div>
        <p className="menu-grupo">Operação</p>
        {itens.map(({ para, rotulo, icone: Icone }) => (
          <NavLink key={para} to={para} className="menu-link" onClick={aoNavegar}>
            <Icone className="size-[18px] shrink-0" aria-hidden /> {rotulo}
          </NavLink>
        ))}
      </div>
      <div>
        <p className="menu-grupo">Telas públicas</p>
        {telas.map(({ para, rotulo, icone: Icone }) => (
          <a key={para} href={para} target="_blank" rel="noopener" className="menu-link" onClick={aoNavegar}>
            <Icone className="size-[18px] shrink-0" aria-hidden /> {rotulo}
            <ArrowUpRight className="ml-auto size-3.5 opacity-70" aria-hidden />
            <span className="sr-only"> (nova aba)</span>
          </a>
        ))}
      </div>
    </nav>
  )
}

export function LayoutInterno() {
  const { usuario, acessoDireto, sair } = useSessao()
  const [menuAberto, setMenuAberto] = useState(false)
  const { pathname } = useLocation()
  const admin = usuario?.perfil === 'ADMIN'
  const itens = admin ? [atendimento, cadastros, relatorios] : [atendimento]
  const modulo = itens.find(({ para }) => pathname === para || pathname.startsWith(para + '/')) ?? atendimento

  // O Gestcom já fornece menu próprio ao incorporar as rotas.
  if (emIframe) return <main className="mx-auto max-w-[1440px] p-3"><Outlet /></main>

  const rodape = !acessoDireto && (
    <div className="border-t px-3 py-2">
      <Button variant="ghost" size="sm" onClick={sair} className="w-full justify-start text-muted-foreground">
        <LogOut aria-hidden /> Sair
      </Button>
    </div>
  )

  return (
    <div className="mx-auto min-h-svh lg:grid lg:grid-cols-[13rem_minmax(0,1fr)]">
      <aside className="menu-lateral sticky top-0 hidden h-svh flex-col lg:flex">
        <div aria-hidden className="h-14 shrink-0 border-b" />
        <Navegacao itens={itens} />
        {rodape}
      </aside>

      <div className="min-w-0">
        <header className="flex min-h-14 items-center gap-3 border-b bg-card px-4 sm:px-6">
          <DialogPrimitive.Root open={menuAberto} onOpenChange={setMenuAberto}>
            <DialogPrimitive.Trigger asChild>
              <Button variant="outline" size="icon" className="lg:hidden" aria-label="Abrir menu"><Menu aria-hidden /></Button>
            </DialogPrimitive.Trigger>
            <DialogPrimitive.Portal>
              <DialogPrimitive.Overlay className="fixed inset-0 z-40 bg-[#0b141a]/45" />
              <DialogPrimitive.Content aria-describedby={undefined} className="menu-lateral fixed inset-y-0 left-0 z-50 flex w-[min(19rem,100vw)] flex-col shadow-xl outline-none">
                <DialogPrimitive.Title className="sr-only">Menu de navegação</DialogPrimitive.Title>
                <div className="flex items-center justify-end border-b px-3 py-2">
                  <DialogPrimitive.Close asChild>
                    <Button type="button" variant="ghost" size="icon" aria-label="Fechar menu" className="text-muted-foreground"><X aria-hidden /></Button>
                  </DialogPrimitive.Close>
                </div>
                <Navegacao itens={itens} aoNavegar={() => setMenuAberto(false)} />
                {rodape}
              </DialogPrimitive.Content>
            </DialogPrimitive.Portal>
          </DialogPrimitive.Root>
          <span className="flex items-center gap-2 text-sm font-semibold">
            <modulo.icone className="size-4 text-primary" aria-hidden />
            {modulo.rotulo}
          </span>
        </header>

        <main className="mx-auto max-w-[1440px] px-4 py-5 sm:px-6">
          <Outlet />
        </main>
      </div>
    </div>
  )
}
