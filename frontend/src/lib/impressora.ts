/**
 * Envio do comprovante à impressora. Independe das regras de fila: recebe os bytes já gerados pelo servidor.
 *
 * Modos (Configurações › Impressora):
 * - AGENTE: envia os bytes (CPCL/ESC-POS) ao agente local instalado no totem (http://127.0.0.1:9180).
 * - NAVEGADOR: imprime uma versão em texto pela impressão do navegador (use Chrome com --kiosk-printing).
 * - DESLIGADA: não imprime; a senha aparece apenas na tela.
 *
 * "ok" significa que o comprovante foi ENTREGUE à impressora/agente. Só há confirmação física quando o
 * agente consegue ler o status do equipamento (campo "confirmado").
 */
import { api } from './api'
import type { DadosImpressao } from './tipos'

export interface ResultadoImpressao {
  ok: boolean
  mensagem: string
  confirmado?: boolean
}

async function viaAgente(dados: DadosImpressao): Promise<ResultadoImpressao> {
  const controle = new AbortController()
  const limite = setTimeout(() => controle.abort(), 10000)
  try {
    const resposta = await fetch(`${dados.agente_url.replace(/\/$/, '')}/imprimir`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ linguagem: dados.linguagem, dados_base64: dados.dados_base64 }),
      signal: controle.signal,
    })
    const corpo = (await resposta.json().catch(() => ({}))) as { ok?: boolean; mensagem?: string; confirmado?: boolean }
    if (!resposta.ok || !corpo.ok) {
      return { ok: false, mensagem: corpo.mensagem ?? `Agente de impressão respondeu ${resposta.status}` }
    }
    return { ok: true, mensagem: corpo.mensagem ?? 'Comprovante enviado à impressora', confirmado: corpo.confirmado }
  } catch {
    return { ok: false, mensagem: 'Agente de impressão não respondeu. Verifique se ele está em execução no totem.' }
  } finally {
    clearTimeout(limite)
  }
}

function escaparHtml(texto: string) {
  return texto.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
}

function viaNavegador(dados: DadosImpressao): Promise<ResultadoImpressao> {
  return new Promise((resolve) => {
    const linhas = dados.texto.split('\n')
    const codigoIdx = linhas.findIndex((l, i) => i > 2 && l.trim().length > 0)
    const html = linhas
      .map((linha, i) =>
        i === codigoIdx
          ? `<div class="codigo">${escaparHtml(linha.trim())}</div>`
          : `<div>${escaparHtml(linha) || '&nbsp;'}</div>`,
      )
      .join('')
    const quadro = document.createElement('iframe')
    quadro.setAttribute('aria-hidden', 'true')
    quadro.style.cssText = 'position:fixed;width:0;height:0;border:0;right:0;bottom:0'
    quadro.srcdoc = `<!doctype html><html><head><meta charset="utf-8"><style>
      @page { size: 80mm auto; margin: 2mm 4mm; }
      body { margin: 0; width: 72mm; font: 12px/1.35 ui-monospace, 'DejaVu Sans Mono', monospace; white-space: pre; }
      .codigo { font: 700 44px/1.1 ui-sans-serif, Arial, sans-serif; text-align: center; margin: 4px 0; }
    </style></head><body>${html}</body></html>`
    quadro.onload = () => {
      try {
        quadro.contentWindow?.focus()
        quadro.contentWindow?.print()
        resolve({ ok: true, mensagem: 'Comprovante enviado à impressão do navegador' })
      } catch {
        resolve({ ok: false, mensagem: 'O navegador bloqueou a impressão' })
      } finally {
        setTimeout(() => quadro.remove(), 2000)
      }
    }
    document.body.appendChild(quadro)
  })
}

export async function enviarParaImpressora(dados: DadosImpressao): Promise<ResultadoImpressao> {
  if (dados.modo === 'DESLIGADA') return { ok: false, mensagem: 'Impressão desativada nas configurações' }
  if (dados.modo === 'NAVEGADOR') return viaNavegador(dados)
  return viaAgente(dados)
}

/** Obtém o comprovante (sem gerar nova senha), envia à impressora e registra o resultado no histórico. */
export async function imprimirSenha(senhaId: number, reimpressao = false): Promise<ResultadoImpressao> {
  const dados = await api.get<DadosImpressao>(`/api/senhas/${senhaId}/comprovante`)
  if (dados.modo === 'DESLIGADA') return { ok: false, mensagem: 'Impressão desativada nas configurações' }
  const resultado = await enviarParaImpressora(dados)
  await api
    .post(`/api/senhas/${senhaId}/impressao`, {
      resultado: resultado.ok ? 'ENVIADA' : 'FALHA',
      reimpressao,
      detalhe: resultado.mensagem.slice(0, 200),
    })
    .catch(() => undefined)
  return resultado
}

export async function impressaoDeTeste(): Promise<ResultadoImpressao> {
  const dados = await api.get<DadosImpressao>('/api/configuracao/impressao-teste')
  return enviarParaImpressora(dados)
}

export async function statusDoAgente(url: string): Promise<{ ok: boolean; mensagem: string }> {
  try {
    const resposta = await fetch(`${url.replace(/\/$/, '')}/status`, { signal: AbortSignal.timeout(4000) })
    const corpo = (await resposta.json()) as { ok?: boolean; mensagem?: string }
    return { ok: Boolean(corpo.ok), mensagem: corpo.mensagem ?? '' }
  } catch {
    return { ok: false, mensagem: 'Agente de impressão não encontrado neste computador' }
  }
}
