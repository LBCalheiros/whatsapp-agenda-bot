import { AsyncLocalStorage } from 'node:async_hooks';
import { createHash } from 'node:crypto';
import { pool } from '@/infra/database';
import {
  enviarMensagemBotoes as enviarMensagemBotoesWhatsapp,
  enviarMensagemLista as enviarMensagemListaWhatsapp,
  enviarMensagemTexto as enviarMensagemTextoWhatsapp,
} from '@/infra/whatsapp';
import { logger } from '@/infra/logger';
import { variantesDoTelefone } from '@/infra/telefone';
import { registrarMensagem } from '@/models/atendimento';
import { obterConfiguracaoEmpresaSegura } from '@/models/configuracaoEmpresa';
import { RETORNO_MENU_PADRAO, SAUDACAO_PADRAO } from '@/lib/mensagensPadrao';

const contextoConversaBot = new AsyncLocalStorage<number>();

export function executarComConversaBot<T>(atendimentoId: number, fn: () => Promise<T>): Promise<T> {
  return contextoConversaBot.run(atendimentoId, fn);
}

export function obterConversaBotAtual(): number | undefined {
  return contextoConversaBot.getStore();
}

async function registrarMensagemBotSeguro(texto: string): Promise<void> {
  const atendimentoId = obterConversaBotAtual();
  if (!atendimentoId) return;
  try {
    await registrarMensagem(atendimentoId, 'bot', texto);
  } catch (error) {
    logger.error({ error, atendimentoId }, 'Falha ao registrar mensagem do bot no atendimento');
  }
}

export async function enviarTextoBot(telefone: string, texto: string) {
  const resultado = await enviarMensagemTextoWhatsapp(telefone, texto);
  await registrarMensagemBotSeguro(texto);
  return resultado;
}

export async function enviarBotoesBot(params: Parameters<typeof enviarMensagemBotoesWhatsapp>[0]) {
  const resultado = await enviarMensagemBotoesWhatsapp(params);
  const opcoes = params.botoes.map((botao) => `• ${botao.titulo}`).join('\n');
  const textoRegistrado = opcoes ? `${params.corpo}\n\n${opcoes}` : params.corpo;
  await registrarMensagemBotSeguro(textoRegistrado);
  return resultado;
}

export async function enviarListaBot(params: Parameters<typeof enviarMensagemListaWhatsapp>[0]) {
  const resultado = await enviarMensagemListaWhatsapp(params);
  const linhas = params.secoes.flatMap((secao) => secao.linhas.map((linha) => `• ${linha.titulo}`));
  const textoRegistrado = linhas.length ? `${params.corpo}\n\n${linhas.join('\n')}` : params.corpo;
  await registrarMensagemBotSeguro(textoRegistrado);
  return resultado;
}

export const TIMEOUT_MINUTOS = 10;
export const DIAS_BUSCA_HORARIOS = 7;
export const DIAS_MAXIMOS_AGENDAMENTO = 30;
export const MAX_HORARIOS_EXIBIDOS = 7;
export const MAX_BOTOES_WHATSAPP = 3;
export const MAX_AGENDAMENTOS_LISTADOS = 3; // até 2 agendamentos + Voltar, ou 3 agendamentos sem Voltar (limite de 3 botões)

export const BOTOES_MENU = [
  { id: 'menu_agendar', titulo: 'Agendar horário' },
  { id: 'menu_ver_agendamentos', titulo: 'Ver agendamentos' },
  { id: 'menu_atendente', titulo: 'Falar com atendente' },
];

export const TEXTO_MENU_RETORNO = RETORNO_MENU_PADRAO;

export const BOTAO_VOLTAR = [{ id: 'voltar_menu', titulo: 'Voltar' }];
export const BOTAO_ATENDENTE_E_VOLTAR = [
  { id: 'menu_atendente', titulo: 'Falar com atendente' },
  ...BOTAO_VOLTAR,
];

// Opções ao tentar cancelar fora do prazo mínimo de 24h (títulos com até 20 caracteres da Meta)
export const BOTOES_CANCELAMENTO_FORA_DO_PRAZO = [
  { id: 'menu_atendente', titulo: 'Falar com atendente' },
  { id: 'cancelamento_outros_agendamentos', titulo: 'Outros agendamentos' },
  { id: 'cancelamento_encerrar_bot', titulo: 'Encerrar atendimento' },
];

export type EstadoConversa = {
  id: number;
  telefone: string;
  estado: string;
  contexto: Record<string, unknown> | null;
  atualizado_em: string;
  ultima_entrada_hash?: string | null;
  ultima_entrada_em?: string | null;
};

export type Entrada =
  { tipo: 'texto'; valor: string } | { tipo: 'botao'; id: string; titulo?: string };

export const MAX_CHARS_TITULO_BOTAO = 20;
export const MAX_CHARS_TITULO_LISTA = 24;

const segmentadorGrafemas = new Intl.Segmenter('pt-BR', { granularity: 'grapheme' });

function contarCodePoints(texto: string): number {
  return Array.from(texto).length;
}

export function truncarTituloBotao(titulo: string, limite = MAX_CHARS_TITULO_BOTAO): string {
  const limpo = titulo.trim();
  if (limite <= 0) return '';
  if (contarCodePoints(limpo) <= limite) return limpo;
  if (limite === 1) return '…';

  let acumulado = '';
  let totalCodePoints = 0;
  for (const { segment } of segmentadorGrafemas.segment(limpo)) {
    const codePointsSegmento = contarCodePoints(segment);
    if (totalCodePoints + codePointsSegmento > limite - 1) break;
    acumulado += segment;
    totalCodePoints += codePointsSegmento;
  }

  return `${acumulado.trimEnd()}…`;
}

export async function buscarOuCriarConversa(
  telefone: string,
): Promise<{ conversa: EstadoConversa; novaConversa: boolean }> {
  const variantes = variantesDoTelefone(telefone);
  const { rows } = await pool.query(
    `SELECT * FROM conversas
     WHERE telefone = ANY($1::text[])
     ORDER BY CASE WHEN telefone = $2 THEN 0 ELSE 1 END
     LIMIT 1`,
    [variantes, telefone],
  );

  if (rows.length > 0) {
    // Uma conversa encerrada continua sendo a mesma conversa; só o INSERT abaixo
    // pode sinalizar novaConversa e iniciar uma saudação.
    return { conversa: rows[0], novaConversa: false };
  }

  const { rows: criadas } = await pool.query(
    `INSERT INTO conversas (telefone, estado)
     VALUES ($1, 'menu')
     ON CONFLICT (telefone) DO NOTHING
     RETURNING *`,
    [telefone],
  );
  if (criadas.length > 0) {
    return { conversa: criadas[0], novaConversa: true };
  }

  const { rows: existente } = await pool.query(`SELECT * FROM conversas WHERE telefone = $1`, [
    telefone,
  ]);
  return { conversa: existente[0], novaConversa: false };
}

export async function atualizarEstado(
  telefone: string,
  novoEstado: string,
  contexto: Record<string, unknown> | null = null,
) {
  const variantes = variantesDoTelefone(telefone);
  await pool.query(
    `UPDATE conversas SET estado = $1, contexto = $2, atualizado_em = now()
     WHERE telefone = ANY($3::text[])`,
    [novoEstado, contexto ? JSON.stringify(contexto) : null, variantes],
  );
}

// só esses estados têm contexto que pode ficar desatualizado (horários já oferecidos,
// agendamento específico em foco); 'menu' e 'aguardando_atendente' não têm nada a perder
// esperando, então um clique atrasado neles ainda deve ser processado normalmente.
const ESTADOS_COM_CONTEXTO_TEMPORAL = [
  'fluxo_agendamento_escolhendo_servico',
  'fluxo_agendamento_escolhendo_data',
  'fluxo_agendamento_escolhendo_horario',
  'fluxo_agendamento_confirmando',
  'fluxo_ver_agendamentos',
  'fluxo_agendamento_acao',
  'fluxo_cancelamento_confirmando',
  'fluxo_remarcar_escolhendo_data',
  'fluxo_remarcar_escolhendo_horario',
  'fluxo_remarcar_confirmando',
];

export function conversaExpirou(conversa: EstadoConversa): boolean {
  if (conversa.estado === 'encerrada') return false;
  if (!ESTADOS_COM_CONTEXTO_TEMPORAL.includes(conversa.estado)) return false;
  const minutosSemInteracao = (Date.now() - new Date(conversa.atualizado_em).getTime()) / 1000 / 60;
  return minutosSemInteracao > TIMEOUT_MINUTOS;
}

const JANELA_DUPLO_CLIQUE_PADRAO_SEGUNDOS = 3;

const BOTOES_SEM_BLOQUEIO_DUPLO_CLIQUE = new Set([
  'proxima_pagina_datas',
  'pagina_anterior_datas',
  'mais_horarios',
  'horarios_anteriores',
  'remarcar_proxima_pagina_datas',
  'remarcar_pagina_anterior_datas',
  'remarcar_mais_horarios',
  'remarcar_horarios_anteriores',
]);

function obterJanelaDuploCliqueMs(): number {
  const bruto = process.env.BOT_JANELA_DUPLO_CLIQUE_SEGUNDOS;
  if (bruto === undefined) return JANELA_DUPLO_CLIQUE_PADRAO_SEGUNDOS * 1000;
  const segundos = Number(bruto);
  if (!Number.isFinite(segundos) || segundos <= 0) return 0;
  return segundos * 1000;
}

export function calcularHashEntrada(entrada: Entrada, conversa: EstadoConversa): string | null {
  const janelaMs = obterJanelaDuploCliqueMs();
  if (janelaMs <= 0) return null;
  if (entrada.tipo === 'botao' && BOTOES_SEM_BLOQUEIO_DUPLO_CLIQUE.has(entrada.id)) {
    return null;
  }

  const contextoSerializado = JSON.stringify(conversa.contexto ?? null);
  const chaveBruta =
    entrada.tipo === 'botao'
      ? `${conversa.estado}:${contextoSerializado}:botao:${entrada.id}`
      : `${conversa.estado}:${contextoSerializado}:texto:${entrada.valor.trim().toLowerCase()}`;
  return createHash('sha256').update(chaveBruta).digest('hex');
}

export function ehDuploClique(hash: string, conversa: EstadoConversa): boolean {
  const janelaMs = obterJanelaDuploCliqueMs();
  if (janelaMs <= 0) return false;
  const agoraMs = Date.now();
  const ultimaEmMs = conversa.ultima_entrada_em
    ? new Date(conversa.ultima_entrada_em).getTime()
    : 0;
  return (
    conversa.ultima_entrada_hash === hash && ultimaEmMs > 0 && agoraMs - ultimaEmMs <= janelaMs
  );
}

export async function registrarEntradaRecente(telefone: string, hash: string): Promise<void> {
  const variantes = variantesDoTelefone(telefone);
  await pool.query(
    `UPDATE conversas
     SET ultima_entrada_hash = $1, ultima_entrada_em = now()
     WHERE telefone = ANY($2::text[])`,
    [hash, variantes],
  );
}

// mensagem inicial personalizada pela empresa; sem personalização, mantém o "Olá!" de sempre
export async function saudacaoInicial(): Promise<string> {
  const { mensagem_inicial } = await obterConfiguracaoEmpresaSegura();
  return mensagem_inicial || SAUDACAO_PADRAO;
}

export async function enviarMenu(telefone: string, saudacao = '') {
  const saudacaoLimpa = saudacao.trim();
  const corpo = saudacaoLimpa
    ? saudacaoLimpa
    : (await obterConfiguracaoEmpresaSegura()).mensagem_retorno?.trim() || TEXTO_MENU_RETORNO;

  await enviarBotoesBot({
    telefone,
    corpo,
    botoes: BOTOES_MENU,
  });
}
