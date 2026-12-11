import { KeyRound } from 'lucide-react'
import { useState } from 'react'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

/** Tela exibida uma única vez no totem/TV: o administrador informa a chave gerada em Cadastros › Dispositivos. */
export function ConfigurarDispositivo({
  tipo,
  erro,
  aoInformar,
}: {
  tipo: 'TOTEM' | 'PAINEL'
  erro?: string
  aoInformar: (chave: string) => Promise<void>
}) {
  const [chave, setChave] = useState('')
  const [enviando, setEnviando] = useState(false)
  return (
    <div className="flex min-h-svh items-center justify-center bg-muted p-4">
      <form
        className="w-full max-w-md space-y-4 rounded-lg border bg-card p-6 shadow-sm"
        onSubmit={async (e) => {
          e.preventDefault()
          setEnviando(true)
          await aoInformar(chave.trim())
          setEnviando(false)
        }}
      >
        <div className="flex items-center gap-2">
          <KeyRound className="size-5 text-primary" aria-hidden />
          <h1 className="text-base font-semibold">
            Configurar {tipo === 'TOTEM' ? 'totem de atendimento' : 'painel de chamadas'}
          </h1>
        </div>
        <p className="text-sm text-muted-foreground">
          Informe a chave do dispositivo gerada pelo administrador em Cadastros › Dispositivos. Ela fica salva neste
          aparelho.
        </p>
        <div className="grid gap-1.5">
          <Label htmlFor="chave">Chave do dispositivo</Label>
          <Input id="chave" value={chave} onChange={(e) => setChave(e.target.value)} autoComplete="off" autoFocus />
        </div>
        {erro && (
          <p role="alert" className="text-sm text-destructive">
            {erro}
          </p>
        )}
        <Button type="submit" className="w-full" disabled={enviando || chave.trim().length < 10}>
          {enviando ? 'Verificando…' : 'Salvar'}
        </Button>
      </form>
    </div>
  )
}
