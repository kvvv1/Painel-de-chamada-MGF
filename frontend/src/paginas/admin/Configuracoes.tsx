import { Printer, Save } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { toast } from 'sonner'

import { Campo, Carregando, Escolha } from '@/components/comuns'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { api } from '@/lib/api'
import { impressaoDeTeste, statusDoAgente } from '@/lib/impressora'
import type { Configuracao, DadosImpressao } from '@/lib/tipos'

function Secao({ titulo, descricao, children }: { titulo: string; descricao?: string; children: ReactNode }) {
  return (
    <section className="grid gap-4 border-b py-5 last:border-b-0 md:grid-cols-[260px_1fr]">
      <div>
        <h3 className="text-sm font-semibold">{titulo}</h3>
        {descricao && <p className="mt-1 text-xs text-muted-foreground">{descricao}</p>}
      </div>
      <div className="grid max-w-2xl gap-4 sm:grid-cols-2">{children}</div>
    </section>
  )
}

function Interruptor({ id, rotulo, dica, valor, aoMudar }: { id: string; rotulo: string; dica?: string; valor: boolean; aoMudar: (v: boolean) => void }) {
  return (
    <div className="flex items-start justify-between gap-4 sm:col-span-2">
      <div>
        <label htmlFor={id} className="text-sm font-medium">{rotulo}</label>
        {dica && <p className="text-xs text-muted-foreground">{dica}</p>}
      </div>
      <Switch id={id} checked={valor} onCheckedChange={aoMudar} />
    </div>
  )
}

export function Configuracoes() {
  const [cfg, setCfg] = useState<Configuracao | null>(null)
  const [salvando, setSalvando] = useState(false)
  const [previa, setPrevia] = useState('')
  const [statusImpressao, setStatusImpressao] = useState('')

  const carregarPrevia = () => api.get<DadosImpressao>('/api/configuracao/impressao-teste').then((d) => setPrevia(d.texto))

  useEffect(() => {
    void api.get<Configuracao>('/api/configuracao').then(setCfg)
    void carregarPrevia()
  }, [])

  if (!cfg) return <Carregando />
  const alterar = <K extends keyof Configuracao>(chave: K, valor: Configuracao[K]) => setCfg({ ...cfg, [chave]: valor })
  const exemplo = (prefixo: string) => `${prefixo}${'1'.padStart(cfg.digitos, '0')}`

  return (
    <form
      className="rounded-lg border bg-card px-5"
      onSubmit={async (e) => {
        e.preventDefault()
        setSalvando(true)
        try {
          setCfg(await api.put<Configuracao>('/api/configuracao', cfg))
          await carregarPrevia()
          toast.success('Configurações salvas')
        } catch (erro) {
          toast.error(erro instanceof Error ? erro.message : 'Falha ao salvar')
        } finally {
          setSalvando(false)
        }
      }}
    >
      <Secao titulo="Sinal sonoro" descricao="Aplicado no painel de chamadas. Cada ponto de atendimento também pode ter o som desligado individualmente.">
        <Interruptor
          id="som"
          rotulo="Emitir sinal sonoro quando uma senha for chamada"
          valor={cfg.som_habilitado}
          aoMudar={(v) => alterar('som_habilitado', v)}
        />
      </Secao>

      <Secao titulo="Identificação das senhas" descricao="Sequências independentes por unidade, por dia e por nível; reiniciam a cada dia.">
        <Campo id="pn" rotulo="Prefixo do atendimento normal" dica={`Exemplo: ${exemplo(cfg.prefixo_normal)}`}>
          <Input id="pn" value={cfg.prefixo_normal} maxLength={3} onChange={(e) => alterar('prefixo_normal', e.target.value.toUpperCase().replace(/[^A-Z]/g, ''))} />
        </Campo>
        <Campo id="pp" rotulo="Prefixo do atendimento prioritário" dica={`Exemplo: ${exemplo(cfg.prefixo_prioritario)}`}>
          <Input id="pp" value={cfg.prefixo_prioritario} maxLength={3} onChange={(e) => alterar('prefixo_prioritario', e.target.value.toUpperCase().replace(/[^A-Z]/g, ''))} />
        </Campo>
        <Campo id="dig" rotulo="Quantidade de dígitos">
          <Escolha id="dig" valor={String(cfg.digitos)} aoMudar={(v) => alterar('digitos', Number(v))} opcoes={['2', '3', '4'].map((d) => ({ valor: d, rotulo: d }))} />
        </Campo>
      </Secao>

      <Secao titulo="Totem" descricao="Comportamento da tela de autoatendimento.">
        <Campo id="ret" rotulo="Retorno à tela inicial (segundos)" dica="Tempo exibindo a senha antes de voltar ao início">
          <Input id="ret" type="number" min={3} max={60} value={cfg.totem_retorno_segundos} onChange={(e) => alterar('totem_retorno_segundos', Number(e.target.value))} />
        </Campo>
      </Secao>

      <Secao titulo="Impressora" descricao="Zebra ZQ220 Plus: 203 dpi, 72 mm úteis (576 pontos), linguagem CPCL. O agente local roda no computador do totem.">
        <Campo id="modo" rotulo="Modo de impressão">
          <Escolha
            id="modo"
            valor={cfg.impressora_modo}
            aoMudar={(v) => alterar('impressora_modo', v as Configuracao['impressora_modo'])}
            opcoes={[
              { valor: 'AGENTE', rotulo: 'Agente local (recomendado)' },
              { valor: 'NAVEGADOR', rotulo: 'Impressão do navegador' },
              { valor: 'DESLIGADA', rotulo: 'Desligada' },
            ]}
          />
        </Campo>
        <Campo id="ling" rotulo="Linguagem da impressora">
          <Escolha
            id="ling"
            valor={cfg.impressora_linguagem}
            aoMudar={(v) => alterar('impressora_linguagem', v as Configuracao['impressora_linguagem'])}
            opcoes={[
              { valor: 'CPCL', rotulo: 'CPCL (Zebra)' },
              { valor: 'ESCPOS', rotulo: 'ESC/POS' },
            ]}
          />
        </Campo>
        <Campo id="url" rotulo="Endereço do agente local" dica="Somente 127.0.0.1 ou localhost">
          <Input id="url" value={cfg.impressora_agente_url} onChange={(e) => alterar('impressora_agente_url', e.target.value)} />
        </Campo>
        <Campo id="larg" rotulo="Largura de impressão (pontos)">
          <Input id="larg" type="number" min={200} max={832} value={cfg.impressora_largura_pontos} onChange={(e) => alterar('impressora_largura_pontos', Number(e.target.value))} />
        </Campo>
        <Campo id="cp" rotulo="Página de código (acentuação)">
          <Escolha
            id="cp"
            valor={cfg.impressora_pagina_codigo}
            aoMudar={(v) => alterar('impressora_pagina_codigo', v as Configuracao['impressora_pagina_codigo'])}
            opcoes={[
              { valor: 'CP850', rotulo: 'CP850 (Latin-1)' },
              { valor: 'CP860', rotulo: 'CP860 (Português)' },
            ]}
          />
        </Campo>
        <Interruptor
          id="acentos"
          rotulo="Imprimir sem acentos"
          dica="Use se a impressora não exibir corretamente os caracteres acentuados"
          valor={cfg.impressora_sem_acentos}
          aoMudar={(v) => alterar('impressora_sem_acentos', v)}
        />
      </Secao>

      <Secao titulo="Comprovante" descricao="Textos impressos no comprovante da senha.">
        <Campo id="t1" rotulo="Título">
          <Input id="t1" value={cfg.comprovante_titulo} maxLength={60} onChange={(e) => alterar('comprovante_titulo', e.target.value)} />
        </Campo>
        <Campo id="t2" rotulo="Subtítulo">
          <Input id="t2" value={cfg.comprovante_subtitulo} maxLength={60} onChange={(e) => alterar('comprovante_subtitulo', e.target.value)} />
        </Campo>
        <Campo id="t3" rotulo="Orientação final" className="sm:col-span-2">
          <Input id="t3" value={cfg.comprovante_rodape} maxLength={120} onChange={(e) => alterar('comprovante_rodape', e.target.value)} />
        </Campo>
        <div className="sm:col-span-2">
          <p className="mb-1.5 text-sm font-medium">Pré-visualização (configuração salva)</p>
          <pre className="w-fit rounded-md border bg-white p-3 font-mono text-xs leading-snug" aria-label="Pré-visualização do comprovante">
            {previa}
          </pre>
        </div>
        <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
          <Button
            type="button"
            variant="outline"
            onClick={async () => {
              setStatusImpressao('Enviando…')
              const r = await impressaoDeTeste().catch((e: Error) => ({ ok: false, mensagem: e.message }))
              setStatusImpressao(`${r.ok ? 'Enviado' : 'Falha'}: ${r.mensagem}`)
            }}
          >
            <Printer /> Impressão de teste
          </Button>
          {cfg.impressora_modo === 'AGENTE' && (
            <Button
              type="button"
              variant="ghost"
              onClick={async () => {
                const r = await statusDoAgente(cfg.impressora_agente_url)
                setStatusImpressao(`${r.ok ? 'Agente encontrado' : 'Agente indisponível'}: ${r.mensagem}`)
              }}
            >
              Verificar agente
            </Button>
          )}
          <span className="text-sm text-muted-foreground" role="status">{statusImpressao}</span>
        </div>
        <p className="text-xs text-muted-foreground sm:col-span-2">
          A impressão de teste é enviada pelo computador em que esta tela está aberta. Para testar a impressora do totem, use o
          menu técnico no próprio totem (mantenha pressionado o nome da unidade por 3 segundos).
        </p>
      </Secao>

      <div className="sticky bottom-0 -mx-5 flex justify-end border-t bg-card px-5 py-3">
        <Button type="submit" disabled={salvando}>
          <Save /> {salvando ? 'Salvando…' : 'Salvar configurações'}
        </Button>
      </div>
    </form>
  )
}
