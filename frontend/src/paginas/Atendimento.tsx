import { BellRing, Megaphone, Play, Plus, Printer, Square, Trash2, UserX, WifiOff } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'

import { Campo, Carregando, Escolha, NivelBadge, StatusBadge, TODOS, Vazio } from '@/components/comuns'
import { Confirmar } from '@/components/Confirmar'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Textarea } from '@/components/ui/textarea'
import { api } from '@/lib/api'
import { duracao, hora, minutosDesde } from '@/lib/formatos'
import { imprimirSenha } from '@/lib/impressora'
import { useSessao } from '@/lib/sessao'
import { useTempoReal } from '@/lib/tempo-real'
import type { Fila, Nivel, Ponto, Senha, Servico, Setor, Unidade } from '@/lib/tipos'
import { cn, novoId } from '@/lib/utils'

const PREFERENCIAS = 'painel.atendimento'

interface Preferencias {
  unidadeId: number | null
  pontoId: number | null
  setor: string
  servico: string
  nivel: string
}

function lerPreferencias(): Preferencias {
  try {
    return { unidadeId: null, pontoId: null, setor: TODOS, servico: TODOS, nivel: TODOS, ...JSON.parse(localStorage.getItem(PREFERENCIAS) ?? '{}') }
  } catch {
    return { unidadeId: null, pontoId: null, setor: TODOS, servico: TODOS, nivel: TODOS }
  }
}

async function executar<T>(acao: () => Promise<T>, sucesso?: string): Promise<T | undefined> {
  try {
    const r = await acao()
    if (sucesso) toast.success(sucesso)
    return r
  } catch (erro) {
    toast.error(erro instanceof Error ? erro.message : 'Falha na operação')
    return undefined
  }
}

async function reimprimir(senha: Senha) {
  const r = await executar(() => imprimirSenha(senha.id, true))
  if (r) (r.ok ? toast.success : toast.error)(`${senha.codigo}: ${r.mensagem}`)
}

export default function Atendimento() {
  const { usuario } = useSessao()
  const [prefs, setPrefs] = useState<Preferencias>(lerPreferencias)
  const [unidades, setUnidades] = useState<Unidade[] | null>(null)
  const [pontos, setPontos] = useState<Ponto[]>([])
  const [setores, setSetores] = useState<Setor[]>([])
  const [servicos, setServicos] = useState<Servico[]>([])
  const [fila, setFila] = useState<Fila | null>(null)
  const [atual, setAtual] = useState<Senha | null>(null)
  const [ocupado, setOcupado] = useState(false)
  const [, setRelogio] = useState(0)

  const alterar = (parcial: Partial<Preferencias>) =>
    setPrefs((p) => {
      const novo = { ...p, ...parcial }
      localStorage.setItem(PREFERENCIAS, JSON.stringify(novo))
      return novo
    })

  useEffect(() => {
    void api.get<Unidade[]>('/api/unidades').then((lista) => setUnidades(lista.filter((u) => u.ativo)))
  }, [usuario?.id])

  const unidadeId = useMemo(() => {
    if (!unidades?.length) return null
    return unidades.some((u) => u.id === prefs.unidadeId) ? prefs.unidadeId : unidades[0].id
  }, [unidades, prefs.unidadeId])

  useEffect(() => {
    if (!unidadeId) return
    void Promise.all([
      api.get<Ponto[]>('/api/pontos', { unidade_id: unidadeId }),
      api.get<Setor[]>('/api/setores', { unidade_id: unidadeId }),
      api.get<Servico[]>('/api/servicos'),
    ]).then(([p, s, sv]) => {
      setPontos(p.filter((x) => x.ativo))
      setSetores(s.filter((x) => x.ativo))
      setServicos(sv.filter((x) => x.ativo && x.ofertas.some((o) => o.unidade_id === unidadeId && o.ativo)))
    })
  }, [unidadeId])

  const ponto = pontos.find((p) => p.id === prefs.pontoId) ?? null

  const filtros = useMemo(
    () => ({
      setor_ids: prefs.setor !== TODOS ? [Number(prefs.setor)] : [],
      servico_ids: prefs.servico !== TODOS ? [Number(prefs.servico)] : [],
      niveis: prefs.nivel !== TODOS ? [prefs.nivel] : [],
    }),
    [prefs.setor, prefs.servico, prefs.nivel],
  )

  const recarregar = useCallback(async () => {
    if (!unidadeId) return
    const [f, a] = await Promise.all([
      api.get<Fila>('/api/fila', { unidade_id: unidadeId, ...filtros }),
      ponto ? api.get<{ senha: Senha | null }>(`/api/pontos/${ponto.id}/atual`) : Promise.resolve({ senha: null }),
    ]).catch(() => [null, null] as const)
    if (f) setFila(f)
    if (a) setAtual(a.senha)
  }, [unidadeId, filtros, ponto])

  useEffect(() => {
    void recarregar()
  }, [recarregar])

  // Atualização em tempo real (com pequeno agrupamento de eventos).
  const agendado = useRef<ReturnType<typeof setTimeout>>(undefined)
  const conexao = useTempoReal(Boolean(unidadeId), unidadeId, (evento) => {
    if (evento.tipo === 'fila_alterada' || evento.tipo === 'pronto') {
      clearTimeout(agendado.current)
      agendado.current = setTimeout(() => void recarregar(), 250)
    }
  })

  useEffect(() => {
    const id = setInterval(() => setRelogio((n) => n + 1), 30000)
    return () => clearInterval(id)
  }, [])

  const acao = async (caminho: string, corpo: object, sucesso?: string) => {
    setOcupado(true)
    const r = await executar(() => api.post<Senha>(caminho, corpo), sucesso)
    if (r) setAtual(['CHAMADA', 'EM_ATENDIMENTO'].includes(r.status) ? r : null)
    setOcupado(false)
    void recarregar()
    return r
  }

  const chamarProxima = async () => {
    if (!ponto) return
    setOcupado(true)
    const r = await executar(() => api.post<{ senha: Senha | null }>('/api/atendimento/chamar-proxima', { ponto_id: ponto.id, ...filtros }))
    setOcupado(false)
    if (r && !r.senha) toast.info('Não há senhas aguardando com os filtros escolhidos')
    if (r?.senha) setAtual(r.senha)
    void recarregar()
  }

  if (!unidades) return <Carregando />
  if (!unidades.length) return <Vazio>Seu usuário não está vinculado a nenhuma unidade. Procure o administrador.</Vazio>

  const servicosDoSetor = servicos.filter(
    (s) => prefs.setor === TODOS || s.ofertas.some((o) => o.setor_id === Number(prefs.setor) && o.ativo),
  )
  const maiorEspera = fila?.senhas.length ? Math.max(...fila.senhas.map((s) => minutosDesde(s.emitida_em))) : 0

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-3 rounded-lg border bg-card p-3">
        {unidades.length > 1 && (
          <Campo id="f-unidade" rotulo="Unidade" className="w-44">
            <Escolha
              id="f-unidade"
              valor={String(unidadeId)}
              aoMudar={(v) => alterar({ unidadeId: Number(v), pontoId: null, setor: TODOS, servico: TODOS })}
              opcoes={unidades.map((u) => ({ valor: String(u.id), rotulo: u.nome }))}
            />
          </Campo>
        )}
        <Campo id="f-ponto" rotulo="Ponto de atendimento" className="w-72">
          <Escolha
            id="f-ponto"
            valor={ponto ? String(ponto.id) : ''}
            placeholder="Selecione seu guichê"
            aoMudar={(v) => alterar({ pontoId: Number(v) })}
            opcoes={pontos.map((p) => ({ valor: String(p.id), rotulo: `${p.nome} · ${p.setor_nome}` }))}
          />
        </Campo>
        <Campo id="f-setor" rotulo="Setor" className="w-48">
          <Escolha
            id="f-setor"
            valor={prefs.setor}
            aoMudar={(v) => alterar({ setor: v, servico: TODOS })}
            opcoes={[{ valor: TODOS, rotulo: 'Todos os setores' }, ...setores.map((s) => ({ valor: String(s.id), rotulo: s.nome }))]}
          />
        </Campo>
        <Campo id="f-servico" rotulo="Serviço" className="w-56">
          <Escolha
            id="f-servico"
            valor={prefs.servico}
            aoMudar={(v) => alterar({ servico: v })}
            opcoes={[{ valor: TODOS, rotulo: 'Todos os serviços' }, ...servicosDoSetor.map((s) => ({ valor: String(s.id), rotulo: s.nome }))]}
          />
        </Campo>
        <Campo id="f-nivel" rotulo="Nível" className="w-40">
          <Escolha
            id="f-nivel"
            valor={prefs.nivel}
            aoMudar={(v) => alterar({ nivel: v })}
            opcoes={[
              { valor: TODOS, rotulo: 'Todos' },
              { valor: 'P', rotulo: 'Prioritário' },
              { valor: 'N', rotulo: 'Normal' },
            ]}
          />
        </Campo>
        <div className="ml-auto flex items-center gap-3">
          {conexao !== 'conectado' && (
            <span className="flex items-center gap-1 text-xs text-aviso" role="status">
              <WifiOff className="size-3.5" aria-hidden /> Reconectando…
            </span>
          )}
          {unidadeId && <EmitirSenha unidadeId={unidadeId} />}
        </div>
      </div>

      <div className="grid gap-3 lg:grid-cols-[minmax(320px,400px)_1fr]">
        <section className="rounded-lg border bg-card" aria-labelledby="titulo-atual">
          <div className="flex items-center justify-between border-b px-4 py-2.5">
            <h2 id="titulo-atual" className="text-sm font-semibold">
              {ponto ? ponto.nome : 'Senha em atendimento'}
            </h2>
            {atual && <StatusBadge status={atual.status} />}
          </div>
          {!ponto ? (
            <Vazio>Selecione o ponto de atendimento para chamar senhas.</Vazio>
          ) : atual ? (
            <SenhaAtual senha={atual} ocupado={ocupado} pontoId={ponto.id} acao={acao} />
          ) : (
            <div className="space-y-3 p-4">
              <p className="text-sm text-muted-foreground">Nenhuma senha em atendimento neste ponto.</p>
              <Button className="h-14 w-full text-base" onClick={() => void chamarProxima()} disabled={ocupado}>
                <Megaphone className="size-5" /> Chamar próxima
              </Button>
              <p className="text-xs text-muted-foreground">
                {fila ? `${fila.total} aguardando nos filtros escolhidos.` : ''} Prioritários são chamados primeiro.
              </p>
            </div>
          )}
        </section>

        <section className="rounded-lg border bg-card" aria-labelledby="titulo-fila">
          <div className="flex flex-wrap items-center gap-x-6 gap-y-1 border-b px-4 py-2.5 text-sm">
            <h2 id="titulo-fila" className="font-semibold">Fila de espera</h2>
            <Indicador rotulo="Aguardando" valor={fila?.total ?? 0} />
            <Indicador rotulo="Prioritários" valor={fila?.prioritarias ?? 0} cor="text-prioritario" />
            <Indicador rotulo="Normais" valor={fila?.normais ?? 0} cor="text-normal" />
            <Indicador rotulo="Maior espera" valor={`${maiorEspera} min`} />
          </div>
          {!fila ? (
            <Carregando />
          ) : fila.senhas.length === 0 ? (
            <Vazio>Nenhuma senha aguardando com os filtros escolhidos.</Vazio>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-20">Senha</TableHead>
                  <TableHead>Nível</TableHead>
                  <TableHead>Serviço</TableHead>
                  <TableHead>Setor</TableHead>
                  <TableHead>Emissão</TableHead>
                  <TableHead>Espera</TableHead>
                  <TableHead className="text-right">Ações</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {fila.senhas.map((s) => (
                  <TableRow key={s.id}>
                    <TableCell className="tabular font-semibold">{s.codigo}</TableCell>
                    <TableCell><NivelBadge nivel={s.nivel} /></TableCell>
                    <TableCell>{s.servico.nome}</TableCell>
                    <TableCell className="text-muted-foreground">{s.setor.nome}</TableCell>
                    <TableCell className="tabular">{hora(s.emitida_em)}</TableCell>
                    <TableCell className="tabular">{minutosDesde(s.emitida_em)} min</TableCell>
                    <TableCell className="text-right whitespace-nowrap">
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={!ponto || Boolean(atual) || ocupado}
                        title={atual ? 'Finalize a senha atual antes de chamar outra' : undefined}
                        onClick={() => ponto && void acao(`/api/senhas/${s.id}/chamar`, { ponto_id: ponto.id })}
                      >
                        <Megaphone /> Chamar
                      </Button>
                      <Button size="icon-sm" variant="ghost" aria-label={`Reimprimir ${s.codigo}`} title="Reimprimir comprovante" onClick={() => void reimprimir(s)}>
                        <Printer />
                      </Button>
                      <RemoverSenha senha={s} pontoId={ponto?.id ?? null} aoRemover={recarregar} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </section>
      </div>
    </div>
  )
}

function Indicador({ rotulo, valor, cor }: { rotulo: string; valor: number | string; cor?: string }) {
  return (
    <span className="text-muted-foreground">
      {rotulo}: <strong className={cn('tabular text-foreground', cor)}>{valor}</strong>
    </span>
  )
}

function SenhaAtual({
  senha,
  ocupado,
  pontoId,
  acao,
}: {
  senha: Senha
  ocupado: boolean
  pontoId: number
  acao: (caminho: string, corpo: object, sucesso?: string) => Promise<Senha | undefined>
}) {
  const em = senha.status === 'EM_ATENDIMENTO'
  return (
    <div className="space-y-4 p-4">
      <div className="flex items-end justify-between">
        <p className="tabular text-6xl leading-none font-bold" data-testid="senha-no-ponto">{senha.codigo}</p>
        <NivelBadge nivel={senha.nivel} className="h-6 text-sm" />
      </div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
        <dt className="text-muted-foreground">Serviço</dt>
        <dd>{senha.servico.nome}</dd>
        <dt className="text-muted-foreground">Emissão</dt>
        <dd className="tabular">{hora(senha.emitida_em)}</dd>
        <dt className="text-muted-foreground">Espera</dt>
        <dd className="tabular">
          {duracao((new Date(senha.primeira_chamada_em ?? Date.now()).getTime() - new Date(senha.emitida_em).getTime()) / 1000)}
        </dd>
        {em ? (
          <>
            <dt className="text-muted-foreground">Início</dt>
            <dd className="tabular">{hora(senha.inicio_em)} ({minutosDesde(senha.inicio_em!)} min)</dd>
          </>
        ) : (
          <>
            <dt className="text-muted-foreground">Chamadas</dt>
            <dd className="tabular">{senha.qtd_chamadas}</dd>
          </>
        )}
      </dl>
      {em ? (
        <Button className="h-12 w-full text-base" disabled={ocupado} onClick={() => void acao(`/api/senhas/${senha.id}/finalizar`, { ponto_id: pontoId }, `Atendimento ${senha.codigo} finalizado`)}>
          <Square className="size-4" /> Finalizar atendimento
        </Button>
      ) : (
        <div className="grid gap-2">
          <Button className="h-12 text-base" disabled={ocupado} onClick={() => void acao(`/api/senhas/${senha.id}/iniciar`, { ponto_id: pontoId })}>
            <Play className="size-4" /> Iniciar atendimento
          </Button>
          <div className="grid grid-cols-2 gap-2">
            <Button variant="outline" disabled={ocupado} onClick={() => void acao(`/api/senhas/${senha.id}/rechamar`, { ponto_id: pontoId }, `Senha ${senha.codigo} chamada novamente`)}>
              <BellRing /> Rechamar
            </Button>
            <Confirmar
              titulo={`Remover a senha ${senha.codigo}?`}
              descricao="A senha sai da fila e fica registrada como removida, com o motivo “Não compareceu”."
              rotuloAcao="Remover"
              destrutiva
              aoConfirmar={() => acao(`/api/senhas/${senha.id}/remover`, { ponto_id: pontoId, motivo: 'Não compareceu' }, `Senha ${senha.codigo} removida`)}
              gatilho={(abrir) => (
                <Button variant="destructive" disabled={ocupado} onClick={abrir}>
                  <UserX /> Não compareceu
                </Button>
              )}
            />
          </div>
        </div>
      )}
      <Button variant="link" size="sm" className="h-auto px-0" onClick={() => void reimprimir(senha)}>
        <Printer /> Reimprimir comprovante
      </Button>
    </div>
  )
}

const MOTIVOS = ['Desistiu do atendimento', 'Não compareceu', 'Senha emitida por engano', 'Atendido por outro canal']

function RemoverSenha({ senha, pontoId, aoRemover }: { senha: Senha; pontoId: number | null; aoRemover: () => void }) {
  const [aberto, setAberto] = useState(false)
  const [motivo, setMotivo] = useState(MOTIVOS[0])
  const [outro, setOutro] = useState('')
  const [enviando, setEnviando] = useState(false)
  const texto = motivo === 'outro' ? outro.trim() : motivo
  return (
    <>
      <Button size="icon-sm" variant="ghost" aria-label={`Remover ${senha.codigo} da fila`} title="Remover da fila" onClick={() => setAberto(true)}>
        <Trash2 className="text-destructive" />
      </Button>
      <Dialog open={aberto} onOpenChange={setAberto}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Remover a senha {senha.codigo} da fila</DialogTitle>
            <DialogDescription>A senha deixa de ser chamada e fica registrada como removida, com responsável, horário e motivo.</DialogDescription>
          </DialogHeader>
          <Campo id="motivo" rotulo="Motivo">
            <Escolha id="motivo" valor={motivo} aoMudar={setMotivo} opcoes={[...MOTIVOS.map((m) => ({ valor: m, rotulo: m })), { valor: 'outro', rotulo: 'Outro motivo' }]} />
          </Campo>
          {motivo === 'outro' && (
            <Textarea aria-label="Descreva o motivo" value={outro} onChange={(e) => setOutro(e.target.value)} maxLength={200} />
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setAberto(false)}>Cancelar</Button>
            <Button
              variant="destructive"
              disabled={enviando || texto.length < 3}
              onClick={async () => {
                setEnviando(true)
                const r = await executar(() => api.post(`/api/senhas/${senha.id}/remover`, { motivo: texto, ponto_id: pontoId }), `Senha ${senha.codigo} removida da fila`)
                setEnviando(false)
                if (r) {
                  setAberto(false)
                  aoRemover()
                }
              }}
            >
              Remover da fila
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}

interface OfertaBalcao {
  oferta_id: number
  servico: string
  setor: string
}

function EmitirSenha({ unidadeId }: { unidadeId: number }) {
  const [aberto, setAberto] = useState(false)
  const [ofertas, setOfertas] = useState<OfertaBalcao[]>([])
  const [oferta, setOferta] = useState('')
  const [nivel, setNivel] = useState<Nivel>('N')
  const [emitida, setEmitida] = useState<Senha | null>(null)
  const [enviando, setEnviando] = useState(false)

  useEffect(() => {
    if (!aberto) return
    setEmitida(null)
    void api.get<{ ofertas: OfertaBalcao[] }>('/api/totem/inicio', { unidade_id: unidadeId }).then((r) => setOfertas(r.ofertas))
  }, [aberto, unidadeId])

  return (
    <>
      <Button variant="outline" onClick={() => setAberto(true)}>
        <Plus /> Emitir senha
      </Button>
      <Dialog open={aberto} onOpenChange={setAberto}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Emitir senha no balcão</DialogTitle>
            <DialogDescription>Escolha o serviço e o nível de atendimento informados pelo cidadão.</DialogDescription>
          </DialogHeader>
          {emitida ? (
            <div className="space-y-3 text-center">
              <p className="text-sm text-muted-foreground">Senha gerada</p>
              <p className="tabular text-6xl font-bold">{emitida.codigo}</p>
              <p className="text-sm">{emitida.servico.nome} · <NivelBadge nivel={emitida.nivel} /></p>
              <DialogFooter>
                <Button variant="outline" onClick={() => void reimprimir(emitida)}>
                  <Printer /> Imprimir comprovante
                </Button>
                <Button onClick={() => setAberto(false)}>Concluir</Button>
              </DialogFooter>
            </div>
          ) : (
            <>
              <Campo id="b-servico" rotulo="Serviço">
                <Escolha
                  id="b-servico"
                  valor={oferta}
                  placeholder="Selecione"
                  aoMudar={setOferta}
                  opcoes={ofertas.map((o) => ({ valor: String(o.oferta_id), rotulo: `${o.servico} · ${o.setor}` }))}
                />
              </Campo>
              <fieldset className="grid gap-1.5">
                <legend className="mb-1.5 text-sm font-medium">Nível de atendimento</legend>
                <div className="grid grid-cols-2 gap-2">
                  {(['N', 'P'] as const).map((n) => (
                    <Button key={n} type="button" variant={nivel === n ? 'default' : 'outline'} aria-pressed={nivel === n} onClick={() => setNivel(n)}>
                      {n === 'N' ? 'Normal' : 'Prioritário'}
                    </Button>
                  ))}
                </div>
              </fieldset>
              <DialogFooter>
                <Button variant="outline" onClick={() => setAberto(false)}>Cancelar</Button>
                <Button
                  disabled={!oferta || enviando}
                  onClick={async () => {
                    setEnviando(true)
                    const r = await executar(() =>
                      api.post<Senha>('/api/senhas', { oferta_id: Number(oferta), nivel, chave_idempotencia: novoId() }),
                    )
                    setEnviando(false)
                    if (r) setEmitida(r)
                  }}
                >
                  Emitir senha
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </>
  )
}
