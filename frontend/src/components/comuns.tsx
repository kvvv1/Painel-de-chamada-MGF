import { Loader2 } from 'lucide-react'
import type { ReactNode } from 'react'

import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { cn } from '@/lib/utils'
import { NOME_NIVEL, NOME_STATUS, type Nivel, type StatusSenha } from '@/lib/tipos'

export function NivelBadge({ nivel, className }: { nivel: Nivel; className?: string }) {
  return (
    <span
      className={cn(
        'inline-flex h-5 items-center rounded-sm px-1.5 text-xs font-semibold',
        nivel === 'P' ? 'bg-prioritario-suave text-prioritario' : 'bg-normal-suave text-normal',
        className,
      )}
    >
      {NOME_NIVEL[nivel]}
    </span>
  )
}

const COR_STATUS: Record<StatusSenha, string> = {
  AGUARDANDO: 'bg-muted text-muted-foreground',
  CHAMADA: 'bg-aviso-suave text-aviso',
  EM_ATENDIMENTO: 'bg-normal-suave text-normal',
  FINALIZADA: 'bg-sucesso-suave text-sucesso',
  REMOVIDA: 'bg-destructive/10 text-destructive',
}

export function StatusBadge({ status }: { status: StatusSenha }) {
  return (
    <span className={cn('inline-flex h-5 items-center rounded-sm px-1.5 text-xs font-medium', COR_STATUS[status])}>
      {NOME_STATUS[status]}
    </span>
  )
}

export function Carregando({ texto = 'Carregando…', className }: { texto?: string; className?: string }) {
  return (
    <div role="status" className={cn('flex items-center gap-2 p-6 text-sm text-muted-foreground', className)}>
      <Loader2 className="size-4 animate-spin" aria-hidden /> {texto}
    </div>
  )
}

export function Vazio({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('px-4 py-10 text-center text-sm text-muted-foreground', className)}>{children}</div>
}

export function Campo({
  id,
  rotulo,
  dica,
  children,
  className,
}: {
  id: string
  rotulo: string
  dica?: string
  children: ReactNode
  className?: string
}) {
  return (
    <div className={cn('grid min-w-0 gap-1.5', className)}>
      <Label htmlFor={id}>{rotulo}</Label>
      {children}
      {dica && <p className="text-xs text-muted-foreground">{dica}</p>}
    </div>
  )
}

export interface Opcao {
  valor: string
  rotulo: string
}

export const TODOS = 'todos'

/** Select de valor único. Use TODOS como valor para "sem filtro". */
export function Escolha({
  id,
  valor,
  aoMudar,
  opcoes,
  placeholder,
  className,
  desabilitado,
  rotuloAcessivel,
  aberto,
  aoMudarAbertura,
  posicaoLista,
}: {
  id?: string
  valor: string
  aoMudar: (valor: string) => void
  opcoes: Opcao[]
  placeholder?: string
  className?: string
  desabilitado?: boolean
  rotuloAcessivel?: string
  aberto?: boolean
  aoMudarAbertura?: (aberto: boolean) => void
  posicaoLista?: 'item-aligned' | 'popper'
}) {
  return (
    <Select value={valor} onValueChange={aoMudar} disabled={desabilitado} open={aberto} onOpenChange={aoMudarAbertura}>
      <SelectTrigger id={id} className={cn('w-full min-w-0 [&>span]:min-w-0 [&>span]:truncate', className)} aria-label={rotuloAcessivel}>
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent position={posicaoLista}>
        {opcoes.map((o) => (
          <SelectItem key={o.valor} value={o.valor}>
            {o.rotulo}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

export function Titulo({ children, acoes }: { children: ReactNode; acoes?: ReactNode }) {
  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
      <h1 className="text-xl font-semibold tracking-tight">{children}</h1>
      {acoes && <div className="flex flex-wrap items-center gap-2">{acoes}</div>}
    </div>
  )
}
