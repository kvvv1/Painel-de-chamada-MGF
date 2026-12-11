#!/usr/bin/env python3
"""Agente local de impressão do totem (Zebra ZQ220 Plus).

Recebe, do navegador do próprio totem, os bytes do comprovante (CPCL ou ESC/POS) já gerados pelo servidor
e os entrega à impressora. Não conhece filas, senhas nem regras de negócio.

Segurança:
- escuta SOMENTE em 127.0.0.1 (nunca na rede);
- aceita apenas requisições de origens autorizadas (AGENTE_ORIGENS), verificadas pelo cabeçalho Origin;
- aceita somente comandos CPCL ("! 0 ...") ou ESC/POS (ESC @), com tamanho máximo;
- não expõe nenhuma outra operação (sem leitura de arquivos, sem execução de comandos).

Destinos (AGENTE_DESTINO):
  linux-lp:/dev/usb/lp0      USB no Linux (classe "impressora")
  serial:/dev/rfcomm0        porta serial / Bluetooth clássico (Linux: /dev/rfcomm0; Windows: COM5)
  windows:NOME DA FILA       fila de impressão instalada no Windows, enviada em modo RAW
  tcp:host:porta             impressora/simulador em rede (testes)
  arquivo:/caminho           grava os bytes em arquivo (diagnóstico)

Só biblioteca padrão do Python 3.9+.
"""

from __future__ import annotations

import base64
import json
import logging
import os
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

LIMITE_BYTES = 64 * 1024
log = logging.getLogger("agente")


class ErroImpressao(Exception):
    pass


# ---------------------------------------------------------------- destinos


def _gravar_dispositivo(caminho: str, dados: bytes) -> None:
    try:
        with open(caminho, "wb", buffering=0) as dispositivo:
            dispositivo.write(dados)
    except PermissionError as erro:
        raise ErroImpressao(
            f"Sem permissão para acessar {caminho}. Adicione o usuário ao grupo 'lp' (ou 'dialout' para serial)."
        ) from erro
    except FileNotFoundError as erro:
        raise ErroImpressao(f"Impressora não encontrada em {caminho}. Verifique o cabo USB/Bluetooth e se ela está ligada.") from erro
    except OSError as erro:
        raise ErroImpressao(f"Falha ao enviar para {caminho}: {erro.strerror or erro}") from erro


def _enviar_tcp(destino: str, dados: bytes) -> None:
    import socket

    host, _, porta = destino.rpartition(":")
    try:
        with socket.create_connection((host or "127.0.0.1", int(porta)), timeout=5) as conexao:
            conexao.sendall(dados)
    except (OSError, ValueError) as erro:
        raise ErroImpressao(f"Falha de comunicação com {destino}: {erro}") from erro


def _enviar_windows(fila: str, dados: bytes) -> None:
    """Envia bytes RAW para a fila do Windows via winspool (sem dependências)."""
    if sys.platform != "win32":
        raise ErroImpressao("O destino 'windows:' só funciona no Windows")
    import ctypes
    from ctypes import wintypes

    winspool = ctypes.WinDLL("winspool.drv", use_last_error=True)

    class InfoDoc(ctypes.Structure):
        _fields_ = [("pDocName", wintypes.LPWSTR), ("pOutputFile", wintypes.LPWSTR), ("pDatatype", wintypes.LPWSTR)]

    manipulador = wintypes.HANDLE()
    if not winspool.OpenPrinterW(fila, ctypes.byref(manipulador), None):
        raise ErroImpressao(f"Fila de impressão '{fila}' não encontrada no Windows")
    try:
        if not winspool.StartDocPrinterW(manipulador, 1, ctypes.byref(InfoDoc("Senha de atendimento", None, "RAW"))):
            raise ErroImpressao("O Windows recusou o documento. Confira se a impressora está ligada e online.")
        try:
            if not winspool.StartPagePrinter(manipulador):
                raise ErroImpressao("Falha ao iniciar a página de impressão")
            escritos = wintypes.DWORD(0)
            if not winspool.WritePrinter(manipulador, dados, len(dados), ctypes.byref(escritos)) or escritos.value != len(dados):
                raise ErroImpressao("Falha ao enviar os dados à impressora")
            winspool.EndPagePrinter(manipulador)
        finally:
            winspool.EndDocPrinter(manipulador)
    finally:
        winspool.ClosePrinter(manipulador)


def enviar(destino: str, dados: bytes) -> None:
    tipo, _, valor = destino.partition(":")
    if tipo in ("linux-lp", "serial", "arquivo"):
        if tipo == "serial" and sys.platform == "win32" and not valor.startswith("\\\\.\\"):
            valor = "\\\\.\\" + valor  # COM10 ou superior exige o prefixo
        if tipo == "arquivo":
            with open(valor, "wb") as f:
                f.write(dados)
            return
        _gravar_dispositivo(valor, dados)
    elif tipo == "tcp":
        _enviar_tcp(valor, dados)
    elif tipo == "windows":
        _enviar_windows(valor, dados)
    else:
        raise ErroImpressao(f"Destino não configurado ou inválido: '{destino}'. Defina AGENTE_DESTINO.")


def validar_comando(dados: bytes) -> str:
    """Reconhece o formato. Retorna 'CPCL' ou 'ESCPOS'; rejeita qualquer outra coisa."""
    if dados.startswith(b"! 0 ") and b"PRINT" in dados[-16:]:
        return "CPCL"
    if dados.startswith(b"\x1b@"):
        return "ESCPOS"
    raise ErroImpressao("Conteúdo não reconhecido como CPCL ou ESC/POS")


# ---------------------------------------------------------------- servidor HTTP


class Configuracao:
    def __init__(self) -> None:
        self.porta = int(os.environ.get("AGENTE_PORTA", "9180"))
        self.destino = os.environ.get("AGENTE_DESTINO", "")
        self.origens = {o.rstrip("/") for o in os.environ.get("AGENTE_ORIGENS", "").split() if o}
        self.trava = threading.Lock()  # uma impressão por vez (evita comprovantes misturados)
        self.ultimo_envio = 0.0


def criar_handler(cfg: Configuracao):
    class Handler(BaseHTTPRequestHandler):
        server_version = "AgenteImpressao/1.0"

        def log_message(self, formato, *args):  # noqa: A003
            log.info("%s - %s", self.address_string(), formato % args)

        # -- utilidades
        def _origem_autorizada(self) -> str | None:
            origem = (self.headers.get("Origin") or "").rstrip("/")
            return origem if origem and origem in cfg.origens else None

        def _cabecalhos_cors(self, origem: str) -> None:
            self.send_header("Access-Control-Allow-Origin", origem)
            self.send_header("Vary", "Origin")
            self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
            self.send_header("Access-Control-Allow-Headers", "content-type")
            self.send_header("Access-Control-Allow-Private-Network", "true")
            self.send_header("Access-Control-Max-Age", "600")

        def _responder(self, status: int, corpo: dict, origem: str | None = None) -> None:
            dados = json.dumps(corpo, ensure_ascii=False).encode()
            self.send_response(status)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(dados)))
            self.send_header("Cache-Control", "no-store")
            if origem:
                self._cabecalhos_cors(origem)
            self.end_headers()
            self.wfile.write(dados)

        # -- métodos
        def do_OPTIONS(self):  # noqa: N802
            origem = self._origem_autorizada()
            if not origem:
                return self._responder(403, {"ok": False, "mensagem": "Origem não autorizada"})
            self.send_response(204)
            self._cabecalhos_cors(origem)
            self.end_headers()

        def do_GET(self):  # noqa: N802
            origem = self._origem_autorizada()
            if not origem:
                return self._responder(403, {"ok": False, "mensagem": "Origem não autorizada"})
            if self.path != "/status":
                return self._responder(404, {"ok": False, "mensagem": "Não encontrado"}, origem)
            if not cfg.destino:
                return self._responder(200, {"ok": False, "mensagem": "Agente ativo, mas AGENTE_DESTINO não está configurado"}, origem)
            self._responder(200, {"ok": True, "mensagem": f"Agente ativo · destino {cfg.destino}"}, origem)

        def do_POST(self):  # noqa: N802
            origem = self._origem_autorizada()
            if not origem:
                return self._responder(403, {"ok": False, "mensagem": "Origem não autorizada"})
            if self.path != "/imprimir":
                return self._responder(404, {"ok": False, "mensagem": "Não encontrado"}, origem)
            try:
                tamanho = int(self.headers.get("Content-Length", "0"))
            except ValueError:
                tamanho = -1
            if tamanho <= 0 or tamanho > LIMITE_BYTES * 2:
                return self._responder(413, {"ok": False, "mensagem": "Tamanho da requisição inválido"}, origem)
            try:
                corpo = json.loads(self.rfile.read(tamanho))
                dados = base64.b64decode(corpo["dados_base64"], validate=True)
                if len(dados) > LIMITE_BYTES:
                    raise ErroImpressao("Comprovante grande demais")
                formato = validar_comando(dados)
            except ErroImpressao as erro:
                return self._responder(422, {"ok": False, "mensagem": str(erro)}, origem)
            except (ValueError, KeyError, TypeError):
                return self._responder(400, {"ok": False, "mensagem": "Requisição inválida"}, origem)

            with cfg.trava:
                # pequeno intervalo entre comprovantes consecutivos, para o buffer da impressora esvaziar
                espera = 0.4 - (time.monotonic() - cfg.ultimo_envio)
                if espera > 0:
                    time.sleep(espera)
                try:
                    enviar(cfg.destino, dados)
                except ErroImpressao as erro:
                    log.warning("falha de impressão: %s", erro)
                    return self._responder(503, {"ok": False, "mensagem": str(erro)}, origem)
                finally:
                    cfg.ultimo_envio = time.monotonic()
            log.info("comprovante %s enviado (%d bytes)", formato, len(dados))
            # "confirmado": false — o equipamento não devolve confirmação física de que o papel saiu.
            self._responder(200, {"ok": True, "mensagem": "Comprovante enviado à impressora", "confirmado": False}, origem)

    return Handler


def servidor(cfg: Configuracao) -> ThreadingHTTPServer:
    return ThreadingHTTPServer(("127.0.0.1", cfg.porta), criar_handler(cfg))


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    cfg = Configuracao()
    if not cfg.origens:
        sys.exit("Defina AGENTE_ORIGENS com o endereço do painel (ex.: https://painel.exemplo.com.br)")
    if not cfg.destino:
        log.warning("AGENTE_DESTINO não definido: o agente responderá, mas não conseguirá imprimir")
    srv = servidor(cfg)
    log.info("Agente de impressão em http://127.0.0.1:%d · destino=%s · origens=%s", cfg.porta, cfg.destino or "-", sorted(cfg.origens))
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
