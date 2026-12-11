from app.config import settings
from app.db import SessionLocal
from app.models import Dispositivo
from app.seguranca import hash_chave
from tests.conftest import cliente, criar_admin


async def test_acesso_direto_exige_demo_local(monkeypatch):
    cfg = settings()
    monkeypatch.setattr(cfg, "app_porta", "127.0.0.1:8090")
    local = {"Host": "127.0.0.1:8090", "Origin": "http://127.0.0.1:8090"}
    rota = "/api/auth/demo/usuario"
    async with cliente() as anon:
        assert (await anon.post(rota, headers=local)).status_code == 404
        monkeypatch.setattr(cfg, "demo_acesso_direto", True)
        assert (await anon.post(rota, headers=local)).status_code == 404
        monkeypatch.setattr(cfg, "carregar_demo", True)
        monkeypatch.setattr(cfg, "admin_login_inicial", "admin")
        await criar_admin()
        assert (await anon.post(rota)).status_code == 404
        assert (await anon.post(rota, headers={**local, "Origin": "http://outro.exemplo"})).status_code == 404
        resposta = await anon.post(rota, headers=local)
        assert resposta.status_code == 200
        assert resposta.json()["usuario"]["perfil"] == "ADMIN"
        assert resposta.json()["token"]
        monkeypatch.setattr(cfg, "app_porta", "8090")
        assert (await anon.post(rota, headers=local)).status_code == 404


async def test_acesso_direto_dos_dispositivos_emite_token_do_tipo_correto(cenario, monkeypatch):
    cfg = settings()
    monkeypatch.setattr(cfg, "demo_acesso_direto", True)
    monkeypatch.setattr(cfg, "carregar_demo", True)
    monkeypatch.setattr(cfg, "app_porta", "127.0.0.1:8090")
    async with SessionLocal() as session:
        for tipo in ("TOTEM", "PAINEL"):
            chave = f"chave-demo-{tipo}"
            monkeypatch.setattr(cfg, f"demo_chave_{tipo.lower()}", chave)
            session.add(Dispositivo(nome=f"Demo {tipo}", tipo=tipo, unidade_id=cenario.sede["id"], chave_hash=hash_chave(chave)))
        await session.commit()

    async with cliente() as anon:
        for tipo in ("TOTEM", "PAINEL"):
            resposta = await anon.post(f"/api/auth/demo/{tipo.lower()}", headers={"Host": "localhost:8090"})
            assert resposta.status_code == 200
            assert resposta.json()["dispositivo"]["tipo"] == tipo
            assert resposta.json()["token"]
        monkeypatch.setattr(cfg, "demo_chave_totem", cfg.demo_chave_painel)
        assert (await anon.post("/api/auth/demo/totem", headers={"Host": "localhost:8090"})).status_code == 401
