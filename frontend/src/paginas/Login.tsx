import { useState } from 'react'
import { Navigate, useLocation } from 'react-router'

import { Carregando } from '@/components/comuns'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { emIframe, useSessao } from '@/lib/sessao'

export function ExigirUsuario({ perfil, children }: { perfil?: 'ADMIN'; children: React.ReactNode }) {
  const { usuario, carregando } = useSessao()
  const local = useLocation()
  if (carregando) return <Carregando />
  if (!usuario) return <Login destino={local.pathname} />
  if (perfil && usuario.perfil !== perfil) return <Navigate to="/atendimento" replace />
  return <>{children}</>
}

export default function Login({ destino }: { destino?: string }) {
  const { entrar, erroGestcom } = useSessao()
  const [login, setLogin] = useState('')
  const [senha, setSenha] = useState('')
  const [erro, setErro] = useState('')
  const [enviando, setEnviando] = useState(false)
  return (
    <div className="flex min-h-svh items-center justify-center bg-muted p-4">
      <form
        className="w-full max-w-sm space-y-4 rounded-lg border bg-card p-6 shadow-sm"
        onSubmit={async (e) => {
          e.preventDefault()
          setEnviando(true)
          setErro('')
          try {
            await entrar(login.trim(), senha)
            if (destino && destino !== location.pathname) history.replaceState(null, '', destino)
          } catch (falha) {
            setErro(falha instanceof Error ? falha.message : 'Falha ao entrar')
          } finally {
            setEnviando(false)
          }
        }}
      >
        <div>
          <h1 className="text-base font-semibold">Painel de Chamada</h1>
          <p className="text-sm text-muted-foreground">
            {emIframe ? 'Aguardando identificação pelo Gestcom ou entre com seu usuário.' : 'Entre com seu usuário.'}
          </p>
        </div>
        {erroGestcom && <p role="alert" className="text-sm text-destructive">{erroGestcom}</p>}
        <div className="grid gap-1.5">
          <Label htmlFor="login">Usuário</Label>
          <Input id="login" autoComplete="username" value={login} onChange={(e) => setLogin(e.target.value)} autoFocus />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="senha">Senha</Label>
          <Input id="senha" type="password" autoComplete="current-password" value={senha} onChange={(e) => setSenha(e.target.value)} />
        </div>
        {erro && <p role="alert" className="text-sm text-destructive">{erro}</p>}
        <Button type="submit" className="w-full" disabled={enviando || !login || !senha}>
          {enviando ? 'Entrando…' : 'Entrar'}
        </Button>
      </form>
    </div>
  )
}
