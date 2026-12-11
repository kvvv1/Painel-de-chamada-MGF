# Matriz de rastreabilidade — requisitos 229 a 239

Fonte primária: Anexo VIII — Roteiro da Prova de Conceito, seção "Painel de chamada" (p. 135 do edital; PDF `Roteiro POC Oliveira.pdf`).
Status possíveis: Pendente · Em desenvolvimento · Implementado · Testado · **Homologado**. *Implementado ≠ homologado.*

Regra do Anexo (item h): os itens devem ser demonstrados **executando as rotinas no próprio sistema**; capturas de tela e vídeo
servem de evidência (item j). As capturas abaixo estão em [`evidencias/`](evidencias/) (geradas por `frontend/e2e/evidencias.spec.ts`).

## Resumo

| Req. | Resumo | Status |
|---|---|---|
| 229 | Cadastrar serviços por setor e unidade | **Testado** |
| 230 | Cadastrar ponto de atendimento exibido no monitor | **Testado** |
| 231 | Atendimento prioritário e normal | **Parcial** (dois níveis testados, regra de prioridade pendente) |
| 232 | Senhas independentes por nível | **Testado** |
| 233 | Operador ou munícipe escolhe serviço e prioridade | **Testado** |
| 234 | Chamada conforme filtros | **Testado** |
| 235 | Relatórios de tempo em todas as etapas | **Testado** |
| 236 | Remover senha da fila | **Testado** |
| 237 | Sinal sonoro a critério do administrador | **Testado** (som audível a conferir no painel real) |
| 238 | Três últimas senhas com serviço, nível e local | **Testado** |
| 239 | Comprovante impresso após selecionar serviço e nível, por toque | **Implementado** — falta homologação física na Zebra |

Testes automatizados: 53 de back-end (`backend/tests`), 10 do agente (`agente-impressao/tests`), 11 e2e (`frontend/e2e`), todos aprovados em 11/12/2026.
O e2e foi executado também contra a **imagem de produção** (com CSP) e dentro de iframe simulado do Gestcom.
O acesso direto da demonstração local usa os perfis de administrador, totem e painel já cadastrados. A demonstração abre na central de atendimento e o cabeçalho exibe o módulo atual. Quando há senhas na fila, a tela indica quando falta escolher um guichê ou quando a senha em andamento impede outra chamada. O menu lateral dá acesso aos cadastros, relatórios, totem e painel da TV. O totem e a TV identificam a unidade em seus cabeçalhos.

---

## 229 — Permitir cadastrar serviços por setor e unidade para geração de senhas de atendimento
- **Funcionalidade**: cadastro de unidades, setores e serviços; vínculo serviço × setor (oferta) que define em quais unidades/setores o serviço gera senha.
- **Tela**: `/admin/unidades`, `/admin/setores`, `/admin/servicos`.
- **Regra**: o totem de uma unidade lista apenas os serviços ofertados nos setores ativos dessa unidade; um serviço pode ser ofertado em vários setores/unidades sem duplicação; códigos únicos.
- **Aceitação**: cadastrar unidade, setor e serviço e ver o serviço no totem da unidade e não nas outras.
- **Testes**: `test_cadastros.py` (7), e2e "229/230".
- **Evidência**: `evidencias/229-servicos-por-setor-e-unidade.png`.

## 230 — Permitir cadastrar ponto de atendimento que será exibido no monitor
- **Funcionalidade**: cadastro de pontos (Guichê 01…) por setor/unidade, com opção de som por ponto.
- **Tela**: `/admin/pontos`; exibição em `/painel`.
- **Regra**: o ponto herda a unidade do setor; o nome cadastrado é o "local" exibido no painel a cada chamada.
- **Aceitação**: chamar uma senha pelo ponto X exibe "X" no painel.
- **Testes**: `test_cadastros.py`, `test_painel.py`, e2e "233/234/236/237/238".
- **Evidência**: `evidencias/230-pontos-de-atendimento.png`, `238-painel-publico-chamada-e-tres-ultimas.png`.

## 231 — Permitir atendimento diferenciado por prioritário e normal de acordo com a legislação
- **Funcionalidade**: dois níveis (Normal e Prioritário) no totem, no balcão, na fila e no painel.
- **Tela**: `/totem`, `/atendimento`, `/painel`.
- **Regra atual**: “Chamar próxima” escolhe o prioritário antes do normal dentro dos filtros, e a ordem de emissão desempata senhas do mesmo nível. A escolha manual pode chamar um normal com prioritários à espera. A fila ainda trata os beneficiários prioritários como um único nível.
- **Aceitação**: com fila mista, "Chamar próxima" retorna o prioritário primeiro.
- **Testes**: `test_senhas.py::test_prioritario_e_chamado_antes_do_normal`, e2e "233/234/…".
- **Evidência**: `231-totem-nivel-de-atendimento.png`, `234-central-fila-e-filtros.png`.

## 232 — Permitir a geração de senhas independentes por nível de atendimento
- **Funcionalidade**: sequências `N001, N002…` e `P001, P002…` independentes, por unidade e por dia.
- **Regra**: numeração no banco (upsert atômico), sem duplicidade em solicitações simultâneas; toque duplicado não gera segunda senha (chave de idempotência).
- **Aceitação**: N001, P001, N002 em qualquer ordem de emissão; 40 emissões simultâneas sem repetir número.
- **Testes**: `test_senhas.py` (sequências, simultaneidade, idempotência), e2e "231/232/233/239".
- **Evidência**: `232-totem-senha-prioritaria.png` (P001 após N001).

## 233 — Permitir ao operador ou munícipe escolher os serviços e as prioridades para iniciar o atendimento
- **Funcionalidade**: o munícipe escolhe no totem (toque); o operador emite no balcão ("Emitir senha") e também escolhe ao filtrar a chamada.
- **Tela**: `/totem`, `/atendimento` › Emitir senha.
- **Aceitação**: emitir senha por ambos os caminhos, com serviço e nível escolhidos.
- **Testes**: `test_senhas.py::test_operador_emite_no_balcao…`, e2e "231/232/233/239".
- **Evidência**: `233-totem-escolha-do-servico.png`.

## 234 — Permitir ao operador efetuar a chamada das senhas que aguardam por atendimento de acordo com os filtros escolhidos
- **Funcionalidade**: filtros por unidade, setor, serviço e nível; "Chamar próxima" e "Chamar" senha específica; rechamar, iniciar e finalizar.
- **Tela**: `/atendimento`.
- **Regra**: transições validadas no servidor; dois guichês nunca assumem a mesma senha; um atendimento por ponto.
- **Aceitação**: com filtro de setor financeiro só a senha do financeiro é chamada; chamadas simultâneas de 2 guichês entregam senhas diferentes.
- **Testes**: `test_senhas.py::test_chamada_respeita_filtros`, `…dois_guiches…`, `…ciclo_de_vida…`; e2e "233/234/…" (inclui a seleção do guichê pelo atalho da fila).
- **Evidência**: `234-central-fila-e-filtros.png`, `234-central-chamada-da-proxima.png`.

## 235 — Permitir mensurar através de relatórios o tempo em todas as etapas do atendimento
- **Funcionalidade**: relatório com filtros (período, unidade, setor, serviço, atendente, ponto, nível, situação), indicadores, comparativo por nível, tabela por senha e CSV.
- **Tela**: `/relatorios`.
- **Regra**: fórmulas documentadas em ARCHITECTURE.md; etapas incompletas não entram nas médias.
- **Aceitação**: tempos conferidos com horários controlados (espera 10 e 2 min → média 6 min etc.).
- **Testes**: `test_relatorios_impressao.py::test_tempos_por_etapa_e_medias`, e2e "235".
- **Evidência**: `235-relatorio-de-tempos.png`.

## 236 — Permitir ao operador remover uma senha da fila de espera
- **Funcionalidade**: remover com motivo obrigatório (lista de motivos), também para "não compareceu".
- **Regra**: nunca exclui; status `REMOVIDA` com responsável, horário e motivo; some da fila, fica nos relatórios; não pode ser chamada depois.
- **Testes**: `test_senhas.py::test_remover_…` (2), e2e "233/234/236/237/238", "235".
- **Evidência**: `236-central-senha-removida-fora-da-fila.png`.

## 237 — Permitir emitir sinal sonoro a critério do administrador quando a senha for chamada por um ponto de atendimento
- **Funcionalidade**: administrador liga/desliga o sinal sonoro geral e, por ponto, na tela de Configurações/Pontos. O painel toca duas notas breves em chamadas e rechamadas e depois anuncia a senha e o guichê com a voz brasileira Faber, gerada localmente pelo Piper.
- **Regra**: o evento `chamada` leva `som = geral ∧ ponto`; o painel exige um toque inicial para liberar o áudio do navegador.
- **Testes**: `test_painel.py::test_tempo_real_entrega_chamada_com_sinal_sonoro_configuravel`, e2e "237".
- **Evidência**: `237-configuracao-sinal-sonoro.png`.
- **Ressalva**: a execução automatizada valida a configuração, a geração do WAV e a reprodução da narração após o sinal. Conferir o toque e a narração audíveis na TV ou caixa da demonstração.

## 238 — Permitir exibir as três últimas senhas chamadas com pelo menos serviço, nível de atendimento e local
- **Funcionalidade**: painel com a chamada atual em destaque e as 3 últimas (senha, serviço, nível, local); recuperadas do banco ao recarregar/reconectar; reconexão automática.
- **Tela**: `/painel`.
- **Testes**: `test_painel.py` (estado, rechamada), e2e "233/234/236/237/238" (inclui recarga da página).
- **Evidência**: `238-painel-publico-chamada-e-tres-ultimas.png`.

## 239 — Permitir a emissão de comprovante com senha gerada após a seleção das opções: serviço e nível de atendimento através do toque de mão na tela
- **Funcionalidade**: totem touch (serviço → nível → senha → impressão automática → volta ao início); reimpressão sem nova senha; falha de impressão preserva a senha.
- **Tela**: `/totem` (+ agente local em `agente-impressao/`).
- **Aceitação**: comprovante impresso fisicamente na Zebra ZQ220 Plus com SAAE, senha em destaque, serviço, nível, unidade, data, hora e orientação.
- **Testes automatizados**: comprovante CPCL/ESC-POS (`test_relatorios_impressao.py`), agente (10 testes), e2e "231/232/233/239" e "239 — falha…" (agente simulado).
- **Evidência**: `239-totem-senha-gerada-e-comprovante.png` (tela). **Falta a foto do comprovante físico.**
- **Status**: **Implementado**; passa a Homologado após o roteiro de [PRINTER.md](PRINTER.md) §5.
