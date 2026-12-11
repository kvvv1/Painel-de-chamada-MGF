/** Cliente HTTP da API. O token fica em memória/sessionStorage e vai no cabeçalho, nunca na URL. */

export class ErroApi extends Error {
  status: number
  constructor(status: number, mensagem: string) {
    super(mensagem)
    this.status = status
  }
}

let token: string | null = null
let aoExpirar: (() => void) | null = null

export function definirToken(novo: string | null) {
  token = novo
}

export function obterToken() {
  return token
}

export function quandoSessaoExpirar(callback: (() => void) | null) {
  aoExpirar = callback
}

function mensagemDeErro(corpo: unknown, status: number): string {
  if (corpo && typeof corpo === 'object' && 'detail' in corpo) {
    const detalhe = (corpo as { detail: unknown }).detail
    if (typeof detalhe === 'string') return detalhe
    if (Array.isArray(detalhe) && detalhe.length) {
      const primeiro = detalhe[0] as { msg?: string; loc?: unknown[] }
      const campo = Array.isArray(primeiro.loc) ? primeiro.loc[primeiro.loc.length - 1] : ''
      return `Dados inválidos${campo ? ` (${String(campo)})` : ''}: ${primeiro.msg ?? ''}`
    }
  }
  if (status === 0) return 'Sem comunicação com o servidor'
  return `Erro ${status}`
}

export type Parametros = Record<string, string | number | boolean | null | undefined | (string | number)[]>

export function montarUrl(caminho: string, parametros?: Parametros) {
  const busca = new URLSearchParams()
  for (const [chave, valor] of Object.entries(parametros ?? {})) {
    if (valor === null || valor === undefined || valor === '') continue
    if (Array.isArray(valor)) valor.forEach((v) => busca.append(chave, String(v)))
    else busca.append(chave, String(valor))
  }
  const consulta = busca.toString()
  return consulta ? `${caminho}?${consulta}` : caminho
}

export async function requisitar<T>(
  metodo: string,
  caminho: string,
  opcoes: { corpo?: unknown; parametros?: Parametros; semToken?: boolean } = {},
): Promise<T> {
  const cabecalhos: Record<string, string> = {}
  if (opcoes.corpo !== undefined) cabecalhos['Content-Type'] = 'application/json'
  if (token && !opcoes.semToken) cabecalhos.Authorization = `Bearer ${token}`
  let resposta: Response
  try {
    resposta = await fetch(montarUrl(caminho, opcoes.parametros), {
      method: metodo,
      headers: cabecalhos,
      body: opcoes.corpo !== undefined ? JSON.stringify(opcoes.corpo) : undefined,
    })
  } catch {
    throw new ErroApi(0, 'Sem comunicação com o servidor')
  }
  const texto = await resposta.text()
  const corpo = texto ? (() => { try { return JSON.parse(texto) } catch { return texto } })() : null
  if (!resposta.ok) {
    if (resposta.status === 401 && !opcoes.semToken) aoExpirar?.()
    throw new ErroApi(resposta.status, mensagemDeErro(corpo, resposta.status))
  }
  return corpo as T
}

export const api = {
  get: <T>(caminho: string, parametros?: Parametros) => requisitar<T>('GET', caminho, { parametros }),
  post: <T>(caminho: string, corpo?: unknown) => requisitar<T>('POST', caminho, { corpo: corpo ?? {} }),
  put: <T>(caminho: string, corpo: unknown) => requisitar<T>('PUT', caminho, { corpo }),
}

export async function baixarArquivo(caminho: string, parametros: Parametros, nomePadrao: string) {
  const resposta = await fetch(montarUrl(caminho, parametros), {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  })
  if (!resposta.ok) throw new ErroApi(resposta.status, 'Não foi possível gerar o arquivo')
  const blob = await resposta.blob()
  const nome = /filename="([^"]+)"/.exec(resposta.headers.get('content-disposition') ?? '')?.[1] ?? nomePadrao
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = nome
  link.click()
  URL.revokeObjectURL(url)
}
