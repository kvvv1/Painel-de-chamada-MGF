# Painel de Chamada — POC SAAE Oliveira (Gestcom)

Sistema de filas, senhas e atendimento presencial para a Prova de Conceito do SAAE de Oliveira/MG
(requisitos **229 a 239** do Anexo VIII), pensado para ser incorporado ao Gestcom por iframe.

Cinco módulos em uma única aplicação (um front-end, um back-end, um banco):

| Rota | Quem usa | Para quê |
|---|---|---|
| `/admin` | Administrador | Unidades, setores, serviços, pontos de atendimento, usuários, totens/painéis e configurações |
| `/atendimento` | Atendente | Fila em tempo real, filtros, chamar, rechamar, iniciar, finalizar, remover, emitir senha no balcão |
| `/totem` | Cidadão (toque) | Escolhe o serviço e o nível; recebe a senha e o comprovante impresso |
| `/painel` | TV da recepção | Chamada atual, três últimas, sinal sonoro e narração |
| `/relatorios` | Administrador | Indicadores e tempos por etapa, exportação CSV |

Estado do projeto e conformidade: [docs/PROGRESS.md](docs/PROGRESS.md) · [docs/POC-CHECKLIST.md](docs/POC-CHECKLIST.md).

## Executar em desenvolvimento

Pré-requisitos: Docker com Compose e Node.js 20.19+ ou 22.12+.

```bash
docker compose -f docker-compose.dev.yml up -d          # Postgres (5440) + API com recarga (8090) + dados de demonstração
cd frontend && npm ci && npm run dev                     # http://127.0.0.1:5173 (proxy para a API)
```

Dados de demonstração (somente desenvolvimento, em `.env.dev`):

| O quê | Valor |
|---|---|
| Administrador | `admin` / `admin12345` |
| Atendentes | `atendente1` e `atendente2` / `admin12345` |
| Chave do totem | `totem-demo-0123456789` (informar uma vez em `/totem`) |
| Chave do painel | `painel-demo-0123456789` (informar uma vez em `/painel`) |

## Testes

```bash
docker compose -f docker-compose.dev.yml run --rm --no-deps api pytest -q      # 53 testes de back-end (Postgres real)
python3 -m unittest discover -s agente-impressao/tests                         # 10 testes do agente de impressão
cd frontend && npm run e2e                                                     # 7 testes de ponta a ponta (Playwright)
```

Os e2e usam a API de desenvolvimento e limpam senhas/eventos a cada teste. Contra uma imagem de produção:
`E2E_URL=... E2E_COMPOSE="-p projeto" E2E_CHAVE_TOTEM=... E2E_CHAVE_PAINEL=...`. Os testes de iframe
(`E2E_IFRAME=1`) exigem a imagem configurada para o Gestcom de teste (ver cabeçalho de `frontend/e2e/iframe.spec.ts`).
As capturas de evidência são geradas com `E2E_EVIDENCIAS=1 npx playwright test e2e/evidencias.spec.ts`.

## Implantação (homologação/produção)

```bash
cp .env.example .env     # preencha POSTGRES_SENHA, JWT_SEGREDO, ADMIN_SENHA_INICIAL, FRAME_ANCESTORS
docker compose up -d --build
```

Uma imagem (front compilado + API) e um PostgreSQL com volume persistente; as migrações rodam na inicialização.
Coloque um proxy HTTPS na frente (necessário para áudio, tela cheia e `postMessage` com o Gestcom). **Nenhum deploy
é feito sem autorização.** Detalhes em [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Impressora (Zebra ZQ220 Plus)

O comprovante é gerado pelo servidor (CPCL ou ESC/POS) e entregue por um **agente local** instalado no computador
do totem. A impressão física **ainda não foi homologada**: ver [docs/PRINTER.md](docs/PRINTER.md).

Para validar as telas e o som, siga o [roteiro da POC](docs/POC-DEMO.md).
No painel da TV, habilite o áudio com um toque. O sinal breve vem antes da fala.

## Estrutura

```
backend/            API FastAPI (cadastros, senhas, tempo real, relatórios, impressão), migrações Alembic, testes
frontend/           React + TypeScript + Vite + Tailwind + shadcn/ui; testes e2e em frontend/e2e
agente-impressao/   serviço local do totem (+ sonda de impressão) — só biblioteca padrão do Python
docs/               arquitetura, checklist, roteiro da demonstração, impressora, progresso, evidências
```
