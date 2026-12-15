import { AsyncLocalStorage } from 'node:async_hooks';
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
import { SAUDACAO_PADRAO } from '@/lib/mensagensPadrao';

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
export const PASSO_HORARIOS_MINUTOS = 30; // slots de 30 em 30 minutos
export const MAX_HORARIOS_EXIBIDOS = 8;
export const MAX_BOTOES_WHATSAPP = 3;
export const MAX_AGENDAMENTOS_LISTADOS = 2; // + botão Voltar = 3, limite de botões do WhatsApp

export const BOTOES_MENU = [
  { id: 'menu_agendar', titulo: 'Agendar horário' },
  { id: 'menu_ver_agendamentos', titulo: 'Ver agendamentos' },
  { id: 'menu_atendente', titulo: 'Falar com atendente' },
];

export const BOTAO_VOLTAR = [{ id: 'voltar_menu', titulo: 'Voltar' }];
export const BOTAO_ATENDENTE_E_VOLTAR = [
  { id: 'menu_atendente', titulo: 'Falar com atendente' },
  ...BOTAO_VOLTAR,
];

export type EstadoConversa = {
  id: number;
  telefone: string;
  estado: string;
  contexto: Record<string, unknown> | null;
  atualizado_em: string;
};

export type Entrada =
  { tipo: 'texto'; valor: string } | { tipo: 'botao'; id: string; titulo?: string };

const MAX_CHARS_TITULO_BOTAO = 20;

export function truncarTituloBotao(titulo: string): string {
  const limpo = titulo.trim();
  if (limpo.length <= MAX_CHARS_TITULO_BOTAO) return limpo;
  return `${limpo.slice(0, MAX_CHARS_TITULO_BOTAO - 1).trimEnd()}…`;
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

// mensagem inicial personalizada pela empresa (vai sozinha numa linha antes da pergunta
// do menu); sem personalização, mantém o "Olá!" de sempre
export async function saudacaoInicial(): Promise<string> {
  const { mensagem_inicial } = await obterConfiguracaoEmpresaSegura();
  return mensagem_inicial ? `${mensagem_inicial}\n\n` : `${SAUDACAO_PADRAO} `;
}

export async function enviarMenu(telefone: string, saudacao = '') {
  await enviarBotoesBot({
    telefone,
    corpo: `${saudacao}O que você deseja fazer?`,
    botoes: BOTOES_MENU,
  });
}
