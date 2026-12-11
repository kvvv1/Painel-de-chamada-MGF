"""Comprovante de senha: dados neutros + geradores de comandos para impressoras térmicas.

Não conhece regras de fila. Recebe um Comprovante e devolve bytes (CPCL ou ESC/POS) ou texto.
Parâmetros da Zebra ZQ220 Plus: 203 dpi, 72 mm úteis (~576 pontos), sem guilhotina (destaque manual).
"""

import textwrap
import unicodedata
from dataclasses import dataclass


@dataclass(frozen=True)
class Comprovante:
    titulo: str
    subtitulo: str
    codigo: str
    nivel: str  # "ATENDIMENTO PRIORITÁRIO" / "ATENDIMENTO NORMAL"
    servico: str
    unidade: str
    data: str  # dd/mm/aaaa
    hora: str  # hh:mm
    rodape: str


@dataclass(frozen=True)
class OpcoesImpressora:
    largura_pontos: int = 576
    pagina_codigo: str = "CP850"  # CP850 ou CP860 (português)
    sem_acentos: bool = False


def sem_acentos(texto: str) -> str:
    return "".join(c for c in unicodedata.normalize("NFKD", texto) if not unicodedata.combining(c))


def _codificar(texto: str, opcoes: OpcoesImpressora) -> bytes:
    if opcoes.sem_acentos:
        texto = sem_acentos(texto)
    codec = {"CP850": "cp850", "CP860": "cp860"}.get(opcoes.pagina_codigo.upper(), "cp850")
    return texto.encode(codec, errors="replace")


def linhas_detalhe(c: Comprovante, colunas: int) -> list[str]:
    linhas: list[str] = []
    for rotulo, valor in (("Serviço", c.servico), ("Unidade", c.unidade), ("Data", c.data), ("Hora", c.hora)):
        linhas.extend(textwrap.wrap(f"{rotulo}: {valor}", colunas, subsequent_indent="  "))
    return linhas


def texto(c: Comprovante, colunas: int = 32) -> str:
    """Versão em texto puro (pré-visualização e impressão pelo navegador)."""
    sep = "-" * colunas
    partes = [
        c.titulo.center(colunas),
        c.subtitulo.center(colunas),
        sep,
        "",
        c.codigo.center(colunas),
        "",
        c.nivel.center(colunas),
        "",
        *linhas_detalhe(c, colunas),
        sep,
        *[linha.center(colunas) for linha in textwrap.wrap(c.rodape, colunas)],
    ]
    return "\n".join(partes)


def cpcl(c: Comprovante, opcoes: OpcoesImpressora = OpcoesImpressora()) -> bytes:
    """CPCL (linguagem nativa das impressoras móveis Zebra).

    Fonte 7 tamanho 0: ~12x24 pontos -> 48 colunas em 576 pontos. Fonte 4 tamanho 0: ~47 pontos de altura.
    """
    largura = opcoes.largura_pontos
    colunas = max(20, largura // 12 - 2)
    y = 10
    corpo: list[str] = ["CENTER"]

    def linha(fonte: int, tamanho: int, txt: str, altura: int) -> None:
        nonlocal y
        corpo.append(f"TEXT {fonte} {tamanho} 0 {y} {txt}")
        y += altura

    linha(4, 0, c.titulo, 52)
    linha(7, 0, c.subtitulo, 34)
    corpo.append(f"LINE 0 {y} {largura} {y} 2")
    y += 20
    corpo.append("SETMAG 3 3")
    linha(4, 0, c.codigo, 150)
    corpo.append("SETMAG 0 0")
    linha(4, 0, c.nivel, 64)
    corpo.append("LEFT")
    for detalhe in linhas_detalhe(c, colunas):
        linha(7, 0, detalhe, 30)
    y += 10
    corpo.append(f"LINE 0 {y} {largura} {y} 2")
    y += 20
    corpo.append("CENTER")
    for parte in textwrap.wrap(c.rodape, colunas):
        linha(7, 0, parte, 30)
    altura = y + 60  # margem até a borda de destaque
    comandos = [
        f"! 0 200 200 {altura} 1",
        f"PAGE-WIDTH {largura}",
        f"COUNTRY {opcoes.pagina_codigo.upper()}",
        *corpo,
        "PRINT",
        "",
    ]
    return _codificar("\r\n".join(comandos), opcoes)


def escpos(c: Comprovante, opcoes: OpcoesImpressora = OpcoesImpressora()) -> bytes:
    """ESC/POS usando apenas comandos básicos (alinhamento, tamanho, página de código, avanço)."""
    esc, gs = b"\x1b", b"\x1d"
    tabela = {"CP850": 2, "CP860": 3}.get(opcoes.pagina_codigo.upper(), 2)
    colunas = max(20, opcoes.largura_pontos // 12)

    def txt(valor: str) -> bytes:
        return _codificar(valor, opcoes) + b"\n"

    saida = bytearray()
    saida += esc + b"@"  # inicializa
    saida += esc + b"t" + bytes([tabela])
    saida += esc + b"a\x01"  # centralizado
    saida += gs + b"!\x11" + txt(c.titulo)
    saida += gs + b"!\x00" + txt(c.subtitulo)
    saida += txt("-" * colunas)
    saida += gs + b"!\x33" + txt(c.codigo)  # 4x largura e altura
    saida += gs + b"!\x01" + txt(c.nivel)  # 2x altura
    saida += gs + b"!\x00" + esc + b"a\x00"
    for detalhe in linhas_detalhe(c, colunas):
        saida += txt(detalhe)
    saida += esc + b"a\x01" + txt("-" * colunas)
    for parte in textwrap.wrap(c.rodape, colunas):
        saida += txt(parte)
    saida += esc + b"d\x04"  # avança 4 linhas para destacar
    return bytes(saida)


def gerar(linguagem: str, c: Comprovante, opcoes: OpcoesImpressora) -> bytes:
    if linguagem == "ESCPOS":
        return escpos(c, opcoes)
    return cpcl(c, opcoes)
