/**
 * Sessão de usuário (admin/atendente) e de dispositivo (totem/painel).
 * - Usuário: token em sessionStorage (por aba; funciona dentro de iframe sem cookies de terceiros).
 * - Gestcom: o sistema principal envia o token por postMessage, de uma origem autorizada; nunca pela URL.
 * - Dispositivo: a chave fica no localStorage do aparelho e é trocada por um token ao iniciar.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'

import { api, definirToken, ErroApi, quandoSessaoExpirar, requisitar } from './api'
import type { SessaoDispositivo, SessaoUsuario } from './tipos'

const CHAVE_SESSAO = 'painel.token'

interface RespostaSessao {
  token: string | null
  usuario: SessaoUsuario | null
  dispositivo: SessaoDispositivo | null
}

interface ContextoSessao {
  usuario: SessaoUsuario | null
  acessoDireto: boolean
  carregando: boolean
  erroGestcom: string | null
  entrar: (login: string, senha: string) => Promise<void>
  sair: () => void
}

const Contexto = createContext<ContextoSessao | null>(null)

export const emIframe = (() => {
  try {
    return window.self !== window.top
  } catch {
    return true
  }
})()

const podeTentarDemo = !emIframe && ['127.0.0.1', 'localhost'].includes(location.hostname)

export function ProvedorSessao({ children }: { children: ReactNode }) {
  const [usuario, setUsuario] = useState<SessaoUsuario | null>(null)
  const [acessoDireto, setAcessoDireto] = useState(false)
  const [carregando, setCarregando] = useState(true)
  const [erroGestcom, setErroGestcom] = useState<string | null>(null)

  const aplicar = useCallback((resposta: RespostaSessao) => {
    if (!resposta.token || !resposta.usuario) return
    sessionStorage.setItem(CHAVE_SESSAO, resposta.token)
    definirToken(resposta.token)
    setUsuario(resposta.usuario)
    setAcessoDireto(false)
  }, [])

  const sair = useCallback(() => {
    sessionStorage.removeItem(CHAVE_SESSAO)
    definirToken(null)
    setUsuario(null)
    setAcessoDireto(false)
  }, [])

  useEffect(() => {
    let ativo = true
    const entrarDemo = async () => {
      if (!podeTentarDemo) return
      try {
        const resposta = await requisitar<RespostaSessao>('POST', '/api/auth/demo/usuario', { semToken: true })
        if (!ativo || !resposta.token || !resposta.usuario) return
        definirToken(resposta.token)
        setUsuario(resposta.usuario)
        setAcessoDireto(true)
        quandoSessaoExpirar(() => {
          sair()
          setCarregando(true)
          void entrarDemo().finally(() => { if (ativo) setCarregando(false) })
        })
      } catch {
        // Sem acesso direto, mostra o formulário normal.
      }
    }
    const restaurar = async () => {
      const salvo = sessionStorage.getItem(CHAVE_SESSAO)
      if (salvo) {
        definirToken(salvo)
        try {
          const resposta = await requisitar<RespostaSessao>('GET', '/api/auth/eu')
          if (!ativo) return
          if (resposta.usuario) {
            setUsuario(resposta.usuario)
            return
          }
        } catch {
          if (!ativo) return
        }
        sair()
      }
      await entrarDemo()
    }
    quandoSessaoExpirar(sair)
    void restaurar().finally(() => { if (ativo) setCarregando(false) })
    return () => {
      ativo = false
      quandoSessaoExpirar(null)
    }
  }, [sair])

  // Entrada pelo Gestcom (iframe): aguarda o token por postMessage de uma origem autorizada.
  useEffect(() => {
    if (!emIframe) return
    let origens: string[] = []
    const receber = async (evento: MessageEvent) => {
      // Só vale a mensagem da janela pai (o Gestcom) e de uma origem autorizada.
      if (evento.source !== window.parent || !origens.includes(evento.origin)) return
      const dados = evento.data as { tipo?: string; token?: string } | null
      if (!dados || dados.tipo !== 'gestcom-token' || typeof dados.token !== 'string') return
      try {
        aplicar(
          await requisitar<RespostaSessao>('POST', '/api/auth/gestcom', { corpo: { token: dados.token }, semToken: true }),
        )
        setErroGestcom(null)
      } catch (erro) {
        setErroGestcom(erro instanceof Error ? erro.message : 'Falha ao entrar pelo Gestcom')
      }
    }
    window.addEventListener('message', receber)
    api
      .get<{ gestcom_habilitado: boolean; gestcom_origens: string[] }>('/api/config-publica')
      .then((cfg) => {
        if (!cfg.gestcom_habilitado) return
        origens = cfg.gestcom_origens
        for (const origem of origens) window.parent.postMessage({ tipo: 'painel-chamada-pronto' }, origem)
      })
      .catch(() => undefined)
    return () => window.removeEventListener('message', receber)
  }, [aplicar])

  const entrar = useCallback(
    async (login: string, senha: string) => {
      aplicar(await requisitar<RespostaSessao>('POST', '/api/auth/login', { corpo: { login, senha }, semToken: true }))
    },
    [aplicar],
  )

  const valor = useMemo(
    () => ({ usuario, acessoDireto, carregando, erroGestcom, entrar, sair }),
    [usuario, acessoDireto, carregando, erroGestcom, entrar, sair],
  )
  return <Contexto.Provider value={valor}>{children}</Contexto.Provider>
}

export function useSessao() {
  const ctx = useContext(Contexto)
  if (!ctx) throw new Error('useSessao fora do ProvedorSessao')
  return ctx
}

// ---------------------------------------------------------------- dispositivos

type EstadoDispositivo =
  | { fase: 'carregando' }
  | { fase: 'sem-chave'; erro?: string }
  | { fase: 'pronto'; dispositivo: SessaoDispositivo }

export function useDispositivo(tipo: 'TOTEM' | 'PAINEL') {
  const chaveArmazenamento = `painel.dispositivo.${tipo}`
  const [estado, setEstado] = useState<EstadoDispositivo>({ fase: 'carregando' })

  const autenticar = useCallback(
    async (chave: string | null) => {
      try {
        const r = chave === null
          ? await requisitar<RespostaSessao>('POST', `/api/auth/demo/${tipo.toLowerCase()}`, { semToken: true })
          : await requisitar<RespostaSessao>('POST', '/api/auth/dispositivo', { corpo: { chave }, semToken: true })
        if (!r.token || !r.dispositivo) throw new ErroApi(401, 'Chave inválida')
        if (r.dispositivo.tipo !== tipo) {
          throw new ErroApi(403, `Esta chave pertence a um dispositivo do tipo ${r.dispositivo.tipo}`)
        }
        if (chave !== null) localStorage.setItem(chaveArmazenamento, chave)
        definirToken(r.token)
        setEstado({ fase: 'pronto', dispositivo: r.dispositivo })
      } catch (erro) {
        if (erro instanceof ErroApi && erro.status === 0) {
          // Sem servidor: tenta novamente em instantes, mantendo a chave.
          setEstado({ fase: 'carregando' })
          setTimeout(() => void autenticar(chave), 5000)
          return
        }
        localStorage.removeItem(chaveArmazenamento)
        const mensagem = erro instanceof Error ? erro.message : 'Chave inválida'
        setEstado({ fase: 'sem-chave', erro: chave === null && erro instanceof ErroApi && erro.status === 404 ? undefined : mensagem })
      }
    },
    [chaveArmazenamento, tipo],
  )

  const esquecer = useCallback(() => {
    localStorage.removeItem(chaveArmazenamento)
    definirToken(null)
    setEstado({ fase: 'sem-chave' })
  }, [chaveArmazenamento])

  useEffect(() => {
    const iniciar = () => {
      const chave = localStorage.getItem(chaveArmazenamento)
      if (chave || podeTentarDemo) void autenticar(chave)
      else setEstado({ fase: 'sem-chave' })
    }
    quandoSessaoExpirar(iniciar)
    iniciar()
    return () => quandoSessaoExpirar(null)
  }, [autenticar, chaveArmazenamento])

  return { estado, autenticar, esquecer }
}
