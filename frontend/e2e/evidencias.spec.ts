/**
 * Gera as capturas de tela de evidência de cada requisito (229–239) em ../docs/evidencias.
 * Executar com:  E2E_EVIDENCIAS=1 npx playwright test e2e/evidencias.spec.ts
 */
import { execFileSync } from 'node:child_process'
import path from 'node:path'

import { expect, test, type Page } from '@playwright/test'

import { CHAVE_PAINEL, CHAVE_TOTEM, entrar, prepararDispositivo, simularAgente, tirarSenha } from './ajudas'

test.skip(!process.env.E2E_EVIDENCIAS, 'Defina E2E_EVIDENCIAS=1 para gerar as capturas')

const PASTA = path.resolve(import.meta.dirname, '../../docs/evidencias')
const foto = (pagina: Page, nome: string) => pagina.screenshot({ path: path.join(PASTA, `${nome}.png`) })

test('evidências dos requisitos 229 a 239', async ({ browser }) => {
  execFileSync('bash', ['e2e/reiniciar-dados.sh'])

  const admin = await (await browser.newContext({ viewport: { width: 1440, height: 800 } })).newPage()
  await entrar(admin, 'admin', 'admin12345')

  // 229 — serviços por setor e unidade
  await admin.goto('/admin/servicos')
  await expect(admin.getByRole('cell', { name: 'Segunda via de conta' })).toBeVisible()
  await foto(admin, '229-servicos-por-setor-e-unidade')
  // 230 — pontos de atendimento
  await admin.goto('/admin/pontos')
  await expect(admin.getByRole('cell', { name: 'Guichê 01', exact: true })).toBeVisible()
  await foto(admin, '230-pontos-de-atendimento')
  // 237 — sinal sonoro configurável
  await admin.goto('/admin/configuracoes')
  await expect(admin.getByText('Emitir sinal sonoro quando uma senha for chamada')).toBeVisible()
  await foto(admin, '237-configuracao-sinal-sonoro')

  // totem (233, 231, 232, 239)
  const ctxTotem = await browser.newContext({ viewport: { width: 1080, height: 1600 }, hasTouch: true })
  await prepararDispositivo(ctxTotem, 'TOTEM', CHAVE_TOTEM)
  await simularAgente(ctxTotem, 'ok')
  const totem = await ctxTotem.newPage()
  await totem.goto('/totem')
  await expect(totem.getByRole('heading', { name: 'Toque no serviço desejado' })).toBeVisible()
  await foto(totem, '233-totem-escolha-do-servico')
  await totem.getByRole('button', { name: /Segunda via de conta/ }).click()
  await expect(totem.getByRole('heading', { name: 'Escolha o tipo de atendimento' })).toBeVisible()
  await foto(totem, '231-totem-nivel-de-atendimento')
  await totem.getByRole('button', { name: /Atendimento normal/i }).click()
  await expect(totem.getByText('Retire seu comprovante')).toBeVisible()
  await foto(totem, '239-totem-senha-gerada-e-comprovante')
  await totem.getByRole('button', { name: 'Concluir' }).click()
  const sequencia = [await tirarSenha(totem, 'Segunda via de conta', 'Prioritário')]
  await foto(totem, '232-totem-senha-prioritaria')
  await totem.getByRole('button', { name: 'Concluir' }).click()
  for (const [servico, nivel] of [
    ['Ligação nova', 'Normal'], ['Parcelamento de débitos', 'Normal'], ['Religação', 'Prioritário'], ['Certidão de débitos', 'Normal'],
  ] as const) {
    sequencia.push(await tirarSenha(totem, servico, nivel))
    await totem.getByRole('button', { name: 'Concluir' }).click()
  }
  expect(sequencia[0]).toBe('P001') // prioritária independente da normal N001

  // 234/236/238 — atendimento, remoção e painel
  const ctxPainel = await browser.newContext({ viewport: { width: 1920, height: 1080 } })
  await prepararDispositivo(ctxPainel, 'PAINEL', CHAVE_PAINEL)
  const painel = await ctxPainel.newPage()
  await painel.goto('/painel')
  await painel.getByRole('button', { name: /Toque para ativar o som/ }).click()

  const atendente = await (await browser.newContext({ viewport: { width: 1440, height: 800 } })).newPage()
  await entrar(atendente, 'atendente1', 'admin12345')
  await atendente.getByRole('combobox', { name: 'Ponto de atendimento' }).click()
  await atendente.getByRole('option', { name: /Guichê 01/ }).click()
  await expect(atendente.getByRole('cell', { name: 'P001', exact: true })).toBeVisible()
  await foto(atendente, '234-central-fila-e-filtros')

  for (let i = 0; i < 4; i++) {
    await atendente.getByRole('button', { name: 'Chamar próxima' }).click()
    await expect(atendente.getByTestId('senha-no-ponto')).toBeVisible()
    if (i === 0) await foto(atendente, '234-central-chamada-da-proxima')
    if (i === 3) {
      await atendente.getByRole('button', { name: 'Não compareceu' }).click()
      await atendente.getByRole('button', { name: 'Remover', exact: true }).click()
      await expect(atendente.getByRole('button', { name: 'Chamar próxima' })).toBeVisible()
      break
    }
    await atendente.getByRole('button', { name: 'Iniciar atendimento' }).click()
    await atendente.getByRole('button', { name: 'Finalizar atendimento' }).click()
    await expect(atendente.getByRole('button', { name: 'Chamar próxima' })).toBeVisible()
  }
  await atendente.getByRole('button', { name: 'Chamar próxima' }).click()
  await expect(atendente.getByTestId('senha-no-ponto')).toBeVisible()
  await expect(painel.getByRole('list').first().getByRole('listitem')).toHaveCount(3)
  await painel.waitForTimeout(4500) // fim da animação de destaque
  await foto(painel, '238-painel-publico-chamada-e-tres-ultimas')
  await atendente.getByRole('button', { name: 'Iniciar atendimento' }).click()
  await atendente.getByRole('button', { name: 'Finalizar atendimento' }).click()
  await atendente.getByRole('button', { name: 'Chamar próxima' }).waitFor()
  await foto(atendente, '236-central-senha-removida-fora-da-fila')

  // 235 — relatórios
  await admin.goto('/relatorios')
  await expect(admin.getByText('Tempos por senha')).toBeVisible()
  await expect(admin.getByRole('region', { name: 'Tempos por senha' }).getByText('Removida')).toBeVisible()
  await foto(admin, '235-relatorio-de-tempos')
})
