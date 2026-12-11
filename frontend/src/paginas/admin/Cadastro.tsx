import { Pencil, Plus } from 'lucide-react'
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { toast } from 'sonner'

import { Campo, Carregando, Escolha, Vazio, type Opcao } from '@/components/comuns'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Textarea } from '@/components/ui/textarea'

export type Valores = Record<string, unknown>

export interface DefCampo {
  nome: string
  rotulo: string
  tipo: 'texto' | 'area' | 'escolha' | 'interruptor' | 'senha' | 'multi'
  opcoes?: Opcao[]
  dica?: string
  obrigatorio?: boolean
  maximo?: number
}

export interface Coluna<T> {
  titulo: string
  valor: (item: T) => ReactNode
  className?: string
}

export function Situacao({ ativo }: { ativo: boolean }) {
  return ativo ? (
    <span className="text-xs font-medium text-sucesso">Ativo</span>
  ) : (
    <span className="text-xs font-medium text-muted-foreground">Inativo</span>
  )
}

export function Cadastro<T extends { id: number }>({
  titulo,
  descricao,
  carregar,
  colunas,
  campos,
  vazio,
  deItem,
  salvar,
  acoes,
  depoisDeSalvar,
  versao = 0,
}: {
  titulo: string
  descricao?: string
  carregar: () => Promise<T[]>
  colunas: Coluna<T>[]
  campos: DefCampo[] | ((valores: Valores, item: T | null) => DefCampo[])
  vazio: () => Valores
  deItem: (item: T) => Valores
  salvar: (valores: Valores, item: T | null) => Promise<unknown>
  acoes?: (item: T, recarregar: () => void) => ReactNode
  depoisDeSalvar?: (resultado: unknown, item: T | null) => void
  versao?: number
}) {
  const [itens, setItens] = useState<T[] | null>(null)
  const [edicao, setEdicao] = useState<{ item: T | null; valores: Valores } | null>(null)
  const [salvando, setSalvando] = useState(false)

  const recarregar = useCallback(() => {
    carregar().then(setItens).catch((e: Error) => toast.error(e.message))
  }, [carregar])

  useEffect(recarregar, [recarregar, versao])

  const defs = edicao ? (typeof campos === 'function' ? campos(edicao.valores, edicao.item) : campos) : []
  const alterar = (nome: string, valor: unknown) =>
    setEdicao((e) => (e ? { ...e, valores: { ...e.valores, [nome]: valor } } : e))

  return (
    <section>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold">{titulo}</h2>
          {descricao && <p className="text-sm text-muted-foreground">{descricao}</p>}
        </div>
        <Button onClick={() => setEdicao({ item: null, valores: vazio() })}>
          <Plus /> Novo
        </Button>
      </div>
      <div className="rounded-lg border bg-card">
        {!itens ? (
          <Carregando />
        ) : itens.length === 0 ? (
          <Vazio>Nenhum registro cadastrado.</Vazio>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                {colunas.map((c) => (
                  <TableHead key={c.titulo} className={c.className}>{c.titulo}</TableHead>
                ))}
                <TableHead className="w-px text-right">Ações</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {itens.map((item) => (
                <TableRow key={item.id}>
                  {colunas.map((c) => (
                    <TableCell key={c.titulo} className={c.className}>{c.valor(item)}</TableCell>
                  ))}
                  <TableCell className="text-right whitespace-nowrap">
                    {acoes?.(item, recarregar)}
                    <Button size="sm" variant="ghost" onClick={() => setEdicao({ item, valores: deItem(item) })}>
                      <Pencil /> Editar
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </div>

      <Dialog open={Boolean(edicao)} onOpenChange={(aberto) => !aberto && !salvando && setEdicao(null)}>
        <DialogContent className="max-h-[90svh] overflow-y-auto">
          <form
            className="grid gap-4"
            onSubmit={async (e) => {
              e.preventDefault()
              if (!edicao) return
              setSalvando(true)
              try {
                const resultado = await salvar(edicao.valores, edicao.item)
                toast.success('Registro salvo')
                depoisDeSalvar?.(resultado, edicao.item)
                setEdicao(null)
                recarregar()
              } catch (erro) {
                toast.error(erro instanceof Error ? erro.message : 'Falha ao salvar')
              } finally {
                setSalvando(false)
              }
            }}
          >
            <DialogHeader>
              <DialogTitle>{edicao?.item ? 'Editar' : 'Novo'} — {titulo}</DialogTitle>
              <DialogDescription>Campos marcados com * são obrigatórios.</DialogDescription>
            </DialogHeader>
            {edicao &&
              defs.map((d) => (
                <CampoFormulario key={d.nome} def={d} valor={edicao.valores[d.nome]} aoMudar={(v) => alterar(d.nome, v)} />
              ))}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setEdicao(null)} disabled={salvando}>
                Cancelar
              </Button>
              <Button type="submit" disabled={salvando}>
                {salvando ? 'Salvando…' : 'Salvar'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </section>
  )
}

function CampoFormulario({ def, valor, aoMudar }: { def: DefCampo; valor: unknown; aoMudar: (v: unknown) => void }) {
  const id = `campo-${def.nome}`
  const rotulo = def.obrigatorio ? `${def.rotulo} *` : def.rotulo
  if (def.tipo === 'interruptor') {
    return (
      <div className="flex items-center justify-between gap-4">
        <div>
          <label htmlFor={id} className="text-sm font-medium">{def.rotulo}</label>
          {def.dica && <p className="text-xs text-muted-foreground">{def.dica}</p>}
        </div>
        <Switch id={id} checked={Boolean(valor)} onCheckedChange={aoMudar} />
      </div>
    )
  }
  if (def.tipo === 'multi') {
    const selecionados = new Set((valor as (string | number)[]) ?? [])
    return (
      <fieldset className="grid gap-1.5">
        <legend className="mb-1.5 text-sm font-medium">{rotulo}</legend>
        <div className="grid max-h-56 gap-2 overflow-y-auto rounded-md border p-3">
          {(def.opcoes ?? []).map((o) => (
            <label key={o.valor} className="flex items-center gap-2 text-sm">
              <Checkbox
                checked={selecionados.has(o.valor)}
                onCheckedChange={(marcado) => {
                  const novo = new Set(selecionados)
                  if (marcado) novo.add(o.valor)
                  else novo.delete(o.valor)
                  aoMudar([...novo])
                }}
              />
              {o.rotulo}
            </label>
          ))}
          {!def.opcoes?.length && <span className="text-sm text-muted-foreground">Nenhuma opção disponível.</span>}
        </div>
        {def.dica && <p className="text-xs text-muted-foreground">{def.dica}</p>}
      </fieldset>
    )
  }
  return (
    <Campo id={id} rotulo={rotulo} dica={def.dica}>
      {def.tipo === 'area' ? (
        <Textarea id={id} value={String(valor ?? '')} maxLength={def.maximo} onChange={(e) => aoMudar(e.target.value)} />
      ) : def.tipo === 'escolha' ? (
        <Escolha id={id} valor={String(valor ?? '')} aoMudar={aoMudar} opcoes={def.opcoes ?? []} placeholder="Selecione" />
      ) : (
        <Input
          id={id}
          type={def.tipo === 'senha' ? 'password' : 'text'}
          autoComplete={def.tipo === 'senha' ? 'new-password' : 'off'}
          value={String(valor ?? '')}
          maxLength={def.maximo}
          required={def.obrigatorio}
          onChange={(e) => aoMudar(e.target.value)}
        />
      )}
    </Campo>
  )
}
