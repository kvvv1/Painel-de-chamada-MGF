"""Regras de negócio das senhas: emissão, fila, chamada e transições de estado.

Concorrência:
- Numeração: upsert atômico em sequencia_senha (a linha fica travada até o commit).
- Chamar próxima: SELECT ... FOR UPDATE SKIP LOCKED (dois guichês nunca recebem a mesma senha).
- Transições: a senha e o ponto são travados (FOR UPDATE) antes de validar o estado atual.
"""

from datetime import datetime, time

from fastapi import HTTPException, status
from sqlalchemy import case, func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import (
    STATUS_ATIVOS_NO_PONTO,
    Configuracao,
    EventoSenha,
    PontoAtendimento,
    Senha,
    SequenciaSenha,
    SetorServico,
    Unidade,
)
from app.seguranca import Contexto
from app.senhas.esquemas import NOME_NIVEL, FiltrosFila, SenhaPainel
from app.tempo import agora, fuso, hoje_local
from app.tempo_real.hub import hub


def conflito(mensagem: str) -> HTTPException:
    return HTTPException(status.HTTP_409_CONFLICT, mensagem)


def nao_encontrado(mensagem: str) -> HTTPException:
    return HTTPException(status.HTTP_404_NOT_FOUND, mensagem)


async def carregar_config(session: AsyncSession) -> Configuracao:
    cfg = await session.get(Configuracao, 1)
    if cfg is None:  # primeira utilização: cria a linha única sem disputar com requisições simultâneas
        padrao = {c.name: c.default.arg for c in Configuracao.__table__.columns if c.default is not None}
        await session.execute(insert(Configuracao).values({**padrao, "id": 1}).on_conflict_do_nothing())
        cfg = await session.get(Configuracao, 1)
        assert cfg is not None
    return cfg


async def carregar(session: AsyncSession, senha_id: int) -> Senha:
    senha = (
        await session.execute(select(Senha).where(Senha.id == senha_id).execution_options(populate_existing=True))
    ).scalar_one_or_none()
    if senha is None:
        raise nao_encontrado("Senha não encontrada")
    return senha


def inicio_do_dia_local() -> datetime:
    return datetime.combine(hoje_local(), time.min, tzinfo=fuso())


def para_painel(senha: Senha) -> SenhaPainel:
    return SenhaPainel(
        id=senha.id,
        codigo=senha.codigo,
        nivel=senha.nivel,  # type: ignore[arg-type]
        nivel_nome=NOME_NIVEL[senha.nivel],
        servico=senha.servico.nome,
        local=senha.ponto.nome if senha.ponto else "",
        chamada_em=senha.ultima_chamada_em or senha.emitida_em,
    )


def _evento(senha: Senha, tipo: str, ctx: Contexto, ponto_id: int | None = None, detalhe: str | None = None) -> EventoSenha:
    return EventoSenha(
        senha_id=senha.id,
        unidade_id=senha.unidade_id,
        tipo=tipo,
        em=agora(),
        usuario_id=ctx.usuario.id if ctx.usuario else None,
        dispositivo_id=ctx.dispositivo.id if ctx.dispositivo else None,
        ponto_id=ponto_id,
        detalhe=detalhe,
    )


# ---------------------------------------------------------------- emissão


async def emitir(
    session: AsyncSession, ctx: Contexto, oferta_id: int, nivel: str, chave: str | None
) -> Senha:
    if chave:
        existente = (await session.execute(select(Senha.id).where(Senha.chave_idempotencia == chave))).scalar()
        if existente is not None:
            senha = await carregar(session, existente)
            ctx.exigir_unidade(senha.unidade_id)
            return senha

    oferta = await session.get(SetorServico, oferta_id)
    if oferta is None:
        raise nao_encontrado("Serviço não encontrado")
    setor = oferta.setor
    unidade = await session.get(Unidade, setor.unidade_id)
    if not (oferta.ativo and setor.ativo and oferta.servico.ativo and unidade and unidade.ativo):
        raise conflito("Serviço indisponível para emissão de senhas")
    ctx.exigir_unidade(setor.unidade_id)

    cfg = await carregar_config(session)
    momento = agora()
    data_ref = hoje_local(momento)
    proximo = (
        insert(SequenciaSenha)
        .values(unidade_id=setor.unidade_id, data_ref=data_ref, nivel=nivel, ultimo_numero=1)
        .on_conflict_do_update(
            index_elements=["unidade_id", "data_ref", "nivel"],
            set_={"ultimo_numero": SequenciaSenha.ultimo_numero + 1},
        )
        .returning(SequenciaSenha.ultimo_numero)
    )
    numero = (await session.execute(proximo)).scalar_one()
    prefixo = cfg.prefixo_prioritario if nivel == "P" else cfg.prefixo_normal

    senha = Senha(
        unidade_id=setor.unidade_id,
        setor_id=setor.id,
        servico_id=oferta.servico_id,
        nivel=nivel,
        data_ref=data_ref,
        numero=numero,
        codigo=f"{prefixo}{numero:0{cfg.digitos}d}",
        status="AGUARDANDO",
        origem="TOTEM" if ctx.dispositivo else "BALCAO",
        chave_idempotencia=chave,
        dispositivo_id=ctx.dispositivo.id if ctx.dispositivo else None,
        emitida_por_id=ctx.usuario.id if ctx.usuario else None,
        emitida_em=momento,
    )
    session.add(senha)
    try:
        await session.flush()
        session.add(_evento(senha, "EMITIDA", ctx))
        await session.commit()
    except IntegrityError:
        await session.rollback()
        if chave:  # a mesma solicitação chegou duas vezes ao mesmo tempo
            existente = (await session.execute(select(Senha.id).where(Senha.chave_idempotencia == chave))).scalar()
            if existente is not None:
                return await carregar(session, existente)
        raise
    await hub.publicar(senha.unidade_id, {"tipo": "fila_alterada"})
    return await carregar(session, senha.id)


# ---------------------------------------------------------------- fila


def _ordem_fila():
    # Prioritário sempre à frente do normal; dentro de cada nível, ordem de emissão.
    return (case((Senha.nivel == "P", 0), else_=1), Senha.emitida_em, Senha.id)


def _consulta_fila(unidade_id: int, filtros: FiltrosFila):
    consulta = select(Senha).where(
        Senha.unidade_id == unidade_id,
        Senha.status == "AGUARDANDO",
        Senha.data_ref == hoje_local(),
    )
    if filtros.setor_ids:
        consulta = consulta.where(Senha.setor_id.in_(filtros.setor_ids))
    if filtros.servico_ids:
        consulta = consulta.where(Senha.servico_id.in_(filtros.servico_ids))
    if filtros.niveis:
        consulta = consulta.where(Senha.nivel.in_(filtros.niveis))
    return consulta


async def fila(session: AsyncSession, ctx: Contexto, unidade_id: int, filtros: FiltrosFila) -> list[Senha]:
    ctx.exigir_unidade(unidade_id)
    return list((await session.execute(_consulta_fila(unidade_id, filtros).order_by(*_ordem_fila()))).scalars())


# ---------------------------------------------------------------- chamada e transições


async def _ponto_travado(session: AsyncSession, ctx: Contexto, ponto_id: int) -> PontoAtendimento:
    ponto = (
        await session.execute(
            select(PontoAtendimento).where(PontoAtendimento.id == ponto_id).with_for_update(of=PontoAtendimento)
        )
    ).scalar_one_or_none()
    if ponto is None or not ponto.ativo:
        raise nao_encontrado("Ponto de atendimento não encontrado ou inativo")
    ctx.exigir_unidade(ponto.unidade_id)
    return ponto


async def _senha_travada(session: AsyncSession, ctx: Contexto, senha_id: int) -> Senha:
    senha = (
        await session.execute(
            select(Senha)
            .where(Senha.id == senha_id)
            .with_for_update(of=Senha)
            .execution_options(populate_existing=True)
        )
    ).scalar_one_or_none()
    if senha is None:
        raise nao_encontrado("Senha não encontrada")
    ctx.exigir_unidade(senha.unidade_id)
    return senha


async def senha_ativa_no_ponto(session: AsyncSession, ponto_id: int) -> Senha | None:
    return (
        await session.execute(
            select(Senha)
            .where(Senha.ponto_id == ponto_id, Senha.status.in_(STATUS_ATIVOS_NO_PONTO))
            .order_by(Senha.ultima_chamada_em.desc())
            .limit(1)
        )
    ).scalar_one_or_none()


async def _exigir_ponto_livre(session: AsyncSession, ponto: PontoAtendimento) -> None:
    ativa = await senha_ativa_no_ponto(session, ponto.id)
    if ativa is not None:
        raise conflito(f"Finalize ou remova a senha {ativa.codigo} antes de chamar outra")


async def _publicar_chamada(session: AsyncSession, senha: Senha, rechamada: bool) -> None:
    cfg = await carregar_config(session)
    senha = await carregar(session, senha.id)
    som = cfg.som_habilitado and bool(senha.ponto and senha.ponto.emite_som)
    await hub.publicar(
        senha.unidade_id,
        {
            "tipo": "chamada",
            "rechamada": rechamada,
            "som": som,
            "senha": para_painel(senha).model_dump(mode="json"),
        },
    )
    await hub.publicar(senha.unidade_id, {"tipo": "fila_alterada"})


def _registrar_chamada(senha: Senha, ponto: PontoAtendimento, ctx: Contexto) -> None:
    momento = agora()
    senha.status = "CHAMADA"
    senha.ponto_id = ponto.id
    senha.atendente_id = ctx.usuario.id if ctx.usuario else None
    senha.primeira_chamada_em = momento
    senha.ultima_chamada_em = momento
    senha.qtd_chamadas = 1


async def chamar_proxima(session: AsyncSession, ctx: Contexto, ponto_id: int, filtros: FiltrosFila) -> Senha | None:
    ponto = await _ponto_travado(session, ctx, ponto_id)
    await _exigir_ponto_livre(session, ponto)
    proxima_id = (
        await session.execute(
            _consulta_fila(ponto.unidade_id, filtros)
            .with_only_columns(Senha.id)
            .order_by(*_ordem_fila())
            .limit(1)
            .with_for_update(of=Senha, skip_locked=True)
        )
    ).scalar_one_or_none()
    if proxima_id is None:
        await session.rollback()
        return None
    senha = await _senha_travada(session, ctx, proxima_id)
    _registrar_chamada(senha, ponto, ctx)
    session.add(_evento(senha, "CHAMADA", ctx, ponto.id))
    await session.commit()
    await _publicar_chamada(session, senha, rechamada=False)
    return await carregar(session, senha.id)


async def chamar(session: AsyncSession, ctx: Contexto, senha_id: int, ponto_id: int) -> Senha:
    ponto = await _ponto_travado(session, ctx, ponto_id)
    await _exigir_ponto_livre(session, ponto)
    senha = await _senha_travada(session, ctx, senha_id)
    if senha.unidade_id != ponto.unidade_id:
        raise conflito("A senha pertence a outra unidade")
    if senha.status != "AGUARDANDO":
        raise conflito(f"A senha {senha.codigo} não está aguardando (situação: {senha.status})")
    _registrar_chamada(senha, ponto, ctx)
    session.add(_evento(senha, "CHAMADA", ctx, ponto.id))
    await session.commit()
    await _publicar_chamada(session, senha, rechamada=False)
    return await carregar(session, senha.id)


async def _transicao_no_ponto(
    session: AsyncSession, ctx: Contexto, senha_id: int, ponto_id: int, de: str
) -> Senha:
    senha = await _senha_travada(session, ctx, senha_id)
    if senha.ponto_id != ponto_id:
        raise conflito(f"A senha {senha.codigo} está com outro ponto de atendimento")
    if senha.status != de:
        raise conflito(f"Operação inválida para a senha {senha.codigo} (situação: {senha.status})")
    return senha


async def rechamar(session: AsyncSession, ctx: Contexto, senha_id: int, ponto_id: int) -> Senha:
    senha = await _transicao_no_ponto(session, ctx, senha_id, ponto_id, "CHAMADA")
    senha.ultima_chamada_em = agora()
    senha.qtd_chamadas += 1
    session.add(_evento(senha, "RECHAMADA", ctx, ponto_id))
    await session.commit()
    await _publicar_chamada(session, senha, rechamada=True)
    return await carregar(session, senha.id)


async def iniciar(session: AsyncSession, ctx: Contexto, senha_id: int, ponto_id: int) -> Senha:
    senha = await _transicao_no_ponto(session, ctx, senha_id, ponto_id, "CHAMADA")
    senha.status = "EM_ATENDIMENTO"
    senha.inicio_em = agora()
    senha.atendente_id = ctx.usuario.id if ctx.usuario else senha.atendente_id
    session.add(_evento(senha, "INICIADA", ctx, ponto_id))
    await session.commit()
    await hub.publicar(senha.unidade_id, {"tipo": "fila_alterada"})
    return await carregar(session, senha.id)


async def finalizar(session: AsyncSession, ctx: Contexto, senha_id: int, ponto_id: int) -> Senha:
    senha = await _transicao_no_ponto(session, ctx, senha_id, ponto_id, "EM_ATENDIMENTO")
    senha.status = "FINALIZADA"
    senha.fim_em = agora()
    session.add(_evento(senha, "FINALIZADA", ctx, ponto_id))
    await session.commit()
    await hub.publicar(senha.unidade_id, {"tipo": "fila_alterada"})
    return await carregar(session, senha.id)


async def remover(session: AsyncSession, ctx: Contexto, senha_id: int, motivo: str, ponto_id: int | None) -> Senha:
    senha = await _senha_travada(session, ctx, senha_id)
    if senha.status not in ("AGUARDANDO", "CHAMADA"):
        raise conflito(f"A senha {senha.codigo} não pode ser removida (situação: {senha.status})")
    senha.status = "REMOVIDA"
    senha.removida_em = agora()
    senha.removida_por_id = ctx.usuario.id if ctx.usuario else None
    senha.motivo_remocao = motivo.strip()
    session.add(_evento(senha, "REMOVIDA", ctx, ponto_id or senha.ponto_id, motivo.strip()))
    await session.commit()
    await hub.publicar(senha.unidade_id, {"tipo": "fila_alterada"})
    return await carregar(session, senha.id)


# ---------------------------------------------------------------- painel


async def estado_painel(session: AsyncSession, unidade_id: int) -> tuple[Senha | None, list[Senha]]:
    """Chamada atual + as três anteriores, lidas do banco (sobrevive a recarga/reconexão)."""
    chamadas = list(
        (
            await session.execute(
                select(Senha)
                .where(
                    Senha.unidade_id == unidade_id,
                    Senha.ultima_chamada_em >= inicio_do_dia_local(),
                )
                .order_by(Senha.ultima_chamada_em.desc(), Senha.id.desc())
                .limit(4)
            )
        ).scalars()
    )
    return (chamadas[0] if chamadas else None), chamadas[1:4]


async def contagem_fila(session: AsyncSession, unidade_id: int) -> dict[str, int]:
    linhas = (
        await session.execute(
            select(Senha.nivel, func.count())
            .where(Senha.unidade_id == unidade_id, Senha.status == "AGUARDANDO", Senha.data_ref == hoje_local())
            .group_by(Senha.nivel)
        )
    ).all()
    por_nivel = {nivel: total for nivel, total in linhas}
    return {"N": por_nivel.get("N", 0), "P": por_nivel.get("P", 0)}


# ---------------------------------------------------------------- impressão


async def registrar_impressao(
    session: AsyncSession, ctx: Contexto, senha_id: int, resultado: str, reimpressao: bool, detalhe: str | None
) -> Senha:
    senha = await _senha_travada(session, ctx, senha_id)
    if resultado == "ENVIADA":
        senha.qtd_impressoes += 1
        tipo = "REIMPRESSAO_ENVIADA" if reimpressao else "IMPRESSAO_ENVIADA"
    else:
        tipo = "FALHA_IMPRESSAO"
    session.add(_evento(senha, tipo, ctx, detalhe=detalhe))
    await session.commit()
    return await carregar(session, senha.id)
