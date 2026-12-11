from tests.conftest import cliente, emitir


async def test_sem_token_recusa(cenario):
    async with cliente() as anon:
        assert (await anon.get("/api/unidades")).status_code == 401
        assert (await anon.post("/api/senhas", json={"oferta_id": 1, "nivel": "N"})).status_code == 401
        assert (await anon.get("/api/painel/estado")).status_code == 401


async def test_token_invalido_recusa(cenario):
    async with cliente("abc.def.ghi") as c:
        assert (await c.get("/api/unidades")).status_code == 401


async def test_atendente_nao_acessa_rotinas_administrativas(cenario):
    async with cliente(cenario.tok_ana) as ana:
        assert (await ana.post("/api/unidades", json={"codigo": "X", "nome": "X"})).status_code == 403
        assert (await ana.get("/api/usuarios")).status_code == 403
        assert (await ana.get("/api/configuracao")).status_code == 403
        assert (await ana.get("/api/relatorios")).status_code == 403


async def test_atendente_ve_somente_a_propria_unidade(cenario):
    async with cliente(cenario.tok_ana) as ana:
        assert [u["nome"] for u in (await ana.get("/api/unidades")).json()] == ["Sede"]
        assert (await ana.get("/api/fila", params={"unidade_id": cenario.filial["id"]})).status_code == 403
        r = await ana.post("/api/atendimento/chamar-proxima", json={"ponto_id": cenario.g_filial["id"]})
        assert r.status_code == 403


async def test_atendente_de_outra_unidade_nao_opera_senha_da_sede(cenario):
    senha = await emitir(cenario.tok_totem, cenario.of_segunda_via, "N")
    async with cliente(cenario.tok_carla) as carla:
        r = await carla.post(f"/api/senhas/{senha['id']}/chamar", json={"ponto_id": cenario.g_filial["id"]})
        assert r.status_code == 403
        r = await carla.post(f"/api/senhas/{senha['id']}/remover", json={"motivo": "teste"})
        assert r.status_code == 403


async def test_totem_nao_emite_em_outra_unidade_nem_opera_fila(cenario):
    async with cliente(cenario.tok_totem) as totem:
        r = await totem.post("/api/senhas", json={"oferta_id": cenario.of_filial, "nivel": "N"})
        assert r.status_code == 403
        assert (await totem.get("/api/fila", params={"unidade_id": cenario.sede["id"]})).status_code == 403
        r = await totem.post("/api/atendimento/chamar-proxima", json={"ponto_id": cenario.g1["id"]})
        assert r.status_code == 403
        assert (await totem.get("/api/unidades")).status_code == 403


async def test_painel_somente_le_o_estado(cenario):
    async with cliente(cenario.tok_painel) as painel:
        assert (await painel.get("/api/painel/estado")).status_code == 200
        r = await painel.post("/api/senhas", json={"oferta_id": cenario.of_segunda_via, "nivel": "N"})
        assert r.status_code == 403
        assert (await painel.get("/api/totem/inicio")).status_code == 403


async def test_dispositivo_desativado_perde_acesso(cenario):
    lista = (await cenario.admin.get("/api/dispositivos")).json()
    totem = next(d for d in lista if d["tipo"] == "TOTEM")
    r = await cenario.admin.put(
        f"/api/dispositivos/{totem['id']}",
        json={"nome": totem["nome"], "tipo": "TOTEM", "unidade_id": totem["unidade_id"], "ativo": False},
    )
    assert r.status_code == 200
    async with cliente(cenario.tok_totem) as t:
        assert (await t.get("/api/totem/inicio")).status_code == 401


async def test_login_errado(cenario):
    async with cliente() as anon:
        r = await anon.post("/api/auth/login", json={"login": "ana", "senha": "errada"})
        assert r.status_code == 401
        r = await anon.post("/api/auth/dispositivo", json={"chave": "chave-que-nao-existe"})
        assert r.status_code == 401


async def test_cabecalhos_de_seguranca_e_frame_ancestors(cenario):
    async with cliente() as anon:
        r = await anon.get("/health")
    assert r.status_code == 200
    assert "frame-ancestors" in r.headers["content-security-policy"]
    assert r.headers["x-content-type-options"] == "nosniff"


async def test_frame_ancestors_normaliza_self_e_dominios(monkeypatch):
    from app.config import settings

    monkeypatch.setattr(settings(), "frame_ancestors", "self 'https://gestcom.exemplo.com.br' none")
    async with cliente() as anon:
        r = await anon.get("/health")
    csp = r.headers["content-security-policy"]
    assert "frame-ancestors 'self' https://gestcom.exemplo.com.br 'none';" in csp


async def test_spa_nao_serve_arquivos_fora_do_diretorio(cenario):
    async with cliente() as anon:
        r = await anon.get("/%2e%2e/%2e%2e/etc/passwd")
    assert "root:" not in r.text
