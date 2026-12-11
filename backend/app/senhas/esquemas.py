from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

Nivel = Literal["N", "P"]
NOME_NIVEL = {"N": "Normal", "P": "Prioritário"}


class Ref(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    nome: str


class SenhaOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    codigo: str
    nivel: Nivel
    status: str
    origem: str
    unidade: Ref
    setor: Ref
    servico: Ref
    ponto: Ref | None
    atendente: Ref | None
    emitida_em: datetime
    primeira_chamada_em: datetime | None
    ultima_chamada_em: datetime | None
    inicio_em: datetime | None
    fim_em: datetime | None
    removida_em: datetime | None
    motivo_remocao: str | None
    qtd_chamadas: int
    qtd_impressoes: int


class SenhaPainel(BaseModel):
    """Dados da chamada no painel autenticado, sem informações do cidadão."""

    id: int
    codigo: str
    nivel: Nivel
    nivel_nome: str
    servico: str
    local: str
    chamada_em: datetime


class EmissaoIn(BaseModel):
    oferta_id: int
    nivel: Nivel
    chave_idempotencia: str | None = Field(default=None, max_length=64)


class FiltrosFila(BaseModel):
    setor_ids: list[int] = []
    servico_ids: list[int] = []
    niveis: list[Nivel] = []


class ChamarProximaIn(FiltrosFila):
    ponto_id: int


class PontoIn(BaseModel):
    ponto_id: int


class RemoverIn(BaseModel):
    ponto_id: int | None = None
    motivo: str = Field(min_length=3, max_length=200)


class ImpressaoIn(BaseModel):
    resultado: Literal["ENVIADA", "FALHA"]
    reimpressao: bool = False
    detalhe: str | None = Field(default=None, max_length=200)


class FilaOut(BaseModel):
    senhas: list[SenhaOut]
    total: int
    normais: int
    prioritarias: int


class EstadoPainel(BaseModel):
    unidade: str
    atual: SenhaPainel | None
    ultimas: list[SenhaPainel]
    som_habilitado: bool
