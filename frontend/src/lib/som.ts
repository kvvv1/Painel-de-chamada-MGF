/** Sinal sonoro gerado pelo navegador (sem arquivo de áudio). Requer um toque inicial para liberar o áudio. */
let contexto: AudioContext | null = null

export async function liberarAudio(): Promise<boolean> {
  contexto ??= new AudioContext()
  if (contexto.state === 'suspended') await contexto.resume()
  return contexto.state === 'running'
}

export function audioLiberado() {
  return contexto?.state === 'running'
}

function nota(frequencia: number, inicio: number, duracao: number) {
  if (!contexto) return
  const oscilador = contexto.createOscillator()
  const ganho = contexto.createGain()
  oscilador.type = 'sine'
  oscilador.frequency.value = frequencia
  ganho.gain.setValueAtTime(0.0001, inicio)
  ganho.gain.exponentialRampToValueAtTime(0.6, inicio + 0.02)
  ganho.gain.exponentialRampToValueAtTime(0.0001, inicio + duracao)
  oscilador.connect(ganho).connect(contexto.destination)
  oscilador.start(inicio)
  oscilador.stop(inicio + duracao + 0.05)
}

/** "Dim-dom" em duas notas, repetido duas vezes. */
export function tocarChamada() {
  if (!contexto || contexto.state !== 'running') return
  const t = contexto.currentTime + 0.05
  nota(880, t, 0.6)
  nota(660, t + 0.45, 0.9)
  nota(880, t + 1.5, 0.6)
  nota(660, t + 1.95, 0.9)
}
