import { obterToken } from './api'

/** O navegador precisa de um toque inicial para habilitar o áudio do painel. */
let contexto: AudioContext | null = null
let filaDeAnuncios = Promise.resolve()

export async function liberarAudio(): Promise<boolean> {
  contexto ??= new AudioContext()
  if (contexto.state === 'suspended') await contexto.resume()
  return contexto.state === 'running'
}

export function audioLiberado() {
  return contexto?.state === 'running'
}

function nota(audio: AudioContext, frequencia: number, inicio: number, duracao: number) {
  const oscilador = audio.createOscillator()
  const ganho = audio.createGain()
  oscilador.type = 'sine'
  oscilador.frequency.value = frequencia
  ganho.gain.setValueAtTime(0.0001, inicio)
  ganho.gain.exponentialRampToValueAtTime(0.24, inicio + 0.02)
  ganho.gain.exponentialRampToValueAtTime(0.0001, inicio + duracao)
  oscilador.connect(ganho).connect(audio.destination)
  oscilador.start(inicio)
  oscilador.stop(inicio + duracao + 0.05)
  return oscilador
}

function esperarSom(fontes: AudioScheduledSourceNode[], sinal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const terminar = () => {
      sinal.removeEventListener('abort', cancelar)
      resolve()
    }
    const cancelar = () => {
      for (const fonte of fontes) fonte.stop()
      terminar()
    }
    sinal.addEventListener('abort', cancelar, { once: true })
    fontes[fontes.length - 1].addEventListener('ended', terminar, { once: true })
  })
}

/** Dois toques curtos, seguidos pela narração. */
function tocarSinal(audio: AudioContext, sinal: AbortSignal) {
  const t = audio.currentTime + 0.05
  return esperarSom([
    nota(audio, 784, t, 0.18),
    nota(audio, 587, t + 0.24, 0.28),
  ], sinal)
}

async function carregarNarracao(audio: AudioContext, senhaId: number, sinal: AbortSignal) {
  const token = obterToken()
  if (!token) return null
  try {
    const resposta = await fetch(`/api/painel/narracao/${senhaId}`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.any([sinal, AbortSignal.timeout(7000)]),
    })
    return resposta.ok ? await audio.decodeAudioData(await resposta.arrayBuffer()) : null
  } catch {
    return null
  }
}

/** Cada anúncio toca o sinal e a fala em sequência, sem se sobrepor ao anterior. */
export function anunciarChamada(senhaId: number, sinal: AbortSignal) {
  if (!audioLiberado()) return
  filaDeAnuncios = filaDeAnuncios.then(async () => {
    const audio = contexto
    if (!audio || audio.state !== 'running' || sinal.aborted) return
    const [, buffer] = await Promise.all([
      tocarSinal(audio, sinal),
      carregarNarracao(audio, senhaId, sinal),
    ])
    if (!buffer || sinal.aborted || audio.state !== 'running') return
    const fala = audio.createBufferSource()
    fala.buffer = buffer
    fala.connect(audio.destination)
    fala.start()
    await esperarSom([fala], sinal)
  }).catch(() => undefined)
}
