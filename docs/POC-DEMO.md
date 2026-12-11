# Roteiro de demonstração da POC — requisitos 229 a 239 (na ordem oficial)

## Preparação (antes da sessão)
- Ambiente: `docker compose up -d --build` com `CARREGAR_DEMO=true` (ou `docker-compose.dev.yml`), atrás de HTTPS se possível.
- Dados já cadastrados (demo): unidade **Sede**; setores **Atendimento Comercial** e **Financeiro**; serviços Segunda via de conta,
  Ligação nova, Troca de titularidade, Religação (Comercial), Parcelamento de débitos e Certidão de débitos (Financeiro);
  guichês **01**, **02** (Comercial) e **03** (Financeiro); atendentes `atendente1`/`atendente2`; administrador.
- Equipamentos próprios (item f do Anexo): notebook do totem com a **Zebra ZQ220 Plus** e o agente em execução (PRINTER.md §3),
  TV/monitor com `/painel` já pareado (som ativado com um toque) e um notebook para o atendente. Limpar o dia: banco sem senhas.
- Janelas abertas: `/admin` (admin), `/atendimento` (atendente1, Guichê 01), `/atendimento` (atendente2, Guichê 03), `/totem`, `/painel`, `/relatorios`.
- Gravar a tela (vídeo de evidência) e tirar capturas a cada requisito.

## Sequência

| Req. | O que demonstrar | Onde | Procedimento | Resultado esperado |
|---|---|---|---|---|
| **229** | Cadastro de serviço por setor e unidade | `/admin` | Criar unidade "Posto Centro"; setor "Atendimento"; serviço "Consulta de consumo" marcando o setor; abrir o totem da Sede e do Posto (ou mostrar a coluna "Oferecido em") | O serviço aparece só onde foi ofertado; mesmo serviço pode ser ofertado em outro setor sem duplicar |
| **230** | Ponto de atendimento no monitor | `/admin/pontos`, `/painel` | Criar "Guichê 04"; chamar uma senha por ele | O painel exibe "Guichê 04" |
| **231** | Normal e prioritário | `/totem`, `/atendimento` | Emitir 2 normais e 1 prioritária; abrir a fila | Prioritária aparece e é chamada primeiro |
| **232** | Sequências independentes | `/totem` | Emitir N, P, N, P | `N001, P001, N002, P002` |
| **233** | Escolha de serviço e prioridade (munícipe e operador) | `/totem`, `/atendimento` › Emitir senha | Tocar no serviço e no nível; depois emitir uma senha pelo balcão escolhendo serviço e nível | Senhas geradas conforme a escolha |
| **234** | Chamada com filtros | `/atendimento` | Guichê 03 filtra setor Financeiro e chama; Guichê 01 filtra "Prioritário" e chama; chamar duas ao mesmo tempo | Cada guichê recebe só a senha do seu filtro; nunca a mesma senha |
| **235** | Relatórios de tempo | `/relatorios` | Iniciar e finalizar atendimentos; abrir o relatório do dia; conferir fórmulas e exportar CSV | Espera, chamada→início, atendimento e total por senha e médias; senhas incompletas sem média indevida |
| **236** | Remover senha da fila | `/atendimento` | Remover uma senha aguardando (motivo) e marcar outra "não compareceu" | Sai da fila; continua no relatório como Removida, com motivo |
| **237** | Sinal sonoro a critério do administrador | `/admin/configuracoes`, `/painel` | Chamar com som ligado (toque seguido de narração da senha e do guichê); desligar em Configurações, salvar e chamar de novo; desligar só no ponto | Toque e narração só quando permitidos; painel informa "Sinal sonoro desativado" |
| **238** | Três últimas chamadas | `/painel` | Fazer 4+ chamadas; recarregar o painel; desligar e religar a rede | Atual em destaque + 3 últimas com serviço, nível e local; histórico recuperado |
| **239** | Comprovante impresso por toque | `/totem` + Zebra | Tocar serviço → nível; aguardar impressão; desconectar o cabo, emitir e usar "Tentar novamente" | Comprovante impresso (SAAE, senha, nível, serviço, unidade, data, hora, orientação); reimpressão sem nova senha |

## Evidências a coletar
Uma captura (ou trecho de vídeo) por requisito, mais a **foto dos comprovantes físicos** (normal e prioritário) e do teste de
falha de impressão. As capturas automáticas de referência estão em `docs/evidencias/`.

## Plano B durante a sessão
- Impressora fora: trocar o modo para "Impressão do navegador" em Configurações; a senha continua na tela do totem.
- Sem som na TV: ativar com um toque no painel; conferir volume. A configuração do administrador é independente do áudio do aparelho.
- Queda de rede: o painel reconecta sozinho e recarrega o histórico.
