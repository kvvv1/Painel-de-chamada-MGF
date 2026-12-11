"""Relatórios de tempo por etapa (req. 235).

Fórmulas (em segundos, por senha):
- espera            = primeira_chamada_em - emitida_em
- chamada_inicio    = inicio_em - primeira_chamada_em
- atendimento       = fim_em - inicio_em
- total             = fim_em - emitida_em
Uma etapa só é calculada quando os dois horários existem; as médias consideram apenas as senhas
em que a etapa foi calculada (registros incompletos não distorcem os indicadores).
"""

import csv
import io
from datetime import date, datetime, time, timedelta
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, status
from fastapi.responses import StreamingResponse
from pydantic import BaseModel
from sqlalchemy import Select, and_, func, select

from app.models import STATUS, Senha
from app.seguranca import CtxAdmin, Sessao
from app.tempo import fuso, hoje_local, local

rotas = APIRouter(prefix="/api/relatorios", tags=["relatorios"])

LIMITE_LINHAS = 2000


class Filtros(BaseModel):
    data_inicio: date
    data_fim: date
    unidade_id: int | None = None
    setor_id: int | None = None
    servico_id: int | None = None
    atendente_id: int | None = None
    ponto_id: int | None = None
    nivel: Literal["N", "P"] | None = None
    status: str | None = None


def filtros(
    data_inicio: date | None = None,
    data_fim: date | None = None,
    unidade_id: int | None = None,
    setor_id: int | None = None,
    servico_id: int | None = None,
    atendente_id: int | None = None,
    ponto_id: int | None = None,
    nivel: Literal["N", "P"] | None = None,
    status_: str | None = Query(default=None, alias="status"),
) -> Filtros:
    hoje = hoje_local()
    f = Filtros(
        data_inicio=data_inicio or hoje,
        data_fim=data_fim or hoje,
        unidade_id=unidade_id,
        setor_id=setor_id,
        servico_id=servico_id,
        atendente_id=atendente_id,
        ponto_id=ponto_id,
        nivel=nivel,
        status=status_,
    )
    if f.data_fim < f.data_inicio:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "A data final é anterior à inicial")
    if f.status and f.status not in STATUS:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Situação inválida")
    return f


def _aplicar(consulta: Select, f: Filtros) -> Select:
    inicio = datetime.combine(f.data_inicio, time.min, tzinfo=fuso())
    fim = datetime.combine(f.data_fim + timedelta(days=1), time.min, tzinfo=fuso())
    consulta = consulta.where(Senha.emitida_em >= inicio, Senha.emitida_em < fim)
    for campo, valor in (
        (Senha.unidade_id, f.unidade_id),
        (Senha.setor_id, f.setor_id),
        (Senha.servico_id, f.servico_id),
        (Senha.atendente_id, f.atendente_id),
        (Senha.ponto_id, f.ponto_id),
        (Senha.nivel, f.nivel),
        (Senha.status, f.status),
    ):
        if valor is not None:
            consulta = consulta.where(campo == valor)
    return consulta


def _media(fim, inicio):
    return func.avg(func.extract("epoch", fim - inicio)).filter(and_(fim.is_not(None), inicio.is_not(None)))


class Indicadores(BaseModel):
    emitidas: int
    finalizadas: int
    removidas: int
    em_aberto: int
    normais: int
    prioritarias: int
    tempo_medio_espera: float | None
    tempo_medio_chamada_inicio: float | None
    tempo_medio_atendimento: float | None
    tempo_medio_total: float | None


class LinhaRelatorio(BaseModel):
    id: int
    codigo: str
    servico: str
    nivel: str
    unidade: str
    setor: str
    ponto: str | None
    atendente: str | None
    status: str
    emitida_em: datetime
    primeira_chamada_em: datetime | None
    inicio_em: datetime | None
    fim_em: datetime | None
    removida_em: datetime | None
    motivo_remocao: str | None
    qtd_chamadas: int
    espera: float | None
    chamada_inicio: float | None
    atendimento: float | None
    total: float | None


class Relatorio(BaseModel):
    indicadores: Indicadores
    por_nivel: dict[str, Indicadores]
    linhas: list[LinhaRelatorio]
    linhas_truncadas: bool


def _segundos(fim: datetime | None, inicio: datetime | None) -> float | None:
    if fim is None or inicio is None:
        return None
    return round((fim - inicio).total_seconds(), 1)


def _linha(s: Senha) -> LinhaRelatorio:
    return LinhaRelatorio(
        id=s.id,
        codigo=s.codigo,
        servico=s.servico.nome,
        nivel="Prioritário" if s.nivel == "P" else "Normal",
        unidade=s.unidade.nome,
        setor=s.setor.nome,
        ponto=s.ponto.nome if s.ponto else None,
        atendente=s.atendente.nome if s.atendente else None,
        status=s.status,
        emitida_em=s.emitida_em,
        primeira_chamada_em=s.primeira_chamada_em,
        inicio_em=s.inicio_em,
        fim_em=s.fim_em,
        removida_em=s.removida_em,
        motivo_remocao=s.motivo_remocao,
        qtd_chamadas=s.qtd_chamadas,
        espera=_segundos(s.primeira_chamada_em, s.emitida_em),
        chamada_inicio=_segundos(s.inicio_em, s.primeira_chamada_em),
        atendimento=_segundos(s.fim_em, s.inicio_em),
        total=_segundos(s.fim_em, s.emitida_em),
    )


async def _indicadores(session: Sessao, f: Filtros) -> Indicadores:
    consulta = _aplicar(
        select(
            func.count(),
            func.count().filter(Senha.status == "FINALIZADA"),
            func.count().filter(Senha.status == "REMOVIDA"),
            func.count().filter(Senha.status.in_(("AGUARDANDO", "CHAMADA", "EM_ATENDIMENTO"))),
            func.count().filter(Senha.nivel == "N"),
            func.count().filter(Senha.nivel == "P"),
            _media(Senha.primeira_chamada_em, Senha.emitida_em),
            _media(Senha.inicio_em, Senha.primeira_chamada_em),
            _media(Senha.fim_em, Senha.inicio_em),
            _media(Senha.fim_em, Senha.emitida_em),
        ).select_from(Senha),
        f,
    )
    r = (await session.execute(consulta)).one()

    def arred(valor) -> float | None:
        return None if valor is None else round(float(valor), 1)

    return Indicadores(
        emitidas=r[0],
        finalizadas=r[1],
        removidas=r[2],
        em_aberto=r[3],
        normais=r[4],
        prioritarias=r[5],
        tempo_medio_espera=arred(r[6]),
        tempo_medio_chamada_inicio=arred(r[7]),
        tempo_medio_atendimento=arred(r[8]),
        tempo_medio_total=arred(r[9]),
    )


@rotas.get("", response_model=Relatorio)
async def relatorio(_: CtxAdmin, session: Sessao, f: Filtros = Depends(filtros)):
    linhas = list(
        (
            await session.execute(_aplicar(select(Senha), f).order_by(Senha.emitida_em).limit(LIMITE_LINHAS + 1))
        ).scalars()
    )
    return Relatorio(
        indicadores=await _indicadores(session, f),
        por_nivel={
            nivel: await _indicadores(session, f.model_copy(update={"nivel": nivel}))
            for nivel in ("N", "P")
            if f.nivel in (None, nivel)
        },
        linhas=[_linha(s) for s in linhas[:LIMITE_LINHAS]],
        linhas_truncadas=len(linhas) > LIMITE_LINHAS,
    )


def _hhmmss(segundos: float | None) -> str:
    if segundos is None:
        return ""
    total = int(round(segundos))
    return f"{total // 3600:02d}:{total % 3600 // 60:02d}:{total % 60:02d}"


def _data(momento: datetime | None) -> str:
    return local(momento).strftime("%d/%m/%Y %H:%M:%S") if momento else ""


@rotas.get("/csv")
async def relatorio_csv(_: CtxAdmin, session: Sessao, f: Filtros = Depends(filtros)):
    senhas = (await session.execute(_aplicar(select(Senha), f).order_by(Senha.emitida_em))).scalars()
    buffer = io.StringIO()
    buffer.write("﻿")  # BOM para o Excel reconhecer UTF-8
    escritor = csv.writer(buffer, delimiter=";")
    escritor.writerow(
        [
            "Senha", "Serviço", "Nível", "Unidade", "Setor", "Guichê", "Atendente", "Emissão", "Primeira chamada",
            "Início", "Finalização", "Remoção", "Motivo da remoção", "Chamadas", "Espera", "Chamada até início",
            "Atendimento", "Total", "Situação",
        ]
    )
    for s in senhas:
        l = _linha(s)
        escritor.writerow(
            [
                l.codigo, l.servico, l.nivel, l.unidade, l.setor, l.ponto or "", l.atendente or "",
                _data(l.emitida_em), _data(l.primeira_chamada_em), _data(l.inicio_em), _data(l.fim_em),
                _data(l.removida_em), l.motivo_remocao or "", l.qtd_chamadas, _hhmmss(l.espera),
                _hhmmss(l.chamada_inicio), _hhmmss(l.atendimento), _hhmmss(l.total), l.status,
            ]
        )
    nome = f"relatorio-atendimento-{f.data_inicio}-{f.data_fim}.csv"
    return StreamingResponse(
        iter([buffer.getvalue()]),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{nome}"'},
    )
