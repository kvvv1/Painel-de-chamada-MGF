# Agente local de impressão

Pequeno serviço (um arquivo, só biblioteca padrão do Python 3.9+) que roda **no computador do totem** e entrega
à Zebra ZQ220 Plus os bytes do comprovante gerados pelo servidor. Escuta apenas em `127.0.0.1:9180`.

Detalhes de instalação e homologação física: [../docs/PRINTER.md](../docs/PRINTER.md).

```bash
AGENTE_ORIGENS="https://painel.exemplo.com.br" \
AGENTE_DESTINO="linux-lp:/dev/usb/lp0" \
python3 agente.py
```

Testes: `python3 -m unittest discover -s tests`.
