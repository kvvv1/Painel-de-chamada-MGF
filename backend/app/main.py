import logging
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import text

from app.auth.rotas import rotas as rotas_auth
from app.cadastros.rotas import rotas as rotas_cadastros
from app.config import settings
from app.db import engine
from app.relatorios.rotas import rotas as rotas_relatorios
from app.seed import carregar_iniciais
from app.senhas.rotas import rotas as rotas_senhas
from app.tempo_real.hub import hub
from app.tempo_real.rotas import rotas as rotas_ws

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")


@asynccontextmanager
async def ciclo_de_vida(_: FastAPI):
    await carregar_iniciais()
    yield
    await engine.dispose()


app = FastAPI(title="Painel de Chamada", lifespan=ciclo_de_vida, docs_url="/api/docs", openapi_url="/api/openapi.json")
for rotas in (rotas_auth, rotas_cadastros, rotas_senhas, rotas_relatorios, rotas_ws):
    app.include_router(rotas)


def frame_ancestors() -> str:
    """Normaliza a lista do ambiente: aceita self/none sem aspas e descarta aspas simples nos domínios."""
    saida = []
    for item in settings().frame_ancestors.replace(",", " ").split():
        item = item.strip("'\"")
        saida.append(f"'{item}'" if item in ("self", "none") else item)
    return " ".join(saida) or "'self'"


@app.middleware("http")
async def cabecalhos_de_seguranca(request: Request, call_next):
    resposta = await call_next(request)
    resposta.headers["Content-Security-Policy"] = (
        "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; "
        "font-src 'self' data:; media-src 'self' data: blob:; "
        "connect-src 'self' http://127.0.0.1:* http://localhost:*; "
        f"frame-ancestors {frame_ancestors()}; base-uri 'self'; form-action 'self'"
    )
    resposta.headers["X-Content-Type-Options"] = "nosniff"
    resposta.headers["Referrer-Policy"] = "same-origin"
    resposta.headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()"
    return resposta


@app.get("/health")
async def health():
    async with engine.connect() as conexao:
        await conexao.execute(text("select 1"))
    return {"status": "ok", "websockets": hub.total()}


# ---- front-end (build do React) servido pelo mesmo endereço
estatico = Path(settings().diretorio_estatico)
if (estatico / "assets").is_dir():
    app.mount("/assets", StaticFiles(directory=estatico / "assets"), name="assets")


@app.api_route("/{caminho:path}", methods=["GET", "HEAD"], include_in_schema=False)
async def spa(caminho: str):
    if caminho.startswith(("api/", "ws")):
        return JSONResponse({"detail": "Não encontrado"}, status_code=404)
    arquivo = (estatico / caminho).resolve()
    if caminho and arquivo.is_file() and arquivo.is_relative_to(estatico.resolve()):
        return FileResponse(arquivo)
    indice = estatico / "index.html"
    if indice.is_file():
        return FileResponse(indice, headers={"Cache-Control": "no-cache"})
    return JSONResponse({"detail": "Front-end não compilado"}, status_code=404)
