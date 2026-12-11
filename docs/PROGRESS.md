# Acompanhamento

Atualizado em 11/12/2026.

## Fases

| Fase | Situação |
|---|---|
| 00 Prova técnica da impressora | **Parcial** — agente, geradores CPCL/ESC-POS e sonda prontos e testados com impressora simulada. **Falta executar na Zebra real** (e definir o dispositivo do totem) |
| 01 Fundação | Concluída (monólito, modelo, migração, Compose dev e produção) |
| 02 Identidade visual | **Parcial** — menu lateral claro, Inter e controles compactos inspirados no projeto atendimento-ia-saae-mgf. O cabeçalho identifica o módulo atual e o menu mostra os módulos e a ação de sair quando há login. A fila mostra o motivo de uma chamada indisponível e oferece um atalho que abre a lista de guichês. **Aguardando referências visuais do Gestcom** para alinhar a integração. |
| 03 Administração | Concluída (unidades, setores, serviços/ofertas, pontos, usuários, dispositivos, configurações, impressão de teste) |
| 04 Totem | Concluída (falta homologação física da impressão) |
| 05 Atendimento | Concluída (fila, filtros, chamar, rechamar, iniciar, finalizar, remover, emitir no balcão, reimprimir, concorrência) |
| 06 Painel público | Concluída (tempo real, 3 últimas, dois toques breves e narração da senha e do guichê com a voz brasileira Faber do Piper, reconexão, tela cheia). |
| 07 Relatórios | Concluída (indicadores, tabela, CSV) |
| 08 Integração | **Parcial** — iframe, CSP, entrada por token assinado e `postMessage` testados com Gestcom simulado; **falta o Gestcom assinar/enviar o token** e validar no ambiente real |
| 09 Homologação final | Em andamento — testes automatizados e evidências geradas; falta a sessão física (impressora, som, TV) |

## Testes (11/12/2026)

- Back-end: 53 aprovados (concorrência, permissões, relatórios, comprovante, WebSocket, Gestcom).
- Agente de impressão: 10 aprovados.
- E2E Playwright: 11 aprovados (7 do roteiro + 4 de iframe/Gestcom), também contra a imagem de produção.
- Imagem de produção construída e executada localmente (migração, front servido, CSP). **Nenhum deploy realizado.**
- A demonstração neste computador pode abrir as telas diretamente com `DEMO_ACESSO_DIRETO=true`, `CARREGAR_DEMO=true` e `APP_PORTA=127.0.0.1:8090`.

## Pendências que dependem de decisão ou informação

1. **Dispositivo do totem** (PC Windows/Linux com touch × tablet Android) e conexão da Zebra (USB × Bluetooth). Adotamos PC +
   agente local como padrão; tablet Android exigiria outra estratégia (WebUSB/app).
2. **Referências visuais do Gestcom** (prints do menu, de uma tela de cadastro com tabela, cores e logo) para alinhar o tema.
3. **Autenticação pelo Gestcom**: confirmar com o responsável o envio do token assinado (formato em ARCHITECTURE.md) e os
   domínios que abrirão o iframe. O Base64 sem assinatura usado hoje por outros módulos não foi adotado.
4. **Regra de prioridade (231)**: validar a ordem entre os beneficiários prioritários e a aplicação da prioridade na chamada manual. A chamada automática hoje ordena apenas pelos dois níveis dentro dos filtros.
5. **Sequência das senhas**: por unidade/dia/nível (adotado) × outra.
6. **Data da POC e ambiente** (notebook próprio × servidor) e se haverá mais de uma unidade na demonstração.

## Riscos

- Compatibilidade real da Zebra com os comandos CPCL/ESC-POS e com a acentuação (PRINTER.md §4).
- Permissão de "rede local" do Chrome para o agente em `127.0.0.1` (aceitar uma vez; alternativa: impressão do navegador).
- Áudio automático bloqueado até o primeiro toque no painel; a TV pode entrar em economia de energia (o painel pede *wake lock*).
- Sem confirmação física de impressão: o sistema só afirma "enviado".
