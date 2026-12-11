"""Entrada de usuários (login local ou token do Gestcom) e de dispositivos (chave do totem/painel)."""

import base64
import hashlib
import hmac
import json
import time
from typing import Literal

from fastapi import APIRouter, HTTPException, Request, status
from pydantic import BaseModel, Field
from sqlalchemy import select

from app.config import settings
from app.models import Dispositivo, Usuario
from app.seguranca import Ctx, Sessao, confere_senha, hash_chave, token_dispositivo, token_usuario
from app.tempo import agora

rotas = APIRouter(prefix="/api", tags=["auth"])


class UnidadeRef(BaseModel):
    id: int
    nome: str


class UsuarioSessao(BaseModel):
    id: int
    nome: str
    perfil: str
    unidades: list[UnidadeRef]


class DispositivoSessao(BaseModel):
    id: int
    nome: str
    tipo: str
    unidade: UnidadeRef


class Sessao_(BaseModel):
    token: str | None = None
    usuario: UsuarioSessao | None = None
    dispositivo: DispositivoSessao | None = None


def _usuario(u: Usuario) -> UsuarioSessao:
    return UsuarioSessao(
        id=u.id, nome=u.nome, perfil=u.perfil, unidades=[UnidadeRef(id=x.id, nome=x.nome) for x in u.unidades]
    )


def _dispositivo(d: Dispositivo) -> DispositivoSessao:
    return DispositivoSessao(
        id=d.id, nome=d.nome, tipo=d.tipo, unidade=UnidadeRef(id=d.unidade.id, nome=d.unidade.nome)
    )


class LoginIn(BaseModel):
    login: str = Field(min_length=1, max_length=60)
    senha: str = Field(min_length=1, max_length=200)


@rotas.post("/auth/login", response_model=Sessao_)
async def login(dados: LoginIn, session: Sessao):
    usuario = (
        await session.execute(select(Usuario).where(Usuario.login == dados.login.strip().lower()))
    ).scalar_one_or_none()
    if usuario is None or not usuario.ativo or not confere_senha(dados.senha, usuario.senha_hash):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Login ou senha inválidos")
    return Sessao_(token=token_usuario(usuario), usuario=_usuario(usuario))


class ChaveIn(BaseModel):
    chave: str = Field(min_length=10, max_length=100)


@rotas.post("/auth/dispositivo", response_model=Sessao_)
async def entrar_dispositivo(dados: ChaveIn, session: Sessao):
    return await _entrar_dispositivo(dados.chave, session)


async def _entrar_dispositivo(chave: str, session: Sessao, tipo: str | None = None) -> Sessao_:
    dispositivo = (
        await session.execute(select(Dispositivo).where(Dispositivo.chave_hash == hash_chave(chave.strip())))
    ).scalar_one_or_none()
    if dispositivo is None or not dispositivo.ativo or (tipo and dispositivo.tipo != tipo):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Chave de dispositivo inválida")
    dispositivo.ultimo_acesso = agora()
    await session.commit()
    return Sessao_(token=token_dispositivo(dispositivo), dispositivo=_dispositivo(dispositivo))


@rotas.post("/auth/demo/{perfil}", response_model=Sessao_)
async def entrar_demo(perfil: Literal["usuario", "totem", "painel"], pedido: Request, session: Sessao):
    cfg = settings()
    endereco, _, porta = cfg.app_porta.partition(":")
    host = pedido.headers.get("host", "")
    origem = pedido.headers.get("origin")
    if (
        not cfg.demo_acesso_direto
        or not cfg.carregar_demo
        or endereco != "127.0.0.1"
        or not porta.isascii()
        or not porta.isdecimal()
        or host not in {f"127.0.0.1:{porta}", f"localhost:{porta}"}
        or (origem is not None and origem != f"http://{host}")
    ):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Acesso direto indisponível")

    if perfil != "usuario":
        chave = cfg.demo_chave_totem if perfil == "totem" else cfg.demo_chave_painel
        return await _entrar_dispositivo(chave, session, tipo=perfil.upper())

    usuario = (
        await session.execute(
            select(Usuario).where(
                Usuario.login == cfg.admin_login_inicial.lower(), Usuario.ativo.is_(True), Usuario.perfil == "ADMIN"
            )
        )
    ).scalar_one_or_none()
    if usuario is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Administrador da demonstração indisponível")
    return Sessao_(token=token_usuario(usuario), usuario=_usuario(usuario))


class TokenGestcomIn(BaseModel):
    token: str = Field(min_length=10, max_length=4000)


def _b64url(texto: str) -> bytes:
    return base64.urlsafe_b64decode(texto + "=" * (-len(texto) % 4))


def validar_token_gestcom(token: str, segredo: str) -> dict:
    """Token: base64url(json{id, nome, exp}) + "." + base64url(HMAC-SHA256(segredo, parte1))."""
    try:
        corpo, assinatura = token.split(".", 1)
        esperado = hmac.new(segredo.encode(), corpo.encode(), hashlib.sha256).digest()
        if not hmac.compare_digest(esperado, _b64url(assinatura)):
            raise ValueError("assinatura")
        dados = json.loads(_b64url(corpo))
        if int(dados.get("exp", 0)) < time.time():
            raise ValueError("expirado")
        if not str(dados.get("id", "")).strip():
            raise ValueError("id")
        return dados
    except (ValueError, KeyError, json.JSONDecodeError) as erro:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Token do Gestcom inválido ou expirado") from erro


@rotas.post("/auth/gestcom", response_model=Sessao_)
async def entrar_gestcom(dados: TokenGestcomIn, session: Sessao):
    segredo = settings().gestcom_sso_segredo
    if not segredo:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Integração com o Gestcom não configurada")
    conteudo = validar_token_gestcom(dados.token, segredo)
    usuario = (
        await session.execute(select(Usuario).where(Usuario.gestcom_id == str(conteudo["id"]).strip()))
    ).scalar_one_or_none()
    if usuario is None or not usuario.ativo:
        raise HTTPException(
            status.HTTP_403_FORBIDDEN, "Usuário do Gestcom sem acesso ao Painel de Chamada. Procure o administrador."
        )
    return Sessao_(token=token_usuario(usuario), usuario=_usuario(usuario))


@rotas.get("/auth/eu", response_model=Sessao_)
async def eu(ctx: Ctx):
    if ctx.usuario is not None:
        return Sessao_(usuario=_usuario(ctx.usuario))
    assert ctx.dispositivo is not None
    return Sessao_(dispositivo=_dispositivo(ctx.dispositivo))


class ConfigPublica(BaseModel):
    gestcom_habilitado: bool
    gestcom_origens: list[str]


@rotas.get("/config-publica", response_model=ConfigPublica)
async def config_publica():
    cfg = settings()
    return ConfigPublica(
        gestcom_habilitado=bool(cfg.gestcom_sso_segredo), gestcom_origens=cfg.gestcom_origens.split()
    )
