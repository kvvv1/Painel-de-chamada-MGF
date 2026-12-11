#!/usr/bin/env bash
# Limpa senhas e eventos do banco de desenvolvimento antes de rodar os testes de ponta a ponta.
set -euo pipefail
cd "$(dirname "$0")/../.."
docker compose ${E2E_COMPOSE:--f docker-compose.dev.yml} exec -T db psql -q -U painel -d painel \
  -c "TRUNCATE evento_senha, senha, sequencia_senha RESTART IDENTITY CASCADE; UPDATE configuracao SET som_habilitado = true, impressora_modo = 'AGENTE';"
