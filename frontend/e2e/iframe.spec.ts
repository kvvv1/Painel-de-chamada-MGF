/**
 * Integração com o Gestcom: o painel incorporado em iframe, entrada por token assinado (postMessage)
 * e bloqueio por CSP frame-ancestors para origens não autorizadas.
 * Requer a imagem de produção com FRAME_ANCESTORS=self https://gestcom.exemplo.com.br,
 * GESTCOM_ORIGENS=https://gestcom.exemplo.com.br e GESTCOM_SSO_SEGREDO=segredo-gestcom-e2e-0123456789.
 */
import { createHmac } from 'node:crypto'

import { expect, test, type Page } from '@playwright/test'

const APP = process.env.E2E_URL ?? 'http://127.0.0.1:8095'
const SEGREDO = process.env.E2E_GESTCOM_SEGREDO ?? 'segredo-gestcom-e2e-0123456789'
const ORIGEM_GESTCOM = 'https://gestcom.exemplo.com.br'

// O Chrome bloqueia página pública -> 127.0.0.1 (Local Network Access). Em produção o painel tem domínio público;
// aqui, como o servidor de teste está em loopback, a verificação é desligada apenas neste navegador de teste.
test.use({ launchOptions: { args: ['--disable-features=LocalNetworkAccessChecks,PrivateNetworkAccessRespectPreflightResults'] } })

test.skip(!process.env.E2E_IFRAME, 'Defina E2E_IFRAME=1 com a imagem de produção configurada para o Gestcom de teste')

const b64url = (b: Buffer | string) => Buffer.from(b).toString('base64url')

function tokenGestcom(id: string, validadeSegundos = 60) {
  const corpo = b64url(JSON.stringify({ id, nome: 'Operador', exp: Math.floor(Date.now() / 1000) + validadeSegundos }))
  return `${corpo}.${b64url(createHmac('sha256', SEGREDO).update(corpo).digest())}`
}

/** Simula a página do Gestcom: hospeda o iframe e responde ao "pronto" com o token do operador logado. */
async function abrirComoGestcom(pagina: Page, origem: string, token: string, rota = '/atendimento') {
  await pagina.route(`${origem}/**`, (r) =>
    r.fulfill({
      contentType: 'text/html',
      body: `<!doctype html><title>Gestcom</title><h1>Gestcom (simulado)</h1>
        <iframe id="painel" title="Painel de Chamada" src="${APP}${rota}" style="width:1200px;height:700px;border:0"></iframe>
        <script>
          window.addEventListener('message', (e) => {
            if (e.data && e.data.tipo === 'painel-chamada-pronto') {
              e.source.postMessage({ tipo: 'gestcom-token', token: ${JSON.stringify(token)} }, e.origin)
            }
          })
        </script>`,
    }),
  )
  await pagina.goto(`${origem}/menu`)
  return pagina.frameLocator('#painel')
}

test('iframe — entrada automática pelo Gestcom com token assinado e sem barra de navegação duplicada', async ({ page, request }) => {
  // administrador cadastra o operador do Gestcom (ID 6012) como atendente da Sede
  const login = await (await request.post(`${APP}/api/auth/login`, { data: { login: 'admin', senha: 'admin12345' } })).json()
  const h = { Authorization: `Bearer ${login.token}` }
  const unidades = await (await request.get(`${APP}/api/unidades`, { headers: h })).json()
  const usuarios = await (await request.get(`${APP}/api/usuarios`, { headers: h })).json()
  if (!usuarios.some((u: { gestcom_id: string }) => u.gestcom_id === '6012')) {
    const r = await request.post(`${APP}/api/usuarios`, {
      headers: h,
      data: { nome: 'Operador Gestcom', login: 'op.gestcom', perfil: 'ATENDENTE', gestcom_id: '6012', unidade_ids: [unidades[0].id] },
    })
    expect(r.status()).toBe(201)
  }

  const painel = await abrirComoGestcom(page, ORIGEM_GESTCOM, tokenGestcom('6012'))
  await expect(painel.getByText('Fila de espera')).toBeVisible({ timeout: 15000 })
  // dentro do iframe não há menu próprio nem botão Sair: o menu é do Gestcom
  await expect(painel.getByRole('button', { name: 'Sair' })).toHaveCount(0)
  await expect(painel.getByRole('navigation', { name: 'Módulos' })).toHaveCount(0)
  // sem token na URL do iframe
  expect(await page.locator('#painel').getAttribute('src')).not.toContain('token')
})

test('iframe — token expirado, adulterado ou de operador sem acesso não entra', async ({ page }) => {
  for (const token of [tokenGestcom('6012', -10), tokenGestcom('999999'), tokenGestcom('6012').replace(/.$/, 'A')]) {
    const painel = await abrirComoGestcom(page, ORIGEM_GESTCOM, token)
    await expect(painel.getByRole('button', { name: 'Entrar' })).toBeVisible({ timeout: 15000 })
    await expect(painel.getByText('Fila de espera')).toHaveCount(0)
    await page.unroute(`${ORIGEM_GESTCOM}/**`)
  }
})

test('iframe — origem não autorizada é bloqueada por frame-ancestors', async ({ page }) => {
  const painel = await abrirComoGestcom(page, 'https://site-malicioso.example', tokenGestcom('6012'))
  await page.waitForTimeout(2500)
  await expect(painel.getByText('Fila de espera')).toHaveCount(0)
  await expect(painel.getByRole('button', { name: 'Entrar' })).toHaveCount(0)
  const quadro = page.frames().find((f) => f.url().startsWith('chrome-error') || f.url() === 'about:blank' || f.url().startsWith(APP))
  expect(quadro?.url().startsWith(APP) && (await quadro.locator('body').innerText()).includes('Fila de espera')).toBeFalsy()
})

test('iframe — mensagem de outra origem ou de outra janela não injeta token', async ({ page }) => {
  const painel = await abrirComoGestcom(page, ORIGEM_GESTCOM, 'invalido')
  await expect(painel.getByRole('button', { name: 'Entrar' })).toBeVisible({ timeout: 15000 })
  // Um iframe isolado (origem "null") tenta enviar um token válido ao painel.
  await page.evaluate((token) => {
    const intruso = document.createElement('iframe')
    intruso.setAttribute('sandbox', 'allow-scripts')
    intruso.srcdoc = `<script>parent.frames[0].postMessage({tipo:'gestcom-token',token:${JSON.stringify(token)}}, '*')<\/script>`
    document.body.appendChild(intruso)
  }, tokenGestcom('6012'))
  await page.waitForTimeout(2000)
  await expect(painel.getByText('Fila de espera')).toHaveCount(0)
  await expect(painel.getByRole('button', { name: 'Entrar' })).toBeVisible()
})
