"""Req. 231, 232, 233, 234, 236: emissão, prioridade, sequências, filtros, chamada, remoção e concorrência."""

import asyncio

from tests.conftest import cliente, emitir


async def test_sequencias_independentes_por_nivel(cenario):
    codigos = [
        (await emitir(cenario.tok_totem, cenario.of_segunda_via, nivel))["codigo"]
        for nivel in ("N", "P", "N", "N", "P")
    ]
    assert codigos == ["N001", "P001", "N002", "N003", "P002"]


async def test_sequencias_independentes_por_unidade(cenario):
    sede = await emitir(cenario.tok_totem, cenario.of_segunda_via, "N")
    async with cliente(cenario.tok_carla) as carla:
        r = await carla.post("/api/senhas", json={"oferta_id": cenario.of_filial, "nivel": "N"})
    assert sede["codigo"] == "N001"
    assert r.json()["codigo"] == "N001"
    assert r.json()["origem"] == "BALCAO"


async def test_prefixos_e_digitos_configuraveis(cenario):
    cfg = (await cenario.admin.get("/api/configuracao")).json()
    cfg.update(prefixo_normal="A", prefixo_prioritario="PR", digitos=4)
    assert (await cenario.admin.put("/api/configuracao", json=cfg)).status_code == 200
    assert (await emitir(cenario.tok_totem, cenario.of_segunda_via, "P"))["codigo"] == "PR0001"
    assert (await emitir(cenario.tok_totem, cenario.of_segunda_via, "N"))["codigo"] == "A0001"


async def test_emissoes_simultaneas_nao_duplicam_numero(cenario):
    resultados = await asyncio.gather(
        *(emitir(cenario.tok_totem, cenario.of_segunda_via, "N" if i % 3 else "P") for i in range(40))
    )
    codigos = [r["codigo"] for r in resultados]
    assert len(set(codigos)) == 40
    normais = sorted(c for c in codigos if c.startswith("N"))
    prioritarias = sorted(c for c in codigos if c.startswith("P"))
    assert normais == [f"N{i:03d}" for i in range(1, len(normais) + 1)]
    assert prioritarias == [f"P{i:03d}" for i in range(1, len(prioritarias) + 1)]


async def test_toque_duplicado_nao_gera_segunda_senha(cenario):
    a, b = await asyncio.gather(
        emitir(cenario.tok_totem, cenario.of_segunda_via, "N", chave="toque-123"),
        emitir(cenario.tok_totem, cenario.of_segunda_via, "N", chave="toque-123"),
    )
    assert a["id"] == b["id"]
    proxima = await emitir(cenario.tok_totem, cenario.of_segunda_via, "N")
    assert proxima["codigo"] == "N002"


async def test_operador_emite_no_balcao_escolhendo_servico_e_prioridade(cenario):
    async with cliente(cenario.tok_ana) as ana:
        r = await ana.post("/api/senhas", json={"oferta_id": cenario.of_parcelamento, "nivel": "P"})
    assert r.status_code == 201
    assert r.json()["origem"] == "BALCAO"
    assert r.json()["servico"]["nome"] == "Parcelamento"
    assert r.json()["setor"]["nome"] == "Financeiro"


async def test_prioritario_e_chamado_antes_do_normal(cenario):
    n1 = await emitir(cenario.tok_totem, cenario.of_segunda_via, "N")
    n2 = await emitir(cenario.tok_totem, cenario.of_segunda_via, "N")
    p1 = await emitir(cenario.tok_totem, cenario.of_segunda_via, "P")
    async with cliente(cenario.tok_ana) as ana:
        fila = (await ana.get("/api/fila", params={"unidade_id": cenario.sede["id"]})).json()
        assert [s["codigo"] for s in fila["senhas"]] == ["P001", "N001", "N002"]
        assert (fila["total"], fila["normais"], fila["prioritarias"]) == (3, 2, 1)
        ordem = []
        for _ in range(3):
            r = await ana.post("/api/atendimento/chamar-proxima", json={"ponto_id": cenario.g1["id"]})
            senha = r.json()["senha"]
            ordem.append(senha["codigo"])
            await ana.post(f"/api/senhas/{senha['id']}/iniciar", json={"ponto_id": cenario.g1["id"]})
            await ana.post(f"/api/senhas/{senha['id']}/finalizar", json={"ponto_id": cenario.g1["id"]})
    assert ordem == [p1["codigo"], n1["codigo"], n2["codigo"]]


async def test_chamada_respeita_filtros(cenario):
    await emitir(cenario.tok_totem, cenario.of_segunda_via, "P")  # P001 comercial
    await emitir(cenario.tok_totem, cenario.of_parcelamento, "N")  # N001 financeiro
    await emitir(cenario.tok_totem, cenario.of_ligacao, "N")  # N002 comercial
    async with cliente(cenario.tok_ana) as ana:
        r = await ana.get(
            "/api/fila", params={"unidade_id": cenario.sede["id"], "setor_ids": [cenario.financeiro["id"]]}
        )
        assert [s["codigo"] for s in r.json()["senhas"]] == ["N001"]
        r = await ana.post(
            "/api/atendimento/chamar-proxima",
            json={"ponto_id": cenario.g1["id"], "niveis": ["N"], "servico_ids": [cenario.ligacao["id"]]},
        )
        assert r.json()["senha"]["codigo"] == "N002"
        assert r.json()["senha"]["ponto"]["nome"] == "Guichê 01"
    async with cliente(cenario.tok_bruno) as bruno:
        r = await bruno.post(
            "/api/atendimento/chamar-proxima",
            json={"ponto_id": cenario.g3["id"], "setor_ids": [cenario.financeiro["id"]]},
        )
        assert r.json()["senha"]["codigo"] == "N001"
        # Sem senhas que atendam ao filtro: retorna vazio, sem erro
        r = await bruno.post(
            "/api/atendimento/chamar-proxima", json={"ponto_id": cenario.g2["id"], "niveis": ["N"]}
        )
        assert r.json()["senha"] is None


async def test_dois_guiches_nunca_recebem_a_mesma_senha(cenario):
    for _ in range(5):
        await emitir(cenario.tok_totem, cenario.of_segunda_via, "N")

    async def chamar(token, ponto):
        async with cliente(token) as c:
            r = await c.post("/api/atendimento/chamar-proxima", json={"ponto_id": ponto})
            assert r.status_code == 200, r.text
            return r.json()["senha"]

    a, b = await asyncio.gather(chamar(cenario.tok_ana, cenario.g1["id"]), chamar(cenario.tok_bruno, cenario.g2["id"]))
    assert a["id"] != b["id"]
    assert {a["codigo"], b["codigo"]} == {"N001", "N002"}


async def test_chamada_simultanea_da_mesma_senha_tem_um_vencedor(cenario):
    senha = await emitir(cenario.tok_totem, cenario.of_segunda_via, "N")

    async def chamar(token, ponto):
        async with cliente(token) as c:
            return (await c.post(f"/api/senhas/{senha['id']}/chamar", json={"ponto_id": ponto})).status_code

    resultados = sorted(
        await asyncio.gather(chamar(cenario.tok_ana, cenario.g1["id"]), chamar(cenario.tok_bruno, cenario.g2["id"]))
    )
    assert resultados == [200, 409]


async def test_ponto_ocupado_nao_chama_outra_senha(cenario):
    await emitir(cenario.tok_totem, cenario.of_segunda_via, "N")
    await emitir(cenario.tok_totem, cenario.of_segunda_via, "N")
    async with cliente(cenario.tok_ana) as ana:
        primeira = (await ana.post("/api/atendimento/chamar-proxima", json={"ponto_id": cenario.g1["id"]})).json()
        r = await ana.post("/api/atendimento/chamar-proxima", json={"ponto_id": cenario.g1["id"]})
        assert r.status_code == 409
        assert "N001" in r.json()["detail"]
        atual = (await ana.get(f"/api/pontos/{cenario.g1['id']}/atual")).json()["senha"]
        assert atual["id"] == primeira["senha"]["id"]


async def test_ciclo_de_vida_completo_e_transicoes_invalidas(cenario):
    senha = await emitir(cenario.tok_totem, cenario.of_segunda_via, "N")
    sid, g1 = senha["id"], {"ponto_id": cenario.g1["id"]}
    async with cliente(cenario.tok_ana) as ana:
        assert (await ana.post(f"/api/senhas/{sid}/iniciar", json=g1)).status_code == 409  # ainda não chamada
        assert (await ana.post(f"/api/senhas/{sid}/chamar", json=g1)).json()["status"] == "CHAMADA"
        assert (await ana.post(f"/api/senhas/{sid}/finalizar", json=g1)).status_code == 409  # não iniciada
        r = await ana.post(f"/api/senhas/{sid}/iniciar", json={"ponto_id": cenario.g2["id"]})
        assert r.status_code == 409  # outro guichê
        assert (await ana.post(f"/api/senhas/{sid}/iniciar", json=g1)).json()["status"] == "EM_ATENDIMENTO"
        assert (await ana.post(f"/api/senhas/{sid}/rechamar", json=g1)).status_code == 409
        assert (await ana.post(f"/api/senhas/{sid}/remover", json={"motivo": "teste"})).status_code == 409
        final = (await ana.post(f"/api/senhas/{sid}/finalizar", json=g1)).json()
        assert final["status"] == "FINALIZADA"
        assert final["emitida_em"] <= final["primeira_chamada_em"] <= final["inicio_em"] <= final["fim_em"]
        assert (await ana.post(f"/api/senhas/{sid}/chamar", json=g1)).status_code == 409


async def test_remover_senha_da_fila_preserva_historico(cenario):
    s1 = await emitir(cenario.tok_totem, cenario.of_segunda_via, "N")
    s2 = await emitir(cenario.tok_totem, cenario.of_segunda_via, "N")
    async with cliente(cenario.tok_ana) as ana:
        assert (await ana.post(f"/api/senhas/{s1['id']}/remover", json={"motivo": "x"})).status_code == 422
        r = await ana.post(f"/api/senhas/{s1['id']}/remover", json={"motivo": "Desistiu do atendimento"})
        assert r.status_code == 200
        assert r.json()["status"] == "REMOVIDA"
        assert r.json()["motivo_remocao"] == "Desistiu do atendimento"
        fila = (await ana.get("/api/fila", params={"unidade_id": cenario.sede["id"]})).json()
        assert [s["codigo"] for s in fila["senhas"]] == [s2["codigo"]]
        # Registro continua existindo e consultável
        assert (await ana.get(f"/api/senhas/{s1['id']}")).json()["status"] == "REMOVIDA"
        # Removida não pode ser chamada
        r = await ana.post(f"/api/senhas/{s1['id']}/chamar", json={"ponto_id": cenario.g1["id"]})
        assert r.status_code == 409


async def test_remover_senha_chamada_que_nao_compareceu_libera_o_guiche(cenario):
    await emitir(cenario.tok_totem, cenario.of_segunda_via, "N")
    await emitir(cenario.tok_totem, cenario.of_segunda_via, "N")
    async with cliente(cenario.tok_ana) as ana:
        s = (await ana.post("/api/atendimento/chamar-proxima", json={"ponto_id": cenario.g1["id"]})).json()["senha"]
        r = await ana.post(f"/api/senhas/{s['id']}/remover", json={"motivo": "Não compareceu", "ponto_id": cenario.g1["id"]})
        assert r.status_code == 200
        r = await ana.post("/api/atendimento/chamar-proxima", json={"ponto_id": cenario.g1["id"]})
        assert r.json()["senha"]["codigo"] == "N002"


async def test_servico_inativo_nao_emite(cenario):
    s = cenario.segunda_via
    await cenario.admin.put(f"/api/servicos/{s['id']}", json={"codigo": s["codigo"], "nome": s["nome"], "ativo": False})
    async with cliente(cenario.tok_totem) as totem:
        r = await totem.post("/api/senhas", json={"oferta_id": cenario.of_segunda_via, "nivel": "N"})
    assert r.status_code == 409
