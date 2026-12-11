const FUSO = 'America/Sao_Paulo'

const fmtHora = new Intl.DateTimeFormat('pt-BR', { timeZone: FUSO, hour: '2-digit', minute: '2-digit' })
const fmtHoraSeg = new Intl.DateTimeFormat('pt-BR', {
  timeZone: FUSO, hour: '2-digit', minute: '2-digit', second: '2-digit',
})
const fmtDataHora = new Intl.DateTimeFormat('pt-BR', {
  timeZone: FUSO, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit',
})
const fmtData = new Intl.DateTimeFormat('pt-BR', { timeZone: FUSO, day: '2-digit', month: '2-digit', year: 'numeric' })

export const hora = (iso: string | null | undefined) => (iso ? fmtHora.format(new Date(iso)) : '—')
export const horaSegundos = (iso: string | null | undefined) => (iso ? fmtHoraSeg.format(new Date(iso)) : '—')
export const dataHora = (iso: string | null | undefined) => (iso ? fmtDataHora.format(new Date(iso)) : '—')
export const data = (d: Date) => fmtData.format(d)

/** Data de hoje (AAAA-MM-DD) no fuso de São Paulo. */
export function hojeIso() {
  const partes = new Intl.DateTimeFormat('en-CA', { timeZone: FUSO }).format(new Date())
  return partes
}

/** Duração em segundos -> "1h 05min", "12min 30s", "45s". */
export function duracao(segundos: number | null | undefined) {
  if (segundos === null || segundos === undefined) return '—'
  const total = Math.max(0, Math.round(segundos))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  if (h) return `${h}h ${String(m).padStart(2, '0')}min`
  if (m) return `${m}min ${String(s).padStart(2, '0')}s`
  return `${s}s`
}

export function minutosDesde(iso: string, agora = Date.now()) {
  return Math.max(0, Math.floor((agora - new Date(iso).getTime()) / 60000))
}
