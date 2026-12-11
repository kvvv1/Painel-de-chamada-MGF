import base64
import logging

from fastapi import APIRouter, HTTPException, Query, Response, status
from starlette.concurrency import run_in_threadpool
from pydantic import BaseModel
from sqlalchemy import select

from app.impressao.comprovante import Comprovante, OpcoesImpressora, gerar, texto
from app.models import Senha, SetorServico, Setor, Servico, Unidade
from app.seguranca import Ctx, CtxEmissor, CtxUsuario, Sessao
from app.senhas import servico as svc
from app.senhas.esquemas import (
    ChamarProximaIn,
    EmissaoIn,
    EstadoPainel,
    FilaOut,
    FiltrosFila,
    ImpressaoIn,
    PontoIn,
    RemoverIn,
    SenhaOut,
)
from app.senhas.narracao import NarracaoIndisponivel, gerar_narracao
from app.tempo import hoje_local, local

rotas = APIRouter(prefix="/api", tags=["senhas"])
logger = logging.getLogger(__name__)


def _unidade_do_contexto(ctx, unidade_id: int | None) -> int:
    if ctx.dispositivo is not None:
        return ctx.dispositivo.unidade_id
    if unidade_id is None:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Informe a unidade")
    ctx.exigir_unidade(unidade_id)
    return unidade_id


# ------------------------------------------------------------------ emissão (totem e balcão)


class OfertaTotem(BaseModel):
    oferta_id: int
    servico: str
    descricao: str | None
    setor: str


class InicioTotem(BaseModel):
    unidade_id: int
    unidade: str
    ofertas: list[OfertaTotem]
    retorno_segundos: int
    impressora_modo: str
    impressora_agente_url: str


@rotas.get("/totem/inicio", response_model=InicioTotem)
async def inicio_totem(ctx: CtxEmissor, session: Sessao, unidade_id: int | None = None):
    """Serviços disponíveis para emissão na unidade do totem (ou na unidade escolhida pelo atendente)."""
    unidade_id = _unidade_do_contexto(ctx, unidade_id)
    unidade = await session.get(Unidade, unidade_id)
    if unidade is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Unidade não encontrada")
    ofertas = (
        await session.execute(
            select(SetorServico)
            .join(Setor, SetorServico.setor_id == Setor.id)
            .join(Servico, SetorServico.servico_id == Servico.id)
            .where(Setor.unidade_id == unidade_id, Setor.ativo, Servico.ativo, SetorServico.ativo)
            .order_by(Servico.nome, Setor.nome)
        )
    ).scalars()
    cfg = await svc.carregar_config(session)
    await session.commit()
    return InicioTotem(
        unidade_id=unidade.id,
        unidade=unidade.nome,
        ofertas=[
            OfertaTotem(oferta_id=o.id, servico=o.servico.nome, descricao=o.servico.descricao, setor=o.setor.nome)
            for o in ofertas
        ],
        retorno_segundos=cfg.totem_retorno_segundos,
        impressora_modo=cfg.impressora_modo,
        impressora_agente_url=cfg.impressora_agente_url,
    )


@rotas.post("/senhas", response_model=SenhaOut, status_code=201)
async def emitir(dados: EmissaoIn, ctx: CtxEmissor, session: Sessao):
    return await svc.emitir(session, ctx, dados.oferta_id, dados.nivel, dados.chave_idempotencia)


# ------------------------------------------------------------------ fila e atendimento


@rotas.get("/fila", response_model=FilaOut)
async def fila(
    ctx: CtxUsuario,
    session: Sessao,
    unidade_id: int,
    setor_ids: list[int] = Query(default=[]),
    servico_ids: list[int] = Query(default=[]),
    niveis: list[str] = Query(default=[]),
):
    filtros = FiltrosFila(setor_ids=setor_ids, servico_ids=servico_ids, niveis=niveis)  # type: ignore[arg-type]
    senhas = await svc.fila(session, ctx, unidade_id, filtros)
    normais = sum(1 for s in senhas if s.nivel == "N")
    return FilaOut(senhas=senhas, total=len(senhas), normais=normais, prioritarias=len(senhas) - normais)  # type: ignore[arg-type]


class ResultadoChamada(BaseModel):
    senha: SenhaOut | None


@rotas.post("/atendimento/chamar-proxima", response_model=ResultadoChamada)
async def chamar_proxima(dados: ChamarProximaIn, ctx: CtxUsuario, session: Sessao):
    senha = await svc.chamar_proxima(session, ctx, dados.ponto_id, dados)
    return ResultadoChamada(senha=senha)  # type: ignore[arg-type]


@rotas.get("/pontos/{ponto_id}/atual", response_model=ResultadoChamada)
async def senha_atual_do_ponto(ponto_id: int, ctx: CtxUsuario, session: Sessao):
    senha = await svc.senha_ativa_no_ponto(session, ponto_id)
    if senha is not None:
        ctx.exigir_unidade(senha.unidade_id)
    return ResultadoChamada(senha=senha)  # type: ignore[arg-type]


@rotas.post("/senhas/{senha_id}/chamar", response_model=SenhaOut)
async def chamar(senha_id: int, dados: PontoIn, ctx: CtxUsuario, session: Sessao):
    return await svc.chamar(session, ctx, senha_id, dados.ponto_id)


@rotas.post("/senhas/{senha_id}/rechamar", response_model=SenhaOut)
async def rechamar(senha_id: int, dados: PontoIn, ctx: CtxUsuario, session: Sessao):
    return await svc.rechamar(session, ctx, senha_id, dados.ponto_id)


@rotas.post("/senhas/{senha_id}/iniciar", response_model=SenhaOut)
async def iniciar(senha_id: int, dados: PontoIn, ctx: CtxUsuario, session: Sessao):
    return await svc.iniciar(session, ctx, senha_id, dados.ponto_id)


@rotas.post("/senhas/{senha_id}/finalizar", response_model=SenhaOut)
async def finalizar(senha_id: int, dados: PontoIn, ctx: CtxUsuario, session: Sessao):
    return await svc.finalizar(session, ctx, senha_id, dados.ponto_id)


@rotas.post("/senhas/{senha_id}/remover", response_model=SenhaOut)
async def remover(senha_id: int, dados: RemoverIn, ctx: CtxUsuario, session: Sessao):
    return await svc.remover(session, ctx, senha_id, dados.motivo, dados.ponto_id)


@rotas.get("/senhas/do-dia", response_model=list[SenhaOut])
async def senhas_do_dia(ctx: CtxUsuario, session: Sessao, unidade_id: int, codigo: str | None = None):
    """Senhas emitidas hoje na unidade (consulta e reimpressão)."""
    ctx.exigir_unidade(unidade_id)
    consulta = select(Senha).where(Senha.unidade_id == unidade_id, Senha.data_ref == hoje_local())
    if codigo:
        consulta = consulta.where(Senha.codigo == codigo.strip().upper())
    return list((await session.execute(consulta.order_by(Senha.emitida_em.desc()).limit(200))).scalars())


@rotas.get("/senhas/{senha_id}", response_model=SenhaOut)
async def obter(senha_id: int, ctx: CtxUsuario, session: Sessao):
    senha = await svc.carregar(session, senha_id)
    ctx.exigir_unidade(senha.unidade_id)
    return senha


# ------------------------------------------------------------------ comprovante


class ComprovanteOut(BaseModel):
    senha_id: int
    codigo: str
    linguagem: str
    modo: str
    agente_url: str
    dados_base64: str
    texto: str


async def _senha_para_comprovante(senha_id: int, ctx, session) -> Senha:
    senha = await svc.carregar(session, senha_id)
    ctx.exigir_unidade(senha.unidade_id)
    if ctx.dispositivo is not None and senha.dispositivo_id != ctx.dispositivo.id:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Comprovante emitido por outro dispositivo")
    return senha


@rotas.get("/senhas/{senha_id}/comprovante", response_model=ComprovanteOut)
async def comprovante(senha_id: int, ctx: CtxEmissor, session: Sessao):
    senha = await _senha_para_comprovante(senha_id, ctx, session)
    cfg = await svc.carregar_config(session)
    emitida = local(senha.emitida_em)
    dados = Comprovante(
        titulo=cfg.comprovante_titulo,
        subtitulo=cfg.comprovante_subtitulo,
        codigo=senha.codigo,
        nivel="ATENDIMENTO PRIORITÁRIO" if senha.nivel == "P" else "ATENDIMENTO NORMAL",
        servico=senha.servico.nome,
        unidade=senha.unidade.nome,
        data=emitida.strftime("%d/%m/%Y"),
        hora=emitida.strftime("%H:%M"),
        rodape=cfg.comprovante_rodape,
    )
    opcoes = OpcoesImpressora(
        largura_pontos=cfg.impressora_largura_pontos,
        pagina_codigo=cfg.impressora_pagina_codigo,
        sem_acentos=cfg.impressora_sem_acentos,
    )
    await session.commit()
    return ComprovanteOut(
        senha_id=senha.id,
        codigo=senha.codigo,
        linguagem=cfg.impressora_linguagem,
        modo=cfg.impressora_modo,
        agente_url=cfg.impressora_agente_url,
        dados_base64=base64.b64encode(gerar(cfg.impressora_linguagem, dados, opcoes)).decode(),
        texto=texto(dados),
    )


@rotas.post("/senhas/{senha_id}/impressao", response_model=SenhaOut)
async def registrar_impressao(senha_id: int, dados: ImpressaoIn, ctx: CtxEmissor, session: Sessao):
    await _senha_para_comprovante(senha_id, ctx, session)
    return await svc.registrar_impressao(session, ctx, senha_id, dados.resultado, dados.reimpressao, dados.detalhe)


# ------------------------------------------------------------------ painel público


@rotas.get("/painel/estado", response_model=EstadoPainel)
async def estado_painel(ctx: Ctx, session: Sessao, unidade_id: int | None = None):
    unidade_id = _unidade_do_contexto(ctx, unidade_id)
    unidade = await session.get(Unidade, unidade_id)
    atual, ultimas = await svc.estado_painel(session, unidade_id)
    cfg = await svc.carregar_config(session)
    await session.commit()
    return EstadoPainel(
        unidade=unidade.nome if unidade else "",
        atual=svc.para_painel(atual) if atual else None,
        ultimas=[svc.para_painel(s) for s in ultimas],
        som_habilitado=cfg.som_habilitado,
    )


@rotas.get("/painel/narracao/{senha_id}", response_class=Response)
async def narracao_painel(senha_id: int, ctx: Ctx, session: Sessao):
    if ctx.dispositivo is None or ctx.dispositivo.tipo != "PAINEL":
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Narração disponível apenas para o painel")

    senha = await svc.carregar(session, senha_id)
    ctx.exigir_unidade(senha.unidade_id)
    if senha.ultima_chamada_em is None or senha.ponto is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "A senha ainda não foi chamada")

    codigo, local = senha.codigo, senha.ponto.nome
    await session.commit()
    try:
        wav = await run_in_threadpool(gerar_narracao, codigo, local)
    except NarracaoIndisponivel as erro:
        logger.exception("Narração indisponível")
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Narração indisponível") from erro
    return Response(wav, media_type="audio/wav", headers={"Cache-Control": "private, no-store"})
