"""Modelo relacional do Painel de Chamada. Datas em UTC (timestamptz); exibição em America/Sao_Paulo."""

from datetime import date, datetime

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db import Base

NIVEIS = ("N", "P")
STATUS = ("AGUARDANDO", "CHAMADA", "EM_ATENDIMENTO", "FINALIZADA", "REMOVIDA")
STATUS_ATIVOS_NO_PONTO = ("CHAMADA", "EM_ATENDIMENTO")
PERFIS = ("ADMIN", "ATENDENTE")
TIPOS_DISPOSITIVO = ("TOTEM", "PAINEL")
TIPOS_EVENTO = (
    "EMITIDA",
    "CHAMADA",
    "RECHAMADA",
    "INICIADA",
    "FINALIZADA",
    "REMOVIDA",
    "IMPRESSAO_ENVIADA",
    "REIMPRESSAO_ENVIADA",
    "FALHA_IMPRESSAO",
)


def _in(coluna: str, valores: tuple[str, ...]) -> str:
    return f"{coluna} IN ({', '.join(repr(v) for v in valores)})"


class Unidade(Base):
    __tablename__ = "unidade"
    id: Mapped[int] = mapped_column(primary_key=True)
    codigo: Mapped[str] = mapped_column(String(20), unique=True)
    nome: Mapped[str] = mapped_column(String(120))
    descricao: Mapped[str | None] = mapped_column(Text)
    ativo: Mapped[bool] = mapped_column(Boolean, default=True, server_default="true")


class Setor(Base):
    __tablename__ = "setor"
    __table_args__ = (UniqueConstraint("unidade_id", "codigo"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    unidade_id: Mapped[int] = mapped_column(ForeignKey("unidade.id"), index=True)
    codigo: Mapped[str] = mapped_column(String(20))
    nome: Mapped[str] = mapped_column(String(120))
    ativo: Mapped[bool] = mapped_column(Boolean, default=True, server_default="true")
    unidade: Mapped[Unidade] = relationship(lazy="joined")


class Servico(Base):
    """Catálogo de serviços. A disponibilidade por unidade/setor fica em SetorServico."""

    __tablename__ = "servico"
    id: Mapped[int] = mapped_column(primary_key=True)
    codigo: Mapped[str] = mapped_column(String(20), unique=True)
    nome: Mapped[str] = mapped_column(String(120))
    descricao: Mapped[str | None] = mapped_column(Text)
    ativo: Mapped[bool] = mapped_column(Boolean, default=True, server_default="true")


class SetorServico(Base):
    """Oferta: o serviço X é atendido pelo setor Y (e, portanto, na unidade do setor)."""

    __tablename__ = "setor_servico"
    __table_args__ = (UniqueConstraint("setor_id", "servico_id"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    setor_id: Mapped[int] = mapped_column(ForeignKey("setor.id"), index=True)
    servico_id: Mapped[int] = mapped_column(ForeignKey("servico.id"), index=True)
    ativo: Mapped[bool] = mapped_column(Boolean, default=True, server_default="true")
    setor: Mapped[Setor] = relationship(lazy="joined")
    servico: Mapped[Servico] = relationship(lazy="joined")


class PontoAtendimento(Base):
    __tablename__ = "ponto_atendimento"
    __table_args__ = (UniqueConstraint("unidade_id", "codigo"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    unidade_id: Mapped[int] = mapped_column(ForeignKey("unidade.id"), index=True)
    setor_id: Mapped[int] = mapped_column(ForeignKey("setor.id"), index=True)
    codigo: Mapped[str] = mapped_column(String(20))
    nome: Mapped[str] = mapped_column(String(80))
    emite_som: Mapped[bool] = mapped_column(Boolean, default=True, server_default="true")
    ativo: Mapped[bool] = mapped_column(Boolean, default=True, server_default="true")
    setor: Mapped[Setor] = relationship(lazy="joined")


class Usuario(Base):
    __tablename__ = "usuario"
    __table_args__ = (CheckConstraint(_in("perfil", PERFIS), name="ck_usuario_perfil"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    nome: Mapped[str] = mapped_column(String(120))
    login: Mapped[str] = mapped_column(String(60), unique=True)
    senha_hash: Mapped[str | None] = mapped_column(String(100))
    perfil: Mapped[str] = mapped_column(String(10))
    gestcom_id: Mapped[str | None] = mapped_column(String(40), unique=True)
    ativo: Mapped[bool] = mapped_column(Boolean, default=True, server_default="true")
    unidades: Mapped[list[Unidade]] = relationship(secondary="usuario_unidade", lazy="selectin")


class UsuarioUnidade(Base):
    __tablename__ = "usuario_unidade"
    usuario_id: Mapped[int] = mapped_column(ForeignKey("usuario.id", ondelete="CASCADE"), primary_key=True)
    unidade_id: Mapped[int] = mapped_column(ForeignKey("unidade.id"), primary_key=True)


class Dispositivo(Base):
    """Totem ou painel (TV). Autentica com uma chave própria, sem login de pessoa."""

    __tablename__ = "dispositivo"
    __table_args__ = (CheckConstraint(_in("tipo", TIPOS_DISPOSITIVO), name="ck_dispositivo_tipo"),)
    id: Mapped[int] = mapped_column(primary_key=True)
    nome: Mapped[str] = mapped_column(String(80))
    tipo: Mapped[str] = mapped_column(String(10))
    unidade_id: Mapped[int] = mapped_column(ForeignKey("unidade.id"), index=True)
    chave_hash: Mapped[str] = mapped_column(String(64), unique=True)
    ativo: Mapped[bool] = mapped_column(Boolean, default=True, server_default="true")
    ultimo_acesso: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    unidade: Mapped[Unidade] = relationship(lazy="joined")


class SequenciaSenha(Base):
    """Último número emitido por unidade, dia e nível. Incrementada atomicamente (upsert)."""

    __tablename__ = "sequencia_senha"
    unidade_id: Mapped[int] = mapped_column(ForeignKey("unidade.id"), primary_key=True)
    data_ref: Mapped[date] = mapped_column(Date, primary_key=True)
    nivel: Mapped[str] = mapped_column(String(1), primary_key=True)
    ultimo_numero: Mapped[int] = mapped_column(Integer)


class Senha(Base):
    __tablename__ = "senha"
    __table_args__ = (
        UniqueConstraint("unidade_id", "data_ref", "nivel", "numero", name="uq_senha_numero"),
        CheckConstraint(_in("nivel", NIVEIS), name="ck_senha_nivel"),
        CheckConstraint(_in("status", STATUS), name="ck_senha_status"),
        CheckConstraint("origem IN ('TOTEM', 'BALCAO')", name="ck_senha_origem"),
        Index("ix_senha_fila", "unidade_id", "status", "nivel", "emitida_em"),
        Index("ix_senha_ponto_ativo", "ponto_id", "status"),
        Index("ix_senha_emitida", "emitida_em"),
    )
    id: Mapped[int] = mapped_column(primary_key=True)
    unidade_id: Mapped[int] = mapped_column(ForeignKey("unidade.id"))
    setor_id: Mapped[int] = mapped_column(ForeignKey("setor.id"))
    servico_id: Mapped[int] = mapped_column(ForeignKey("servico.id"))
    nivel: Mapped[str] = mapped_column(String(1))
    data_ref: Mapped[date] = mapped_column(Date)
    numero: Mapped[int] = mapped_column(Integer)
    codigo: Mapped[str] = mapped_column(String(12))
    status: Mapped[str] = mapped_column(String(16), default="AGUARDANDO")
    origem: Mapped[str] = mapped_column(String(8))
    chave_idempotencia: Mapped[str | None] = mapped_column(String(64), unique=True)
    dispositivo_id: Mapped[int | None] = mapped_column(ForeignKey("dispositivo.id"))
    emitida_por_id: Mapped[int | None] = mapped_column(ForeignKey("usuario.id"))
    ponto_id: Mapped[int | None] = mapped_column(ForeignKey("ponto_atendimento.id"))
    atendente_id: Mapped[int | None] = mapped_column(ForeignKey("usuario.id"))
    emitida_em: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    primeira_chamada_em: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    ultima_chamada_em: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    qtd_chamadas: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    inicio_em: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    fim_em: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    removida_em: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    removida_por_id: Mapped[int | None] = mapped_column(ForeignKey("usuario.id"))
    motivo_remocao: Mapped[str | None] = mapped_column(String(200))
    qtd_impressoes: Mapped[int] = mapped_column(Integer, default=0, server_default="0")

    unidade: Mapped[Unidade] = relationship(lazy="joined")
    setor: Mapped[Setor] = relationship(lazy="joined")
    servico: Mapped[Servico] = relationship(lazy="joined")
    ponto: Mapped[PontoAtendimento | None] = relationship(lazy="joined")
    atendente: Mapped[Usuario | None] = relationship(foreign_keys=[atendente_id], lazy="joined")


class EventoSenha(Base):
    __tablename__ = "evento_senha"
    __table_args__ = (
        CheckConstraint(_in("tipo", TIPOS_EVENTO), name="ck_evento_tipo"),
        Index("ix_evento_senha", "senha_id", "em"),
        Index("ix_evento_unidade_tipo", "unidade_id", "tipo", "em"),
    )
    id: Mapped[int] = mapped_column(primary_key=True)
    senha_id: Mapped[int] = mapped_column(ForeignKey("senha.id"))
    unidade_id: Mapped[int] = mapped_column(ForeignKey("unidade.id"))
    tipo: Mapped[str] = mapped_column(String(24))
    em: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    usuario_id: Mapped[int | None] = mapped_column(ForeignKey("usuario.id"))
    dispositivo_id: Mapped[int | None] = mapped_column(ForeignKey("dispositivo.id"))
    ponto_id: Mapped[int | None] = mapped_column(ForeignKey("ponto_atendimento.id"))
    detalhe: Mapped[str | None] = mapped_column(String(200))


class Configuracao(Base):
    """Linha única (id = 1) com as configurações operacionais."""

    __tablename__ = "configuracao"
    __table_args__ = (
        CheckConstraint("id = 1", name="ck_configuracao_unica"),
        CheckConstraint("impressora_linguagem IN ('CPCL', 'ESCPOS')", name="ck_config_linguagem"),
        CheckConstraint("impressora_modo IN ('AGENTE', 'NAVEGADOR', 'DESLIGADA')", name="ck_config_modo"),
    )
    id: Mapped[int] = mapped_column(primary_key=True, default=1)
    som_habilitado: Mapped[bool] = mapped_column(Boolean, default=True)
    prefixo_normal: Mapped[str] = mapped_column(String(3), default="N")
    prefixo_prioritario: Mapped[str] = mapped_column(String(3), default="P")
    digitos: Mapped[int] = mapped_column(Integer, default=3)
    totem_retorno_segundos: Mapped[int] = mapped_column(Integer, default=8)
    impressora_modo: Mapped[str] = mapped_column(String(10), default="AGENTE")
    impressora_linguagem: Mapped[str] = mapped_column(String(6), default="CPCL")
    impressora_agente_url: Mapped[str] = mapped_column(String(120), default="http://127.0.0.1:9180")
    impressora_largura_pontos: Mapped[int] = mapped_column(Integer, default=576)
    impressora_pagina_codigo: Mapped[str] = mapped_column(String(10), default="CP850")
    impressora_sem_acentos: Mapped[bool] = mapped_column(Boolean, default=False)
    comprovante_titulo: Mapped[str] = mapped_column(String(60), default="SAAE DE OLIVEIRA")
    comprovante_subtitulo: Mapped[str] = mapped_column(String(60), default="PAINEL DE ATENDIMENTO")
    comprovante_rodape: Mapped[str] = mapped_column(String(120), default="Aguarde a chamada no painel.")
