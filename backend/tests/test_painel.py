"""Req. 230, 237, 238: painel público, som configurável, três últimas chamadas, tempo real."""

from io import BytesIO
import wave

from fastapi.testclient import TestClient

from app.main import app
from app.senhas.narracao import texto_chamada
from tests.conftest import cliente, emitir


async def _chamar_e_finalizar(token, ponto_id, n=1):
    chamadas = []
    async with cliente(token) as c:
        for _ in range(n):
            s = (await c.post("/api/atendimento/chamar-proxima", json={"ponto_id": ponto_id})).json()["senha"]
            chamadas.append(s["codigo"])
            await c.post(f"/api/senhas/{s['id']}/iniciar", json={"ponto_id": ponto_id})
            await c.post(f"/api/senhas/{s['id']}/finalizar", json={"ponto_id": ponto_id})
    return chamadas


async def test_painel_mostra_atual_e_tres_ultimas_com_servico_nivel_e_local(cenario):
    for nivel in ("N", "N", "P", "N", "N"):
        await emitir(cenario.tok_totem, cenario.of_segunda_via, nivel)
    chamadas = await _chamar_e_finalizar(cenario.tok_ana, cenario.g1["id"], 4)
    assert chamadas == ["P001", "N001", "N002", "N003"]
    async with cliente(cenario.tok_painel) as painel:
        estado = (await painel.get("/api/painel/estado")).json()
    assert estado["atual"]["codigo"] == "N003"
    assert [s["codigo"] for s in estado["ultimas"]] == ["N002", "N001", "P001"]
    p001 = estado["ultimas"][2]
    assert p001 == {**p001, "servico": "Segunda via de conta", "nivel_nome": "Prioritário", "local": "Guichê 01"}


async def test_rechamada_volta_para_o_destaque_sem_nova_senha(cenario):
    for _ in range(2):
        await emitir(cenario.tok_totem, cenario.of_segunda_via, "N")
    async with cliente(cenario.tok_ana) as ana:
        s1 = (await ana.post("/api/atendimento/chamar-proxima", json={"ponto_id": cenario.g1["id"]})).json()["senha"]
    async with cliente(cenario.tok_bruno) as bruno:
        await bruno.post("/api/atendimento/chamar-proxima", json={"ponto_id": cenario.g2["id"]})
    async with cliente(cenario.tok_ana) as ana:
        r = await ana.post(f"/api/senhas/{s1['id']}/rechamar", json={"ponto_id": cenario.g1["id"]})
        assert r.json()["qtd_chamadas"] == 2
        assert r.json()["codigo"] == "N001"
    async with cliente(cenario.tok_painel) as painel:
        estado = (await painel.get("/api/painel/estado")).json()
    assert estado["atual"]["codigo"] == "N001"
    assert [s["codigo"] for s in estado["ultimas"]] == ["N002"]


async def test_atendente_consulta_painel_da_propria_unidade(cenario):
    async with cliente(cenario.tok_ana) as ana:
        assert (await ana.get("/api/painel/estado", params={"unidade_id": cenario.sede["id"]})).status_code == 200
        assert (await ana.get("/api/painel/estado", params={"unidade_id": cenario.filial["id"]})).status_code == 403


async def test_narracao_da_senha_chamada_em_wav(cenario):
    senha = await emitir(cenario.tok_totem, cenario.of_segunda_via, "N")
    caminho = f"/api/painel/narracao/{senha['id']}"
    async with cliente(cenario.tok_painel) as painel:
        assert (await painel.get(caminho)).status_code == 404
    async with cliente(cenario.tok_ana) as ana:
        chamada = await ana.post("/api/atendimento/chamar-proxima", json={"ponto_id": cenario.g1["id"]})
        assert chamada.json()["senha"]["id"] == senha["id"]
    async with cliente(cenario.tok_totem) as totem:
        assert (await totem.get(caminho)).status_code == 403
    async with cliente(cenario.tok_painel) as painel:
        resposta = await painel.get(caminho)

    assert texto_chamada("N001", "Guichê 02") == "Senha ene zero zero um. Dirija-se ao guichê 2."
    assert texto_chamada("P010", "Recepção") == "Senha pê zero um zero. Ponto de atendimento: Recepção."
    assert resposta.status_code == 200
    assert resposta.headers["content-type"] == "audio/wav"
    with wave.open(BytesIO(resposta.content)) as wav:
        assert wav.getframerate() == 22050
        assert wav.getnframes() > wav.getframerate()
        assert any(wav.readframes(wav.getnframes()))


def _receber_ate(ws, tipo):
    while True:
        evento = ws.receive_json()
        if evento["tipo"] == tipo:
            return evento


def _chamar_via(cliente_sync, token, ponto_id):
    r = cliente_sync.post(
        "/api/atendimento/chamar-proxima", json={"ponto_id": ponto_id}, headers={"Authorization": f"Bearer {token}"}
    )
    assert r.status_code == 200, r.text
    return r.json()["senha"]


async def test_tempo_real_entrega_chamada_com_sinal_sonoro_configuravel(cenario):
    for _ in range(3):
        await emitir(cenario.tok_totem, cenario.of_segunda_via, "N")
    with TestClient(app) as c:
        with c.websocket_connect("/ws") as ws:
            ws.send_json({"token": cenario.tok_painel})
            assert ws.receive_json()["tipo"] == "pronto"

            _chamar_via(c, cenario.tok_ana, cenario.g1["id"])
            evento = _receber_ate(ws, "chamada")
            assert evento["som"] is True
            assert evento["senha"]["codigo"] == "N001"
            assert evento["senha"]["local"] == "Guichê 01"

            # Administrador desliga o som: a chamada continua sendo exibida, sem sinal sonoro
            cfg = c.get("/api/configuracao", headers=cenario.admin.headers).json()
            cfg["som_habilitado"] = False
            assert c.put("/api/configuracao", json=cfg, headers=cenario.admin.headers).status_code == 200
            _chamar_via(c, cenario.tok_bruno, cenario.g2["id"])
            evento = _receber_ate(ws, "chamada")
            assert evento["som"] is False
            assert evento["senha"]["codigo"] == "N002"

            # Som ligado no geral, mas desligado para um ponto específico
            cfg["som_habilitado"] = True
            c.put("/api/configuracao", json=cfg, headers=cenario.admin.headers)
            g3 = {k: cenario.g3[k] for k in ("setor_id", "codigo", "nome", "ativo")}
            c.put(f"/api/pontos/{cenario.g3['id']}", json={**g3, "emite_som": False}, headers=cenario.admin.headers)
            _chamar_via(c, cenario.tok_ana, cenario.g3["id"])
            evento = _receber_ate(ws, "chamada")
            assert evento["som"] is False


async def test_websocket_sem_token_e_recusado(cenario):
    with TestClient(app) as c:
        with c.websocket_connect("/ws") as ws:
            ws.send_json({"token": "invalido"})
            try:
                ws.receive_json()
                recusado = False
            except Exception:
                recusado = True
    assert recusado


async def test_websocket_nao_entrega_eventos_de_outra_unidade(cenario):
    await emitir(cenario.tok_totem, cenario.of_segunda_via, "N")
    async with cliente(cenario.tok_carla) as carla:
        await carla.post("/api/senhas", json={"oferta_id": cenario.of_filial, "nivel": "N"})
    with TestClient(app) as c:
        with c.websocket_connect("/ws") as ws:
            ws.send_json({"token": cenario.tok_carla, "unidade_id": cenario.filial["id"]})
            assert ws.receive_json()["tipo"] == "pronto"
            _chamar_via(c, cenario.tok_ana, cenario.g1["id"])  # chamada na Sede
            _chamar_via(c, cenario.tok_carla, cenario.g_filial["id"])  # chamada na Filial
            evento = _receber_ate(ws, "chamada")
            assert evento["senha"]["local"] == "Guichê Filial"
