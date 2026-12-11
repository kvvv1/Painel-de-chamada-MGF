import base64
import json
import socket
import sys
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import agente  # noqa: E402

ORIGEM = "https://painel.exemplo.com.br"
CPCL = b"! 0 200 200 400 1\r\nPAGE-WIDTH 576\r\nTEXT 4 0 0 10 P001\r\nPRINT\r\n"


class ImpressoraFalsa:
    """Servidor TCP que guarda o que recebe, no lugar da Zebra."""

    def __init__(self):
        self.recebido = b""
        self.sock = socket.socket()
        self.sock.bind(("127.0.0.1", 0))
        self.sock.listen(5)
        self.porta = self.sock.getsockname()[1]
        threading.Thread(target=self._servir, daemon=True).start()

    def _servir(self):
        while True:
            try:
                conexao, _ = self.sock.accept()
            except OSError:
                return
            with conexao:
                while chunk := conexao.recv(4096):
                    self.recebido += chunk


class TestesAgente(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.impressora = ImpressoraFalsa()
        cls.cfg = agente.Configuracao()
        cls.cfg.origens = {ORIGEM}
        cls.cfg.destino = f"tcp:127.0.0.1:{cls.impressora.porta}"
        cls.cfg.porta = 0
        cls.srv = agente.servidor(cls.cfg)
        cls.url = f"http://127.0.0.1:{cls.srv.server_address[1]}"
        threading.Thread(target=cls.srv.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.srv.shutdown()
        cls.impressora.sock.close()

    def pedir(self, metodo, caminho, corpo=None, origem=ORIGEM, bruto=None):
        dados = bruto if bruto is not None else (json.dumps(corpo).encode() if corpo is not None else None)
        requisicao = urllib.request.Request(self.url + caminho, data=dados, method=metodo)
        requisicao.add_header("Content-Type", "application/json")
        if origem:
            requisicao.add_header("Origin", origem)
        try:
            with urllib.request.urlopen(requisicao, timeout=5) as resposta:
                return resposta.status, json.loads(resposta.read() or b"{}"), resposta.headers
        except urllib.error.HTTPError as erro:
            return erro.code, json.loads(erro.read() or b"{}"), erro.headers

    def b64(self, dados):
        return {"linguagem": "CPCL", "dados_base64": base64.b64encode(dados).decode()}

    def test_imprime_cpcl_e_entrega_os_bytes_a_impressora(self):
        self.impressora.recebido = b""
        status, corpo, cabecalhos = self.pedir("POST", "/imprimir", self.b64(CPCL))
        self.assertEqual(status, 200)
        self.assertTrue(corpo["ok"])
        self.assertFalse(corpo["confirmado"], "não deve afirmar confirmação física")
        self.assertEqual(cabecalhos["Access-Control-Allow-Origin"], ORIGEM)
        for _ in range(50):
            if self.impressora.recebido:
                break
            threading.Event().wait(0.05)
        self.assertEqual(self.impressora.recebido, CPCL)

    def test_imprime_escpos(self):
        status, corpo, _ = self.pedir("POST", "/imprimir", self.b64(b"\x1b@\x1b\x61\x01SENHA\n\x1bd\x04"))
        self.assertEqual(status, 200)
        self.assertTrue(corpo["ok"])

    def test_status_e_preflight_privado(self):
        status, corpo, _ = self.pedir("GET", "/status")
        self.assertEqual((status, corpo["ok"]), (200, True))
        requisicao = urllib.request.Request(self.url + "/imprimir", method="OPTIONS")
        requisicao.add_header("Origin", ORIGEM)
        requisicao.add_header("Access-Control-Request-Private-Network", "true")
        with urllib.request.urlopen(requisicao) as resposta:
            self.assertEqual(resposta.status, 204)
            self.assertEqual(resposta.headers["Access-Control-Allow-Private-Network"], "true")

    def test_recusa_origem_nao_autorizada_ou_ausente(self):
        for origem in ("https://site-malicioso.com", "http://painel.exemplo.com.br", None):
            self.impressora.recebido = b""
            status, corpo, cabecalhos = self.pedir("POST", "/imprimir", self.b64(CPCL), origem=origem)
            self.assertEqual(status, 403, origem)
            self.assertFalse(corpo["ok"])
            self.assertIsNone(cabecalhos.get("Access-Control-Allow-Origin"))
            self.assertEqual(self.impressora.recebido, b"")
        self.assertEqual(self.pedir("GET", "/status", origem="https://outro.com")[0], 403)

    def test_recusa_conteudo_que_nao_e_comando_de_impressora(self):
        for conteudo in (b"rm -rf /", b"%PDF-1.4", b"! 0 sem fim de comando", b"\x1dV\x00"):
            status, _, _ = self.pedir("POST", "/imprimir", self.b64(conteudo))
            self.assertEqual(status, 422, conteudo)

    def test_recusa_requisicoes_invalidas_e_grandes(self):
        self.assertEqual(self.pedir("POST", "/imprimir", bruto=b"nao-e-json")[0], 400)
        self.assertEqual(self.pedir("POST", "/imprimir", {"dados_base64": "###"})[0], 400)
        self.assertEqual(self.pedir("POST", "/imprimir", {"outro": 1})[0], 400)
        self.assertEqual(self.pedir("POST", "/imprimir", bruto=b"x" * (agente.LIMITE_BYTES * 2 + 1))[0], 413)
        grande = b"! 0 200 200 10 1\r\n" + b"A" * (agente.LIMITE_BYTES + 1) + b"\r\nPRINT\r\n"
        self.assertEqual(self.pedir("POST", "/imprimir", self.b64(grande))[0], 413 if len(grande) > 2 * agente.LIMITE_BYTES else 422)

    def test_rotas_desconhecidas(self):
        self.assertEqual(self.pedir("GET", "/etc/passwd")[0], 404)
        self.assertEqual(self.pedir("POST", "/executar", {})[0], 404)

    def test_falha_de_comunicacao_e_informada_sem_travar(self):
        antigo = self.cfg.destino
        try:
            self.cfg.destino = "tcp:127.0.0.1:1"  # porta fechada
            status, corpo, _ = self.pedir("POST", "/imprimir", self.b64(CPCL))
            self.assertEqual(status, 503)
            self.assertFalse(corpo["ok"])
            self.assertIn("comunicação", corpo["mensagem"])
            self.cfg.destino = "linux-lp:/tmp/painel-sem-impressora/lp0"
            status, corpo, _ = self.pedir("POST", "/imprimir", self.b64(CPCL))
            self.assertEqual(status, 503)
            self.assertIn("não encontrada", corpo["mensagem"])
            self.cfg.destino = ""
            status, corpo, _ = self.pedir("POST", "/imprimir", self.b64(CPCL))
            self.assertEqual(status, 503)
            self.assertIn("AGENTE_DESTINO", corpo["mensagem"])
        finally:
            self.cfg.destino = antigo

    def test_destino_arquivo_para_diagnostico(self):
        antigo = self.cfg.destino
        with tempfile.NamedTemporaryFile() as arquivo:
            self.cfg.destino = f"arquivo:{arquivo.name}"
            try:
                self.assertEqual(self.pedir("POST", "/imprimir", self.b64(CPCL))[0], 200)
                self.assertEqual(Path(arquivo.name).read_bytes(), CPCL)
            finally:
                self.cfg.destino = antigo

    def test_servidor_escuta_somente_em_loopback(self):
        self.assertEqual(self.srv.server_address[0], "127.0.0.1")


if __name__ == "__main__":
    unittest.main()
