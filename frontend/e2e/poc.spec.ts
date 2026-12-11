/**
 * Roteiro da POC (requisitos 229 a 239), executado de ponta a ponta com navegador real:
 * totem (toque), central de atendimento, painel público em tempo real, relatórios e cadastros.
 */
import { execFileSync } from 'node:child_process'

import { expect, test } from '@playwright/test'

import { CHAVE_PAINEL, CHAVE_TOTEM, entrar, prepararDispositivo, simularAgente, tirarSenha } from './ajudas'

test.describe.configure({ mode: 'serial' })

// Cada teste começa com a fila e as sequências zeradas (os cadastros são preservados).
test.beforeEach(() => {
  execFileSync('bash', ['e2e/reiniciar-dados.sh'])
})

test('229/230 — admin cadastra unidade, setor, serviço e ponto; o serviço aparece no totem da unidade', async ({ page, browser }) => {
  await entrar(page, 'admin', 'admin12345')
  const sufixo = Date.now().toString().slice(-5)

  await page.goto('/admin/unidades')
  await page.getByRole('button', { name: 'Novo' }).click()
  await page.getByLabel('Código *').fill(`UN${sufixo}`)
  await page.getByLabel('Nome *').fill(`Posto ${sufixo}`)
  await page.getByRole('button', { name: 'Salvar' }).click()
  await expect(page.getByRole('cell', { name: `Posto ${sufixo}` })).toBeVisible()

  await page.goto('/admin/setores')
  await page.getByRole('button', { name: 'Novo' }).click()
  await page.getByLabel('Unidade *').click()
  await page.getByRole('option', { name: `Posto ${sufixo}` }).click()
  await page.getByLabel('Código *').fill('ATD')
  await page.getByLabel('Nome *').fill(`Atendimento ${sufixo}`)
  await page.getByRole('button', { name: 'Salvar' }).click()
  await expect(page.getByRole('cell', { name: `Atendimento ${sufixo}` })).toBeVisible()

  await page.goto('/admin/servicos')
  await page.getByRole('button', { name: 'Novo' }).click()
  await page.getByLabel('Código *').fill(`SV${sufixo}`)
  await page.getByLabel('Nome *').fill(`Serviço do posto ${sufixo}`)
  await page.getByRole('checkbox', { name: new RegExp(`Posto ${sufixo} › Atendimento ${sufixo}`) }).click()
  await page.getByRole('button', { name: 'Salvar' }).click()
  await expect(page.getByRole('cell', { name: `Serviço do posto ${sufixo}` })).toBeVisible()

  await page.goto('/admin/pontos')
  await page.getByRole('button', { name: 'Novo' }).click()
  await page.getByLabel('Setor *').click()
  await page.getByRole('option', { name: new RegExp(`Posto ${sufixo} › Atendimento ${sufixo}`) }).click()
  await page.getByLabel('Código *').fill(`M${sufixo}`)
  await page.getByLabel('Nome exibido no painel *').fill(`Mesa ${sufixo}`)
  await page.getByRole('button', { name: 'Salvar' }).click()
  await expect(page.getByRole('cell', { name: `Mesa ${sufixo}`, exact: true })).toBeVisible()

  // O totem da Sede (demo) NÃO mostra o serviço do outro posto
  const contexto = await browser.newContext()
  await prepararDispositivo(contexto, 'TOTEM', CHAVE_TOTEM)
  const totem = await contexto.newPage()
  await totem.goto('/totem')
  await expect(totem.getByRole('button', { name: /Segunda via de conta/ })).toBeVisible()
  await expect(totem.getByRole('button', { name: new RegExp(`Serviço do posto ${sufixo}`) })).toHaveCount(0)
  await contexto.close()
})

test('231/232/233/239 — totem emite senhas normal e prioritária com sequências independentes e imprime em CPCL', async ({ browser }) => {
  const contexto = await browser.newContext({ viewport: { width: 1080, height: 1920 }, hasTouch: true })
  await prepararDispositivo(contexto, 'TOTEM', CHAVE_TOTEM)
  const impressoes = await simularAgente(contexto, 'ok')
  const totem = await contexto.newPage()
  await totem.goto('/totem')

  await expect(totem.getByRole('heading', { name: 'Toque no serviço desejado' })).toBeVisible()
  const n1 = await tirarSenha(totem, 'Segunda via de conta', 'Normal')
  await expect(totem.getByText('Retire seu comprovante')).toBeVisible()
  await totem.getByRole('button', { name: 'Concluir' }).click()
  const p1 = await tirarSenha(totem, 'Segunda via de conta', 'Prioritário')
  await totem.getByRole('button', { name: 'Concluir' }).click()
  const n2 = await tirarSenha(totem, 'Ligação nova', 'Normal')
  await totem.getByRole('button', { name: 'Concluir' }).click()

  expect(n1).toMatch(/^N\d{3}$/)
  expect(p1).toMatch(/^P\d{3}$/)
  const num = (c: string) => Number(c.slice(1))
  expect(num(n2)).toBe(num(n1) + 1) // normais seguem a própria sequência
  expect(num(p1)).toBe(1) // prioritária começa em 001, independente das normais

  expect(impressoes).toHaveLength(3)
  expect(impressoes[0].linguagem).toBe('CPCL')
  expect(impressoes[0].texto).toContain('PRINT')
  expect(impressoes[0].texto).toContain(n1)
  expect(impressoes[1].texto).toContain(p1)
  expect(impressoes[1].bytes.includes(Buffer.from('PRIORIT\xC1RIO', 'latin1')) || impressoes[1].texto.includes('PRIORIT')).toBeTruthy()
  await contexto.close()
})

test('239 — falha de impressão preserva a senha e permite tentar novamente sem gerar outra', async ({ browser }) => {
  const contexto = await browser.newContext({ viewport: { width: 1080, height: 1920 }, hasTouch: true })
  await prepararDispositivo(contexto, 'TOTEM', CHAVE_TOTEM)
  await simularAgente(contexto, 'offline')
  const totem = await contexto.newPage()
  await totem.goto('/totem')
  const codigo = await tirarSenha(totem, 'Religação', 'Normal')
  await expect(totem.getByText('Não foi possível imprimir o comprovante.')).toBeVisible()
  await expect(totem.getByText('Sua senha está garantida')).toBeVisible()
  await expect(totem.getByTestId('senha-gerada')).toHaveText(codigo)

  // impressora volta: reimpressão com a MESMA senha
  await contexto.unroute('http://127.0.0.1:9180/**')
  const impressoes = await simularAgente(contexto, 'ok')
  await totem.getByRole('button', { name: 'Tentar imprimir novamente' }).click()
  await expect(totem.getByText('Retire seu comprovante')).toBeVisible()
  await expect(totem.getByTestId('senha-gerada')).toHaveText(codigo)
  expect(impressoes).toHaveLength(1)
  expect(impressoes[0].texto).toContain(codigo)
  await contexto.close()
})

test('233/234/236/237/238 — atendente chama com filtros, painel atualiza em tempo real e mostra as 3 últimas', async ({ browser }) => {
  const ctxTotem = await browser.newContext({ viewport: { width: 1080, height: 1920 }, hasTouch: true })
  await prepararDispositivo(ctxTotem, 'TOTEM', CHAVE_TOTEM)
  await simularAgente(ctxTotem, 'ok')
  const totem = await ctxTotem.newPage()
  await totem.goto('/totem')

  const ctxPainel = await browser.newContext({ viewport: { width: 1920, height: 1080 } })
  await prepararDispositivo(ctxPainel, 'PAINEL', CHAVE_PAINEL)
  const painel = await ctxPainel.newPage()
  await painel.addInitScript(() => {
    let notasEncerradas = 0
    const iniciarNota = OscillatorNode.prototype.start
    OscillatorNode.prototype.start = function (...argumentos) {
      this.addEventListener('ended', () => { notasEncerradas += 1 }, { once: true })
      iniciarNota.apply(this, argumentos)
    }
    const iniciarFala = AudioBufferSourceNode.prototype.start
    AudioBufferSourceNode.prototype.start = function (...argumentos) {
      document.body.dataset.notasAoNarrar = String(notasEncerradas)
      document.body.dataset.duracaoNarracao = String(this.buffer?.duration ?? 0)
      iniciarFala.apply(this, argumentos)
    }
  })
  await painel.goto('/painel')
  await painel.getByRole('button', { name: /Toque para ativar o som/ }).click()
  await expect(painel.getByText('Som ativo')).toBeVisible()
  await expect(painel.getByText('Atualização automática ativa')).toBeVisible()

  const ctxAtendente = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const atendente = await ctxAtendente.newPage()
  await entrar(atendente, 'atendente1', 'admin12345')

  // fila: 4 senhas — N, P (comercial) e uma financeira
  const emitidas: string[] = []
  for (const [servico, nivel] of [
    ['Segunda via de conta', 'Normal'],
    ['Segunda via de conta', 'Prioritário'],
    ['Parcelamento de débitos', 'Normal'],
    ['Ligação nova', 'Normal'],
  ] as const) {
    emitidas.push(await tirarSenha(totem, servico, nivel))
    await totem.getByRole('button', { name: 'Concluir' }).click()
  }
  const [, prioritaria, financeira] = emitidas

  // A fila recebe senhas sem recarregar e oferece o seletor quando falta um guichê.
  await expect(atendente.getByRole('cell', { name: prioritaria, exact: true })).toBeVisible()
  const chamarNaFila = atendente.getByRole('row').filter({ hasText: prioritaria }).getByRole('button', { name: 'Chamar', exact: true })
  await expect(chamarNaFila).toBeDisabled()
  await atendente.getByRole('button', { name: 'Selecionar guichê' }).click()
  await atendente.getByRole('option', { name: /Guichê 01/ }).click()
  await expect(atendente.getByRole('combobox', { name: 'Ponto de atendimento' })).toHaveText(/Guichê 01/)
  await expect(chamarNaFila).toBeEnabled()

  // filtro por setor financeiro: só a senha do parcelamento
  await atendente.getByRole('combobox', { name: 'Setor' }).click()
  await atendente.getByRole('option', { name: 'Financeiro' }).click()
  await expect(atendente.getByRole('cell', { name: financeira, exact: true })).toBeVisible()
  await expect(atendente.getByRole('cell', { name: prioritaria, exact: true })).toHaveCount(0)

  await atendente.getByRole('button', { name: 'Chamar próxima' }).click()
  await expect(atendente.getByTestId('senha-no-ponto')).toHaveText(financeira)
  await expect(painel.getByTestId('senha-atual')).toHaveText(financeira)
  await expect(painel.getByText('Guichê 01').first()).toBeVisible()
  await expect(painel.locator('body')).toHaveAttribute('data-notas-ao-narrar', '2')
  await expect(painel.locator('body')).toHaveAttribute('data-duracao-narracao', /^[1-9]/)

  await atendente.getByRole('button', { name: 'Iniciar atendimento' }).click()
  await atendente.getByRole('button', { name: 'Finalizar atendimento' }).click()
  await expect(atendente.getByRole('button', { name: 'Chamar próxima' })).toBeVisible()

  // sem filtro: prioritário vem antes dos normais
  await atendente.getByRole('combobox', { name: 'Setor' }).click()
  await atendente.getByRole('option', { name: 'Todos os setores' }).click()
  await atendente.getByRole('button', { name: 'Chamar próxima' }).click()
  await expect(atendente.getByTestId('senha-no-ponto')).toHaveText(prioritaria)
  await expect(painel.getByTestId('senha-atual')).toHaveText(prioritaria)

  // não compareceu: removida, painel/fila seguem, guichê liberado
  await atendente.getByRole('button', { name: 'Não compareceu' }).click()
  await atendente.getByRole('button', { name: 'Remover', exact: true }).click()
  await expect(atendente.getByText(`Senha ${prioritaria} removida`).first()).toBeVisible()

  // mais duas chamadas para preencher o histórico: atual + 3 últimas com serviço, nível e local
  for (let i = 0; i < 2; i++) {
    await atendente.getByRole('button', { name: 'Chamar próxima' }).click()
    await expect(atendente.getByTestId('senha-no-ponto')).toBeVisible()
    await atendente.getByRole('button', { name: 'Iniciar atendimento' }).click()
    await atendente.getByRole('button', { name: 'Finalizar atendimento' }).click()
    await expect(atendente.getByRole('button', { name: 'Chamar próxima' })).toBeVisible()
  }
  const historico = painel.getByRole('list').first().getByRole('listitem')
  await expect(historico).toHaveCount(3)
  for (const item of await historico.all()) {
    await expect(item).toContainText(/Guichê 01/)
    await expect(item).toContainText(/Normal|Prioritário/)
    await expect(item).toContainText(/Segunda via|Parcelamento|Ligação|Religação|Troca|Certidão/)
  }
  // recarregar o painel recupera o histórico do servidor
  await painel.reload()
  await expect(painel.getByRole('list').first().getByRole('listitem')).toHaveCount(3)

  await ctxTotem.close()
  await ctxPainel.close()
  await ctxAtendente.close()
})

test('237 — administrador desativa o sinal sonoro; o painel informa', async ({ browser }) => {
  const ctx = await browser.newContext()
  const admin = await ctx.newPage()
  await entrar(admin, 'admin', 'admin12345')
  await admin.goto('/admin/configuracoes')
  const interruptor = admin.getByRole('switch', { name: /Emitir sinal sonoro quando uma senha for chamada/ })
  await interruptor.click()
  await admin.getByRole('button', { name: 'Salvar configurações' }).click()
  await expect(admin.getByText('Configurações salvas')).toBeVisible()

  const ctxPainel = await browser.newContext()
  await prepararDispositivo(ctxPainel, 'PAINEL', CHAVE_PAINEL)
  const painel = await ctxPainel.newPage()
  await painel.goto('/painel')
  await expect(painel.getByText('Sinal sonoro desativado pelo administrador')).toBeVisible()

  await interruptor.click()
  await admin.getByRole('button', { name: 'Salvar configurações' }).click()
  await expect(admin.getByText('Configurações salvas').first()).toBeVisible()
  await ctx.close()
  await ctxPainel.close()
})

test('235 — relatório mostra indicadores e tempos por etapa a partir do banco', async ({ page, request }) => {
  // Prepara o atendimento pela API: 2 finalizadas (normal e prioritária), 1 removida e 1 aguardando.
  const entrarApi = async (caminho: string, corpo: object) => ((await (await request.post(caminho, { data: corpo })).json()) as { token: string }).token
  const totem = { Authorization: `Bearer ${await entrarApi('/api/auth/dispositivo', { chave: CHAVE_TOTEM })}` }
  const atendente = { Authorization: `Bearer ${await entrarApi('/api/auth/login', { login: 'atendente1', senha: 'admin12345' })}` }
  const pontos = (await (await request.get('/api/pontos', { headers: atendente })).json()) as { id: number; codigo: string }[]
  const guiche = pontos.find((p) => p.codigo === 'G01')!.id
  const oferta = ((await (await request.get('/api/totem/inicio', { headers: totem })).json()) as { ofertas: { oferta_id: number }[] }).ofertas[0].oferta_id
  const emitir = async (nivel: string) =>
    ((await (await request.post('/api/senhas', { headers: totem, data: { oferta_id: oferta, nivel } })).json()) as { id: number }).id
  const [a, b, c] = [await emitir('N'), await emitir('P'), await emitir('N')]
  await emitir('N') // permanece aguardando
  for (const id of [b, a]) {
    await request.post(`/api/senhas/${id}/chamar`, { headers: atendente, data: { ponto_id: guiche } })
    await request.post(`/api/senhas/${id}/iniciar`, { headers: atendente, data: { ponto_id: guiche } })
    await request.post(`/api/senhas/${id}/finalizar`, { headers: atendente, data: { ponto_id: guiche } })
  }
  await request.post(`/api/senhas/${c}/remover`, { headers: atendente, data: { motivo: 'Desistiu do atendimento' } })

  await entrar(page, 'admin', 'admin12345')
  await page.goto('/relatorios')
  await expect(page.getByText('Senhas emitidas')).toBeVisible()
  await expect(page.getByText('Tempos por senha')).toBeVisible()
  const detalhe = page.getByRole('region', { name: 'Tempos por senha' })
  await expect(detalhe.locator('tbody tr')).toHaveCount(4)
  await expect(detalhe.getByRole('columnheader', { name: 'Chamada→início' })).toBeVisible()
  await expect(detalhe.getByText('Removida')).toHaveCount(1)
  await expect(detalhe.getByText('Finalizada')).toHaveCount(2)
  await expect(detalhe.getByText('Aguardando')).toHaveCount(1)
  const baixa = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Exportar CSV' }).click()
  expect((await baixa).suggestedFilename()).toMatch(/^relatorio-atendimento-.*\.csv$/)
})

test('permissões — atendente não acessa cadastros nem relatórios', async ({ page }) => {
  await entrar(page, 'atendente1', 'admin12345')
  await page.goto('/admin')
  await expect(page).toHaveURL(/\/atendimento$/)
  await page.goto('/relatorios')
  await expect(page).toHaveURL(/\/atendimento$/)
  await expect(page.getByRole('link', { name: 'Cadastros' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Sair' })).toBeVisible()
})
