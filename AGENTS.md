# Diretrizes para agentes de desenvolvimento

Projeto: Painel de Chamada da POC do SAAE Oliveira (requisitos 229–239). Prioridade: simplicidade, conformidade,
estabilidade. Não acrescentar funcionalidades sem justificativa operacional.

## Regras
- Regras de negócio **somente no back-end** (`backend/app/senhas/servico.py`); o front só exibe e chama a API.
- A numeração das senhas é feita pelo banco (upsert atômico em `sequencia_senha`). Nunca calcular número no front.
- Mudanças de estado da senha só pelas funções de `senhas/servico.py` (travam a linha com `FOR UPDATE`).
- Nunca excluir fisicamente senhas ou eventos; remover = status `REMOVIDA` com responsável, horário e motivo.
- Camada de impressão (`backend/app/impressao`) não conhece fila; o agente local (`agente-impressao`) não conhece senhas.
- Não declarar impressão "concluída": o sistema só sabe que o comprovante foi **enviado** à impressora.
- Impressão física só é "Homologada" após teste na Zebra real. Não marcar o requisito 239 como homologado sem isso.
- Sem credenciais no código; segredos em variáveis de ambiente. Tokens nunca na URL (nem do Gestcom, nem do WebSocket).
- Alterações no schema: nova migração Alembic (`alembic revision --autogenerate`), nunca editar a `0001` já aplicada.
- **Não fazer deploy** nem publicar em repositório remoto sem autorização.
- Dependências novas exigem justificativa; sem Redis, filas externas ou microsserviços.

## Verificações antes de concluir uma mudança
1. `pytest -q` no back-end e `python3 -m unittest discover -s agente-impressao/tests`.
2. `cd frontend && npx tsc -b && npm run e2e`.
3. Atualizar `docs/PROGRESS.md` e a matriz `docs/POC-CHECKLIST.md` (status honesto: implementado ≠ homologado).
