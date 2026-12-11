export type Nivel = 'N' | 'P'
export type StatusSenha = 'AGUARDANDO' | 'CHAMADA' | 'EM_ATENDIMENTO' | 'FINALIZADA' | 'REMOVIDA'

export interface Ref {
  id: number
  nome: string
}

export interface Senha {
  id: number
  codigo: string
  nivel: Nivel
  status: StatusSenha
  origem: 'TOTEM' | 'BALCAO'
  unidade: Ref
  setor: Ref
  servico: Ref
  ponto: Ref | null
  atendente: Ref | null
  emitida_em: string
  primeira_chamada_em: string | null
  ultima_chamada_em: string | null
  inicio_em: string | null
  fim_em: string | null
  removida_em: string | null
  motivo_remocao: string | null
  qtd_chamadas: number
  qtd_impressoes: number
}

export interface SenhaPainel {
  id: number
  codigo: string
  nivel: Nivel
  nivel_nome: string
  servico: string
  local: string
  chamada_em: string
}

export interface EstadoPainel {
  unidade: string
  atual: SenhaPainel | null
  ultimas: SenhaPainel[]
  som_habilitado: boolean
}

export interface Fila {
  senhas: Senha[]
  total: number
  normais: number
  prioritarias: number
}

export interface Unidade {
  id: number
  codigo: string
  nome: string
  descricao: string | null
  ativo: boolean
}

export interface Setor {
  id: number
  unidade_id: number
  unidade_nome: string
  codigo: string
  nome: string
  ativo: boolean
}

export interface Oferta {
  id: number
  setor_id: number
  setor_nome: string
  unidade_id: number
  unidade_nome: string
  ativo: boolean
}

export interface Servico {
  id: number
  codigo: string
  nome: string
  descricao: string | null
  ativo: boolean
  ofertas: Oferta[]
}

export interface Ponto {
  id: number
  setor_id: number
  setor_nome: string
  unidade_id: number
  unidade_nome: string
  codigo: string
  nome: string
  emite_som: boolean
  ativo: boolean
}

export interface Usuario {
  id: number
  nome: string
  login: string
  perfil: 'ADMIN' | 'ATENDENTE'
  gestcom_id: string | null
  unidade_ids: number[]
  ativo: boolean
}

export interface Dispositivo {
  id: number
  nome: string
  tipo: 'TOTEM' | 'PAINEL'
  unidade_id: number
  ativo: boolean
  ultimo_acesso: string | null
  chave: string | null
}

export interface Configuracao {
  som_habilitado: boolean
  prefixo_normal: string
  prefixo_prioritario: string
  digitos: number
  totem_retorno_segundos: number
  impressora_modo: 'AGENTE' | 'NAVEGADOR' | 'DESLIGADA'
  impressora_linguagem: 'CPCL' | 'ESCPOS'
  impressora_agente_url: string
  impressora_largura_pontos: number
  impressora_pagina_codigo: 'CP850' | 'CP860'
  impressora_sem_acentos: boolean
  comprovante_titulo: string
  comprovante_subtitulo: string
  comprovante_rodape: string
}

export interface SessaoUsuario {
  id: number
  nome: string
  perfil: 'ADMIN' | 'ATENDENTE'
  unidades: Ref[]
}

export interface SessaoDispositivo {
  id: number
  nome: string
  tipo: 'TOTEM' | 'PAINEL'
  unidade: Ref
}

export interface DadosImpressao {
  linguagem: string
  modo: 'AGENTE' | 'NAVEGADOR' | 'DESLIGADA'
  agente_url: string
  dados_base64: string
  texto: string
}

export const NOME_NIVEL: Record<Nivel, string> = { N: 'Normal', P: 'Prioritário' }

export const NOME_STATUS: Record<StatusSenha, string> = {
  AGUARDANDO: 'Aguardando',
  CHAMADA: 'Chamada',
  EM_ATENDIMENTO: 'Em atendimento',
  FINALIZADA: 'Finalizada',
  REMOVIDA: 'Removida',
}
