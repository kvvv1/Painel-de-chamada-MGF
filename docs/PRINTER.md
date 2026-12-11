# Impressora Zebra ZQ220 Plus — integração e homologação

> **Status: NÃO homologada fisicamente.** Todo o caminho (geração CPCL/ESC-POS, agente, tela do totem, falhas e reimpressão)
> está implementado e testado com um agente simulado, mas **nenhum byte foi enviado à Zebra real**. O requisito 239 só
> poderá ser marcado como "Homologado" após o roteiro da seção 5.

## 1. O que sabemos (documentação oficial da Zebra, guia do usuário ZQ220 Plus)

Confirmado: USB 2.0 (Type-C na impressora), Bluetooth 5.0 (classe 2), largura de impressão de até 72 mm, 203 dpi
(~576 pontos, valor calculado), papel destacado na borda (sem guilhotina), drivers via *Zebra Designer Driver* no Windows.

**Não confirmado** (a validar no equipamento): suporte exato a CPCL e a ESC/POS (e quais comandos), página de código aceita
pelo `COUNTRY` do CPCL, classe USB (impressora × serial virtual), BLE × Bluetooth clássico, retorno de status (sem papel,
tampa aberta) ao computador, larguras de papel.

Não presumimos ZPL nem guilhotina; o sistema não envia comandos de corte.

## 2. Como funciona

```
servidor ── gera bytes CPCL/ESC-POS ──► navegador do totem ──POST──► agente local (127.0.0.1:9180) ──► Zebra
```

- O servidor **não** acessa a impressora (ela está no totem). Ele só devolve os bytes do comprovante (`/api/senhas/{id}/comprovante`).
- `backend/app/impressao/comprovante.py` gera o layout (SAAE, senha em destaque, nível, serviço, unidade, data, hora, orientação).
  Sem QR code nem código de barras.
- O navegador entrega os bytes ao agente. O agente aceita **somente** origens autorizadas, só CPCL/ESC-POS, até 64 KB, e só
  escuta em loopback.
- Resultado: o sistema registra `IMPRESSAO_ENVIADA` / `FALHA_IMPRESSAO`. A mensagem ao cidadão é "retire seu comprovante" quando
  o envio foi aceito. **Não há confirmação física** de papel impresso; o agente devolve `confirmado: false`.
- Falha: a senha **já existe** e continua na tela do totem com "Tentar imprimir novamente" (reimpressão, sem nova senha).
  A central também reimprime qualquer senha do dia.
- Modos (Cadastros › Configurações): **Agente local** (recomendado), **Impressão do navegador** (`window.print` com
  `--kiosk-printing`, formato texto de 72 mm) e **Desligada**.

## 3. Instalação no totem

Pré-requisito: Python 3.9+ no computador do totem (Windows ou Linux).

Variáveis do agente:

| Variável | Exemplo |
|---|---|
| `AGENTE_ORIGENS` | `https://painel.exemplo.com.br` (endereço de onde o `/totem` é aberto; mais de um, separados por espaço) |
| `AGENTE_DESTINO` | ver abaixo |
| `AGENTE_PORTA` | `9180` (padrão) |

Destinos:

| Situação | `AGENTE_DESTINO` |
|---|---|
| Linux, USB | `linux-lp:/dev/usb/lp0` (usuário no grupo `lp`; `lsusb` deve listar a Zebra, vendor `0a5f`) |
| Windows, driver Zebra instalado | `windows:NOME EXATO DA FILA` (enviado RAW; sem diálogo) |
| Bluetooth (Linux) | parear, `rfcomm bind 0 <MAC>`, `serial:/dev/rfcomm0` |
| Bluetooth/USB serial (Windows) | `serial:COM5` |
| Diagnóstico | `arquivo:/tmp/saida.bin` (grava os bytes) |

Execução: `python3 agente.py` (no Windows, atalho na pasta Inicializar; no Linux, serviço `systemd` de usuário).

**Chrome — acesso à rede local.** Quando o `/totem` é aberto de um site público (https), o Chrome pede, na primeira vez,
permissão para "acessar dispositivos da rede local" (o agente em `127.0.0.1`). Aceitar uma vez no totem. Abra o `/totem`
**fora** do iframe do Gestcom. Se o navegador bloquear, usar o modo "Impressão do navegador".

**Totem em Chrome quiosque**: `chrome --kiosk https://painel.exemplo.com.br/totem` (acrescentar `--kiosk-printing` apenas no
modo "Impressão do navegador").

## 4. Pontos de risco a verificar na Zebra

1. **Acentuação em CPCL**: usamos `COUNTRY CP850` (ou `CP860`). Se a Zebra rejeitar ou imprimir símbolos errados, alternativas:
   ligar "Imprimir sem acentos" (já existe), testar `ENCODING UTF-8` do CPCL, ou mudar a linguagem para ESC/POS.
2. **Fontes/tamanhos CPCL** (`TEXT 4 0`, `SETMAG 3 3`): conferir se o número da senha ficou grande e centralizado.
3. **Largura**: confirmar 576 pontos úteis e margens; ajustar "Largura de impressão" em Configurações se cortar.
4. **Comprimento/avanço**: o papel deve avançar até a linha de destaque sem desperdício (altura calculada em `cpcl()`).
5. **ESC/POS**: o equipamento aceita apenas um subconjunto; não usamos corte nem códigos de barras.

## 5. Roteiro de homologação física (requisito 239)

Fase 00 — com a impressora ligada ao computador do totem, na raiz do repositório:

```bash
python3 agente-impressao/sonda.py --destino <AGENTE_DESTINO>      # imprime 5 amostras (CPCL, ESC/POS, régua)
```

Registrar para cada amostra: acentos corretos? centralizado? senha em destaque? nada cortado? avanço adequado?
Depois, com o sistema completo:

| # | Teste | Resultado esperado | Resultado | Evidência |
|---|---|---|---|---|
| 1 | Impressão de teste (Configurações ou menu técnico do totem) | Comprovante de teste legível | ☐ | foto |
| 2 | Senha normal pelo totem | Comprovante N0xx correto | ☐ | foto |
| 3 | Senha prioritária pelo totem | Comprovante P0xx com "ATENDIMENTO PRIORITÁRIO" | ☐ | foto |
| 4 | 5 impressões consecutivas | Todas completas, sem misturar | ☐ | foto |
| 5 | Reimpressão (totem e central) | Mesmo número, sem nova senha | ☐ | foto |
| 6 | Desconectar o cabo e emitir | Totem avisa falha, senha preservada | ☐ | vídeo |
| 7 | Reconectar e "Tentar novamente" | Imprime a mesma senha | ☐ | vídeo |
| 8 | Sem papel | Registrar o que o sistema informa (envio aceito × falha) | ☐ | vídeo |
| 9 | Desligar/ligar a impressora (Bluetooth) | Reconexão e impressão normal | ☐ | — |

Resultado do item 8 define se dá para confirmar "papel impresso" (status da impressora) — hoje o sistema só afirma "enviado".
