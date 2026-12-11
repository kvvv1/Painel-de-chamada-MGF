"""WebSocket /ws: o token é enviado na primeira mensagem (nunca na URL)."""

import asyncio
import json

from fastapi import APIRouter, HTTPException, WebSocket, WebSocketDisconnect

from app.db import SessionLocal
from app.seguranca import resolver_token
from app.tempo_real.hub import hub

rotas = APIRouter()


@rotas.websocket("/ws")
async def websocket(ws: WebSocket) -> None:
    await ws.accept()
    try:
        primeira = json.loads(await asyncio.wait_for(ws.receive_text(), timeout=10))
        async with SessionLocal() as session:
            ctx = await resolver_token(str(primeira.get("token", "")), session)
        if ctx.dispositivo is not None:
            unidade_id = ctx.dispositivo.unidade_id
        else:
            unidade_id = int(primeira.get("unidade_id", 0))
            ctx.exigir_unidade(unidade_id)
    except (asyncio.TimeoutError, ValueError, TypeError, HTTPException, WebSocketDisconnect):
        await ws.close(code=4401)
        return

    hub.entrar(unidade_id, ws)
    try:
        await ws.send_text(json.dumps({"tipo": "pronto", "unidade_id": unidade_id}))
        while True:
            mensagem = await ws.receive_text()
            if mensagem == "ping":
                await ws.send_text("pong")
    except WebSocketDisconnect:
        pass
    finally:
        hub.sair(unidade_id, ws)
