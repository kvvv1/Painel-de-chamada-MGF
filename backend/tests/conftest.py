import os

os.environ["DATABASE_URL"] = os.environ.get(
    "TEST_DATABASE_URL", "postgresql+psycopg://painel:painel@db:5432/painel_teste"
)
os.environ["DB_SEM_POOL"] = "true"
os.environ["BCRYPT_CUSTO"] = "4"
os.environ["JWT_SEGREDO"] = "segredo-de-teste-0123456789abcdef0123456789"
os.environ["CARREGAR_DEMO"] = "false"
os.environ["ADMIN_LOGIN_INICIAL"] = ""
os.environ["GESTCOM_SSO_SEGREDO"] = "segredo-gestcom-teste"

import pytest  # noqa: E402
from httpx import ASGITransport, AsyncClient  # noqa: E402
from sqlalchemy import text  # noqa: E402

from app.db import Base, SessionLocal, engine  # noqa: E402
from app.main import app  # noqa: E402
from app.models import Usuario  # noqa: E402
from app.seguranca import hash_senha  # noqa: E402

_criado = False


@pytest.fixture(autouse=True)
async def banco():
    global _criado
    async with engine.begin() as conexao:
        if not _criado:
            await conexao.run_sync(Base.metadata.drop_all)
            await conexao.run_sync(Base.metadata.create_all)
            _criado = True
        tabelas = ", ".join(t.name for t in Base.metadata.sorted_tables)
        await conexao.execute(text(f"TRUNCATE {tabelas} RESTART IDENTITY CASCADE"))
    yield


def cliente(token: str | None = None) -> AsyncClient:
    headers = {"Authorization": f"Bearer {token}"} if token else {}
    return AsyncClient(transport=ASGITransport(app=app), base_url="http://teste", headers=headers)


async def criar_admin() -> str:
    async with SessionLocal() as s:
        s.add(Usuario(nome="Admin", login="admin", senha_hash=hash_senha("admin12345"), perfil="ADMIN"))
        await s.commit()
    async with cliente() as c:
        r = await c.post("/api/auth/login", json={"login": "admin", "senha": "admin12345"})
        assert r.status_code == 200, r.text
        return r.json()["token"]


@pytest.fixture
async def admin() -> AsyncClient:
    async with cliente(await criar_admin()) as c:
        yield c


class Cenario:
    """Unidade Sede com 2 setores, 3 serviços, 3 guichês, 2 atendentes, totem e painel; e unidade Filial."""


@pytest.fixture
async def cenario(admin: AsyncClient) -> Cenario:
    c = Cenario()
    c.admin = admin

    async def post(url, dados, esperado=201):
        r = await admin.post(url, json=dados)
        assert r.status_code == esperado, r.text
        return r.json()

    c.sede = await post("/api/unidades", {"codigo": "SEDE", "nome": "Sede"})
    c.filial = await post("/api/unidades", {"codigo": "FIL", "nome": "Filial"})
    c.comercial = await post("/api/setores", {"unidade_id": c.sede["id"], "codigo": "COM", "nome": "Comercial"})
    c.financeiro = await post("/api/setores", {"unidade_id": c.sede["id"], "codigo": "FIN", "nome": "Financeiro"})
    c.setor_filial = await post("/api/setores", {"unidade_id": c.filial["id"], "codigo": "COM", "nome": "Comercial"})
    c.segunda_via = await post("/api/servicos", {"codigo": "2VIA", "nome": "Segunda via de conta"})
    c.ligacao = await post("/api/servicos", {"codigo": "LIG", "nome": "Ligação nova"})
    c.parcelamento = await post("/api/servicos", {"codigo": "PARC", "nome": "Parcelamento"})

    async def ofertar(servico, setor):
        r = await admin.put(f"/api/servicos/{servico['id']}/ofertas", json={"setor_id": setor["id"]})
        assert r.status_code == 200, r.text
        return next(o for o in r.json()["ofertas"] if o["setor_id"] == setor["id"])["id"]

    c.of_segunda_via = await ofertar(c.segunda_via, c.comercial)
    c.of_ligacao = await ofertar(c.ligacao, c.comercial)
    c.of_parcelamento = await ofertar(c.parcelamento, c.financeiro)
    c.of_filial = await ofertar(c.segunda_via, c.setor_filial)  # mesmo serviço reutilizado em outra unidade

    c.g1 = await post("/api/pontos", {"setor_id": c.comercial["id"], "codigo": "G01", "nome": "Guichê 01"})
    c.g2 = await post("/api/pontos", {"setor_id": c.comercial["id"], "codigo": "G02", "nome": "Guichê 02"})
    c.g3 = await post("/api/pontos", {"setor_id": c.financeiro["id"], "codigo": "G03", "nome": "Guichê 03"})
    c.g_filial = await post("/api/pontos", {"setor_id": c.setor_filial["id"], "codigo": "G01", "nome": "Guichê Filial"})

    for login in ("ana", "bruno"):
        await post(
            "/api/usuarios",
            {"nome": login.title(), "login": login, "senha": "senha-forte-1", "perfil": "ATENDENTE",
             "unidade_ids": [c.sede["id"]]},
        )
    await post(
        "/api/usuarios",
        {"nome": "Carla", "login": "carla", "senha": "senha-forte-1", "perfil": "ATENDENTE",
         "unidade_ids": [c.filial["id"]]},
    )

    async with cliente() as anon:
        c.tok_ana = (await anon.post("/api/auth/login", json={"login": "ana", "senha": "senha-forte-1"})).json()["token"]
        c.tok_bruno = (await anon.post("/api/auth/login", json={"login": "bruno", "senha": "senha-forte-1"})).json()["token"]
        c.tok_carla = (await anon.post("/api/auth/login", json={"login": "carla", "senha": "senha-forte-1"})).json()["token"]
        totem = await post("/api/dispositivos", {"nome": "Totem", "tipo": "TOTEM", "unidade_id": c.sede["id"]})
        painel = await post("/api/dispositivos", {"nome": "TV", "tipo": "PAINEL", "unidade_id": c.sede["id"]})
        c.tok_totem = (await anon.post("/api/auth/dispositivo", json={"chave": totem["chave"]})).json()["token"]
        c.tok_painel = (await anon.post("/api/auth/dispositivo", json={"chave": painel["chave"]})).json()["token"]
    return c


async def emitir(token: str, oferta_id: int, nivel: str, chave: str | None = None) -> dict:
    async with cliente(token) as c:
        r = await c.post("/api/senhas", json={"oferta_id": oferta_id, "nivel": nivel, "chave_idempotencia": chave})
        assert r.status_code == 201, r.text
        return r.json()
