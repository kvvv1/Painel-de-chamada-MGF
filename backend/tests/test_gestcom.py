import base64
import hashlib
import hmac
import json
import time

from tests.conftest import cliente


def _token(dados: dict, segredo: str = "segredo-gestcom-teste") -> str:
    corpo = base64.urlsafe_b64encode(json.dumps(dados).encode()).decode().rstrip("=")
    assinatura = hmac.new(segredo.encode(), corpo.encode(), hashlib.sha256).digest()
    return corpo + "." + base64.urlsafe_b64encode(assinatura).decode().rstrip("=")


async def test_entrada_pelo_gestcom_com_token_assinado(cenario):
    await cenario.admin.post(
        "/api/usuarios",
        json={"nome": "Operador Gestcom", "login": "op.gestcom", "perfil": "ATENDENTE", "gestcom_id": "6012",
              "unidade_ids": [cenario.sede["id"]]},
    )
    async with cliente() as anon:
        r = await anon.post("/api/auth/gestcom", json={"token": _token({"id": 6012, "exp": time.time() + 60})})
        assert r.status_code == 200, r.text
        assert r.json()["usuario"]["nome"] == "Operador Gestcom"
        r = await anon.post("/api/auth/gestcom", json={"token": _token({"id": 6012, "exp": time.time() - 1})})
        assert r.status_code == 401
        r = await anon.post("/api/auth/gestcom", json={"token": _token({"id": 6012, "exp": time.time() + 60}, "x")})
        assert r.status_code == 401
        r = await anon.post("/api/auth/gestcom", json={"token": _token({"id": 999, "exp": time.time() + 60})})
        assert r.status_code == 403
        # usuário só do Gestcom não entra por senha
        r = await anon.post("/api/auth/login", json={"login": "op.gestcom", "senha": "qualquer"})
        assert r.status_code == 401
