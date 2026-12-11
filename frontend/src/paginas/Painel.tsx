import { Maximize, Volume2, VolumeX, WifiOff } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'

import { Carregando } from '@/components/comuns'
import { ConfigurarDispositivo } from '@/components/ConfigurarDispositivo'
import { api } from '@/lib/api'
import { useDispositivo } from '@/lib/sessao'
import { anunciarChamada, audioLiberado, liberarAudio } from '@/lib/som'
import { useTempoReal } from '@/lib/tempo-real'
import type { EstadoPainel, SenhaPainel } from '@/lib/tipos'
import { cn } from '@/lib/utils'

export default function Painel() {
  const { estado, autenticar } = useDispositivo('PAINEL')
  if (estado.fase === 'carregando') return <Carregando texto="Conectando ao servidor…" className="min-h-svh justify-center" />
  if (estado.fase === 'sem-chave') return <ConfigurarDispositivo tipo="PAINEL" erro={estado.erro} aoInformar={autenticar} />
  return <TelaPainel />
}

function TelaPainel() {
  const [estado, setEstado] = useState<EstadoPainel | null>(null)
  const [destaque, setDestaque] = useState(0)
  const [somAtivo, setSomAtivo] = useState(audioLiberado())
  const anuncios = useRef<AbortController | null>(null)

  const atualizar = useCallback(async () => {
    try {
      setEstado(await api.get<EstadoPainel>('/api/painel/estado'))
    } catch {
      /* mantém a última informação exibida até a reconexão */
    }
  }, [])

  const conexao = useTempoReal(true, null, (evento) => {
    if (evento.tipo === 'pronto') void atualizar() // recupera o histórico após (re)conexão
    if (evento.tipo === 'chamada') {
      void atualizar()
      setDestaque((n) => n + 1)
      if (evento.som && anuncios.current) {
        anunciarChamada(evento.senha.id, anuncios.current.signal)
      }
    }
  })

  // Segurança adicional: atualização periódica e tela sempre ligada.
  useEffect(() => {
    const controleAnuncios = new AbortController()
    anuncios.current = controleAnuncios
    void atualizar()
    const id = setInterval(atualizar, 60000)
    let trava: WakeLockSentinel | null = null
    const manterLigada = () => navigator.wakeLock?.request('screen').then((t) => (trava = t)).catch(() => undefined)
    void manterLigada()
    const aoVoltar = () => document.visibilityState === 'visible' && void manterLigada()
    document.addEventListener('visibilitychange', aoVoltar)
    return () => {
      controleAnuncios.abort()
      clearInterval(id)
      document.removeEventListener('visibilitychange', aoVoltar)
      void trava?.release()
    }
  }, [atualizar])

  const ativarSom = async () => {
    setSomAtivo(await liberarAudio())
    void document.documentElement.requestFullscreen?.().catch(() => undefined)
  }

  if (!estado) return <Carregando texto="Carregando chamadas…" className="min-h-svh justify-center" />

  return (
    <div className="flex min-h-svh flex-col bg-painel lg:h-svh lg:overflow-hidden text-painel-foreground">
      <header className="flex items-center justify-between gap-3 px-[3vw] py-[2.5vh]">
        <p className="text-[clamp(1.1rem,2vw,2.4rem)] font-semibold tracking-tight">{estado.unidade}</p>
        <Relogio />
      </header>

      <main className="grid flex-1 grid-cols-1 gap-[2vw] px-[3vw] pb-[2vh] lg:grid-cols-[1.6fr_1fr]">
        <ChamadaAtual senha={estado.atual} chave={destaque} />
        <section aria-labelledby="ultimas" className="flex min-h-0 flex-col">
          <h2 id="ultimas" className="mb-[1.5vh] text-[clamp(1rem,1.8vw,2rem)] font-semibold uppercase tracking-wide opacity-80">
            Últimas chamadas
          </h2>
          <ol className="flex flex-1 flex-col gap-[1.5vh]">
            {estado.ultimas.map((s, i) => (
              <li key={`${s.codigo}-${s.chamada_em}-${i}`} className="flex flex-1 items-center gap-[2vw] rounded-xl border border-white/12 bg-[#202c33] px-[2vw] py-[1.5vh]">
                <span className="tabular text-[clamp(2rem,4.5vw,5.5rem)] leading-none font-bold">{s.codigo}</span>
                <div className="min-w-0 text-[clamp(0.9rem,1.5vw,1.8rem)] leading-tight">
                  <p className="truncate font-semibold">{s.local}</p>
                  <p className="truncate opacity-85">{s.servico}</p>
                  <NivelTexto senha={s} />
                </div>
              </li>
            ))}
            {estado.ultimas.length === 0 && (
              <li className="text-[clamp(1rem,1.5vw,1.8rem)] opacity-60">Nenhuma chamada anterior hoje.</li>
            )}
          </ol>
        </section>
      </main>

      <footer className="flex flex-wrap items-center justify-between gap-3 px-[3vw] pb-[1.5vh] text-sm opacity-80">
        <span className="flex items-center gap-2">
          {conexao === 'conectado' ? (
            <>Atualização automática ativa</>
          ) : (
            <>
              <WifiOff className="size-4" aria-hidden /> Reconectando ao servidor…
            </>
          )}
        </span>
        <span className="flex items-center gap-3">
          {!estado.som_habilitado && <span>Sinal sonoro desativado pelo administrador</span>}
          <button type="button" onClick={() => void ativarSom()} className="flex items-center gap-1 rounded px-2 py-1 hover:bg-white/10">
            {somAtivo ? <Volume2 className="size-4" aria-hidden /> : <VolumeX className="size-4" aria-hidden />}
            {somAtivo ? 'Som ativo' : 'Ativar som'}
          </button>
          <button
            type="button"
            onClick={() => void document.documentElement.requestFullscreen?.().catch(() => undefined)}
            className="flex items-center gap-1 rounded px-2 py-1 hover:bg-white/10"
          >
            <Maximize className="size-4" aria-hidden /> Tela cheia
          </button>
        </span>
      </footer>

      {!somAtivo && estado.som_habilitado && (
        <button
          type="button"
          onClick={() => void ativarSom()}
          className="fixed inset-0 z-10 flex items-center justify-center bg-black/60 text-xl sm:text-3xl font-semibold"
        >
          <span className="flex items-center gap-3 mx-4 rounded-xl bg-card px-5 py-5 text-painel sm:px-8 sm:py-6">
            <Volume2 className="size-10" aria-hidden /> Toque para ativar o som e iniciar o painel
          </span>
        </button>
      )}
    </div>
  )
}

function ChamadaAtual({ senha, chave }: { senha: SenhaPainel | null; chave: number }) {
  if (!senha) {
    return (
      <section className="flex min-h-[38vh] items-center justify-center rounded-2xl border border-white/12 bg-white/5 p-6 text-center text-[clamp(1.5rem,3vw,3rem)] text-slate-300">
        Aguardando a primeira chamada
      </section>
    )
  }
  return (
    <section
      key={chave}
      aria-live="assertive"
      aria-atomic="true"
      className={cn(
        'flex flex-col items-center justify-center rounded-2xl bg-accent px-[2vw] py-[3vh] text-center text-painel',
        chave > 0 && 'animar-chamada',
      )}
    >
      <p className="text-[clamp(1.2rem,2.4vw,3rem)] font-semibold uppercase tracking-wider opacity-70">Senha</p>
      <p className="tabular text-[clamp(6rem,17vw,22rem)] leading-[0.95] font-extrabold" data-testid="senha-atual">
        {senha.codigo}
      </p>
      <p className="mt-[1vh] text-[clamp(2rem,5vw,6.5rem)] leading-tight font-bold">{senha.local}</p>
      <p className="mt-[1vh] text-[clamp(1.2rem,2.4vw,3rem)]">{senha.servico}</p>
      <p
        className={cn(
          'mt-[1vh] rounded px-4 py-1 text-[clamp(1.1rem,2vw,2.6rem)] font-semibold',
          senha.nivel === 'P' ? 'bg-prioritario text-white' : 'bg-normal text-white',
        )}
      >
        {senha.nivel_nome}
      </p>
    </section>
  )
}

function NivelTexto({ senha }: { senha: SenhaPainel }) {
  return <p className={cn('font-semibold', senha.nivel === 'P' ? 'text-amber-300' : 'text-sky-200')}>{senha.nivel_nome}</p>
}

function Relogio() {
  const [agora, setAgora] = useState(() => new Date())
  useEffect(() => {
    const id = setInterval(() => setAgora(new Date()), 10000)
    return () => clearInterval(id)
  }, [])
  return (
    <p className="tabular text-[clamp(1.5rem,3vw,3.5rem)] font-semibold">
      {agora.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Sao_Paulo' })}
    </p>
  )
}
