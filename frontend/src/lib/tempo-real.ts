/** WebSocket com reconexão automática. O token vai na primeira mensagem, nunca na URL. */
import { useEffect, useRef, useState } from 'react'

import { obterToken } from './api'

export type EventoTempoReal =
  | { tipo: 'pronto'; unidade_id: number }
  | { tipo: 'fila_alterada' }
  | { tipo: 'chamada'; rechamada: boolean; som: boolean; senha: import('./tipos').SenhaPainel }

export type EstadoConexao = 'conectando' | 'conectado' | 'reconectando'

export function useTempoReal(
  ativo: boolean,
  unidadeId: number | null,
  aoReceber: (evento: EventoTempoReal) => void,
): EstadoConexao {
  const [estado, setEstado] = useState<EstadoConexao>('conectando')
  const callback = useRef(aoReceber)
  callback.current = aoReceber

  useEffect(() => {
    if (!ativo) return
    let ws: WebSocket | null = null
    let tentativas = 0
    let encerrado = false
    let temporizador: ReturnType<typeof setTimeout> | undefined
    let ping: ReturnType<typeof setInterval> | undefined

    const conectar = () => {
      const protocolo = location.protocol === 'https:' ? 'wss:' : 'ws:'
      ws = new WebSocket(`${protocolo}//${location.host}/ws`)
      ws.onopen = () => {
        ws?.send(JSON.stringify({ token: obterToken(), unidade_id: unidadeId }))
        ping = setInterval(() => ws?.readyState === WebSocket.OPEN && ws.send('ping'), 20000)
      }
      ws.onmessage = (mensagem) => {
        if (mensagem.data === 'pong') return
        const evento = JSON.parse(mensagem.data) as EventoTempoReal
        if (evento.tipo === 'pronto') {
          tentativas = 0
          setEstado('conectado')
        }
        callback.current(evento)
      }
      ws.onclose = () => {
        clearInterval(ping)
        if (encerrado) return
        setEstado('reconectando')
        const espera = Math.min(30000, 1000 * 2 ** tentativas++)
        temporizador = setTimeout(conectar, espera)
      }
    }
    conectar()
    return () => {
      encerrado = true
      clearTimeout(temporizador)
      clearInterval(ping)
      ws?.close()
    }
  }, [ativo, unidadeId])

  return estado
}
