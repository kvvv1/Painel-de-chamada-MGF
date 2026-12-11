"""Distribuição de eventos em tempo real por unidade (processo único; o banco é a fonte da verdade).

Os clientes recarregam o estado pela API ao conectar/reconectar; os eventos só avisam o que mudou.
"""

import asyncio
import json
import logging

from fastapi import WebSocket

log = logging.getLogger(__name__)


class Hub:
    def __init__(self) -> None:
        self._conexoes: dict[int, set[WebSocket]] = {}

    def entrar(self, unidade_id: int, ws: WebSocket) -> None:
        self._conexoes.setdefault(unidade_id, set()).add(ws)

    def sair(self, unidade_id: int, ws: WebSocket) -> None:
        self._conexoes.get(unidade_id, set()).discard(ws)

    def total(self) -> int:
        return sum(len(c) for c in self._conexoes.values())

    async def publicar(self, unidade_id: int, evento: dict) -> None:
        conexoes = list(self._conexoes.get(unidade_id, ()))
        if not conexoes:
            return
        texto = json.dumps(evento, default=str)
        resultados = await asyncio.gather(
            *(asyncio.wait_for(ws.send_text(texto), timeout=5) for ws in conexoes),
            return_exceptions=True,
        )
        for ws, resultado in zip(conexoes, resultados):
            if isinstance(resultado, Exception):
                log.info("removendo conexão websocket com falha: %s", resultado)
                self.sair(unidade_id, ws)


hub = Hub()
