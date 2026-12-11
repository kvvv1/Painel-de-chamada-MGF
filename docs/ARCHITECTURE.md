# Arquitetura e decisões técnicas

## Visão geral

Monólito modular: **um** container de aplicação (FastAPI serve a API, o WebSocket e o front React compilado) e **um**
PostgreSQL. Sem nginx interno, sem Redis, sem filas. O front e a API compartilham a mesma origem, o que elimina CORS e
simplifica o iframe, o WebSocket e a CSP.

```
 navegadores ──HTTPS──► proxy ──► app (FastAPI, 1 worker) ──► PostgreSQL
 totem (PC) ──► agente local (127.0.0.1:9180) ──► Zebra ZQ220 Plus (USB/Bluetooth)
```

Um único worker do uvicorn é intencional: o hub de eventos em tempo real é em memória. Para escalar horizontalmente
seria preciso trocá-lo por `LISTEN/NOTIFY` do Postgres (sem Redis). Não é necessário para a POC.

## Modelo de dados (migração `0001_inicial`)

| Tabela | Observações |
|---|---|
| `unidade`, `setor` | `setor` único por (unidade, código) |
| `servico` + `setor_servico` | O serviço é um catálogo; a **oferta** (serviço × setor) define em que unidade/setor ele é atendido. Um serviço é reutilizado em vários setores/unidades sem duplicar (req. 229) |
| `ponto_atendimento` | Guichê, ligado ao setor (e, por ele, à unidade); `emite_som` por ponto (req. 230/237) |
| `usuario`, `usuario_unidade` | Perfis `ADMIN` e `ATENDENTE`; atendente só opera as unidades vinculadas; `gestcom_id` para o login pelo Gestcom |
| `dispositivo` | Totem ou painel, com chave própria (somente o hash é guardado) |
| `sequencia_senha` | PK (unidade, data, nível) + último número; incrementada por upsert atômico |
| `senha` | Estado, horários (emissão, 1ª chamada, última chamada, início, fim, remoção), guichê, atendente, motivo; únicos: (unidade, data, nível, número) e `chave_idempotencia` |
| `evento_senha` | Histórico imutável (EMITIDA, CHAMADA, RECHAMADA, INICIADA, FINALIZADA, REMOVIDA, IMPRESSAO_ENVIADA, REIMPRESSAO_ENVIADA, FALHA_IMPRESSAO) |
| `configuracao` | Linha única, colunas tipadas (som, prefixos, dígitos, impressora, textos do comprovante) |

Datas em `timestamptz` (UTC); exibição e "dia" das sequências em **America/Sao_Paulo**.

## Regras de negócio e decisões a validar

1. **Sequências**: independentes por **unidade, dia e nível** (`N001…`, `P001…`), reiniciam a cada dia. Adequada para
   atendimento presencial diário; se o SAAE preferir sequência contínua, basta alterar a chave de `sequencia_senha`.
2. **Prioridade (req. 231)**: *prioridade absoluta* — o prioritário é sempre chamado antes do normal; dentro de cada nível,
   por ordem de emissão. Não foi criada proporção ou alternância. **Proposta a aprovar** (ver pendências em PROGRESS.md);
   há um único ponto de código (`_ordem_fila`) para ajustar.
3. **Um atendimento por ponto**: um guichê só chama outra senha depois de finalizar ou remover a atual.
4. **Concorrência**: número da senha = upsert atômico; chamar próxima = `SELECT … FOR UPDATE SKIP LOCKED`; demais transições
   travam a senha e conferem o estado. Testado com 40 emissões e 2 chamadas simultâneas.
5. **Emissão idempotente**: o totem envia uma chave por toque; repetir a requisição devolve a mesma senha.
6. **Remoção** nunca apaga: status `REMOVIDA` + responsável, horário e motivo; sai da fila e permanece nos relatórios.
7. **Rechamada** não cria senha; registra evento e atualiza o painel; o som respeita a configuração.
8. **Painel**: lê do banco a chamada atual e as 3 anteriores do dia (recarregar ou reconectar não perde histórico).

### Relatórios (req. 235)

| Tempo | Fórmula |
|---|---|
| Espera | primeira chamada − emissão |
| Chamada → início | início do atendimento − primeira chamada |
| Atendimento | finalização − início |
| Total | finalização − emissão |

Cada tempo só existe quando os dois horários existem; as médias usam apenas as senhas em que a etapa ocorreu (removidas e
em aberto não distorcem). Período pela data de emissão, no horário de Brasília.

## Tempo real

`/ws`: o token é enviado na **primeira mensagem** (nunca na URL); o servidor só entrega eventos da unidade do usuário/
dispositivo. Eventos: `fila_alterada` e `chamada` (com `som`). Reconexão automática com espera crescente (1–30 s), ping a
cada 20 s e recarga do estado via API a cada (re)conexão. O som é gerado no navegador (Web Audio) e exige um toque inicial.

## Segurança

- Autenticação por JWT (usuário 12 h; dispositivo 30 dias, renovado pela chave). Perfis e unidades verificados no servidor.
- Totem só emite e consulta o próprio comprovante; painel só lê o estado da sua unidade.
- CSP restritiva e `frame-ancestors` configurável (`FRAME_ANCESTORS`); `X-Content-Type-Options`, `Referrer-Policy`.
- Senhas com bcrypt; chaves de dispositivo guardadas como SHA-256; sem credenciais fixas no código.
- SQL via SQLAlchemy (parametrizado); React escapa a saída (sem `dangerouslySetInnerHTML`).
- Nenhum dado pessoal de cidadão é coletado.

## Integração com o Gestcom (iframe)

- Rotas internas (`/atendimento`, `/admin`, `/relatorios`) aceitam iframe **somente** dos domínios em `FRAME_ANCESTORS`.
  Dentro do iframe, a barra de navegação do painel é omitida (o menu é do Gestcom).
- Entrada automática: o painel avisa o Gestcom (`postMessage` `painel-chamada-pronto`, apenas para as origens de
  `GESTCOM_ORIGENS`); o Gestcom responde com `{ tipo: "gestcom-token", token }`. O painel só aceita a mensagem se vier da
  janela pai **e** de uma origem autorizada.
- Token: `base64url(JSON{id, nome, exp}) + "." + base64url(HMAC-SHA256(segredo, parte1))`, segredo em `GESTCOM_SSO_SEGREDO`,
  validade curta (recomendado 60 s). O `id` precisa corresponder ao "ID do operador no Gestcom" do usuário cadastrado.
- A sessão fica em `sessionStorage` e o token vai por cabeçalho `Authorization` — sem cookies entre origens.
- **Não** usamos o formato Base64 sem assinatura do Gestcom atual nem token em parâmetro de URL. A definição final depende do
  responsável pelo Gestcom (pendência no PROGRESS.md).
- `totem` e `painel` têm rotas próprias, abertas fora do iframe, com chave de dispositivo.

## Identidade visual

Tema neutro e corporativo em tokens CSS (`frontend/src/index.css`): cores, raio, fonte (Inter), estados de domínio
(prioritário, normal, sucesso, aviso). **Provisório**: será alinhado ao Gestcom quando recebermos as referências visuais.
Totem e painel têm interfaces próprias (alto contraste, botões grandes, legibilidade à distância).

## Migrações e dados iniciais

Alembic (`backend/migrations`), executado na inicialização do container. O administrador inicial e os dados de demonstração
(`CARREGAR_DEMO=true`: unidade Sede, 2 setores, 6 serviços, 3 guichês, 2 atendentes, totem e painel) são criados apenas em
banco vazio, via variáveis de ambiente.
