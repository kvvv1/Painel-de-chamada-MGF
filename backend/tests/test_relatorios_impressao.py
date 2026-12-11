"""Req. 235 (tempos por etapa) e 239 (comprovante)."""

import base64
from datetime import timedelta

from sqlalchemy import update

from app.db import SessionLocal
from app.impressao.comprovante import Comprovante, OpcoesImpressora, cpcl, escpos, texto
from app.models import Senha
from app.tempo import agora
from tests.conftest import cliente, emitir


async def _ajustar(senha_id, **valores):
    async with SessionLocal() as s:
        await s.execute(update(Senha).where(Senha.id == senha_id).values(**valores))
        await s.commit()


async def test_tempos_por_etapa_e_medias(cenario):
    base = agora() - timedelta(hours=2)
    a = await emitir(cenario.tok_totem, cenario.of_segunda_via, "N")
    b = await emitir(cenario.tok_totem, cenario.of_segunda_via, "P")
    c = await emitir(cenario.tok_totem, cenario.of_parcelamento, "N")  # removida
    d = await emitir(cenario.tok_totem, cenario.of_segunda_via, "N")  # aguardando
    # a: espera 10 min, chamada->início 1 min, atendimento 5 min
    await _ajustar(a["id"], status="FINALIZADA", emitida_em=base, primeira_chamada_em=base + timedelta(minutes=10),
                   ultima_chamada_em=base + timedelta(minutes=10), inicio_em=base + timedelta(minutes=11),
                   fim_em=base + timedelta(minutes=16), ponto_id=cenario.g1["id"])
    # b: espera 2 min, chamada->início 3 min, atendimento 15 min
    await _ajustar(b["id"], status="FINALIZADA", emitida_em=base, primeira_chamada_em=base + timedelta(minutes=2),
                   ultima_chamada_em=base + timedelta(minutes=2), inicio_em=base + timedelta(minutes=5),
                   fim_em=base + timedelta(minutes=20), ponto_id=cenario.g2["id"])
    await _ajustar(c["id"], status="REMOVIDA", emitida_em=base, removida_em=base + timedelta(minutes=30))
    await _ajustar(d["id"], emitida_em=base)

    r = await cenario.admin.get("/api/relatorios")
    assert r.status_code == 200
    ind = r.json()["indicadores"]
    assert (ind["emitidas"], ind["finalizadas"], ind["removidas"], ind["em_aberto"]) == (4, 2, 1, 1)
    assert (ind["normais"], ind["prioritarias"]) == (3, 1)
    assert ind["tempo_medio_espera"] == 360.0  # (600 + 120) / 2 — removida e aguardando não entram
    assert ind["tempo_medio_chamada_inicio"] == 120.0  # (60 + 180) / 2
    assert ind["tempo_medio_atendimento"] == 600.0  # (300 + 900) / 2
    assert ind["tempo_medio_total"] == 1080.0  # (960 + 1200) / 2
    assert r.json()["por_nivel"]["P"]["tempo_medio_espera"] == 120.0

    linhas = {l["codigo"]: l for l in r.json()["linhas"]}
    assert linhas["N001"]["espera"] == 600.0 and linhas["N001"]["total"] == 960.0
    assert linhas["N001"]["ponto"] == "Guichê 01"
    assert linhas["N002"]["espera"] is None and linhas["N002"]["status"] == "REMOVIDA"

    r = await cenario.admin.get("/api/relatorios", params={"nivel": "P"})
    assert r.json()["indicadores"]["emitidas"] == 1
    r = await cenario.admin.get("/api/relatorios", params={"setor_id": cenario.financeiro["id"]})
    assert r.json()["indicadores"]["removidas"] == 1
    r = await cenario.admin.get("/api/relatorios", params={"status": "FINALIZADA", "ponto_id": cenario.g2["id"]})
    assert [l["codigo"] for l in r.json()["linhas"]] == ["P001"]

    r = await cenario.admin.get("/api/relatorios/csv")
    assert r.status_code == 200
    assert "N001;Segunda via de conta;Normal" in r.text
    assert "00:10:00" in r.text


async def test_relatorio_periodo_invalido(cenario):
    r = await cenario.admin.get("/api/relatorios", params={"data_inicio": "2026-12-10", "data_fim": "2026-12-01"})
    assert r.status_code == 422


COMPROVANTE = Comprovante(
    titulo="SAAE DE OLIVEIRA", subtitulo="PAINEL DE ATENDIMENTO", codigo="P001", nivel="ATENDIMENTO PRIORITÁRIO",
    servico="Segunda via de conta", unidade="Sede", data="11/12/2026", hora="10:56",
    rodape="Aguarde a chamada no painel.",
)


def test_cpcl_tem_estrutura_e_acentos_em_cp850():
    dados = cpcl(COMPROVANTE)
    assert dados.startswith(b"! 0 200 200 ")
    assert b"PAGE-WIDTH 576" in dados
    assert b"COUNTRY CP850" in dados
    assert b"P001" in dados
    assert "PRIORITÁRIO".encode("cp850") in dados
    assert dados.rstrip().endswith(b"PRINT")


def test_cpcl_sem_acentos():
    dados = cpcl(COMPROVANTE, OpcoesImpressora(sem_acentos=True))
    assert b"PRIORITARIO" in dados


def test_escpos_usa_comandos_basicos_sem_guilhotina():
    dados = escpos(COMPROVANTE)
    assert dados.startswith(b"\x1b@")
    assert b"\x1bt\x02" in dados  # página de código CP850
    assert b"\x1dV" not in dados  # sem comando de corte
    assert b"P001" in dados


def test_texto_do_comprovante_contem_campos_obrigatorios():
    t = texto(COMPROVANTE)
    for campo in ("SAAE DE OLIVEIRA", "P001", "ATENDIMENTO PRIORITÁRIO", "Serviço: Segunda via de conta",
                  "Unidade: Sede", "Data: 11/12/2026", "Hora: 10:56", "Aguarde a chamada"):
        assert campo in t


async def test_comprovante_e_reimpressao_nao_geram_nova_senha(cenario):
    senha = await emitir(cenario.tok_totem, cenario.of_segunda_via, "P", chave="toque-1")
    async with cliente(cenario.tok_totem) as totem:
        r = await totem.get(f"/api/senhas/{senha['id']}/comprovante")
        assert r.status_code == 200
        assert b"P001" in base64.b64decode(r.json()["dados_base64"])
        assert "ATENDIMENTO PRIORITÁRIO" in r.json()["texto"]
        r = await totem.post(f"/api/senhas/{senha['id']}/impressao", json={"resultado": "FALHA", "detalhe": "sem papel"})
        assert r.json()["qtd_impressoes"] == 0
        r = await totem.post(f"/api/senhas/{senha['id']}/impressao", json={"resultado": "ENVIADA", "reimpressao": True})
        assert r.json()["qtd_impressoes"] == 1
    async with cliente(cenario.tok_ana) as ana:
        r = await ana.get(f"/api/senhas/{senha['id']}/comprovante")
        assert r.status_code == 200
        do_dia = (await ana.get("/api/senhas/do-dia", params={"unidade_id": cenario.sede["id"]})).json()
    assert len(do_dia) == 1  # a reimpressão não gerou outra senha


async def test_totem_nao_obtem_comprovante_de_senha_do_balcao(cenario):
    async with cliente(cenario.tok_ana) as ana:
        senha = (await ana.post("/api/senhas", json={"oferta_id": cenario.of_segunda_via, "nivel": "N"})).json()
    async with cliente(cenario.tok_totem) as totem:
        assert (await totem.get(f"/api/senhas/{senha['id']}/comprovante")).status_code == 403


async def test_impressao_de_teste(cenario):
    r = await cenario.admin.get("/api/configuracao/impressao-teste")
    assert r.status_code == 200
    assert b"COUNTRY" in base64.b64decode(r.json()["dados_base64"])
    async with cliente(cenario.tok_totem) as totem:
        assert (await totem.get("/api/configuracao/impressao-teste")).status_code == 200
    async with cliente(cenario.tok_ana) as ana:
        assert (await ana.get("/api/configuracao/impressao-teste")).status_code == 403
