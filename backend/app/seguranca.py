"""Autenticação (usuários e dispositivos) e autorização por perfil e unidade."""

import hashlib
import secrets
from dataclasses import dataclass
from datetime import timedelta
from typing import Annotated

import bcrypt
import jwt
from fastapi import Depends, HTTPException, Request, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.db import get_session
from app.models import Dispositivo, Usuario
from app.tempo import agora

ALGORITMO = "HS256"


def hash_senha(senha: str) -> str:
    return bcrypt.hashpw(senha.encode(), bcrypt.gensalt(settings().bcrypt_custo)).decode()


def confere_senha(senha: str, senha_hash: str | None) -> bool:
    if not senha_hash:
        return False
    return bcrypt.checkpw(senha.encode(), senha_hash.encode())


def nova_chave_dispositivo() -> str:
    return secrets.token_urlsafe(24)


def hash_chave(chave: str) -> str:
    return hashlib.sha256(chave.encode()).hexdigest()


def emitir_token(dados: dict, validade: timedelta) -> str:
    payload = {**dados, "exp": agora() + validade, "iat": agora()}
    return jwt.encode(payload, settings().jwt_segredo, algorithm=ALGORITMO)


def token_usuario(usuario: Usuario) -> str:
    return emitir_token(
        {"sub": str(usuario.id), "tipo": "usuario"}, timedelta(hours=settings().jwt_horas_usuario)
    )


def token_dispositivo(dispositivo: Dispositivo) -> str:
    return emitir_token(
        {"sub": str(dispositivo.id), "tipo": "dispositivo"},
        timedelta(days=settings().jwt_dias_dispositivo),
    )


def ler_token(token: str) -> dict:
    try:
        return jwt.decode(token, settings().jwt_segredo, algorithms=[ALGORITMO])
    except jwt.PyJWTError as erro:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Sessão inválida ou expirada") from erro


@dataclass
class Contexto:
    """Quem está fazendo a requisição: um usuário (admin/atendente) ou um dispositivo (totem/painel)."""

    usuario: Usuario | None = None
    dispositivo: Dispositivo | None = None

    @property
    def admin(self) -> bool:
        return self.usuario is not None and self.usuario.perfil == "ADMIN"

    def unidades(self) -> set[int] | None:
        """Unidades permitidas. None = todas (administrador)."""
        if self.dispositivo is not None:
            return {self.dispositivo.unidade_id}
        assert self.usuario is not None
        if self.admin:
            return None
        return {u.id for u in self.usuario.unidades}

    def pode_unidade(self, unidade_id: int) -> bool:
        permitidas = self.unidades()
        return permitidas is None or unidade_id in permitidas

    def exigir_unidade(self, unidade_id: int) -> None:
        if not self.pode_unidade(unidade_id):
            raise HTTPException(status.HTTP_403_FORBIDDEN, "Sem acesso a esta unidade")


async def resolver_token(token: str, session: AsyncSession) -> Contexto:
    dados = ler_token(token)
    if dados.get("tipo") == "usuario":
        usuario = await session.get(Usuario, int(dados["sub"]))
        if usuario is None or not usuario.ativo:
            raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Usuário inativo")
        return Contexto(usuario=usuario)
    if dados.get("tipo") == "dispositivo":
        dispositivo = await session.get(Dispositivo, int(dados["sub"]))
        if dispositivo is None or not dispositivo.ativo:
            raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Dispositivo desativado")
        return Contexto(dispositivo=dispositivo)
    raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Sessão inválida")


async def contexto_atual(
    request: Request, session: Annotated[AsyncSession, Depends(get_session)]
) -> Contexto:
    cabecalho = request.headers.get("authorization", "")
    if not cabecalho.lower().startswith("bearer "):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Não autenticado")
    return await resolver_token(cabecalho[7:], session)


Ctx = Annotated[Contexto, Depends(contexto_atual)]


def _exigir_usuario(ctx: Ctx) -> Contexto:
    if ctx.usuario is None:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Acesso restrito a usuários")
    return ctx


def _exigir_admin(ctx: Ctx) -> Contexto:
    if not ctx.admin:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Acesso restrito ao administrador")
    return ctx


def _exigir_totem_ou_usuario(ctx: Ctx) -> Contexto:
    if ctx.dispositivo is not None and ctx.dispositivo.tipo != "TOTEM":
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Dispositivo sem permissão")
    return ctx


CtxUsuario = Annotated[Contexto, Depends(_exigir_usuario)]
CtxAdmin = Annotated[Contexto, Depends(_exigir_admin)]
CtxEmissor = Annotated[Contexto, Depends(_exigir_totem_ou_usuario)]
Sessao = Annotated[AsyncSession, Depends(get_session)]
