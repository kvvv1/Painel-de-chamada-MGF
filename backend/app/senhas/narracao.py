"""Sintetiza a chamada em português sem depender de vozes instaladas no painel."""

import json
import re
import wave
from functools import cache
from io import BytesIO
from pathlib import Path
from threading import Lock

DIGITOS = ("zero", "um", "dois", "três", "quatro", "cinco", "seis", "sete", "oito", "nove")
LETRAS = {"N": "ene", "P": "pê"}
MODELO_VOZ = Path("/opt/painel-voz/pt_BR-faber-medium.onnx")
_trava_voz = Lock()


class NarracaoIndisponivel(RuntimeError):
    pass


def texto_chamada(codigo: str, local: str) -> str:
    senha = " ".join(DIGITOS[int(c)] if c in "0123456789" else LETRAS.get(c, c) for c in codigo)
    destino = re.sub(r"\b0+(?=\d)", "", local)
    guiche = re.match(r"(guichê)\b(.*)", destino, flags=re.IGNORECASE)
    if guiche:
        return f"Senha {senha}. Dirija-se ao guichê{guiche[2]}."
    return f"Senha {senha}. Ponto de atendimento: {destino}."


@cache
def _carregar_voz():
    import onnxruntime
    from piper import PiperVoice
    from piper.config import PiperConfig

    opcoes = onnxruntime.SessionOptions()
    opcoes.intra_op_num_threads = 2
    # Libera a CPU entre anúncios para que a voz não atrase as operações da fila.
    opcoes.add_session_config_entry("session.intra_op.allow_spinning", "0")
    sessao = onnxruntime.InferenceSession(
        str(MODELO_VOZ), sess_options=opcoes, providers=["CPUExecutionProvider"]
    )
    with MODELO_VOZ.with_suffix(".onnx.json").open(encoding="utf-8") as arquivo:
        configuracao = PiperConfig.from_dict(json.load(arquivo))
    return PiperVoice(session=sessao, config=configuracao)


def gerar_narracao(codigo: str, local: str) -> bytes:
    audio = BytesIO()
    try:
        with _trava_voz, wave.open(audio, "wb") as arquivo:
            _carregar_voz().synthesize_wav(texto_chamada(codigo, local), arquivo)
    except Exception as erro:
        raise NarracaoIndisponivel("Falha na síntese de voz") from erro
    return audio.getvalue()
