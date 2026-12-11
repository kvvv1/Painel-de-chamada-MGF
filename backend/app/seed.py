"""Dados iniciais: configuração, administrador inicial (via ambiente) e, opcionalmente, dados de demonstração."""

import logging

from sqlalchemy import func, select

from app.config import settings
from app.db import SessionLocal
from app.models import Dispositivo, PontoAtendimento, Servico, Setor, SetorServico, Unidade, Usuario
from app.seguranca import hash_chave, hash_senha
from app.senhas.servico import carregar_config

log = logging.getLogger(__name__)

SETORES = [("COM", "Atendimento Comercial"), ("FIN", "Financeiro")]
SERVICOS = [
    ("2VIA", "Segunda via de conta", "Emissão de segunda via da conta de água", "COM"),
    ("LIGNOVA", "Ligação nova", "Pedido de ligação de água e esgoto", "COM"),
    ("TITULAR", "Troca de titularidade", "Transferência da titularidade do imóvel", "COM"),
    ("RELIG", "Religação", "Religação do fornecimento de água", "COM"),
    ("PARCEL", "Parcelamento de débitos", "Negociação e parcelamento de débitos", "FIN"),
    ("CERTID", "Certidão de débitos", "Emissão de certidão negativa de débitos", "FIN"),
]
PONTOS = [("G01", "Guichê 01", "COM"), ("G02", "Guichê 02", "COM"), ("G03", "Guichê 03", "FIN")]


async def carregar_iniciais() -> None:
    cfg = settings()
    async with SessionLocal() as session:
        await carregar_config(session)
        sem_usuarios = (await session.execute(select(func.count()).select_from(Usuario))).scalar_one() == 0
        if sem_usuarios and cfg.admin_login_inicial and cfg.admin_senha_inicial:
            session.add(
                Usuario(
                    nome="Administrador",
                    login=cfg.admin_login_inicial.lower(),
                    senha_hash=hash_senha(cfg.admin_senha_inicial),
                    perfil="ADMIN",
                )
            )
            log.info("administrador inicial criado: %s", cfg.admin_login_inicial)
        await session.commit()

        sem_unidades = (await session.execute(select(func.count()).select_from(Unidade))).scalar_one() == 0
        if cfg.carregar_demo and sem_unidades:
            await _demo(session)
            await session.commit()
            log.info("dados de demonstração carregados")


async def _demo(session) -> None:
    cfg = settings()
    sede = Unidade(codigo="SEDE", nome="Sede", descricao="Praça Maria José Cambraia Ribeiro, 180 - Centro")
    session.add(sede)
    await session.flush()
    setores: dict[str, Setor] = {}
    for codigo, nome in SETORES:
        setores[codigo] = Setor(unidade_id=sede.id, codigo=codigo, nome=nome)
        session.add(setores[codigo])
    await session.flush()
    for codigo, nome, descricao, setor in SERVICOS:
        servico = Servico(codigo=codigo, nome=nome, descricao=descricao)
        session.add(servico)
        await session.flush()
        session.add(SetorServico(setor_id=setores[setor].id, servico_id=servico.id))
    for codigo, nome, setor in PONTOS:
        session.add(PontoAtendimento(unidade_id=sede.id, setor_id=setores[setor].id, codigo=codigo, nome=nome))
    if cfg.admin_senha_inicial:
        for i in (1, 2):
            session.add(
                Usuario(
                    nome=f"Atendente {i:02d}",
                    login=f"atendente{i}",
                    senha_hash=hash_senha(cfg.admin_senha_inicial),
                    perfil="ATENDENTE",
                    unidades=[sede],
                )
            )
    for tipo, nome, chave in (
        ("TOTEM", "Totem da recepção", cfg.demo_chave_totem),
        ("PAINEL", "TV da recepção", cfg.demo_chave_painel),
    ):
        if chave:
            session.add(Dispositivo(nome=nome, tipo=tipo, unidade_id=sede.id, chave_hash=hash_chave(chave)))
