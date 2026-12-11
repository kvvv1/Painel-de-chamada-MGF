import { Download, Info, Search } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'

import { Campo, Carregando, Escolha, NivelBadge, StatusBadge, Titulo, TODOS, Vazio } from '@/components/comuns'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { api, baixarArquivo, type Parametros } from '@/lib/api'
import { dataHora, duracao, hojeIso } from '@/lib/formatos'
import type { Ponto, Servico, Setor, StatusSenha, Unidade, Usuario } from '@/lib/tipos'
import { NOME_STATUS } from '@/lib/tipos'

interface Indicadores {
  emitidas: number
  finalizadas: number
  removidas: number
  em_aberto: number
  normais: number
  prioritarias: number
  tempo_medio_espera: number | null
  tempo_medio_chamada_inicio: number | null
  tempo_medio_atendimento: number | null
  tempo_medio_total: number | null
}

interface Linha {
  id: number
  codigo: string
  servico: string
  nivel: string
  unidade: string
  setor: string
  ponto: string | null
  atendente: string | null
  status: StatusSenha
  emitida_em: string
  primeira_chamada_em: string | null
  inicio_em: string | null
  fim_em: string | null
  removida_em: string | null
  motivo_remocao: string | null
  qtd_chamadas: number
  espera: number | null
  chamada_inicio: number | null
  atendimento: number | null
  total: number | null
}

interface Relatorio {
  indicadores: Indicadores
  por_nivel: Record<'N' | 'P', Indicadores>
  linhas: Linha[]
  linhas_truncadas: boolean
}

interface Filtros {
  data_inicio: string
  data_fim: string
  unidade_id: string
  setor_id: string
  servico_id: string
  atendente_id: string
  ponto_id: string
  nivel: string
  status: string
}

const inicial = (): Filtros => ({
  data_inicio: hojeIso(),
  data_fim: hojeIso(),
  unidade_id: TODOS,
  setor_id: TODOS,
  servico_id: TODOS,
  atendente_id: TODOS,
  ponto_id: TODOS,
  nivel: TODOS,
  status: TODOS,
})

function paraParametros(f: Filtros): Parametros {
  return Object.fromEntries(Object.entries(f).map(([k, v]) => [k, v === TODOS ? null : v]))
}

export default function Relatorios() {
  const [filtros, setFiltros] = useState<Filtros>(inicial)
  const [relatorio, setRelatorio] = useState<Relatorio | null>(null)
  const [carregando, setCarregando] = useState(false)
  const [refs, setRefs] = useState<{ unidades: Unidade[]; setores: Setor[]; servicos: Servico[]; pontos: Ponto[]; usuarios: Usuario[] }>({
    unidades: [], setores: [], servicos: [], pontos: [], usuarios: [],
  })

  useEffect(() => {
    void Promise.all([
      api.get<Unidade[]>('/api/unidades'),
      api.get<Setor[]>('/api/setores'),
      api.get<Servico[]>('/api/servicos'),
      api.get<Ponto[]>('/api/pontos'),
      api.get<Usuario[]>('/api/usuarios'),
    ]).then(([unidades, setores, servicos, pontos, usuarios]) => setRefs({ unidades, setores, servicos, pontos, usuarios }))
  }, [])

  const consultar = useCallback(async (f: Filtros) => {
    setCarregando(true)
    try {
      setRelatorio(await api.get<Relatorio>('/api/relatorios', paraParametros(f)))
    } catch (erro) {
      toast.error(erro instanceof Error ? erro.message : 'Falha ao gerar o relatório')
    } finally {
      setCarregando(false)
    }
  }, [])

  useEffect(() => {
    void consultar(inicial())
  }, [consultar])

  const alterar = (chave: keyof Filtros) => (valor: string) => setFiltros((f) => ({ ...f, [chave]: valor }))
  const naUnidade = <T extends { unidade_id: number }>(lista: T[]) =>
    filtros.unidade_id === TODOS ? lista : lista.filter((x) => x.unidade_id === Number(filtros.unidade_id))
  const todos = (rotulo: string) => ({ valor: TODOS, rotulo })

  return (
    <>
      <Titulo
        acoes={
          <Button
            variant="outline"
            onClick={() => void baixarArquivo('/api/relatorios/csv', paraParametros(filtros), 'relatorio.csv').catch((e: Error) => toast.error(e.message))}
          >
            <Download /> Exportar CSV
          </Button>
        }
      >
        Relatório de tempos de atendimento
      </Titulo>

      <form
        className="superficie mb-4 grid gap-3 p-4 sm:grid-cols-3 lg:grid-cols-6"
        onSubmit={(e) => {
          e.preventDefault()
          void consultar(filtros)
        }}
      >
        <Campo id="r-ini" rotulo="De">
          <Input id="r-ini" type="date" value={filtros.data_inicio} onChange={(e) => alterar('data_inicio')(e.target.value)} required />
        </Campo>
        <Campo id="r-fim" rotulo="Até">
          <Input id="r-fim" type="date" value={filtros.data_fim} onChange={(e) => alterar('data_fim')(e.target.value)} required />
        </Campo>
        <Campo id="r-un" rotulo="Unidade">
          <Escolha id="r-un" valor={filtros.unidade_id} aoMudar={(v) => setFiltros((f) => ({ ...f, unidade_id: v, setor_id: TODOS, ponto_id: TODOS }))}
            opcoes={[todos('Todas'), ...refs.unidades.map((u) => ({ valor: String(u.id), rotulo: u.nome }))]} />
        </Campo>
        <Campo id="r-se" rotulo="Setor">
          <Escolha id="r-se" valor={filtros.setor_id} aoMudar={alterar('setor_id')}
            opcoes={[todos('Todos'), ...naUnidade(refs.setores).map((s) => ({ valor: String(s.id), rotulo: `${s.nome} (${s.unidade_nome})` }))]} />
        </Campo>
        <Campo id="r-sv" rotulo="Serviço">
          <Escolha id="r-sv" valor={filtros.servico_id} aoMudar={alterar('servico_id')}
            opcoes={[todos('Todos'), ...refs.servicos.map((s) => ({ valor: String(s.id), rotulo: s.nome }))]} />
        </Campo>
        <Campo id="r-po" rotulo="Ponto de atendimento">
          <Escolha id="r-po" valor={filtros.ponto_id} aoMudar={alterar('ponto_id')}
            opcoes={[todos('Todos'), ...naUnidade(refs.pontos).map((p) => ({ valor: String(p.id), rotulo: `${p.nome} (${p.unidade_nome})` }))]} />
        </Campo>
        <Campo id="r-at" rotulo="Atendente">
          <Escolha id="r-at" valor={filtros.atendente_id} aoMudar={alterar('atendente_id')}
            opcoes={[todos('Todos'), ...refs.usuarios.map((u) => ({ valor: String(u.id), rotulo: u.nome }))]} />
        </Campo>
        <Campo id="r-ni" rotulo="Nível">
          <Escolha id="r-ni" valor={filtros.nivel} aoMudar={alterar('nivel')}
            opcoes={[todos('Todos'), { valor: 'N', rotulo: 'Normal' }, { valor: 'P', rotulo: 'Prioritário' }]} />
        </Campo>
        <Campo id="r-st" rotulo="Situação">
          <Escolha id="r-st" valor={filtros.status} aoMudar={alterar('status')}
            opcoes={[todos('Todas'), ...Object.entries(NOME_STATUS).map(([valor, rotulo]) => ({ valor, rotulo }))]} />
        </Campo>
        <div className="flex items-end gap-2 sm:col-span-3 lg:col-span-3 lg:justify-end">
          <Button type="button" variant="ghost" onClick={() => { setFiltros(inicial()); void consultar(inicial()) }}>
            Limpar
          </Button>
          <Button type="submit" disabled={carregando}>
            <Search /> Consultar
          </Button>
        </div>
      </form>

      {!relatorio ? (
        <Carregando />
      ) : (
        <>
          <Painel indicadores={relatorio.indicadores} />
          <ComparativoNivel porNivel={relatorio.por_nivel} />
          <section className="superficie" aria-labelledby="titulo-detalhe">
            <div className="flex items-center justify-between border-b px-4 py-2.5">
              <h2 id="titulo-detalhe" className="text-sm font-semibold">Tempos por senha</h2>
              <span className="text-xs text-muted-foreground">
                {relatorio.linhas.length} registro(s){relatorio.linhas_truncadas ? ' — exibindo os 2.000 primeiros; use a exportação CSV para todos' : ''}
              </span>
            </div>
            {relatorio.linhas.length === 0 ? (
              <Vazio>Nenhuma senha no período e filtros escolhidos.</Vazio>
            ) : (
              <div className="overflow-x-auto">
                <Table className="text-xs">
                  <TableHeader>
                    <TableRow>
                      {['Senha', 'Serviço', 'Nível', 'Unidade', 'Setor', 'Guichê', 'Atendente', 'Emissão', '1ª chamada', 'Início', 'Finalização',
                        'Espera', 'Chamada→início', 'Atendimento', 'Total', 'Situação'].map((t) => (
                        <TableHead key={t} className="whitespace-nowrap">{t}</TableHead>
                      ))}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {relatorio.linhas.map((l) => (
                      <TableRow key={l.id}>
                        <TableCell className="tabular font-semibold">{l.codigo}</TableCell>
                        <TableCell className="whitespace-nowrap">{l.servico}</TableCell>
                        <TableCell><NivelBadge nivel={l.nivel === 'Prioritário' ? 'P' : 'N'} /></TableCell>
                        <TableCell>{l.unidade}</TableCell>
                        <TableCell>{l.setor}</TableCell>
                        <TableCell className="whitespace-nowrap">{l.ponto ?? '—'}</TableCell>
                        <TableCell className="whitespace-nowrap">{l.atendente ?? '—'}</TableCell>
                        <TableCell className="tabular whitespace-nowrap">{dataHora(l.emitida_em)}</TableCell>
                        <TableCell className="tabular whitespace-nowrap">{dataHora(l.primeira_chamada_em)}</TableCell>
                        <TableCell className="tabular whitespace-nowrap">{dataHora(l.inicio_em)}</TableCell>
                        <TableCell className="tabular whitespace-nowrap">{dataHora(l.fim_em)}</TableCell>
                        <TableCell className="tabular">{duracao(l.espera)}</TableCell>
                        <TableCell className="tabular">{duracao(l.chamada_inicio)}</TableCell>
                        <TableCell className="tabular">{duracao(l.atendimento)}</TableCell>
                        <TableCell className="tabular">{duracao(l.total)}</TableCell>
                        <TableCell title={l.motivo_remocao ?? undefined}><StatusBadge status={l.status} /></TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </section>
          <Formulas />
        </>
      )}
    </>
  )
}

function Painel({ indicadores: i }: { indicadores: Indicadores }) {
  const contagens: [string, number][] = [
    ['Senhas emitidas', i.emitidas],
    ['Atendimentos finalizados', i.finalizadas],
    ['Senhas removidas', i.removidas],
    ['Em aberto', i.em_aberto],
    ['Normais', i.normais],
    ['Prioritárias', i.prioritarias],
  ]
  const tempos: [string, number | null][] = [
    ['Tempo médio de espera', i.tempo_medio_espera],
    ['Chamada até início (média)', i.tempo_medio_chamada_inicio],
    ['Tempo médio de atendimento', i.tempo_medio_atendimento],
    ['Tempo médio total', i.tempo_medio_total],
  ]
  return (
    <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-3 min-[1280px]:grid-cols-5">
      {contagens.map(([rotulo, valor]) => (
        <div key={rotulo} className="superficie px-3 py-3">
          <p className="text-xs text-muted-foreground">{rotulo}</p>
          <p className="tabular mt-1.5 text-xl font-semibold tracking-tight">{valor}</p>
        </div>
      ))}
      {tempos.map(([rotulo, valor]) => (
        <div key={rotulo} className="superficie px-3 py-3">
          <p className="text-xs text-muted-foreground">{rotulo}</p>
          <p className="tabular mt-1.5 text-xl font-semibold tracking-tight">{duracao(valor)}</p>
        </div>
      ))}
    </div>
  )
}

function ComparativoNivel({ porNivel }: { porNivel: Relatorio['por_nivel'] }) {
  const niveis = (['P', 'N'] as const).filter((n) => porNivel[n])
  if (niveis.length < 2) return null
  return (
    <div className="mb-3 rounded-lg border bg-card">
      <Table className="text-sm">
        <TableHeader>
          <TableRow>
            <TableHead>Nível</TableHead>
            <TableHead>Emitidas</TableHead>
            <TableHead>Finalizadas</TableHead>
            <TableHead>Espera média</TableHead>
            <TableHead>Chamada→início</TableHead>
            <TableHead>Atendimento médio</TableHead>
            <TableHead>Total médio</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {niveis.map((n) => {
            const i = porNivel[n]
            return (
              <TableRow key={n}>
                <TableCell><NivelBadge nivel={n} /></TableCell>
                <TableCell className="tabular">{i.emitidas}</TableCell>
                <TableCell className="tabular">{i.finalizadas}</TableCell>
                <TableCell className="tabular">{duracao(i.tempo_medio_espera)}</TableCell>
                <TableCell className="tabular">{duracao(i.tempo_medio_chamada_inicio)}</TableCell>
                <TableCell className="tabular">{duracao(i.tempo_medio_atendimento)}</TableCell>
                <TableCell className="tabular">{duracao(i.tempo_medio_total)}</TableCell>
              </TableRow>
            )
          })}
        </TableBody>
      </Table>
    </div>
  )
}

function Formulas() {
  return (
    <details className="mt-3 rounded-lg border bg-card p-3 text-sm">
      <summary className="flex cursor-pointer items-center gap-2 font-medium">
        <Info className="size-4" aria-hidden /> Como os tempos são calculados
      </summary>
      <ul className="mt-2 list-disc space-y-1 pl-5 text-muted-foreground">
        <li><strong>Espera</strong> = primeira chamada − emissão.</li>
        <li><strong>Chamada até início</strong> = início do atendimento − primeira chamada.</li>
        <li><strong>Atendimento</strong> = finalização − início do atendimento.</li>
        <li><strong>Total</strong> = finalização − emissão.</li>
        <li>Cada tempo só é calculado quando os dois horários existem. As médias consideram apenas as senhas em que a etapa ocorreu; senhas removidas ou em aberto não distorcem as médias das etapas que não chegaram a acontecer.</li>
        <li>O período considera a data de emissão da senha, no horário de Brasília.</li>
      </ul>
    </details>
  )
}
