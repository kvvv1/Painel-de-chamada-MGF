import { expect, type BrowserContext, type Page } from '@playwright/test'

export const CHAVE_TOTEM = process.env.E2E_CHAVE_TOTEM ?? 'totem-demo-0123456789'
export const CHAVE_PAINEL = process.env.E2E_CHAVE_PAINEL ?? 'painel-demo-0123456789'

/** Guarda a chave do dispositivo no aparelho, como após a configuração inicial. */
export async function prepararDispositivo(contexto: BrowserContext, tipo: 'TOTEM' | 'PAINEL', chave: string) {
  await contexto.addInitScript(([t, c]) => localStorage.setItem(`painel.dispositivo.${t}`, c), [tipo, chave])
}

export interface Impressao {
  linguagem: string
  bytes: Buffer
  texto: string
}

/** Simula o agente local de impressão do totem (http://127.0.0.1:9180). */
export async function simularAgente(contexto: BrowserContext, modo: 'ok' | 'falha' | 'offline' = 'ok') {
  const recebidas: Impressao[] = []
  await contexto.route('http://127.0.0.1:9180/**', async (rota) => {
    const cors = {
      'access-control-allow-origin': '*',
      'access-control-allow-headers': 'content-type',
      'access-control-allow-methods': 'GET, POST, OPTIONS',
    }
    if (rota.request().method() === 'OPTIONS') return rota.fulfill({ status: 204, headers: cors })
    if (modo === 'offline') return rota.abort('connectionrefused')
    if (rota.request().url().endsWith('/status')) {
      return rota.fulfill({ status: 200, headers: cors, json: { ok: true, mensagem: 'Zebra simulada' } })
    }
    if (modo === 'falha') {
      return rota.fulfill({ status: 503, headers: cors, json: { ok: false, mensagem: 'Impressora sem papel' } })
    }
    const corpo = rota.request().postDataJSON() as { linguagem: string; dados_base64: string }
    const bytes = Buffer.from(corpo.dados_base64, 'base64')
    recebidas.push({ linguagem: corpo.linguagem, bytes, texto: bytes.toString('latin1') })
    return rota.fulfill({ status: 200, headers: cors, json: { ok: true, mensagem: 'Comprovante enviado à Zebra', confirmado: false } })
  })
  return recebidas
}

export async function entrar(pagina: Page, login: string, senha: string) {
  await pagina.goto('/atendimento')
  await pagina.getByLabel('Usuário').fill(login)
  await pagina.getByLabel('Senha').fill(senha)
  await pagina.getByRole('button', { name: 'Entrar' }).click()
  await expect(pagina.getByText('Fila de espera')).toBeVisible()
}

export async function tirarSenha(pagina: Page, servico: string, nivel: 'Normal' | 'Prioritário') {
  await pagina.getByRole('button', { name: new RegExp(servico) }).click()
  await pagina.getByRole('button', { name: new RegExp(`Atendimento ${nivel.toLowerCase()}`, 'i') }).click()
  const codigo = (await pagina.getByTestId('senha-gerada').textContent())!.trim()
  return codigo
}
