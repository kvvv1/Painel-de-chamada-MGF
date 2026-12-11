#!/usr/bin/env python3
"""Sonda de impressão (Fase 00): imprime amostras na Zebra ZQ220 Plus SEM precisar do sistema.

Usa o mesmo gerador de comprovante do servidor, então testa exatamente o que será impresso.
Execute dentro do repositório (usa ../backend/app/impressao/comprovante.py) e com o MESMO destino do agente.

  python3 sonda.py --destino linux-lp:/dev/usb/lp0
  python3 sonda.py --destino windows:"ZDesigner ZQ220 Plus" --amostras 1,2
  python3 sonda.py --destino serial:/dev/rfcomm0 --amostras 4

Amostras:
  1  CPCL  — comprovante prioritário, CP850   (primeira opção)
  2  CPCL  — comprovante normal, CP860
  3  CPCL  — comprovante sem acentos
  4  ESC/POS — comprovante prioritário, CP850 (alternativa; subconjunto básico)
  5  CPCL  — régua de largura (confere os 576 pontos úteis e as margens)
"""

import argparse
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))

from agente import ErroImpressao, enviar  # noqa: E402
from app.impressao.comprovante import Comprovante, OpcoesImpressora, cpcl, escpos  # noqa: E402


def comprovante(codigo: str, prioritario: bool) -> Comprovante:
    return Comprovante(
        titulo="SAAE DE OLIVEIRA",
        subtitulo="PAINEL DE ATENDIMENTO",
        codigo=codigo,
        nivel="ATENDIMENTO PRIORITÁRIO" if prioritario else "ATENDIMENTO NORMAL",
        servico="Segunda via de conta",
        unidade="Sede",
        data=time.strftime("%d/%m/%Y"),
        hora=time.strftime("%H:%M"),
        rodape="Aguarde a chamada no painel.",
    )


def regua() -> bytes:
    largura = 576
    linhas = ["! 0 200 200 260 1", f"PAGE-WIDTH {largura}", f"LINE 0 20 {largura - 1} 20 2", f"LINE 0 20 0 120 2",
              f"LINE {largura - 1} 20 {largura - 1} 120 2", "TEXT 7 0 10 40 Borda esquerda | 576 pontos | borda direita",
              "TEXT 7 0 10 70 0123456789012345678901234567890123456789012345678", f"LINE 0 120 {largura - 1} 120 2",
              "CENTER", "TEXT 4 0 0 150 CENTRALIZADO", "PRINT", ""]
    return "\r\n".join(linhas).encode()


AMOSTRAS = {
    1: ("CPCL prioritário CP850", lambda: cpcl(comprovante("P001", True), OpcoesImpressora(pagina_codigo="CP850"))),
    2: ("CPCL normal CP860", lambda: cpcl(comprovante("N001", False), OpcoesImpressora(pagina_codigo="CP860"))),
    3: ("CPCL sem acentos", lambda: cpcl(comprovante("N002", False), OpcoesImpressora(sem_acentos=True))),
    4: ("ESC/POS prioritário CP850", lambda: escpos(comprovante("P002", True), OpcoesImpressora(pagina_codigo="CP850"))),
    5: ("CPCL régua de largura", regua),
}


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--destino", required=True, help="mesmo formato do AGENTE_DESTINO")
    ap.add_argument("--amostras", default="1,2,3,4,5", help="lista separada por vírgula (padrão: todas)")
    args = ap.parse_args()
    for numero in (int(n) for n in args.amostras.split(",")):
        nome, gerar = AMOSTRAS[numero]
        print(f"[{numero}] {nome} ... ", end="", flush=True)
        try:
            enviar(args.destino, gerar())
            print("enviado (confira o papel)")
        except ErroImpressao as erro:
            print(f"FALHA: {erro}")
            sys.exit(1)
        time.sleep(2.5)
    print("\nConfira em cada amostra: acentos (Á É Í Ó Ú Ã Õ Ç), centralização, número da senha em destaque,")
    print("margens (nada cortado nas bordas), avanço do papel até a linha de destaque e legibilidade.")


if __name__ == "__main__":
    main()
