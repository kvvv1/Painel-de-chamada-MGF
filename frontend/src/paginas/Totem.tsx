import { ArrowLeft, ArrowRight, CheckCircle2, Loader2, Printer, TriangleAlert } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'

import { Carregando } from '@/components/comuns'
import { ConfigurarDispositivo } from '@/components/ConfigurarDispositivo'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { api } from '@/lib/api'
import { impressaoDeTeste, imprimirSenha, statusDoAgente, type ResultadoImpressao } from '@/lib/impressora'
import { useDispositivo } from '@/lib/sessao'
import type { Nivel, Senha } from '@/lib/tipos'
import { cn, novoId } from '@/lib/utils'

interface Oferta {
  oferta_id: number
  servico: string
  descricao: string | null
  setor: string
}

interface InicioTotem {
  unidade_id: number
  unidade: string
  ofertas: Oferta[]
  retorno_segundos: number
  impressora_modo: 'AGENTE' | 'NAVEGADOR' | 'DESLIGADA'
  impressora_agente_url: string
}

type Etapa =
  | { nome: 'servicos' }
  | { nome: 'nivel'; oferta: Oferta }
  | { nome: 'emitindo'; oferta: Oferta }
  | { nome: 'senha'; senha: Senha; impressao: 'imprimindo' | ResultadoImpressao }
  | { nome: 'erro'; mensagem: string }

const INATIVIDADE_MS = 30000

export default function Totem() {
  const { estado, autenticar, esquecer } = useDispositivo('TOTEM')
  if (estado.fase === 'carregando') return <Carregando texto="Conectando ao servidor…" className="min-h-svh justify-center" />
  if (estado.fase === 'sem-chave') return <ConfigurarDispositivo tipo="TOTEM" erro={estado.erro} aoInformar={autenticar} />
  return <TelaTotem aoEsquecer={esquecer} />
}

function TelaTotem({ aoEsquecer }: { aoEsquecer: () => void }) {
  const [inicio, setInicio] = useState<InicioTotem | null>(null)
  const [etapa, setEtapa] = useState<Etapa>({ nome: 'servicos' })
  const [segundos, setSegundos] = useState(0)
  const [menuAberto, setMenuAberto] = useState(false)
  const emitindo = useRef(false)

  const carregar = useCallback(async () => {
    try {
      setInicio(await api.get<InicioTotem>('/api/totem/inicio'))
    } catch {
      /* mantém os dados anteriores; nova tentativa no próximo ciclo */
    }
  }, [])

  useEffect(() => {
    void carregar()
    const id = setInterval(carregar, 60000)
    return () => clearInterval(id)
  }, [carregar])

  const voltarAoInicio = useCallback(() => {
    emitindo.current = false
    setEtapa({ nome: 'servicos' })
  }, [])

  // Volta sozinho ao início: após exibir a senha ou se o cidadão abandonar a escolha do nível.
  const retorno = inicio?.retorno_segundos ?? 8
  useEffect(() => {
    if (etapa.nome === 'nivel' || etapa.nome === 'erro') {
      const id = setTimeout(voltarAoInicio, INATIVIDADE_MS)
      return () => clearTimeout(id)
    }
    if (etapa.nome === 'senha' && etapa.impressao !== 'imprimindo') {
      // Com falha de impressão, mantém a tela por mais tempo para o cidadão anotar a senha.
      const total = etapa.impressao.ok ? retorno : Math.max(20, retorno)
      const fim = Date.now() + total * 1000
      setSegundos(total)
      const id = setInterval(() => {
        const restante = Math.ceil((fim - Date.now()) / 1000)
        if (restante <= 0) {
          clearInterval(id)
          voltarAoInicio()
        } else {
          setSegundos(restante)
        }
      }, 250)
      return () => clearInterval(id)
    }
  }, [etapa, retorno, voltarAoInicio])

  const imprimir = useCallback(async (senha: Senha, reimpressao: boolean) => {
    setEtapa({ nome: 'senha', senha, impressao: 'imprimindo' })
    let resultado: ResultadoImpressao
    try {
      resultado = await imprimirSenha(senha.id, reimpressao)
    } catch {
      resultado = { ok: false, mensagem: 'Falha ao preparar o comprovante' }
    }
    setEtapa({ nome: 'senha', senha, impressao: resultado })
  }, [])

  const emitir = useCallback(
    async (oferta: Oferta, nivel: Nivel) => {
      if (emitindo.current) return // impede toque duplo
      emitindo.current = true
      setEtapa({ nome: 'emitindo', oferta })
      const chave = novoId()
      try {
        const senha = await api.post<Senha>('/api/senhas', { oferta_id: oferta.oferta_id, nivel, chave_idempotencia: chave })
        await imprimir(senha, false)
      } catch (erro) {
        setEtapa({ nome: 'erro', mensagem: erro instanceof Error ? erro.message : 'Não foi possível gerar a senha' })
      } finally {
        emitindo.current = false
      }
    },
    [imprimir],
  )

  if (!inicio) return <Carregando texto="Carregando serviços…" className="min-h-svh justify-center" />

  return (
    <div className="flex min-h-svh flex-col bg-background select-none">
      <CabecalhoTotem unidade={inicio.unidade} aoSegurar={() => setMenuAberto(true)} />
      <main className="flex flex-1 flex-col px-4 py-7 sm:px-6 md:px-10 md:py-9">
        {etapa.nome === 'servicos' && (
          <section className="flex flex-1 flex-col" aria-labelledby="titulo-servicos">
            <h2 id="titulo-servicos" className="mb-6 text-center text-2xl font-semibold tracking-tight md:text-4xl">
              Toque no serviço desejado
            </h2>
            {inicio.ofertas.length === 0 ? (
              <p className="text-center text-xl text-muted-foreground">Nenhum serviço disponível no momento.</p>
            ) : (
              <div className="mx-auto grid w-full max-w-5xl gap-4 sm:grid-cols-2">
                {inicio.ofertas.map((oferta) => (
                  <button
                    key={oferta.oferta_id}
                    type="button"
                    onClick={() => setEtapa({ nome: 'nivel', oferta })}
                    className="superficie grid min-h-24 grid-cols-[minmax(0,1fr)_auto] items-center gap-4 px-5 py-4 text-left transition-colors hover:border-primary hover:bg-accent/35 focus-visible:outline-2 focus-visible:outline-offset-2 active:scale-[0.99] md:min-h-28 md:px-6"
                  >
                    <span>
                      <span className="block text-xl leading-tight font-semibold md:text-2xl">{oferta.servico}</span>
                      {oferta.descricao && <span className="mt-2 block text-sm text-muted-foreground md:text-base">{oferta.descricao}</span>}
                    </span>
                    <ArrowRight className="size-5 text-primary" aria-hidden />
                  </button>
                ))}
              </div>
            )}
          </section>
        )}

        {etapa.nome === 'nivel' && (
          <section className="mx-auto flex w-full max-w-5xl flex-1 flex-col" aria-labelledby="titulo-nivel">
            <p className="text-center text-xl text-muted-foreground">{etapa.oferta.servico}</p>
            <h2 id="titulo-nivel" className="mb-6 text-center text-2xl font-semibold tracking-tight md:text-4xl">
              Escolha o tipo de atendimento
            </h2>
            <div className="grid gap-4 md:grid-cols-2">
              <button
                type="button"
                onClick={() => void emitir(etapa.oferta, 'N')}
                className="flex min-h-52 flex-col items-center justify-center rounded-lg border-2 border-normal bg-normal-suave p-6 text-normal active:scale-[0.99]"
              >
                <span className="text-3xl font-bold md:text-4xl">Atendimento normal</span>
              </button>
              <button
                type="button"
                onClick={() => void emitir(etapa.oferta, 'P')}
                className="flex min-h-52 flex-col items-center justify-center rounded-lg border-2 border-prioritario bg-prioritario-suave p-6 text-prioritario active:scale-[0.99]"
              >
                <span className="text-3xl font-bold md:text-4xl">Atendimento prioritário</span>
                <span className="mt-3 max-w-md text-center text-base leading-snug text-foreground/80">
                  Pessoas com 60 anos ou mais, gestantes, lactantes, pessoas com criança de colo, pessoas com deficiência,
                  com TEA, com mobilidade reduzida, obesas e doadores de sangue.
                </span>
              </button>
            </div>
            <Button variant="outline" className="mx-auto mt-8 h-14 px-8 text-xl" onClick={voltarAoInicio}>
              <ArrowLeft className="size-6" /> Voltar
            </Button>
          </section>
        )}

        {etapa.nome === 'emitindo' && (
          <div className="flex flex-1 flex-col items-center justify-center gap-4" role="status">
            <Loader2 className="size-16 animate-spin text-primary" aria-hidden />
            <p className="text-2xl">Gerando sua senha…</p>
          </div>
        )}

        {etapa.nome === 'senha' && (
          <ConfirmacaoSenha
            senha={etapa.senha}
            impressao={etapa.impressao}
            segundos={segundos}
            aoReimprimir={() => void imprimir(etapa.senha, true)}
            aoConcluir={voltarAoInicio}
          />
        )}

        {etapa.nome === 'erro' && (
          <div className="flex flex-1 flex-col items-center justify-center gap-6 text-center" role="alert">
            <TriangleAlert className="size-16 text-destructive" aria-hidden />
            <p className="max-w-xl text-2xl">{etapa.mensagem}</p>
            <Button className="h-14 px-8 text-xl" onClick={voltarAoInicio}>
              Voltar ao início
            </Button>
          </div>
        )}
      </main>
      <MenuTecnico
        aberto={menuAberto}
        aoFechar={() => setMenuAberto(false)}
        agenteUrl={inicio.impressora_agente_url}
        modo={inicio.impressora_modo}
        aoEsquecer={aoEsquecer}
      />
    </div>
  )
}

function ConfirmacaoSenha({
  senha,
  impressao,
  segundos,
  aoReimprimir,
  aoConcluir,
}: {
  senha: Senha
  impressao: 'imprimindo' | ResultadoImpressao
  segundos: number
  aoReimprimir: () => void
  aoConcluir: () => void
}) {
  const prioritario = senha.nivel === 'P'
  return (
    <section className="flex flex-1 flex-col items-center justify-center text-center" aria-live="polite">
      <p className="text-2xl text-muted-foreground">Sua senha</p>
      <p className="tabular my-2 text-[clamp(6rem,18vw,12rem)] leading-none font-bold tracking-tight" data-testid="senha-gerada">
        {senha.codigo}
      </p>
      <p className={cn('text-2xl font-semibold', prioritario ? 'text-prioritario' : 'text-normal')}>
        Atendimento {prioritario ? 'prioritário' : 'normal'}
      </p>
      <p className="mt-1 text-xl text-muted-foreground">{senha.servico.nome}</p>

      <div className="mt-8 min-h-24">
        {impressao === 'imprimindo' ? (
          <p className="flex items-center gap-3 text-2xl" role="status">
            <Printer className="size-8 animate-pulse" aria-hidden /> Imprimindo comprovante…
          </p>
        ) : impressao.ok ? (
          <p className="flex items-center gap-3 text-2xl text-sucesso">
            <CheckCircle2 className="size-8" aria-hidden /> Retire seu comprovante e aguarde a chamada no painel.
          </p>
        ) : (
          <div className="space-y-4" role="alert">
            <p className="flex items-center justify-center gap-3 text-2xl text-destructive">
              <TriangleAlert className="size-8" aria-hidden /> Não foi possível imprimir o comprovante.
            </p>
            <p className="text-xl">Sua senha está garantida. Guarde o número acima e aguarde a chamada no painel.</p>
            <Button variant="outline" className="h-14 px-8 text-xl" onClick={aoReimprimir}>
              <Printer className="size-6" /> Tentar imprimir novamente
            </Button>
          </div>
        )}
      </div>

      {impressao !== 'imprimindo' && (
        <div className="mt-8 flex flex-col items-center gap-2">
          <Button className="h-14 px-10 text-xl" onClick={aoConcluir}>
            Concluir
          </Button>
          <p className="text-base text-muted-foreground">Voltando ao início em {Math.max(0, segundos)} s</p>
        </div>
      )}
    </section>
  )
}

function CabecalhoTotem({ unidade, aoSegurar }: { unidade: string; aoSegurar: () => void }) {
  const [agora, setAgora] = useState(() => new Date())
  const temporizador = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => {
    const id = setInterval(() => setAgora(new Date()), 15000)
    return () => clearInterval(id)
  }, [])
  // Menu técnico: manter pressionado o nome da unidade por 3 segundos (não exposto ao cidadão).
  const iniciar = () => {
    temporizador.current = setTimeout(aoSegurar, 3000)
  }
  const cancelar = () => clearTimeout(temporizador.current)
  return (
    <header className="flex items-center justify-between gap-3 border-b bg-card px-4 py-3 text-foreground sm:px-6 md:px-10 md:py-4">
      <p
        className="text-base font-semibold sm:text-xl"
        onPointerDown={iniciar}
        onPointerUp={cancelar}
        onPointerLeave={cancelar}
        onPointerCancel={cancelar}
        onContextMenu={(e) => e.preventDefault()}
      >
        {unidade}
      </p>
      <p className="tabular text-xl font-semibold sm:text-3xl">
        {agora.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' })}
      </p>
    </header>
  )
}

function MenuTecnico({
  aberto,
  aoFechar,
  agenteUrl,
  modo,
  aoEsquecer,
}: {
  aberto: boolean
  aoFechar: () => void
  agenteUrl: string
  modo: string
  aoEsquecer: () => void
}) {
  const [mensagem, setMensagem] = useState('')
  const executar = async (acao: () => Promise<{ ok: boolean; mensagem: string }>) => {
    setMensagem('Aguarde…')
    try {
      const r = await acao()
      setMensagem(`${r.ok ? 'OK' : 'Falha'}: ${r.mensagem}`)
    } catch (erro) {
      setMensagem(erro instanceof Error ? erro.message : 'Falha')
    }
  }
  return (
    <Dialog open={aberto} onOpenChange={(v) => !v && aoFechar()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Menu técnico do totem</DialogTitle>
          <DialogDescription>Modo de impressão: {modo}</DialogDescription>
        </DialogHeader>
        <div className="grid gap-2">
          <Button variant="outline" onClick={() => void executar(impressaoDeTeste)}>
            Impressão de teste
          </Button>
          {modo === 'AGENTE' && (
            <Button variant="outline" onClick={() => void executar(() => statusDoAgente(agenteUrl))}>
              Verificar agente de impressão
            </Button>
          )}
          <Button
            variant="outline"
            onClick={() => void document.documentElement.requestFullscreen?.().catch(() => undefined)}
          >
            Tela cheia
          </Button>
          <Button variant="destructive" onClick={aoEsquecer}>
            Desvincular este totem
          </Button>
          {mensagem && <p className="text-sm text-muted-foreground" role="status">{mensagem}</p>}
        </div>
      </DialogContent>
    </Dialog>
  )
}
