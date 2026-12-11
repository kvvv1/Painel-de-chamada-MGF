"""Req. 229 (serviços por setor e unidade) e 230 (ponto de atendimento)."""

from tests.conftest import cliente


async def test_servico_por_setor_e_unidade_aparece_somente_no_totem_da_unidade(cenario):
    async with cliente(cenario.tok_totem) as totem:
        r = await totem.get("/api/totem/inicio")
    assert r.status_code == 200
    ofertas = {(o["servico"], o["setor"]) for o in r.json()["ofertas"]}
    assert ofertas == {
        ("Segunda via de conta", "Comercial"),
        ("Ligação nova", "Comercial"),
        ("Parcelamento", "Financeiro"),
    }
    assert r.json()["unidade"] == "Sede"


async def test_servico_reutilizado_em_duas_unidades_sem_duplicar(cenario):
    r = await cenario.admin.get("/api/servicos")
    segunda_via = next(s for s in r.json() if s["codigo"] == "2VIA")
    assert {o["unidade_nome"] for o in segunda_via["ofertas"]} == {"Sede", "Filial"}
    assert sum(1 for s in r.json() if s["codigo"] == "2VIA") == 1


async def test_desativar_oferta_tira_servico_do_totem(cenario):
    r = await cenario.admin.put(
        f"/api/servicos/{cenario.ligacao['id']}/ofertas", json={"setor_id": cenario.comercial["id"], "ativo": False}
    )
    assert r.status_code == 200
    async with cliente(cenario.tok_totem) as totem:
        nomes = [o["servico"] for o in (await totem.get("/api/totem/inicio")).json()["ofertas"]]
    assert "Ligação nova" not in nomes


async def test_desativar_setor_tira_servicos_do_totem(cenario):
    s = cenario.financeiro
    r = await cenario.admin.put(f"/api/setores/{s['id']}", json={**s, "ativo": False})
    assert r.status_code == 200
    async with cliente(cenario.tok_totem) as totem:
        nomes = [o["servico"] for o in (await totem.get("/api/totem/inicio")).json()["ofertas"]]
    assert "Parcelamento" not in nomes


async def test_codigos_duplicados_sao_recusados(cenario):
    r = await cenario.admin.post("/api/unidades", json={"codigo": "SEDE", "nome": "Outra"})
    assert r.status_code == 409
    r = await cenario.admin.post("/api/setores", json={"unidade_id": cenario.sede["id"], "codigo": "COM", "nome": "X"})
    assert r.status_code == 409
    # mesmo código de setor em outra unidade é permitido
    r = await cenario.admin.post("/api/setores", json={"unidade_id": cenario.filial["id"], "codigo": "FIN", "nome": "X"})
    assert r.status_code == 201


async def test_ponto_de_atendimento_herda_unidade_do_setor(cenario):
    assert cenario.g3["unidade_id"] == cenario.sede["id"]
    assert cenario.g3["setor_nome"] == "Financeiro"
    r = await cenario.admin.get("/api/pontos", params={"unidade_id": cenario.sede["id"]})
    assert [p["nome"] for p in r.json()] == ["Guichê 01", "Guichê 02", "Guichê 03"]


async def test_validacao_de_campos(admin):
    r = await admin.post("/api/unidades", json={"codigo": "com espaço", "nome": "X"})
    assert r.status_code == 422
    r = await admin.post("/api/unidades", json={"codigo": "OK", "nome": ""})
    assert r.status_code == 422
