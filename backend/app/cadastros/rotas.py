"""Cadastros: unidades, setores, serviços, ofertas (serviço x setor), pontos, usuários, dispositivos, configuração.

Leitura: administrador e atendentes (restrito às unidades do atendente).
Escrita: somente administrador. Nenhum registro é excluído fisicamente: usa-se o campo "ativo".
"""

from datetime import datetime
from typing import Literal

from fastapi import APIRouter, HTTPException, status
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from app.models import (
    Configuracao,
    Dispositivo,
    PontoAtendimento,
    Servico,
    Setor,
    SetorServico,
    Unidade,
    Usuario,
)
from app.seguranca import CtxAdmin, CtxEmissor, CtxUsuario, Sessao, hash_chave, hash_senha, nova_chave_dispositivo
from app.senhas.servico import carregar_config

rotas = APIRouter(prefix="/api", tags=["cadastros"])

Codigo = Field(min_length=1, max_length=20, pattern=r"^[A-Za-z0-9_.-]+$")
Nome = Field(min_length=1, max_length=120)


class Base_(BaseModel):
    model_config = ConfigDict(from_attributes=True)


async def _salvar(session: Sessao, objeto):
    session.add(objeto)
    try:
        await session.commit()
    except IntegrityError as erro:
        await session.rollback()
        raise HTTPException(status.HTTP_409_CONFLICT, "Já existe um cadastro com este código ou combinação") from erro
    await session.refresh(objeto)
    return objeto


async def _obter(session: Sessao, modelo, id_: int):
    objeto = await session.get(modelo, id_)
    if objeto is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Registro não encontrado")
    return objeto


def _aplicar(objeto, dados: BaseModel) -> None:
    for campo, valor in dados.model_dump(exclude_unset=True).items():
        setattr(objeto, campo, valor)


async def _validar_unidade(session: Sessao, unidade_id: int) -> None:
    await _obter(session, Unidade, unidade_id)


# ------------------------------------------------------------------ unidades


class UnidadeIn(Base_):
    codigo: str = Codigo
    nome: str = Nome
    descricao: str | None = Field(default=None, max_length=500)
    ativo: bool = True


class UnidadeOut(UnidadeIn):
    id: int


@rotas.get("/unidades", response_model=list[UnidadeOut])
async def listar_unidades(ctx: CtxUsuario, session: Sessao):
    consulta = select(Unidade).order_by(Unidade.nome)
    permitidas = ctx.unidades()
    if permitidas is not None:
        consulta = consulta.where(Unidade.id.in_(permitidas))
    return list((await session.execute(consulta)).scalars())


@rotas.post("/unidades", response_model=UnidadeOut, status_code=201)
async def criar_unidade(dados: UnidadeIn, _: CtxAdmin, session: Sessao):
    return await _salvar(session, Unidade(**dados.model_dump()))


@rotas.put("/unidades/{id_}", response_model=UnidadeOut)
async def alterar_unidade(id_: int, dados: UnidadeIn, _: CtxAdmin, session: Sessao):
    objeto = await _obter(session, Unidade, id_)
    _aplicar(objeto, dados)
    return await _salvar(session, objeto)


# ------------------------------------------------------------------ setores


class SetorIn(Base_):
    unidade_id: int
    codigo: str = Codigo
    nome: str = Nome
    ativo: bool = True


class SetorOut(SetorIn):
    id: int
    unidade_nome: str | None = None


def _setor_out(s: Setor) -> SetorOut:
    return SetorOut(
        id=s.id, unidade_id=s.unidade_id, codigo=s.codigo, nome=s.nome, ativo=s.ativo, unidade_nome=s.unidade.nome
    )


@rotas.get("/setores", response_model=list[SetorOut])
async def listar_setores(ctx: CtxUsuario, session: Sessao, unidade_id: int | None = None):
    consulta = select(Setor).order_by(Setor.nome)
    if unidade_id is not None:
        consulta = consulta.where(Setor.unidade_id == unidade_id)
    permitidas = ctx.unidades()
    if permitidas is not None:
        consulta = consulta.where(Setor.unidade_id.in_(permitidas))
    return [_setor_out(s) for s in (await session.execute(consulta)).scalars()]


@rotas.post("/setores", response_model=SetorOut, status_code=201)
async def criar_setor(dados: SetorIn, _: CtxAdmin, session: Sessao):
    await _validar_unidade(session, dados.unidade_id)
    setor = await _salvar(session, Setor(**dados.model_dump()))
    return _setor_out(await _obter(session, Setor, setor.id))


@rotas.put("/setores/{id_}", response_model=SetorOut)
async def alterar_setor(id_: int, dados: SetorIn, _: CtxAdmin, session: Sessao):
    await _validar_unidade(session, dados.unidade_id)
    objeto = await _obter(session, Setor, id_)
    _aplicar(objeto, dados)
    await _salvar(session, objeto)
    return _setor_out(objeto)


# ------------------------------------------------------------------ serviços e ofertas


class ServicoIn(Base_):
    codigo: str = Codigo
    nome: str = Nome
    descricao: str | None = Field(default=None, max_length=500)
    ativo: bool = True


class OfertaOut(Base_):
    id: int
    setor_id: int
    setor_nome: str
    unidade_id: int
    unidade_nome: str
    ativo: bool


class ServicoOut(ServicoIn):
    id: int
    ofertas: list[OfertaOut] = []


async def _servico_out(session: Sessao, servico: Servico) -> ServicoOut:
    ofertas = (
        await session.execute(select(SetorServico).where(SetorServico.servico_id == servico.id))
    ).scalars()
    return ServicoOut(
        id=servico.id,
        codigo=servico.codigo,
        nome=servico.nome,
        descricao=servico.descricao,
        ativo=servico.ativo,
        ofertas=[
            OfertaOut(
                id=o.id,
                setor_id=o.setor_id,
                setor_nome=o.setor.nome,
                unidade_id=o.setor.unidade_id,
                unidade_nome=o.setor.unidade.nome,
                ativo=o.ativo,
            )
            for o in ofertas
        ],
    )


@rotas.get("/servicos", response_model=list[ServicoOut])
async def listar_servicos(ctx: CtxUsuario, session: Sessao):
    servicos = (await session.execute(select(Servico).order_by(Servico.nome))).scalars()
    saida = [await _servico_out(session, s) for s in servicos]
    permitidas = ctx.unidades()
    if permitidas is not None:
        for s in saida:
            s.ofertas = [o for o in s.ofertas if o.unidade_id in permitidas]
        saida = [s for s in saida if s.ofertas]
    return saida


@rotas.post("/servicos", response_model=ServicoOut, status_code=201)
async def criar_servico(dados: ServicoIn, _: CtxAdmin, session: Sessao):
    return await _servico_out(session, await _salvar(session, Servico(**dados.model_dump())))


@rotas.put("/servicos/{id_}", response_model=ServicoOut)
async def alterar_servico(id_: int, dados: ServicoIn, _: CtxAdmin, session: Sessao):
    objeto = await _obter(session, Servico, id_)
    _aplicar(objeto, dados)
    return await _servico_out(session, await _salvar(session, objeto))


class OfertaIn(BaseModel):
    setor_id: int
    ativo: bool = True


@rotas.put("/servicos/{id_}/ofertas", response_model=ServicoOut)
async def definir_oferta(id_: int, dados: OfertaIn, _: CtxAdmin, session: Sessao):
    """Vincula (ou ativa/desativa) o serviço em um setor. O vínculo nunca é excluído."""
    servico = await _obter(session, Servico, id_)
    await _obter(session, Setor, dados.setor_id)
    oferta = (
        await session.execute(
            select(SetorServico).where(SetorServico.servico_id == id_, SetorServico.setor_id == dados.setor_id)
        )
    ).scalar_one_or_none()
    if oferta is None:
        oferta = SetorServico(servico_id=id_, setor_id=dados.setor_id, ativo=dados.ativo)
    else:
        oferta.ativo = dados.ativo
    await _salvar(session, oferta)
    return await _servico_out(session, servico)


# ------------------------------------------------------------------ pontos de atendimento


class PontoIn(Base_):
    setor_id: int
    codigo: str = Codigo
    nome: str = Field(min_length=1, max_length=80)
    emite_som: bool = True
    ativo: bool = True


class PontoOut(PontoIn):
    id: int
    unidade_id: int
    setor_nome: str
    unidade_nome: str


def _ponto_out(p: PontoAtendimento) -> PontoOut:
    return PontoOut(
        id=p.id,
        setor_id=p.setor_id,
        codigo=p.codigo,
        nome=p.nome,
        emite_som=p.emite_som,
        ativo=p.ativo,
        unidade_id=p.unidade_id,
        setor_nome=p.setor.nome,
        unidade_nome=p.setor.unidade.nome,
    )


@rotas.get("/pontos", response_model=list[PontoOut])
async def listar_pontos(ctx: CtxUsuario, session: Sessao, unidade_id: int | None = None):
    consulta = select(PontoAtendimento).order_by(PontoAtendimento.nome)
    if unidade_id is not None:
        consulta = consulta.where(PontoAtendimento.unidade_id == unidade_id)
    permitidas = ctx.unidades()
    if permitidas is not None:
        consulta = consulta.where(PontoAtendimento.unidade_id.in_(permitidas))
    return [_ponto_out(p) for p in (await session.execute(consulta)).scalars()]


@rotas.post("/pontos", response_model=PontoOut, status_code=201)
async def criar_ponto(dados: PontoIn, _: CtxAdmin, session: Sessao):
    setor = await _obter(session, Setor, dados.setor_id)
    ponto = await _salvar(session, PontoAtendimento(**dados.model_dump(), unidade_id=setor.unidade_id))
    return _ponto_out(await _obter(session, PontoAtendimento, ponto.id))


@rotas.put("/pontos/{id_}", response_model=PontoOut)
async def alterar_ponto(id_: int, dados: PontoIn, _: CtxAdmin, session: Sessao):
    setor = await _obter(session, Setor, dados.setor_id)
    objeto = await _obter(session, PontoAtendimento, id_)
    _aplicar(objeto, dados)
    objeto.unidade_id = setor.unidade_id
    await _salvar(session, objeto)
    return _ponto_out(await _obter(session, PontoAtendimento, id_))


# ------------------------------------------------------------------ usuários


class UsuarioIn(BaseModel):
    nome: str = Nome
    login: str = Field(min_length=3, max_length=60, pattern=r"^[A-Za-z0-9_.@-]+$")
    senha: str | None = Field(default=None, min_length=8, max_length=200)
    perfil: Literal["ADMIN", "ATENDENTE"]
    gestcom_id: str | None = Field(default=None, max_length=40)
    unidade_ids: list[int] = []
    ativo: bool = True


class UsuarioOut(BaseModel):
    id: int
    nome: str
    login: str
    perfil: str
    gestcom_id: str | None
    unidade_ids: list[int]
    ativo: bool


def _usuario_out(u: Usuario) -> UsuarioOut:
    return UsuarioOut(
        id=u.id,
        nome=u.nome,
        login=u.login,
        perfil=u.perfil,
        gestcom_id=u.gestcom_id,
        unidade_ids=[x.id for x in u.unidades],
        ativo=u.ativo,
    )


async def _preencher_usuario(session: Sessao, usuario: Usuario, dados: UsuarioIn) -> None:
    usuario.nome = dados.nome
    usuario.login = dados.login.strip().lower()
    usuario.perfil = dados.perfil
    usuario.gestcom_id = (dados.gestcom_id or "").strip() or None
    usuario.ativo = dados.ativo
    if dados.senha:
        usuario.senha_hash = hash_senha(dados.senha)
    unidades = (await session.execute(select(Unidade).where(Unidade.id.in_(dados.unidade_ids)))).scalars()
    usuario.unidades = list(unidades)


@rotas.get("/usuarios", response_model=list[UsuarioOut])
async def listar_usuarios(_: CtxAdmin, session: Sessao):
    return [_usuario_out(u) for u in (await session.execute(select(Usuario).order_by(Usuario.nome))).scalars()]


@rotas.post("/usuarios", response_model=UsuarioOut, status_code=201)
async def criar_usuario(dados: UsuarioIn, _: CtxAdmin, session: Sessao):
    if not dados.senha and not dados.gestcom_id:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Informe uma senha ou o ID do Gestcom")
    usuario = Usuario()
    await _preencher_usuario(session, usuario, dados)
    return _usuario_out(await _salvar(session, usuario))


@rotas.put("/usuarios/{id_}", response_model=UsuarioOut)
async def alterar_usuario(id_: int, dados: UsuarioIn, ctx: CtxAdmin, session: Sessao):
    usuario = await _obter(session, Usuario, id_)
    if ctx.usuario and ctx.usuario.id == id_ and (not dados.ativo or dados.perfil != "ADMIN"):
        raise HTTPException(status.HTTP_409_CONFLICT, "Você não pode desativar nem rebaixar o próprio usuário")
    await _preencher_usuario(session, usuario, dados)
    return _usuario_out(await _salvar(session, usuario))


# ------------------------------------------------------------------ dispositivos (totem e painel)


class DispositivoIn(BaseModel):
    nome: str = Field(min_length=1, max_length=80)
    tipo: Literal["TOTEM", "PAINEL"]
    unidade_id: int
    ativo: bool = True


class DispositivoOut(Base_):
    id: int
    nome: str
    tipo: str
    unidade_id: int
    ativo: bool
    ultimo_acesso: datetime | None = None
    chave: str | None = None  # exibida somente na criação ou ao gerar nova chave


@rotas.get("/dispositivos", response_model=list[DispositivoOut])
async def listar_dispositivos(_: CtxAdmin, session: Sessao):
    return list((await session.execute(select(Dispositivo).order_by(Dispositivo.nome))).scalars())


@rotas.post("/dispositivos", response_model=DispositivoOut, status_code=201)
async def criar_dispositivo(dados: DispositivoIn, _: CtxAdmin, session: Sessao):
    await _validar_unidade(session, dados.unidade_id)
    chave = nova_chave_dispositivo()
    dispositivo = await _salvar(session, Dispositivo(**dados.model_dump(), chave_hash=hash_chave(chave)))
    saida = DispositivoOut.model_validate(dispositivo)
    saida.chave = chave
    return saida


@rotas.put("/dispositivos/{id_}", response_model=DispositivoOut)
async def alterar_dispositivo(id_: int, dados: DispositivoIn, _: CtxAdmin, session: Sessao):
    await _validar_unidade(session, dados.unidade_id)
    objeto = await _obter(session, Dispositivo, id_)
    _aplicar(objeto, dados)
    return await _salvar(session, objeto)


@rotas.post("/dispositivos/{id_}/nova-chave", response_model=DispositivoOut)
async def gerar_nova_chave(id_: int, _: CtxAdmin, session: Sessao):
    objeto = await _obter(session, Dispositivo, id_)
    chave = nova_chave_dispositivo()
    objeto.chave_hash = hash_chave(chave)
    saida = DispositivoOut.model_validate(await _salvar(session, objeto))
    saida.chave = chave
    return saida


# ------------------------------------------------------------------ configuração


class ConfiguracaoIO(Base_):
    som_habilitado: bool
    prefixo_normal: str = Field(min_length=1, max_length=3, pattern=r"^[A-Z]+$")
    prefixo_prioritario: str = Field(min_length=1, max_length=3, pattern=r"^[A-Z]+$")
    digitos: int = Field(ge=2, le=4)
    totem_retorno_segundos: int = Field(ge=3, le=60)
    impressora_modo: Literal["AGENTE", "NAVEGADOR", "DESLIGADA"]
    impressora_linguagem: Literal["CPCL", "ESCPOS"]
    impressora_agente_url: str = Field(pattern=r"^https?://(127\.0\.0\.1|localhost)(:\d+)?$")
    impressora_largura_pontos: int = Field(ge=200, le=832)
    impressora_pagina_codigo: Literal["CP850", "CP860"]
    impressora_sem_acentos: bool
    comprovante_titulo: str = Field(min_length=1, max_length=60)
    comprovante_subtitulo: str = Field(max_length=60)
    comprovante_rodape: str = Field(max_length=120)


@rotas.get("/configuracao", response_model=ConfiguracaoIO)
async def obter_configuracao(_: CtxAdmin, session: Sessao):
    cfg = await carregar_config(session)
    await session.commit()
    return cfg


@rotas.put("/configuracao", response_model=ConfiguracaoIO)
async def alterar_configuracao(dados: ConfiguracaoIO, _: CtxAdmin, session: Sessao):
    if dados.prefixo_normal == dados.prefixo_prioritario:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Os prefixos normal e prioritário devem ser diferentes")
    cfg: Configuracao = await carregar_config(session)
    _aplicar(cfg, dados)
    return await _salvar(session, cfg)


# ------------------------------------------------------------------ impressão de teste


class TesteImpressaoOut(BaseModel):
    linguagem: str
    modo: str
    agente_url: str
    dados_base64: str
    texto: str


@rotas.get("/configuracao/impressao-teste", response_model=TesteImpressaoOut)
async def impressao_teste(ctx: CtxEmissor, session: Sessao):
    """Disponível para o administrador e para o próprio totem (onde a impressora está conectada)."""
    import base64

    from app.impressao.comprovante import Comprovante, OpcoesImpressora, gerar, texto
    from app.tempo import agora, local

    if ctx.usuario is not None and not ctx.admin:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Acesso restrito ao administrador")
    cfg = await carregar_config(session)
    await session.commit()
    momento = local(agora())
    dados = Comprovante(
        titulo=cfg.comprovante_titulo,
        subtitulo=cfg.comprovante_subtitulo,
        codigo="P000",
        nivel="IMPRESSÃO DE TESTE",
        servico="Acentuação: ÁÉÍÓÚ ÂÊÔ ÃÕ Ç àéíóú",
        unidade="Teste",
        data=momento.strftime("%d/%m/%Y"),
        hora=momento.strftime("%H:%M"),
        rodape=cfg.comprovante_rodape,
    )
    opcoes = OpcoesImpressora(cfg.impressora_largura_pontos, cfg.impressora_pagina_codigo, cfg.impressora_sem_acentos)
    return TesteImpressaoOut(
        linguagem=cfg.impressora_linguagem,
        modo=cfg.impressora_modo,
        agente_url=cfg.impressora_agente_url,
        dados_base64=base64.b64encode(gerar(cfg.impressora_linguagem, dados, opcoes)).decode(),
        texto=texto(dados),
    )
