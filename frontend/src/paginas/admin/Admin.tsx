import { Copy, KeyRound } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { toast } from 'sonner'

import { Titulo } from '@/components/comuns'
import { Confirmar } from '@/components/Confirmar'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { api } from '@/lib/api'
import { dataHora } from '@/lib/formatos'
import type { Dispositivo, Ponto, Servico, Setor, Unidade, Usuario } from '@/lib/tipos'

import { Cadastro, Situacao, type Valores } from './Cadastro'
import { Configuracoes } from './Configuracoes'

const ABAS = [
  ['unidades', 'Unidades'],
  ['setores', 'Setores'],
  ['servicos', 'Serviços'],
  ['pontos', 'Pontos de atendimento'],
  ['usuarios', 'Usuários'],
  ['dispositivos', 'Totens e painéis'],
  ['configuracoes', 'Configurações'],
] as const

const texto = (v: unknown) => String(v ?? '').trim()
const opcional = (v: unknown) => texto(v) || null

export default function Admin() {
  const { aba = 'unidades' } = useParams()
  const navegar = useNavigate()
  const [unidades, setUnidades] = useState<Unidade[]>([])
  const [setores, setSetores] = useState<Setor[]>([])
  const [versao, setVersao] = useState(0)

  const atualizarReferencias = useCallback(() => {
    void api.get<Unidade[]>('/api/unidades').then(setUnidades)
    void api.get<Setor[]>('/api/setores').then(setSetores)
    setVersao((v) => v + 1)
  }, [])
  useEffect(atualizarReferencias, [atualizarReferencias])

  const opcoesUnidade = unidades.map((u) => ({ valor: String(u.id), rotulo: `${u.nome}${u.ativo ? '' : ' (inativa)'}` }))
  const opcoesSetor = setores.map((s) => ({
    valor: String(s.id),
    rotulo: `${s.unidade_nome} › ${s.nome}${s.ativo ? '' : ' (inativo)'}`,
  }))

  return (
    <>
      <Titulo>Cadastros e configurações</Titulo>
      <Tabs value={aba} onValueChange={(v) => navegar(`/admin/${v}`)}>
        <TabsList className="mb-4 flex h-auto max-w-full group-data-horizontal/tabs:h-auto flex-wrap justify-start gap-1 rounded-xl border bg-card p-1.5">
          {ABAS.map(([valor, rotulo]) => (
            <TabsTrigger key={valor} value={valor} className="min-h-9 flex-none px-3 data-[state=active]:bg-accent data-[state=active]:text-accent-foreground">{rotulo}</TabsTrigger>
          ))}
        </TabsList>

        <TabsContent value="unidades">
          <Cadastro<Unidade>
            titulo="Unidades"
            descricao="Locais de atendimento presencial. As senhas são numeradas por unidade."
            carregar={() => api.get('/api/unidades')}
            colunas={[
              { titulo: 'Código', valor: (u) => u.codigo, className: 'w-28 font-mono text-xs' },
              { titulo: 'Nome', valor: (u) => u.nome },
              { titulo: 'Descrição', valor: (u) => u.descricao ?? '—', className: 'text-muted-foreground' },
              { titulo: 'Situação', valor: (u) => <Situacao ativo={u.ativo} /> },
            ]}
            campos={[
              { nome: 'codigo', rotulo: 'Código', tipo: 'texto', obrigatorio: true, maximo: 20, dica: 'Letras, números, ponto, hífen ou sublinhado' },
              { nome: 'nome', rotulo: 'Nome', tipo: 'texto', obrigatorio: true, maximo: 120 },
              { nome: 'descricao', rotulo: 'Descrição', tipo: 'area', maximo: 500 },
              { nome: 'ativo', rotulo: 'Ativa', tipo: 'interruptor' },
            ]}
            vazio={() => ({ codigo: '', nome: '', descricao: '', ativo: true })}
            deItem={(u) => ({ ...u })}
            salvar={(v, u) => {
              const corpo = { codigo: texto(v.codigo), nome: texto(v.nome), descricao: opcional(v.descricao), ativo: v.ativo }
              return u ? api.put(`/api/unidades/${u.id}`, corpo) : api.post('/api/unidades', corpo)
            }}
            depoisDeSalvar={atualizarReferencias}
          />
        </TabsContent>

        <TabsContent value="setores">
          <Cadastro<Setor>
            titulo="Setores"
            descricao="Divisões de cada unidade (ex.: Comercial, Financeiro)."
            versao={versao}
            carregar={() => api.get('/api/setores')}
            colunas={[
              { titulo: 'Código', valor: (s) => s.codigo, className: 'w-28 font-mono text-xs' },
              { titulo: 'Nome', valor: (s) => s.nome },
              { titulo: 'Unidade', valor: (s) => s.unidade_nome },
              { titulo: 'Situação', valor: (s) => <Situacao ativo={s.ativo} /> },
            ]}
            campos={[
              { nome: 'unidade_id', rotulo: 'Unidade', tipo: 'escolha', opcoes: opcoesUnidade, obrigatorio: true },
              { nome: 'codigo', rotulo: 'Código', tipo: 'texto', obrigatorio: true, maximo: 20 },
              { nome: 'nome', rotulo: 'Nome', tipo: 'texto', obrigatorio: true, maximo: 120 },
              { nome: 'ativo', rotulo: 'Ativo', tipo: 'interruptor' },
            ]}
            vazio={() => ({ unidade_id: unidades[0] ? String(unidades[0].id) : '', codigo: '', nome: '', ativo: true })}
            deItem={(s) => ({ ...s, unidade_id: String(s.unidade_id) })}
            salvar={(v, s) => {
              const corpo = { unidade_id: Number(v.unidade_id), codigo: texto(v.codigo), nome: texto(v.nome), ativo: v.ativo }
              return s ? api.put(`/api/setores/${s.id}`, corpo) : api.post('/api/setores', corpo)
            }}
            depoisDeSalvar={atualizarReferencias}
          />
        </TabsContent>

        <TabsContent value="servicos">
          <Cadastro<Servico>
            titulo="Serviços"
            descricao="Cada serviço pode ser oferecido em um ou mais setores; o totem de cada unidade mostra os serviços dos seus setores."
            versao={versao}
            carregar={() => api.get('/api/servicos')}
            colunas={[
              { titulo: 'Código', valor: (s) => s.codigo, className: 'w-28 font-mono text-xs' },
              { titulo: 'Nome', valor: (s) => s.nome },
              {
                titulo: 'Oferecido em',
                valor: (s) =>
                  s.ofertas.filter((o) => o.ativo).map((o) => `${o.unidade_nome} › ${o.setor_nome}`).join(', ') || (
                    <span className="text-muted-foreground">Nenhum setor</span>
                  ),
              },
              { titulo: 'Situação', valor: (s) => <Situacao ativo={s.ativo} /> },
            ]}
            campos={[
              { nome: 'codigo', rotulo: 'Código', tipo: 'texto', obrigatorio: true, maximo: 20 },
              { nome: 'nome', rotulo: 'Nome', tipo: 'texto', obrigatorio: true, maximo: 120, dica: 'Texto exibido no totem, no painel e no comprovante' },
              { nome: 'descricao', rotulo: 'Descrição', tipo: 'area', maximo: 500, dica: 'Opcional; aparece no botão do totem' },
              { nome: 'setores', rotulo: 'Setores que atendem este serviço', tipo: 'multi', opcoes: opcoesSetor },
              { nome: 'ativo', rotulo: 'Ativo', tipo: 'interruptor' },
            ]}
            vazio={() => ({ codigo: '', nome: '', descricao: '', setores: [], ativo: true })}
            deItem={(s) => ({ ...s, setores: s.ofertas.filter((o) => o.ativo).map((o) => String(o.setor_id)) })}
            salvar={async (v, s) => {
              const corpo = { codigo: texto(v.codigo), nome: texto(v.nome), descricao: opcional(v.descricao), ativo: v.ativo }
              const salvo = s ? await api.put<Servico>(`/api/servicos/${s.id}`, corpo) : await api.post<Servico>('/api/servicos', corpo)
              const desejados = new Set((v.setores as string[]).map(Number))
              const atuais = new Set(salvo.ofertas.filter((o) => o.ativo).map((o) => o.setor_id))
              for (const setorId of new Set([...desejados, ...atuais])) {
                if (desejados.has(setorId) !== atuais.has(setorId)) {
                  await api.put(`/api/servicos/${salvo.id}/ofertas`, { setor_id: setorId, ativo: desejados.has(setorId) })
                }
              }
            }}
          />
        </TabsContent>

        <TabsContent value="pontos">
          <Cadastro<Ponto>
            titulo="Pontos de atendimento"
            descricao="Guichês e mesas exibidos no painel quando uma senha é chamada."
            versao={versao}
            carregar={() => api.get('/api/pontos')}
            colunas={[
              { titulo: 'Código', valor: (p) => p.codigo, className: 'w-28 font-mono text-xs' },
              { titulo: 'Nome no painel', valor: (p) => <strong>{p.nome}</strong> },
              { titulo: 'Unidade › Setor', valor: (p) => `${p.unidade_nome} › ${p.setor_nome}` },
              { titulo: 'Sinal sonoro', valor: (p) => (p.emite_som ? 'Sim' : 'Não') },
              { titulo: 'Situação', valor: (p) => <Situacao ativo={p.ativo} /> },
            ]}
            campos={[
              { nome: 'setor_id', rotulo: 'Setor', tipo: 'escolha', opcoes: opcoesSetor, obrigatorio: true },
              { nome: 'codigo', rotulo: 'Código', tipo: 'texto', obrigatorio: true, maximo: 20 },
              { nome: 'nome', rotulo: 'Nome exibido no painel', tipo: 'texto', obrigatorio: true, maximo: 80, dica: 'Ex.: Guichê 01' },
              { nome: 'emite_som', rotulo: 'Emitir sinal sonoro nas chamadas deste ponto', tipo: 'interruptor', dica: 'Vale somente se o sinal sonoro geral estiver habilitado' },
              { nome: 'ativo', rotulo: 'Ativo', tipo: 'interruptor' },
            ]}
            vazio={() => ({ setor_id: '', codigo: '', nome: '', emite_som: true, ativo: true })}
            deItem={(p) => ({ ...p, setor_id: String(p.setor_id) })}
            salvar={(v, p) => {
              const corpo = { setor_id: Number(v.setor_id), codigo: texto(v.codigo), nome: texto(v.nome), emite_som: v.emite_som, ativo: v.ativo }
              return p ? api.put(`/api/pontos/${p.id}`, corpo) : api.post('/api/pontos', corpo)
            }}
          />
        </TabsContent>

        <TabsContent value="usuarios">
          <Usuarios opcoesUnidade={opcoesUnidade} unidades={unidades} />
        </TabsContent>

        <TabsContent value="dispositivos">
          <Dispositivos opcoesUnidade={opcoesUnidade} unidades={unidades} />
        </TabsContent>

        <TabsContent value="configuracoes">
          <Configuracoes />
        </TabsContent>
      </Tabs>
    </>
  )
}

function Usuarios({ opcoesUnidade, unidades }: { opcoesUnidade: { valor: string; rotulo: string }[]; unidades: Unidade[] }) {
  return (
    <Cadastro<Usuario>
      titulo="Usuários"
      descricao="Administradores acessam cadastros, configurações e relatórios; atendentes operam as unidades vinculadas."
      carregar={() => api.get('/api/usuarios')}
      colunas={[
        { titulo: 'Nome', valor: (u) => u.nome },
        { titulo: 'Login', valor: (u) => u.login, className: 'font-mono text-xs' },
        { titulo: 'Perfil', valor: (u) => (u.perfil === 'ADMIN' ? 'Administrador' : 'Atendente') },
        {
          titulo: 'Unidades',
          valor: (u) =>
            u.perfil === 'ADMIN' ? 'Todas' : unidades.filter((x) => u.unidade_ids.includes(x.id)).map((x) => x.nome).join(', ') || '—',
        },
        { titulo: 'ID no Gestcom', valor: (u) => u.gestcom_id ?? '—' },
        { titulo: 'Situação', valor: (u) => <Situacao ativo={u.ativo} /> },
      ]}
      campos={(v: Valores, item) => [
        { nome: 'nome', rotulo: 'Nome', tipo: 'texto', obrigatorio: true, maximo: 120 },
        { nome: 'login', rotulo: 'Login', tipo: 'texto', obrigatorio: true, maximo: 60 },
        {
          nome: 'senha',
          rotulo: 'Senha',
          tipo: 'senha',
          dica: item ? 'Deixe em branco para manter a senha atual. Mínimo de 8 caracteres.' : 'Mínimo de 8 caracteres. Opcional se o acesso for somente pelo Gestcom.',
        },
        {
          nome: 'perfil',
          rotulo: 'Perfil',
          tipo: 'escolha',
          obrigatorio: true,
          opcoes: [
            { valor: 'ATENDENTE', rotulo: 'Atendente' },
            { valor: 'ADMIN', rotulo: 'Administrador' },
          ],
        },
        ...(v.perfil === 'ATENDENTE'
          ? [{ nome: 'unidade_ids', rotulo: 'Unidades em que atende', tipo: 'multi' as const, opcoes: opcoesUnidade }]
          : []),
        { nome: 'gestcom_id', rotulo: 'ID do operador no Gestcom', tipo: 'texto', maximo: 40, dica: 'Permite a entrada automática pelo Gestcom' },
        { nome: 'ativo', rotulo: 'Ativo', tipo: 'interruptor' },
      ]}
      vazio={() => ({ nome: '', login: '', senha: '', perfil: 'ATENDENTE', unidade_ids: [], gestcom_id: '', ativo: true })}
      deItem={(u) => ({ ...u, senha: '', gestcom_id: u.gestcom_id ?? '', unidade_ids: u.unidade_ids.map(String) })}
      salvar={(v, u) => {
        const corpo = {
          nome: texto(v.nome),
          login: texto(v.login),
          senha: texto(v.senha) ? String(v.senha) : null,
          perfil: v.perfil,
          gestcom_id: opcional(v.gestcom_id),
          unidade_ids: v.perfil === 'ATENDENTE' ? (v.unidade_ids as string[]).map(Number) : [],
          ativo: v.ativo,
        }
        return u ? api.put(`/api/usuarios/${u.id}`, corpo) : api.post('/api/usuarios', corpo)
      }}
    />
  )
}

function Dispositivos({ opcoesUnidade, unidades }: { opcoesUnidade: { valor: string; rotulo: string }[]; unidades: Unidade[] }) {
  const [chave, setChave] = useState<Dispositivo | null>(null)
  return (
    <>
      <Cadastro<Dispositivo>
        titulo="Totens e painéis"
        descricao="Cada aparelho recebe uma chave própria, informada uma única vez na tela do totem (/totem) ou da TV (/painel)."
        carregar={() => api.get('/api/dispositivos')}
        colunas={[
          { titulo: 'Nome', valor: (d) => d.nome },
          { titulo: 'Tipo', valor: (d) => (d.tipo === 'TOTEM' ? 'Totem (/totem)' : 'Painel de TV (/painel)') },
          { titulo: 'Unidade', valor: (d) => unidades.find((u) => u.id === d.unidade_id)?.nome ?? '—' },
          { titulo: 'Último acesso', valor: (d) => dataHora(d.ultimo_acesso) },
          { titulo: 'Situação', valor: (d) => <Situacao ativo={d.ativo} /> },
        ]}
        campos={[
          { nome: 'nome', rotulo: 'Nome', tipo: 'texto', obrigatorio: true, maximo: 80, dica: 'Ex.: Totem da recepção' },
          {
            nome: 'tipo',
            rotulo: 'Tipo',
            tipo: 'escolha',
            obrigatorio: true,
            opcoes: [
              { valor: 'TOTEM', rotulo: 'Totem de autoatendimento' },
              { valor: 'PAINEL', rotulo: 'Painel de chamadas (TV)' },
            ],
          },
          { nome: 'unidade_id', rotulo: 'Unidade', tipo: 'escolha', opcoes: opcoesUnidade, obrigatorio: true },
          { nome: 'ativo', rotulo: 'Ativo', tipo: 'interruptor', dica: 'Desativar bloqueia o aparelho imediatamente' },
        ]}
        vazio={() => ({ nome: '', tipo: 'TOTEM', unidade_id: unidades[0] ? String(unidades[0].id) : '', ativo: true })}
        deItem={(d) => ({ ...d, unidade_id: String(d.unidade_id) })}
        salvar={(v, d) => {
          const corpo = { nome: texto(v.nome), tipo: v.tipo, unidade_id: Number(v.unidade_id), ativo: v.ativo }
          return d ? api.put(`/api/dispositivos/${d.id}`, corpo) : api.post('/api/dispositivos', corpo)
        }}
        depoisDeSalvar={(r, d) => !d && setChave(r as Dispositivo)}
        acoes={(d) => (
          <Confirmar
            titulo={`Gerar nova chave para “${d.nome}”?`}
            descricao="A chave atual deixa de funcionar. Será preciso informar a nova chave no aparelho."
            rotuloAcao="Gerar nova chave"
            aoConfirmar={async () => setChave(await api.post<Dispositivo>(`/api/dispositivos/${d.id}/nova-chave`))}
            gatilho={(abrir) => (
              <Button size="sm" variant="ghost" onClick={abrir}>
                <KeyRound /> Nova chave
              </Button>
            )}
          />
        )}
      />
      <Dialog open={Boolean(chave)} onOpenChange={(v) => !v && setChave(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Chave de “{chave?.nome}”</DialogTitle>
            <DialogDescription>
              Copie agora: por segurança ela não será exibida novamente. Abra {chave?.tipo === 'TOTEM' ? '/totem' : '/painel'} no aparelho
              e informe a chave.
            </DialogDescription>
          </DialogHeader>
          <code className="block rounded-md border bg-muted p-3 font-mono text-sm break-all">{chave?.chave}</code>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                void navigator.clipboard?.writeText(chave?.chave ?? '').then(() => toast.success('Chave copiada'))
              }}
            >
              <Copy /> Copiar
            </Button>
            <Button onClick={() => setChave(null)}>Concluir</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
