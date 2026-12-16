import { pool } from '@/infra/database';
import { AppError } from '@/infra/errors';
import { comLockDeConversa } from '@/infra/lockConversa';
import {
  criarDataBRT,
  formatarDataHora,
  formatarDataYYYYMMDD,
  paraHorarioLocal,
} from '@/infra/data';
import { mascararTelefone, variantesDoTelefone } from '@/infra/telefone';
import { atualizarPreferenciaLembretes, buscarOuCriarClientePorTelefone } from '@/models/cliente';
import {
  consultarDatasDisponiveisParaServico,
  consultarHorariosDisponiveisParaServico,
  obterProfissionalDisponivel,
} from '@/models/disponibilidade';
import {
  criarAgendamento,
  cancelarComoCliente,
  marcarComoConfirmado,
  reagendarAgendamento,
  listarAgendamentos,
  buscarPorId,
  dentroDoPrazoDeAlteracaoDoCliente,
  validarLimitesAntiSpamCliente,
} from '@/models/agendamento';
import {
  buscarAtendimentoAbertoPorTelefone,
  buscarOuCriarConversaBot,
  encerrarConversaBot,
  iniciarAtendimento,
  registrarMensagem,
} from '@/models/atendimento';
import { logger } from '@/infra/logger';
import { obterConfiguracaoEmpresaSegura } from '@/models/configuracaoEmpresa';
import { listarServicosAtivos as listarServicosAtivosDoCatalogo } from '@/models/servico';
import {
  atualizarEstado,
  BOTAO_ATENDENTE_E_VOLTAR,
  BOTAO_VOLTAR,
  BOTOES_CANCELAMENTO_FORA_DO_PRAZO,
  buscarOuCriarConversa,
  calcularHashEntrada,
  conversaExpirou,
  DIAS_BUSCA_HORARIOS,
  DIAS_MAXIMOS_AGENDAMENTO,
  ehDuploClique,
  Entrada,
  EstadoConversa,
  enviarBotoesBot as enviarMensagemBotoes,
  enviarListaBot as enviarMensagemLista,
  enviarMenu,
  enviarTextoBot as enviarMensagemTexto,
  executarComConversaBot,
  MAX_AGENDAMENTOS_LISTADOS,
  MAX_CHARS_TITULO_LISTA,
  MAX_HORARIOS_EXIBIDOS,
  MAX_BOTOES_WHATSAPP,
  obterConversaBotAtual,
  registrarEntradaRecente,
  saudacaoInicial,
  truncarTituloBotao,
} from '@/models/conversa/repositorio';

// conversa finalizada (após confirmar agendamento ou cancelamento): nada é enviado até
// o cliente mandar uma nova mensagem, que reabre o atendimento pelo menu
const ESTADO_ENCERRADA = 'encerrada';

const BOTOES_LIMITE_AGENDAMENTOS = [
  { id: 'menu_ver_agendamentos', titulo: 'Ver agendamentos' },
  { id: 'menu_atendente', titulo: 'Falar com atendente' },
  { id: 'cancelamento_encerrar_bot', titulo: 'Encerrar agendamento' },
];

const COMANDOS_OPTOUT_LEMBRETES = new Set([
  'parar',
  'cancelar lembretes',
  'parar lembretes',
  'nao quero lembretes',
  'desativar lembretes',
]);

const COMANDOS_OPTIN_LEMBRETES = new Set(['ativar lembretes', 'reativar lembretes']);

function normalizarComandoTexto(texto: string): string {
  return texto
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ');
}

function lerIdPositivoDoContexto(valor: unknown): number | null {
  if (typeof valor === 'number') {
    return Number.isSafeInteger(valor) && valor > 0 && valor <= MAX_INT4 ? valor : null;
  }
  if (typeof valor === 'string') return parseIdPositivo(valor);
  return null;
}

const MAX_SERVICOS_EXIBIDOS = 7;
const MAX_AGENDAMENTOS_EXIBIDOS_LISTA = 7;

function suportaListaServicosNoContexto(
  contexto: Record<string, unknown> | null | undefined,
): boolean {
  return contexto?.suportaListaServicos === true;
}

function contextoMenuComFormatoServicos(
  suportaListaServicos: boolean,
  extra?: Record<string, unknown>,
): Record<string, unknown> | null {
  if (!suportaListaServicos) {
    return extra ?? null;
  }
  return { ...(extra ?? {}), suportaListaServicos: true };
}

const ROTULOS_BOTOES_CONHECIDOS: Record<string, string> = {
  menu_agendar: 'Agendar horário',
  menu_ver_agendamentos: 'Ver agendamentos',
  menu_atendente: 'Falar com atendente',
  cancelamento_outros_agendamentos: 'Outros agendamentos',
  cancelamento_encerrar_bot: 'Encerrar atendimento',
  voltar_menu: 'Voltar',
  mais_servicos: 'Mais serviços',
  servicos_anteriores: 'Serviços anteriores',
  confirmar_agendamento: 'Confirmar',
  abortar_agendamento: 'Escolher outro',
  escolher_outra_data: 'Escolher outra data',
  proxima_pagina_datas: 'Próximo',
  pagina_anterior_datas: 'Anterior',
  mais_horarios: 'Mais horários',
  horarios_anteriores: 'Horários anteriores',
  acao_cancelar_remarcar: 'Alterar ou Encerrar',
  acao_cancelar: 'Cancelar',
  acao_remarcar: 'Reagendar',
  mais_agendamentos: 'Mais agendamentos',
  agendamentos_anteriores: 'Anteriores',
  confirmar_cancelamento: 'Cancelar',
  manter_agendamento: 'Manter agendamento',
  confirmar_remarcacao: 'Confirmar',
  abortar_remarcacao: 'Escolher outro',
  remarcar_escolher_outra_data: 'Escolher outra data',
  remarcar_proxima_pagina_datas: 'Próximo',
  remarcar_pagina_anterior_datas: 'Anterior',
  remarcar_mais_horarios: 'Mais horários',
  remarcar_horarios_anteriores: 'Horários anteriores',
};

function formatarEntradaCliente(entrada: Entrada): string {
  if (entrada.tipo === 'texto') return entrada.valor;
  if (entrada.titulo) return entrada.titulo;
  return ROTULOS_BOTOES_CONHECIDOS[entrada.id] ?? `[cliente tocou em um botão: ${entrada.id}]`;
}

export async function processarMensagem(
  telefone: string,
  entrada: Entrada,
  opcoes?: { nomePerfil?: string },
) {
  return comLockDeConversa(telefone, () => processarMensagemInterna(telefone, entrada, opcoes));
}

async function processarMensagemInterna(
  telefone: string,
  entrada: Entrada,
  opcoes?: { nomePerfil?: string },
) {
  const cliente = await buscarOuCriarClientePorTelefone(telefone, opcoes?.nomePerfil);
  const atendimentoAberto = await buscarAtendimentoAbertoPorTelefone(telefone);
  if (atendimentoAberto) {
    // cliente em atendimento humano: tudo que ele manda vira mensagem no ticket,
    // o bot não processa nada disso (nem menu, nem atalhos do lembrete)
    await registrarMensagem(atendimentoAberto.id, 'cliente', formatarEntradaCliente(entrada));
    return;
  }

  const ehGatilhoLembrete = entrada.tipo === 'botao' && entrada.id.startsWith('lembrete_');
  const contextoConversa = ehGatilhoLembrete ? null : await buscarOuCriarConversa(telefone);
  const conversaEncerrada = contextoConversa?.conversa.estado === ESTADO_ENCERRADA;
  const botaoAtrasado = entrada.tipo === 'botao' && !ehGatilhoLembrete;

  if (conversaEncerrada && botaoAtrasado) {
    // Cliques atrasados de uma conversa encerrada não devem abrir outro atendimento
    // nem reexibir o menu. Uma nova mensagem de texto pode iniciar outro fluxo.
    const conversaBot = await buscarOuCriarConversaBot(cliente.id, false);
    if (conversaBot) await encerrarConversaBot(conversaBot.id);
    return;
  }

  const hashEntrada =
    contextoConversa && !conversaEncerrada
      ? calcularHashEntrada(entrada, contextoConversa.conversa)
      : null;

  if (hashEntrada && ehDuploClique(hashEntrada, contextoConversa!.conversa)) {
    return;
  }

  const conversaBot = await buscarOuCriarConversaBot(cliente.id);
  await registrarMensagem(conversaBot.id, 'cliente', formatarEntradaCliente(entrada));

  await executarComConversaBot(conversaBot.id, () =>
    processarFluxoBot(telefone, entrada, contextoConversa, cliente.id),
  );

  if (hashEntrada) {
    await registrarEntradaRecente(telefone, hashEntrada);
  }
}

async function processarFluxoBot(
  telefone: string,
  entrada: Entrada,
  contextoConversa: { conversa: EstadoConversa; novaConversa: boolean } | null,
  clienteId: number,
) {
  if (entrada.tipo === 'texto') {
    const comando = normalizarComandoTexto(entrada.valor);
    if (COMANDOS_OPTOUT_LEMBRETES.has(comando)) {
      await atualizarPreferenciaLembretes(telefone, false);
      await atualizarEstado(telefone, ESTADO_ENCERRADA);
      await enviarMensagemTexto(
        telefone,
        'Lembretes automáticos desativados. Você não receberá mais lembretes de agendamentos. Se quiser reativar depois, digite "ativar lembretes".',
      );
      await encerrarConversaBotAtual();
      return;
    }
    if (COMANDOS_OPTIN_LEMBRETES.has(comando)) {
      await atualizarPreferenciaLembretes(telefone, true);
      await atualizarEstado(telefone, ESTADO_ENCERRADA);
      await enviarMensagemTexto(
        telefone,
        'Lembretes automáticos reativados! Você voltará a receber lembretes dos seus próximos agendamentos.',
      );
      await encerrarConversaBotAtual();
      return;
    }
  }

  if (entrada.tipo === 'botao' && entrada.id.startsWith('lembrete_confirmar_')) {
    await processarGatilhoLembrete(
      telefone,
      entrada.id.slice('lembrete_confirmar_'.length),
      'confirmar',
    );
    return;
  }

  if (entrada.tipo === 'botao' && entrada.id.startsWith('lembrete_nao_comparecer_')) {
    await processarGatilhoLembrete(
      telefone,
      entrada.id.slice('lembrete_nao_comparecer_'.length),
      'nao_comparecer',
    );
    return;
  }

  if (entrada.tipo === 'botao' && entrada.id.startsWith('lembrete_cancelar_')) {
    await processarGatilhoLembrete(
      telefone,
      entrada.id.slice('lembrete_cancelar_'.length),
      'cancelar',
    );
    return;
  }

  if (entrada.tipo === 'botao' && entrada.id.startsWith('lembrete_remarcar_')) {
    await processarGatilhoLembrete(
      telefone,
      entrada.id.slice('lembrete_remarcar_'.length),
      'remarcar',
    );
    return;
  }

  const { conversa, novaConversa } = contextoConversa ?? (await buscarOuCriarConversa(telefone));

  if (conversa.estado === ESTADO_ENCERRADA && entrada.tipo === 'botao') return;

  const cliqueVoltar = entrada.tipo === 'botao' && entrada.id === 'voltar_menu';
  const expirou = conversaExpirou(conversa);
  const suportaListaServicos = suportaListaServicosNoContexto(conversa.contexto);

  if (novaConversa || expirou) {
    await atualizarEstado(telefone, 'menu', { suportaListaServicos: true });
    await enviarMenu(telefone, await saudacaoInicial());
    return;
  }

  if (cliqueVoltar) {
    const voltarParaAgendamentos =
      conversa.estado === 'fluxo_agendamento_acao' ||
      conversa.estado === 'fluxo_remarcar_escolhendo_data' ||
      conversa.estado === 'fluxo_remarcar_escolhendo_horario' ||
      (conversa.estado === 'menu' &&
        lerIdPositivoDoContexto(conversa.contexto?.agendamentoId) !== null);

    if (voltarParaAgendamentos) {
      await iniciarFluxoVerAgendamentos(telefone, suportaListaServicos, { fallbackParaMenu: true });
      return;
    }

    await atualizarEstado(telefone, 'menu', contextoMenuComFormatoServicos(suportaListaServicos));
    await enviarMenu(telefone);
    return;
  }

  switch (conversa.estado) {
    case ESTADO_ENCERRADA:
      await atualizarEstado(telefone, 'menu', { suportaListaServicos: true });
      await enviarMenu(telefone, await saudacaoInicial());
      break;

    case 'menu':
      await processarMenu(telefone, entrada, conversa.contexto, clienteId);
      break;

    case 'fluxo_agendamento_escolhendo_servico':
      await processarEscolhaServico(telefone, entrada, conversa.contexto);
      break;

    case 'fluxo_agendamento_escolhendo_data':
      await processarEscolhaData(telefone, entrada, conversa.contexto);
      break;

    case 'fluxo_agendamento_escolhendo_horario':
      await processarEscolhaHorario(telefone, entrada, conversa.contexto);
      break;

    case 'fluxo_agendamento_confirmando':
      await processarConfirmacao(telefone, entrada, conversa.contexto, clienteId);
      break;

    case 'fluxo_ver_agendamentos':
      await processarEscolhaAgendamento(telefone, entrada, conversa.contexto, clienteId);
      break;

    case 'fluxo_agendamento_acao':
      await processarAcaoAgendamento(telefone, entrada, conversa.contexto, clienteId);
      break;

    case 'fluxo_cancelamento_confirmando':
      await processarConfirmacaoCancelamento(telefone, entrada, conversa.contexto, clienteId);
      break;

    case 'fluxo_remarcar_escolhendo_horario':
      await processarEscolhaHorarioRemarcar(telefone, entrada, conversa.contexto);
      break;

    case 'fluxo_remarcar_escolhendo_data':
      await processarEscolhaDataRemarcar(telefone, entrada, conversa.contexto);
      break;

    case 'fluxo_remarcar_confirmando':
      await processarConfirmacaoRemarcacao(telefone, entrada, conversa.contexto, clienteId);
      break;

    // 'aguardando_atendente' não tem case aqui de propósito: enquanto existe um
    // atendimento aberto pro telefone, processarMensagem já retorna lá no topo,
    // antes de chegar nesse switch. Se cair aqui mesmo assim (estado desalinhado
    // do atendimento, por algum motivo), o default abaixo reseta pro menu.

    default:
      await atualizarEstado(telefone, 'menu', contextoMenuComFormatoServicos(suportaListaServicos));
      await enviarMenu(telefone);
  }
}

// o contexto do menu só carrega um agendamento quando o cliente chegou nele por uma
// tela de erro de um agendamento específico (ex: remarcação fora do prazo); só aceita
// o agendamento se for do próprio cliente
async function obterAgendamentoDoContexto(
  clienteId: number,
  contexto: Record<string, unknown> | null,
): Promise<number | null> {
  const agendamentoId = contexto?.agendamentoId;
  if (typeof agendamentoId !== 'number') return null;

  try {
    const agendamento = await buscarPorId(agendamentoId);
    return agendamento.cliente_id === clienteId ? agendamento.id : null;
  } catch (error) {
    if (error instanceof AppError) return null;
    throw error;
  }
}

async function buscarProximoAgendamentoFuturoDoCliente(clienteId: number): Promise<number | null> {
  const { rows } = await pool.query(
    `SELECT id FROM agendamentos
     WHERE cliente_id = $1
       AND status IN ('agendado', 'confirmado')
       AND data_hora >= now()
     ORDER BY data_hora ASC
     LIMIT 1`,
    [clienteId],
  );
  return rows[0]?.id ?? null;
}

async function escalarParaAtendente(
  telefone: string,
  clienteId: number,
  contexto: Record<string, unknown> | null,
) {
  const agendamentoId =
    (await obterAgendamentoDoContexto(clienteId, contexto)) ??
    (await buscarProximoAgendamentoFuturoDoCliente(clienteId));
  await iniciarAtendimento(clienteId, agendamentoId);
  await atualizarEstado(telefone, 'aguardando_atendente');
  try {
    await enviarMensagemTexto(
      telefone,
      'Ok, um atendente vai falar com você em breve. Em que posso te ajudar?',
    );
  } catch (error) {
    logger.error(
      { error, telefone: mascararTelefone(telefone) },
      'Falha ao enviar confirmação de atendimento ao cliente',
    );
  }
}

async function encerrarAtendimentoBot(telefone: string) {
  await atualizarEstado(telefone, ESTADO_ENCERRADA);
  await enviarMensagemTexto(
    telefone,
    'Atendimento encerrado. Quando precisar, é só mandar uma mensagem. 👋',
  );
  await encerrarConversaBotAtual();
}

async function processarMenu(
  telefone: string,
  entrada: Entrada,
  contexto: Record<string, unknown> | null,
  clienteId: number,
) {
  const suportaListaServicos = suportaListaServicosNoContexto(contexto);
  if (entrada.tipo === 'botao') {
    switch (entrada.id) {
      case 'menu_agendar':
        await iniciarFluxoAgendamento(telefone, clienteId, suportaListaServicos);
        return;
      case 'menu_ver_agendamentos':
        await iniciarFluxoVerAgendamentos(telefone, suportaListaServicos);
        return;
      case 'menu_atendente':
        await escalarParaAtendente(telefone, clienteId, contexto);
        return;
      case 'cancelamento_outros_agendamentos':
        await iniciarFluxoVerAgendamentos(telefone, suportaListaServicos, {
          fallbackParaMenu: true,
        });
        return;
      case 'cancelamento_encerrar_bot':
        await encerrarAtendimentoBot(telefone);
        return;
    }
  }

  // reseta o estado pra limpar um agendamento que tenha ficado no contexto do menu
  await atualizarEstado(telefone, 'menu', contextoMenuComFormatoServicos(suportaListaServicos));
  await enviarMensagemTexto(telefone, 'Por favor, escolha uma das opções abaixo:');
  await enviarMenu(telefone);
}

// --- Fluxo: agendar horário ---

async function listarServicosAtivos(): Promise<
  { id: number; nome: string; duracaoMinutos: number }[]
> {
  const rows = await listarServicosAtivosDoCatalogo();
  return rows.map((r) => ({ id: r.id, nome: r.nome, duracaoMinutos: r.duracao_minutos }));
}

// Horários livres pro serviço num dia, seguindo a duração do serviço configurado,
// agregando TODOS os profissionais que atendem ele (não um profissional fixo):
// o cliente escolhe o horário e o sistema decide quem atende na hora de confirmar.
// Respeita expediente, bloqueios, antecedência mínima e conflitos.
async function buscarHorariosDoDia(
  servicoId: number,
  duracaoMinutos: number,
  data: string,
  agendamentoIdIgnorado?: number,
): Promise<Date[]> {
  return consultarHorariosDisponiveisParaServico(
    servicoId,
    criarDataBRT(data),
    duracaoMinutos,
    agendamentoIdIgnorado,
  );
}

function somarDias(data: string, dias: number): string {
  return formatarDataYYYYMMDD(new Date(criarDataBRT(data).getTime() + dias * 24 * 60 * 60 * 1000));
}

function dataValidaDoContexto(valor: unknown): string | null {
  if (typeof valor !== 'string') return null;
  try {
    criarDataBRT(valor);
    return valor;
  } catch {
    return null;
  }
}

type OpcoesHorarios = {
  data: string;
  horarios: Date[];
  temMaisHorarios: boolean;
  deslocamento: number;
};

async function buscarDatasDisponiveis(
  servicoId: number,
  duracaoMinutos: number,
  dataInicial: string | null,
  agendamentoIdIgnorado?: number,
): Promise<string[]> {
  const hoje = formatarDataYYYYMMDD(new Date());
  const inicio = dataInicial && dataInicial > hoje ? dataInicial : hoje;
  const limiteAgendamento = somarDias(hoje, DIAS_MAXIMOS_AGENDAMENTO - 1);
  if (inicio > limiteAgendamento) return [];
  const fimDaPagina = somarDias(inicio, DIAS_BUSCA_HORARIOS - 1);
  const ultimoDia = fimDaPagina < limiteAgendamento ? fimDaPagina : limiteAgendamento;
  return consultarDatasDisponiveisParaServico(
    servicoId,
    duracaoMinutos,
    inicio,
    ultimoDia,
    agendamentoIdIgnorado,
  );
}

async function existeDataDisponivelNoPeriodo(
  servicoId: number,
  duracaoMinutos: number,
  inicioData: string,
  fimData: string,
  agendamentoIdIgnorado?: number,
): Promise<boolean> {
  if (inicioData > fimData) return false;
  const datas = await consultarDatasDisponiveisParaServico(
    servicoId,
    duracaoMinutos,
    inicioData,
    fimData,
    agendamentoIdIgnorado,
  );
  return datas.length > 0;
}

async function montarOpcoesHorarios(
  servicoId: number,
  duracaoMinutos: number,
  data: string,
  agendamentoIdIgnorado?: number,
  deslocamento = 0,
  horariosPreCarregados?: Date[],
): Promise<OpcoesHorarios> {
  const todos =
    horariosPreCarregados ??
    (await buscarHorariosDoDia(servicoId, duracaoMinutos, data, agendamentoIdIgnorado));
  let deslocamentoEfetivo = Math.max(0, deslocamento);
  if (todos.length > 0 && deslocamentoEfetivo >= todos.length) {
    deslocamentoEfetivo =
      Math.floor((todos.length - 1) / MAX_HORARIOS_EXIBIDOS) * MAX_HORARIOS_EXIBIDOS;
  }
  const horarios = todos.slice(deslocamentoEfetivo, deslocamentoEfetivo + MAX_HORARIOS_EXIBIDOS);
  return {
    data,
    horarios,
    temMaisHorarios: deslocamentoEfetivo + horarios.length < todos.length,
    deslocamento: deslocamentoEfetivo,
  };
}

function formatarDiaMes(data: string): string {
  const [, mes, dia] = data.split('-');
  return `${dia}/${mes}`;
}

function formatarDataLista(data: string): string {
  const diasSemana = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
  const diaSemana = diasSemana[criarDataBRT(data).getUTCDay()];
  return truncarTituloBotao(`${formatarDiaMes(data)} (${diaSemana})`);
}

async function exibirServicosEmLista(
  telefone: string,
  servicos: { id: number; nome: string; duracaoMinutos: number }[],
  deslocamentoServicos = 0,
) {
  const deslocamentoSeguro =
    deslocamentoServicos >= servicos.length ? 0 : Math.max(0, deslocamentoServicos);
  const pagina = servicos.slice(deslocamentoSeguro, deslocamentoSeguro + MAX_SERVICOS_EXIBIDOS);
  const podeVoltar = deslocamentoSeguro > 0;
  const podeAvancar = deslocamentoSeguro + MAX_SERVICOS_EXIBIDOS < servicos.length;

  await enviarMensagemLista({
    telefone,
    corpo: 'Qual serviço você quer agendar?',
    tituloBotao: 'Ver serviços',
    secoes: [
      {
        titulo: 'Serviços disponíveis',
        linhas: [
          ...pagina.map((s) => ({
            id: `servico_${s.id}`,
            titulo: truncarTituloBotao(s.nome, MAX_CHARS_TITULO_LISTA),
          })),
          ...(podeVoltar ? [{ id: 'servicos_anteriores', titulo: 'Serviços anteriores' }] : []),
          ...(podeAvancar ? [{ id: 'mais_servicos', titulo: 'Mais serviços' }] : []),
          { id: 'voltar_menu', titulo: 'Voltar' },
        ],
      },
    ],
  });
  await atualizarEstado(telefone, 'fluxo_agendamento_escolhendo_servico', {
    suportaListaServicos: true,
    deslocamentoServicos: deslocamentoSeguro,
  });
}

async function iniciarFluxoAgendamento(
  telefone: string,
  clienteId: number,
  suportaListaServicos = false,
) {
  try {
    await validarLimitesAntiSpamCliente(clienteId, 'criar');
  } catch (error) {
    if (error instanceof AppError && error.statusCode === 429) {
      await enviarMensagemBotoes({
        telefone,
        corpo: error.message,
        botoes: BOTOES_LIMITE_AGENDAMENTOS,
      });
      await atualizarEstado(telefone, 'menu', contextoMenuComFormatoServicos(suportaListaServicos));
      return;
    }
    throw error;
  }

  const servicos = await listarServicosAtivos();

  if (servicos.length === 0) {
    await enviarMensagemBotoes({
      telefone,
      corpo: 'No momento não há serviços configurados.',
      botoes: BOTAO_ATENDENTE_E_VOLTAR,
    });
    await atualizarEstado(telefone, 'menu', contextoMenuComFormatoServicos(suportaListaServicos));
    return;
  }

  if (servicos.length === 1) {
    await exibirHorariosDisponiveis(
      telefone,
      servicos[0].id,
      servicos[0].duracaoMinutos,
      0,
      suportaListaServicos,
    );
    return;
  }

  if (servicos.length > MAX_BOTOES_WHATSAPP && suportaListaServicos) {
    await exibirServicosEmLista(telefone, servicos, 0);
    return;
  }

  // Até 3 serviços ativos (ou conversa legada iniciada antes da mudança): usa botões.
  await enviarMensagemBotoes({
    telefone,
    corpo: 'Qual serviço você quer agendar?',
    botoes: servicos.slice(0, MAX_BOTOES_WHATSAPP).map((s) => ({
      id: `servico_${s.id}`,
      titulo: truncarTituloBotao(s.nome),
    })),
  });
  await atualizarEstado(
    telefone,
    'fluxo_agendamento_escolhendo_servico',
    contextoMenuComFormatoServicos(suportaListaServicos),
  );
}

async function processarEscolhaServico(
  telefone: string,
  entrada: Entrada,
  contexto: Record<string, unknown> | null,
) {
  const suportaListaServicos = suportaListaServicosNoContexto(contexto);
  const usandoLista = typeof contexto?.deslocamentoServicos === 'number';

  if (suportaListaServicos && entrada.tipo === 'botao' && entrada.id === 'mais_servicos') {
    const servicos = await listarServicosAtivos();
    if (servicos.length === 0) {
      await atualizarEstado(telefone, 'menu', contextoMenuComFormatoServicos(suportaListaServicos));
      await enviarMenu(telefone);
      return;
    }
    await exibirServicosEmLista(
      telefone,
      servicos,
      Number(contexto?.deslocamentoServicos ?? 0) + MAX_SERVICOS_EXIBIDOS,
    );
    return;
  }

  if (suportaListaServicos && entrada.tipo === 'botao' && entrada.id === 'servicos_anteriores') {
    const servicos = await listarServicosAtivos();
    if (servicos.length === 0) {
      await atualizarEstado(telefone, 'menu', contextoMenuComFormatoServicos(suportaListaServicos));
      await enviarMenu(telefone);
      return;
    }
    await exibirServicosEmLista(
      telefone,
      servicos,
      Math.max(0, Number(contexto?.deslocamentoServicos ?? 0) - MAX_SERVICOS_EXIBIDOS),
    );
    return;
  }

  if (entrada.tipo !== 'botao' || !entrada.id.startsWith('servico_')) {
    await enviarMensagemTexto(
      telefone,
      usandoLista
        ? 'Por favor, toque em "Ver serviços" e escolha um dos serviços enviados.'
        : 'Por favor, escolha um dos serviços enviados acima.',
    );
    return;
  }

  const servicoId = parseIdPositivo(entrada.id.slice('servico_'.length));
  if (servicoId === null) {
    await enviarMensagemTexto(telefone, 'Esse serviço não está mais disponível.');
    await atualizarEstado(telefone, 'menu', contextoMenuComFormatoServicos(suportaListaServicos));
    await enviarMenu(telefone);
    return;
  }

  const { rows } = await pool.query(
    `SELECT duracao_minutos FROM servicos WHERE id = $1 AND ativo = true`,
    [servicoId],
  );

  if (rows.length === 0) {
    await enviarMensagemTexto(telefone, 'Esse serviço não está mais disponível.');
    await atualizarEstado(telefone, 'menu', contextoMenuComFormatoServicos(suportaListaServicos));
    await enviarMenu(telefone);
    return;
  }

  await exibirHorariosDisponiveis(
    telefone,
    servicoId,
    rows[0].duracao_minutos,
    0,
    suportaListaServicos,
  );
}

async function exibirHorariosDisponiveis(
  telefone: string,
  servicoId: number,
  duracaoMinutos: number,
  deslocamentoDatas = 0,
  suportaListaServicos = false,
) {
  const dataInicial = somarDias(formatarDataYYYYMMDD(new Date()), deslocamentoDatas);
  const datas = await buscarDatasDisponiveis(servicoId, duracaoMinutos, dataInicial);
  const podeVoltar = deslocamentoDatas > 0;
  const podeAvancar = deslocamentoDatas + DIAS_BUSCA_HORARIOS < DIAS_MAXIMOS_AGENDAMENTO;

  if (datas.length === 0 && deslocamentoDatas === 0) {
    const hoje = formatarDataYYYYMMDD(new Date());
    const proximoInicio = somarDias(hoje, DIAS_BUSCA_HORARIOS);
    const limite = somarDias(hoje, DIAS_MAXIMOS_AGENDAMENTO - 1);
    const temMaisAdiante =
      podeAvancar &&
      (await existeDataDisponivelNoPeriodo(servicoId, duracaoMinutos, proximoInicio, limite));

    if (!temMaisAdiante) {
      await enviarMensagemBotoes({
        telefone,
        corpo: `Não há horários disponíveis nos próximos ${DIAS_MAXIMOS_AGENDAMENTO} dias no momento.`,
        botoes: BOTAO_ATENDENTE_E_VOLTAR,
      });
      await atualizarEstado(telefone, 'menu', contextoMenuComFormatoServicos(suportaListaServicos));
      return;
    }
  }

  const corpo =
    datas.length > 0
      ? 'Escolha uma data disponível:'
      : podeAvancar
        ? `Não há horários disponíveis nesta semana. Avance para consultar os próximos ${DIAS_BUSCA_HORARIOS} dias:`
        : 'Não há horários disponíveis nesta semana. Volte para consultar a semana anterior:';

  await enviarMensagemLista({
    telefone,
    corpo,
    tituloBotao: 'Ver datas',
    secoes: [
      {
        titulo: 'Datas disponíveis',
        linhas: [
          ...datas.map((data) => ({ id: `data_${data}`, titulo: formatarDataLista(data) })),
          ...(podeVoltar ? [{ id: 'pagina_anterior_datas', titulo: 'Anterior' }] : []),
          ...(podeAvancar ? [{ id: 'proxima_pagina_datas', titulo: 'Próximo' }] : []),
          { id: 'voltar_menu', titulo: 'Voltar' },
        ],
      },
    ],
  });
  await atualizarEstado(
    telefone,
    'fluxo_agendamento_escolhendo_data',
    contextoMenuComFormatoServicos(suportaListaServicos, {
      servicoId,
      duracaoMinutos,
      deslocamentoDatas,
    }),
  );
}

async function resetarSessaoInvalida(telefone: string) {
  await enviarMensagemTexto(telefone, 'Sua sessão expirou. Vamos recomeçar.');
  await atualizarEstado(telefone, 'menu');
  await enviarMenu(telefone);
}

function dataDentroDaJanelaAgendamento(data: string): boolean {
  const hoje = formatarDataYYYYMMDD(new Date());
  const limite = somarDias(hoje, DIAS_MAXIMOS_AGENDAMENTO - 1);
  return data >= hoje && data <= limite;
}

async function processarEscolhaData(
  telefone: string,
  entrada: Entrada,
  contexto: Record<string, unknown> | null,
) {
  const servicoId = lerIdPositivoDoContexto(contexto?.servicoId);
  const duracaoMinutos = lerIdPositivoDoContexto(contexto?.duracaoMinutos);
  const suportaListaServicos = suportaListaServicosNoContexto(contexto);
  if (servicoId === null || duracaoMinutos === null) {
    await resetarSessaoInvalida(telefone);
    return;
  }

  if (entrada.tipo === 'botao' && entrada.id === 'proxima_pagina_datas') {
    await exibirHorariosDisponiveis(
      telefone,
      servicoId,
      duracaoMinutos,
      Number(contexto?.deslocamentoDatas ?? 0) + DIAS_BUSCA_HORARIOS,
      suportaListaServicos,
    );
    return;
  }
  if (entrada.tipo === 'botao' && entrada.id === 'pagina_anterior_datas') {
    await exibirHorariosDisponiveis(
      telefone,
      servicoId,
      duracaoMinutos,
      Math.max(0, Number(contexto?.deslocamentoDatas ?? 0) - DIAS_BUSCA_HORARIOS),
      suportaListaServicos,
    );
    return;
  }
  if (entrada.tipo !== 'botao' || !entrada.id.startsWith('data_')) {
    await enviarMensagemTexto(telefone, 'Por favor, escolha uma das datas enviadas.');
    return;
  }
  const data = dataValidaDoContexto(entrada.id.slice('data_'.length));
  const deslocamentoDatas = Number(contexto?.deslocamentoDatas ?? 0);
  const horariosNaData =
    data && dataDentroDaJanelaAgendamento(data)
      ? await buscarHorariosDoDia(servicoId, duracaoMinutos, data)
      : [];
  if (!data || horariosNaData.length === 0) {
    await enviarMensagemTexto(telefone, 'Essa data não está mais disponível.');
    await exibirHorariosDisponiveis(
      telefone,
      servicoId,
      duracaoMinutos,
      deslocamentoDatas,
      suportaListaServicos,
    );
    return;
  }
  await exibirHorariosDaData(
    telefone,
    servicoId,
    duracaoMinutos,
    data,
    0,
    deslocamentoDatas,
    suportaListaServicos,
    horariosNaData,
  );
}

async function exibirHorariosDaData(
  telefone: string,
  servicoId: number,
  duracaoMinutos: number,
  data: string,
  deslocamento = 0,
  deslocamentoDatas = 0,
  suportaListaServicos = false,
  horariosPreCarregados?: Date[],
) {
  const opcoes = await montarOpcoesHorarios(
    servicoId,
    duracaoMinutos,
    data,
    undefined,
    deslocamento,
    horariosPreCarregados,
  );
  if (opcoes.horarios.length === 0) {
    await enviarMensagemTexto(telefone, 'Essa data não tem mais horários disponíveis.');
    await exibirHorariosDisponiveis(
      telefone,
      servicoId,
      duracaoMinutos,
      deslocamentoDatas,
      suportaListaServicos,
    );
    return;
  }

  await enviarMensagemLista({
    telefone,
    corpo: `Escolha um horário para ${formatarDiaMes(opcoes.data)}:`,
    tituloBotao: 'Ver horários',
    secoes: [
      {
        titulo: formatarDiaMes(opcoes.data),
        linhas: [
          ...opcoes.horarios.map((horario) => ({
            id: `slot_${horario.toISOString()}`,
            titulo: formatarDataHora(horario),
          })),
          ...(opcoes.deslocamento > 0
            ? [{ id: 'horarios_anteriores', titulo: 'Horários anteriores' }]
            : []),
          ...(opcoes.temMaisHorarios ? [{ id: 'mais_horarios', titulo: 'Mais horários' }] : []),
          { id: 'escolher_outra_data', titulo: 'Escolher outra data' },
        ],
      },
    ],
  });

  await atualizarEstado(
    telefone,
    'fluxo_agendamento_escolhendo_horario',
    contextoMenuComFormatoServicos(suportaListaServicos, {
      servicoId,
      duracaoMinutos,
      data: opcoes.data,
      deslocamento: opcoes.deslocamento,
      deslocamentoDatas,
    }),
  );
}

async function processarEscolhaHorario(
  telefone: string,
  entrada: Entrada,
  contexto: Record<string, unknown> | null,
) {
  const servicoId = lerIdPositivoDoContexto(contexto?.servicoId);
  const duracaoMinutos = lerIdPositivoDoContexto(contexto?.duracaoMinutos);
  const suportaListaServicos = suportaListaServicosNoContexto(contexto);
  if (servicoId === null || duracaoMinutos === null) {
    await resetarSessaoInvalida(telefone);
    return;
  }
  const deslocamentoDatas = Number(contexto?.deslocamentoDatas ?? 0);

  if (entrada.tipo === 'botao' && entrada.id === 'mais_horarios') {
    const dataAtual = dataValidaDoContexto(contexto?.data) ?? formatarDataYYYYMMDD(new Date());
    await exibirHorariosDaData(
      telefone,
      servicoId,
      duracaoMinutos,
      dataAtual,
      Number(contexto?.deslocamento ?? 0) + MAX_HORARIOS_EXIBIDOS,
      deslocamentoDatas,
      suportaListaServicos,
    );
    return;
  }
  if (entrada.tipo === 'botao' && entrada.id === 'horarios_anteriores') {
    const dataAtual = dataValidaDoContexto(contexto?.data) ?? formatarDataYYYYMMDD(new Date());
    await exibirHorariosDaData(
      telefone,
      servicoId,
      duracaoMinutos,
      dataAtual,
      Math.max(0, Number(contexto?.deslocamento ?? 0) - MAX_HORARIOS_EXIBIDOS),
      deslocamentoDatas,
      suportaListaServicos,
    );
    return;
  }
  if (entrada.tipo === 'botao' && entrada.id === 'escolher_outra_data') {
    await exibirHorariosDisponiveis(
      telefone,
      servicoId,
      duracaoMinutos,
      deslocamentoDatas,
      suportaListaServicos,
    );
    return;
  }

  if (entrada.tipo !== 'botao' || !entrada.id.startsWith('slot_')) {
    await enviarMensagemTexto(
      telefone,
      'Por favor, toque em "Ver horários" e escolha um dos horários enviados.',
    );
    return;
  }

  const dataHoraIso = entrada.id.slice('slot_'.length);
  const dataSlot = new Date(dataHoraIso);
  if (Number.isNaN(dataSlot.getTime())) {
    await enviarMensagemTexto(
      telefone,
      'Por favor, toque em "Ver horários" e escolha um dos horários enviados.',
    );
    return;
  }

  await enviarMensagemBotoes({
    telefone,
    corpo: `Confirmar agendamento para ${formatarDataHora(new Date(dataHoraIso))}?`,
    botoes: [
      { id: 'confirmar_agendamento', titulo: 'Confirmar' },
      { id: 'abortar_agendamento', titulo: 'Escolher outro' },
    ],
  });

  await atualizarEstado(
    telefone,
    'fluxo_agendamento_confirmando',
    contextoMenuComFormatoServicos(suportaListaServicos, {
      servicoId,
      duracaoMinutos,
      dataHora: dataHoraIso,
      data: dataValidaDoContexto(contexto?.data) ?? formatarDataYYYYMMDD(dataSlot),
      deslocamento: Number(contexto?.deslocamento ?? 0),
      deslocamentoDatas,
    }),
  );
}

// Mesmo dia (horário de Brasília) == sem janela normal de 24h pra cancelar/reagendar,
// então a confirmação precisa deixar isso bem claro na hora, já que é a
// única chance prática do cliente perceber um erro de data/horário.
function ehHojeBRT(data: Date): boolean {
  const local = paraHorarioLocal(data);
  const agoraLocal = paraHorarioLocal(new Date());
  return (
    local.getUTCFullYear() === agoraLocal.getUTCFullYear() &&
    local.getUTCMonth() === agoraLocal.getUTCMonth() &&
    local.getUTCDate() === agoraLocal.getUTCDate()
  );
}

function mensagemConfirmacaoAgendamento(dataHora: Date, textoAdicional: string | null): string {
  const base = `Agendamento confirmado para ${formatarDataHora(dataHora)}. ✅`;
  const adicional = textoAdicional ? `\n\n${textoAdicional}` : '';

  if (ehHojeBRT(dataHora)) {
    return `${base}\n\n⚠️ Esse horário é hoje - confira com atenção se a data e o horário estão certos. Por ser no mesmo dia, não é possível cancelar nem reagendar pelo prazo normal de 24h; qualquer ajuste precisa ser feito falando com um atendente.${adicional}`;
  }

  return `${base}\n\nLembrando: cancelamentos e reagendamentos só podem ser feitos até 24h antes do horário marcado.${adicional}`;
}

async function processarConfirmacao(
  telefone: string,
  entrada: Entrada,
  contexto: Record<string, unknown> | null,
  clienteId: number,
) {
  const servicoId = lerIdPositivoDoContexto(contexto?.servicoId);
  const duracaoMinutos = lerIdPositivoDoContexto(contexto?.duracaoMinutos);
  const dataHoraIso = typeof contexto?.dataHora === 'string' ? contexto.dataHora : '';
  const dataContexto = dataValidaDoContexto(contexto?.data) ?? formatarDataYYYYMMDD(new Date());
  const deslocamento = Number(contexto?.deslocamento ?? 0);
  const deslocamentoDatas = Number(contexto?.deslocamentoDatas ?? 0);
  const suportaListaServicos = suportaListaServicosNoContexto(contexto);

  if (servicoId === null || duracaoMinutos === null || !dataHoraIso) {
    await resetarSessaoInvalida(telefone);
    return;
  }

  if (entrada.tipo === 'botao' && entrada.id === 'abortar_agendamento') {
    await exibirHorariosDaData(
      telefone,
      servicoId,
      duracaoMinutos,
      dataContexto,
      deslocamento,
      deslocamentoDatas,
      suportaListaServicos,
    );
    return;
  }

  if (entrada.tipo !== 'botao' || entrada.id !== 'confirmar_agendamento') {
    await enviarMensagemTexto(telefone, 'Por favor, toque em Confirmar ou Escolher outro.');
    return;
  }

  const dataHora = new Date(dataHoraIso);
  if (Number.isNaN(dataHora.getTime())) {
    await resetarSessaoInvalida(telefone);
    return;
  }

  let agendamentoCriadoId: number;
  try {
    // decide AGORA (não na listagem) qual profissional específico atende -
    // reconfere do zero, porque o tempo passou entre o cliente ver a lista
    // e confirmar, e outro agendamento pode ter ocupado esse horário
    const profissionalId = await obterProfissionalDisponivel(servicoId, dataHora, duracaoMinutos);

    const agendamento = await criarAgendamento({
      clienteId,
      profissionalId,
      servicoId,
      dataHora,
      validarLimitesCliente: true,
    });
    agendamentoCriadoId = agendamento.id;
  } catch (error) {
    if (error instanceof AppError && error.statusCode === 429) {
      await enviarMensagemBotoes({
        telefone,
        corpo: error.message,
        botoes: BOTOES_LIMITE_AGENDAMENTOS,
      });
      await atualizarEstado(telefone, 'menu', contextoMenuComFormatoServicos(suportaListaServicos));
      return;
    }
    if (error instanceof AppError) {
      // horário ocupado por concorrência, conflito do cliente ou abaixo da antecedência mínima:
      // informa e mostra horários atualizados da data (ou lista de datas se a data lotou).
      await enviarMensagemTexto(telefone, error.message);
      await exibirHorariosDaData(
        telefone,
        servicoId,
        duracaoMinutos,
        dataContexto,
        deslocamento,
        deslocamentoDatas,
        suportaListaServicos,
      );
      return;
    }
    throw error;
  }

  // conversa encerrada e suspensa: sem menu nem novo fluxo até nova mensagem do cliente
  await atualizarEstado(telefone, ESTADO_ENCERRADA);
  const { mensagem_confirmacao } = await obterConfiguracaoEmpresaSegura();
  await enviarMensagemTexto(
    telefone,
    mensagemConfirmacaoAgendamento(dataHora, mensagem_confirmacao),
  );
  await encerrarConversaBotAtual(agendamentoCriadoId);
}

async function encerrarConversaBotAtual(agendamentoId: number | null = null) {
  const conversaBotId = obterConversaBotAtual();
  if (conversaBotId) {
    await encerrarConversaBot(conversaBotId, agendamentoId);
  }
}

// --- Fluxo: ver agendamentos (escolher um, depois cancelar ou remarcar) ---

async function iniciarFluxoVerAgendamentos(
  telefone: string,
  suportaListaServicos = false,
  opcoes?: { fallbackParaMenu?: boolean; deslocamento?: number },
) {
  const variantes = variantesDoTelefone(telefone);
  const { rows: clientes } = await pool.query<{ id: number }>(
    `SELECT id FROM clientes WHERE telefone = ANY($1::text[])`,
    [variantes],
  );

  if (clientes.length === 0) {
    if (opcoes?.fallbackParaMenu) {
      await atualizarEstado(telefone, 'menu', contextoMenuComFormatoServicos(suportaListaServicos));
      await enviarMenu(telefone);
      return;
    }
    await enviarMensagemBotoes({
      telefone,
      corpo: 'Você ainda não tem nenhum agendamento.',
      botoes: BOTAO_VOLTAR,
    });
    await atualizarEstado(telefone, 'menu', contextoMenuComFormatoServicos(suportaListaServicos));
    return;
  }

  const agendamentos = await listarAgendamentos({
    clienteIds: clientes.map((c) => c.id),
    apenasFuturos: true,
  });

  if (agendamentos.length === 0) {
    if (opcoes?.fallbackParaMenu) {
      await atualizarEstado(telefone, 'menu', contextoMenuComFormatoServicos(suportaListaServicos));
      await enviarMenu(telefone);
      return;
    }
    await enviarMensagemBotoes({
      telefone,
      corpo: 'Você não tem agendamentos futuros.',
      botoes: [
        ...BOTAO_VOLTAR,
        { id: 'cancelamento_encerrar_bot', titulo: 'Encerrar atendimento' },
      ],
    });
    await atualizarEstado(telefone, 'menu', contextoMenuComFormatoServicos(suportaListaServicos));
    return;
  }

  if (agendamentos.length > MAX_AGENDAMENTOS_LISTADOS) {
    const deslocamentoSolicitado = opcoes?.deslocamento ?? 0;
    const deslocamentoSeguro =
      deslocamentoSolicitado >= agendamentos.length ? 0 : Math.max(0, deslocamentoSolicitado);
    const pagina = agendamentos.slice(
      deslocamentoSeguro,
      deslocamentoSeguro + MAX_AGENDAMENTOS_EXIBIDOS_LISTA,
    );
    const podeVoltar = deslocamentoSeguro > 0;
    const podeAvancar = deslocamentoSeguro + MAX_AGENDAMENTOS_EXIBIDOS_LISTA < agendamentos.length;

    const lista = pagina
      .map((a) => `• ${formatarDataHora(new Date(a.data_hora))} - ${a.servico_nome}`)
      .join('\n');

    await enviarMensagemLista({
      telefone,
      corpo: `Seus agendamentos:\n${lista}\n\nToque abaixo para selecionar um agendamento:`,
      tituloBotao: 'Ver agendamentos',
      secoes: [
        {
          titulo: 'Seus agendamentos',
          linhas: [
            ...pagina.map((a) => ({
              id: `agendamento_${a.id}`,
              titulo: truncarTituloBotao(
                formatarDataHora(new Date(a.data_hora)),
                MAX_CHARS_TITULO_LISTA,
              ),
              descricao: truncarTituloBotao(a.servico_nome, 72),
            })),
            ...(podeVoltar ? [{ id: 'agendamentos_anteriores', titulo: 'Anteriores' }] : []),
            ...(podeAvancar ? [{ id: 'mais_agendamentos', titulo: 'Mais agendamentos' }] : []),
            { id: 'voltar_menu', titulo: 'Voltar' },
          ],
        },
      ],
    });

    await atualizarEstado(
      telefone,
      'fluxo_ver_agendamentos',
      contextoMenuComFormatoServicos(suportaListaServicos, {
        agendamentoIds: agendamentos.map((a) => a.id),
        deslocamentoAgendamentos: deslocamentoSeguro,
      }),
    );
    return;
  }

  // já vem ordenado por data_hora crescente
  const selecionaveis = agendamentos.slice(0, MAX_AGENDAMENTOS_LISTADOS);
  const incluirBotaoVoltar = selecionaveis.length < MAX_BOTOES_WHATSAPP;

  const lista = agendamentos
    .map((a) => `• ${formatarDataHora(new Date(a.data_hora))} - ${a.servico_nome}`)
    .join('\n');

  await enviarMensagemBotoes({
    telefone,
    corpo: `Seus agendamentos:\n${lista}\n\nToque em um agendamento abaixo pra ver as opções:`,
    botoes: [
      ...selecionaveis.map((a) => ({
        id: `agendamento_${a.id}`,
        titulo: formatarDataHora(new Date(a.data_hora)),
      })),
      ...(incluirBotaoVoltar ? BOTAO_VOLTAR : []),
    ],
  });

  await atualizarEstado(
    telefone,
    'fluxo_ver_agendamentos',
    contextoMenuComFormatoServicos(suportaListaServicos, {
      agendamentoIds: selecionaveis.map((a) => a.id),
    }),
  );
}

async function buscarAgendamentoDoCliente(
  agendamentoId: number,
  clienteId: number,
  telefone?: string,
) {
  const agendamento = await buscarPorId(agendamentoId);
  if (agendamento.cliente_id !== clienteId) {
    if (telefone) {
      const variantes = variantesDoTelefone(telefone);
      const { rows } = await pool.query<{ id: number }>(
        `SELECT id FROM clientes WHERE id = $1 AND telefone = ANY($2::text[]) LIMIT 1`,
        [agendamento.cliente_id, variantes],
      );
      if (rows.length > 0) {
        return agendamento;
      }
    }
    throw new AppError('Agendamento não encontrado', 404);
  }
  return agendamento;
}

async function processarEscolhaAgendamento(
  telefone: string,
  entrada: Entrada,
  contexto: Record<string, unknown> | null,
  clienteId: number,
) {
  const agendamentoIds = (contexto?.agendamentoIds as number[]) ?? [];
  const suportaListaServicos = suportaListaServicosNoContexto(contexto);
  const deslocamentoAtual =
    typeof contexto?.deslocamentoAgendamentos === 'number' ? contexto.deslocamentoAgendamentos : 0;

  if (entrada.tipo === 'botao' && entrada.id === 'mais_agendamentos') {
    await iniciarFluxoVerAgendamentos(telefone, suportaListaServicos, {
      deslocamento: deslocamentoAtual + MAX_AGENDAMENTOS_EXIBIDOS_LISTA,
    });
    return;
  }

  if (entrada.tipo === 'botao' && entrada.id === 'agendamentos_anteriores') {
    await iniciarFluxoVerAgendamentos(telefone, suportaListaServicos, {
      deslocamento: Math.max(0, deslocamentoAtual - MAX_AGENDAMENTOS_EXIBIDOS_LISTA),
    });
    return;
  }

  if (entrada.tipo !== 'botao' || !entrada.id.startsWith('agendamento_')) {
    const temBotaoVoltar =
      agendamentoIds.length < MAX_BOTOES_WHATSAPP ||
      agendamentoIds.length > MAX_AGENDAMENTOS_LISTADOS;
    await enviarMensagemTexto(
      telefone,
      temBotaoVoltar
        ? 'Por favor, toque em um dos agendamentos enviados, ou em Voltar.'
        : 'Por favor, toque em um dos agendamentos enviados.',
    );
    return;
  }

  const agendamentoId = parseIdPositivo(entrada.id.slice('agendamento_'.length));

  if (agendamentoId === null || !agendamentoIds.includes(agendamentoId)) {
    // proteção contra id fora da lista que foi oferecida (payload adulterado ou conversa velha)
    await enviarMensagemTexto(telefone, 'Esse agendamento não está mais disponível por aqui.');
    await atualizarEstado(telefone, 'menu', contextoMenuComFormatoServicos(suportaListaServicos));
    await enviarMenu(telefone);
    return;
  }

  let agendamento;
  try {
    agendamento = await buscarAgendamentoDoCliente(agendamentoId, clienteId, telefone);
  } catch (error) {
    if (error instanceof AppError && error.statusCode === 404) {
      await enviarMensagemTexto(telefone, 'Esse agendamento não está mais disponível.');
      await atualizarEstado(telefone, 'menu', contextoMenuComFormatoServicos(suportaListaServicos));
      await enviarMenu(telefone);
      return;
    }
    throw error;
  }

  const limiteMaximoAgendamentos = agendamentoIds.length >= MAX_BOTOES_WHATSAPP;
  await enviarMensagemBotoes({
    telefone,
    corpo: `O que você quer fazer com o agendamento de ${formatarDataHora(new Date(agendamento.data_hora))}?`,
    botoes: limiteMaximoAgendamentos
      ? [
          { id: 'acao_cancelar_remarcar', titulo: 'Alterar ou Encerrar' },
          { id: 'menu_atendente', titulo: 'Falar com atendente' },
          ...BOTAO_VOLTAR,
        ]
      : [
          { id: 'acao_cancelar', titulo: 'Cancelar' },
          { id: 'acao_remarcar', titulo: 'Reagendar' },
          ...BOTAO_VOLTAR,
        ],
  });
  await atualizarEstado(
    telefone,
    'fluxo_agendamento_acao',
    contextoMenuComFormatoServicos(suportaListaServicos, {
      agendamentoId,
      ...(limiteMaximoAgendamentos ? { menuCompacto: true } : {}),
    }),
  );
}

async function processarAcaoAgendamento(
  telefone: string,
  entrada: Entrada,
  contexto: Record<string, unknown> | null,
  clienteId: number,
) {
  const agendamentoId = lerIdPositivoDoContexto(contexto?.agendamentoId);
  const suportaListaServicos = suportaListaServicosNoContexto(contexto);
  const menuCompacto = contexto?.menuCompacto === true;
  const menuAcaoComEncerrar = contexto?.menuAcaoComEncerrar === true;
  if (agendamentoId === null) {
    await resetarSessaoInvalida(telefone);
    return;
  }

  if (entrada.tipo === 'botao' && entrada.id === 'acao_cancelar_remarcar') {
    await enviarMensagemBotoes({
      telefone,
      corpo: 'O que você prefere fazer com esse agendamento?',
      botoes: [
        { id: 'acao_cancelar', titulo: 'Cancelar' },
        { id: 'acao_remarcar', titulo: 'Reagendar' },
        { id: 'cancelamento_encerrar_bot', titulo: 'Encerrar atendimento' },
      ],
    });
    await atualizarEstado(
      telefone,
      'fluxo_agendamento_acao',
      contextoMenuComFormatoServicos(suportaListaServicos, {
        agendamentoId,
        menuAcaoComEncerrar: true,
      }),
    );
    return;
  }

  if (entrada.tipo === 'botao' && entrada.id === 'menu_atendente') {
    await escalarParaAtendente(telefone, clienteId, contexto);
    return;
  }

  if (entrada.tipo === 'botao' && entrada.id === 'cancelamento_encerrar_bot') {
    await encerrarAtendimentoBot(telefone);
    return;
  }

  if (entrada.tipo === 'botao' && entrada.id === 'acao_cancelar') {
    let agendamento;
    try {
      agendamento = await buscarAgendamentoDoCliente(agendamentoId, clienteId, telefone);
    } catch (error) {
      if (error instanceof AppError && error.statusCode === 404) {
        await enviarMensagemTexto(telefone, 'Esse agendamento não está mais disponível.');
        await atualizarEstado(
          telefone,
          'menu',
          contextoMenuComFormatoServicos(suportaListaServicos),
        );
        await enviarMenu(telefone);
        return;
      }
      throw error;
    }
    await abrirConfirmacaoCancelamento(
      telefone,
      agendamentoId,
      new Date(agendamento.data_hora),
      suportaListaServicos,
    );
    return;
  }

  if (entrada.tipo === 'botao' && entrada.id === 'acao_remarcar') {
    await iniciarFluxoRemarcar(telefone, agendamentoId, clienteId, suportaListaServicos);
    return;
  }

  await enviarMensagemTexto(
    telefone,
    menuCompacto
      ? 'Por favor, toque em Alterar ou Encerrar, Falar com atendente ou Voltar.'
      : menuAcaoComEncerrar
        ? 'Por favor, toque em Cancelar, Reagendar ou Encerrar atendimento.'
        : 'Por favor, toque em Cancelar, Reagendar ou Voltar.',
  );
}

// Cancelamento pelo cliente só vale até 24h antes: oferece atendente, outros agendamentos
// ou encerrar. As respostas são tratadas em processarMenu (estado 'menu' com agendamentoId).
async function avisarCancelamentoForaDoPrazo(
  telefone: string,
  agendamentoId: number,
  suportaListaServicos: boolean,
) {
  await enviarMensagemBotoes({
    telefone,
    corpo:
      'Não é possível cancelar esse agendamento automaticamente, pois faltam menos de 24h para o horário marcado. O que você prefere fazer?',
    botoes: BOTOES_CANCELAMENTO_FORA_DO_PRAZO,
  });
  await atualizarEstado(
    telefone,
    'menu',
    contextoMenuComFormatoServicos(suportaListaServicos, { agendamentoId }),
  );
}

async function abrirConfirmacaoCancelamento(
  telefone: string,
  agendamentoId: number,
  dataHora: Date,
  suportaListaServicos = false,
) {
  if (!dentroDoPrazoDeAlteracaoDoCliente(dataHora)) {
    await avisarCancelamentoForaDoPrazo(telefone, agendamentoId, suportaListaServicos);
    return;
  }

  await enviarMensagemBotoes({
    telefone,
    corpo: `Confirmar cancelamento do agendamento de ${formatarDataHora(dataHora)}?`,
    botoes: [
      { id: 'confirmar_cancelamento', titulo: 'Cancelar' },
      { id: 'manter_agendamento', titulo: 'Manter agendamento' },
    ],
  });
  await atualizarEstado(
    telefone,
    'fluxo_cancelamento_confirmando',
    contextoMenuComFormatoServicos(suportaListaServicos, { agendamentoId }),
  );
}

async function processarConfirmacaoCancelamento(
  telefone: string,
  entrada: Entrada,
  contexto: Record<string, unknown> | null,
  clienteId: number,
) {
  const agendamentoId = lerIdPositivoDoContexto(contexto?.agendamentoId);
  const suportaListaServicos = suportaListaServicosNoContexto(contexto);
  if (agendamentoId === null) {
    await resetarSessaoInvalida(telefone);
    return;
  }

  if (entrada.tipo === 'botao' && entrada.id === 'manter_agendamento') {
    await iniciarFluxoVerAgendamentos(telefone, suportaListaServicos, { fallbackParaMenu: true });
    return;
  }

  if (entrada.tipo !== 'botao' || entrada.id !== 'confirmar_cancelamento') {
    await enviarMensagemTexto(telefone, 'Por favor, toque em Cancelar ou Manter agendamento.');
    return;
  }

  try {
    await buscarAgendamentoDoCliente(agendamentoId, clienteId, telefone);
    await cancelarComoCliente(agendamentoId);
  } catch (error) {
    if (error instanceof AppError && error.statusCode === 404) {
      await enviarMensagemTexto(telefone, 'Esse agendamento não está mais disponível.');
      await atualizarEstado(telefone, 'menu', contextoMenuComFormatoServicos(suportaListaServicos));
      await enviarMenu(telefone);
      return;
    }
    if (error instanceof AppError && error.message.includes('24h')) {
      // prazo de 24h estourou entre a listagem e a confirmação
      await avisarCancelamentoForaDoPrazo(telefone, agendamentoId, suportaListaServicos);
      return;
    }
    if (error instanceof AppError) {
      await enviarMensagemBotoes({
        telefone,
        corpo: error.message,
        botoes: BOTAO_ATENDENTE_E_VOLTAR,
      });
      await atualizarEstado(
        telefone,
        'menu',
        contextoMenuComFormatoServicos(suportaListaServicos, { agendamentoId }),
      );
      return;
    }
    throw error;
  }

  await atualizarEstado(telefone, ESTADO_ENCERRADA);
  await enviarMensagemTexto(telefone, 'Agendamento cancelado. ✅');
  await encerrarConversaBotAtual(agendamentoId);
}

// --- Fluxo: remarcar (reagendar) agendamento ---
// Mesma lógica multi-profissional do agendamento novo: o cliente escolhe o
// horário sem escolher profissional, e reagendarAgendamento (backend) decide
// quem fica com o agendamento (tenta manter o profissional original, só troca
// se ele não estiver livre no novo horário).

async function iniciarFluxoRemarcar(
  telefone: string,
  agendamentoId: number,
  clienteId?: number,
  suportaListaServicos = false,
) {
  let agendamento;
  try {
    agendamento =
      clienteId !== undefined
        ? await buscarAgendamentoDoCliente(agendamentoId, clienteId, telefone)
        : await buscarPorId(agendamentoId);
  } catch (error) {
    if (error instanceof AppError && error.statusCode === 404) {
      await enviarMensagemTexto(telefone, 'Esse agendamento não está mais disponível.');
      await atualizarEstado(telefone, 'menu', contextoMenuComFormatoServicos(suportaListaServicos));
      await enviarMenu(telefone);
      return;
    }
    throw error;
  }

  if (!dentroDoPrazoDeAlteracaoDoCliente(new Date(agendamento.data_hora))) {
    await enviarMensagemBotoes({
      telefone,
      corpo:
        'Reagendamentos só podem ser feitos até 24h antes do horário marcado. Pra ajustar esse agendamento, fale com um atendente.',
      botoes: BOTAO_ATENDENTE_E_VOLTAR,
    });
    await atualizarEstado(
      telefone,
      'menu',
      contextoMenuComFormatoServicos(suportaListaServicos, { agendamentoId }),
    );
    return;
  }

  try {
    await validarLimitesAntiSpamCliente(agendamento.cliente_id, 'remarcar');
  } catch (error) {
    if (error instanceof AppError && error.statusCode === 429) {
      await enviarMensagemBotoes({
        telefone,
        corpo: error.message,
        botoes: BOTAO_ATENDENTE_E_VOLTAR,
      });
      await atualizarEstado(
        telefone,
        'menu',
        contextoMenuComFormatoServicos(suportaListaServicos, { agendamentoId }),
      );
      return;
    }
    throw error;
  }

  // Usa o snapshot histórico de duração do agendamento para ficar consistente com reagendarAgendamento
  const duracaoMinutos = agendamento.duracao_minutos;

  if (!duracaoMinutos) {
    await enviarMensagemBotoes({
      telefone,
      corpo: 'Não foi possível reagendar esse agendamento agora.',
      botoes: BOTAO_ATENDENTE_E_VOLTAR,
    });
    await atualizarEstado(
      telefone,
      'menu',
      contextoMenuComFormatoServicos(suportaListaServicos, { agendamentoId }),
    );
    return;
  }

  await exibirHorariosParaRemarcar(
    telefone,
    agendamentoId,
    agendamento.servico_id,
    duracaoMinutos,
    0,
    suportaListaServicos,
  );
}

async function exibirHorariosParaRemarcar(
  telefone: string,
  agendamentoId: number,
  servicoId: number,
  duracaoMinutos: number,
  deslocamentoDatas = 0,
  suportaListaServicos = false,
) {
  const dataInicial = somarDias(formatarDataYYYYMMDD(new Date()), deslocamentoDatas);
  const datas = await buscarDatasDisponiveis(servicoId, duracaoMinutos, dataInicial, agendamentoId);
  const podeVoltar = deslocamentoDatas > 0;
  const podeAvancar = deslocamentoDatas + DIAS_BUSCA_HORARIOS < DIAS_MAXIMOS_AGENDAMENTO;
  if (datas.length === 0 && deslocamentoDatas === 0) {
    const hoje = formatarDataYYYYMMDD(new Date());
    const proximoInicio = somarDias(hoje, DIAS_BUSCA_HORARIOS);
    const limite = somarDias(hoje, DIAS_MAXIMOS_AGENDAMENTO - 1);
    const temMaisAdiante =
      podeAvancar &&
      (await existeDataDisponivelNoPeriodo(
        servicoId,
        duracaoMinutos,
        proximoInicio,
        limite,
        agendamentoId,
      ));

    if (!temMaisAdiante) {
      await enviarMensagemBotoes({
        telefone,
        corpo: `Não há horários disponíveis nos próximos ${DIAS_MAXIMOS_AGENDAMENTO} dias pra reagendar.`,
        botoes: BOTAO_ATENDENTE_E_VOLTAR,
      });
      await atualizarEstado(
        telefone,
        'menu',
        contextoMenuComFormatoServicos(suportaListaServicos, { agendamentoId }),
      );
      return;
    }
  }

  const corpo =
    datas.length > 0
      ? 'Escolha uma data para reagendar:'
      : podeAvancar
        ? `Não há horários disponíveis nesta semana. Avance para consultar os próximos ${DIAS_BUSCA_HORARIOS} dias:`
        : 'Não há horários disponíveis nesta semana. Volte para consultar a semana anterior:';

  await enviarMensagemLista({
    telefone,
    corpo,
    tituloBotao: 'Ver datas',
    secoes: [
      {
        titulo: 'Datas disponíveis',
        linhas: [
          ...datas.map((data) => ({
            id: `remarcar_data_${data}`,
            titulo: formatarDataLista(data),
          })),
          ...(podeVoltar ? [{ id: 'remarcar_pagina_anterior_datas', titulo: 'Anterior' }] : []),
          ...(podeAvancar ? [{ id: 'remarcar_proxima_pagina_datas', titulo: 'Próximo' }] : []),
          { id: 'voltar_menu', titulo: 'Voltar' },
        ],
      },
    ],
  });
  await atualizarEstado(
    telefone,
    'fluxo_remarcar_escolhendo_data',
    contextoMenuComFormatoServicos(suportaListaServicos, {
      agendamentoId,
      servicoId,
      duracaoMinutos,
      deslocamentoDatas,
    }),
  );
}

async function processarEscolhaDataRemarcar(
  telefone: string,
  entrada: Entrada,
  contexto: Record<string, unknown> | null,
) {
  const agendamentoId = lerIdPositivoDoContexto(contexto?.agendamentoId);
  const servicoId = lerIdPositivoDoContexto(contexto?.servicoId);
  const duracaoMinutos = lerIdPositivoDoContexto(contexto?.duracaoMinutos);
  const suportaListaServicos = suportaListaServicosNoContexto(contexto);
  if (agendamentoId === null || servicoId === null || duracaoMinutos === null) {
    await resetarSessaoInvalida(telefone);
    return;
  }

  if (entrada.tipo === 'botao' && entrada.id === 'remarcar_proxima_pagina_datas') {
    await exibirHorariosParaRemarcar(
      telefone,
      agendamentoId,
      servicoId,
      duracaoMinutos,
      Number(contexto?.deslocamentoDatas ?? 0) + DIAS_BUSCA_HORARIOS,
      suportaListaServicos,
    );
    return;
  }
  if (entrada.tipo === 'botao' && entrada.id === 'remarcar_pagina_anterior_datas') {
    await exibirHorariosParaRemarcar(
      telefone,
      agendamentoId,
      servicoId,
      duracaoMinutos,
      Math.max(0, Number(contexto?.deslocamentoDatas ?? 0) - DIAS_BUSCA_HORARIOS),
      suportaListaServicos,
    );
    return;
  }
  if (entrada.tipo !== 'botao' || !entrada.id.startsWith('remarcar_data_')) {
    await enviarMensagemTexto(telefone, 'Por favor, escolha uma das datas enviadas.');
    return;
  }
  const data = dataValidaDoContexto(entrada.id.slice('remarcar_data_'.length));
  const deslocamentoDatas = Number(contexto?.deslocamentoDatas ?? 0);
  const horariosNaData =
    data && dataDentroDaJanelaAgendamento(data)
      ? await buscarHorariosDoDia(servicoId, duracaoMinutos, data, agendamentoId)
      : [];
  if (!data || horariosNaData.length === 0) {
    await enviarMensagemTexto(telefone, 'Essa data não está mais disponível.');
    await exibirHorariosParaRemarcar(
      telefone,
      agendamentoId,
      servicoId,
      duracaoMinutos,
      deslocamentoDatas,
      suportaListaServicos,
    );
    return;
  }
  await exibirHorariosRemarcarDaData(
    telefone,
    agendamentoId,
    servicoId,
    duracaoMinutos,
    data,
    0,
    deslocamentoDatas,
    suportaListaServicos,
    horariosNaData,
  );
}

async function exibirHorariosRemarcarDaData(
  telefone: string,
  agendamentoId: number,
  servicoId: number,
  duracaoMinutos: number,
  data: string,
  deslocamento = 0,
  deslocamentoDatas = 0,
  suportaListaServicos = false,
  horariosPreCarregados?: Date[],
) {
  const opcoes = await montarOpcoesHorarios(
    servicoId,
    duracaoMinutos,
    data,
    agendamentoId,
    deslocamento,
    horariosPreCarregados,
  );
  if (opcoes.horarios.length === 0) {
    await enviarMensagemTexto(telefone, 'Essa data não tem mais horários disponíveis.');
    await exibirHorariosParaRemarcar(
      telefone,
      agendamentoId,
      servicoId,
      duracaoMinutos,
      deslocamentoDatas,
      suportaListaServicos,
    );
    return;
  }

  await enviarMensagemLista({
    telefone,
    corpo: `Escolha o novo horário para ${formatarDiaMes(opcoes.data)}:`,
    tituloBotao: 'Ver horários',
    secoes: [
      {
        titulo: formatarDiaMes(opcoes.data),
        linhas: [
          ...opcoes.horarios.map((horario) => ({
            id: `remarcar_slot_${horario.toISOString()}`,
            titulo: formatarDataHora(horario),
          })),
          ...(opcoes.deslocamento > 0
            ? [{ id: 'remarcar_horarios_anteriores', titulo: 'Horários anteriores' }]
            : []),
          ...(opcoes.temMaisHorarios
            ? [{ id: 'remarcar_mais_horarios', titulo: 'Mais horários' }]
            : []),
          { id: 'remarcar_escolher_outra_data', titulo: 'Escolher outra data' },
        ],
      },
    ],
  });

  await atualizarEstado(
    telefone,
    'fluxo_remarcar_escolhendo_horario',
    contextoMenuComFormatoServicos(suportaListaServicos, {
      agendamentoId,
      servicoId,
      duracaoMinutos,
      data: opcoes.data,
      deslocamento: opcoes.deslocamento,
      deslocamentoDatas,
    }),
  );
}

async function processarEscolhaHorarioRemarcar(
  telefone: string,
  entrada: Entrada,
  contexto: Record<string, unknown> | null,
) {
  const agendamentoId = lerIdPositivoDoContexto(contexto?.agendamentoId);
  const servicoId = lerIdPositivoDoContexto(contexto?.servicoId);
  const duracaoMinutos = lerIdPositivoDoContexto(contexto?.duracaoMinutos);
  const suportaListaServicos = suportaListaServicosNoContexto(contexto);
  if (agendamentoId === null || servicoId === null || duracaoMinutos === null) {
    await resetarSessaoInvalida(telefone);
    return;
  }
  const deslocamentoDatas = Number(contexto?.deslocamentoDatas ?? 0);

  if (entrada.tipo === 'botao' && entrada.id === 'remarcar_mais_horarios') {
    const dataAtual = dataValidaDoContexto(contexto?.data) ?? formatarDataYYYYMMDD(new Date());
    await exibirHorariosRemarcarDaData(
      telefone,
      agendamentoId,
      servicoId,
      duracaoMinutos,
      dataAtual,
      Number(contexto?.deslocamento ?? 0) + MAX_HORARIOS_EXIBIDOS,
      deslocamentoDatas,
      suportaListaServicos,
    );
    return;
  }
  if (entrada.tipo === 'botao' && entrada.id === 'remarcar_horarios_anteriores') {
    const dataAtual = dataValidaDoContexto(contexto?.data) ?? formatarDataYYYYMMDD(new Date());
    await exibirHorariosRemarcarDaData(
      telefone,
      agendamentoId,
      servicoId,
      duracaoMinutos,
      dataAtual,
      Math.max(0, Number(contexto?.deslocamento ?? 0) - MAX_HORARIOS_EXIBIDOS),
      deslocamentoDatas,
      suportaListaServicos,
    );
    return;
  }
  if (entrada.tipo === 'botao' && entrada.id === 'remarcar_escolher_outra_data') {
    await exibirHorariosParaRemarcar(
      telefone,
      agendamentoId,
      servicoId,
      duracaoMinutos,
      deslocamentoDatas,
      suportaListaServicos,
    );
    return;
  }

  if (entrada.tipo !== 'botao' || !entrada.id.startsWith('remarcar_slot_')) {
    await enviarMensagemTexto(
      telefone,
      'Por favor, toque em "Ver horários" e escolha um dos horários enviados.',
    );
    return;
  }

  const novaDataHoraIso = entrada.id.slice('remarcar_slot_'.length);
  const novaData = new Date(novaDataHoraIso);
  if (Number.isNaN(novaData.getTime())) {
    await enviarMensagemTexto(
      telefone,
      'Por favor, toque em "Ver horários" e escolha um dos horários enviados.',
    );
    return;
  }

  await enviarMensagemBotoes({
    telefone,
    corpo: `Reagendar para ${formatarDataHora(new Date(novaDataHoraIso))}?`,
    botoes: [
      { id: 'confirmar_remarcacao', titulo: 'Confirmar' },
      { id: 'abortar_remarcacao', titulo: 'Escolher outro' },
    ],
  });

  await atualizarEstado(
    telefone,
    'fluxo_remarcar_confirmando',
    contextoMenuComFormatoServicos(suportaListaServicos, {
      agendamentoId,
      servicoId,
      duracaoMinutos,
      novaDataHora: novaDataHoraIso,
      data: dataValidaDoContexto(contexto?.data) ?? formatarDataYYYYMMDD(novaData),
      deslocamento: Number(contexto?.deslocamento ?? 0),
      deslocamentoDatas,
    }),
  );
}

async function processarConfirmacaoRemarcacao(
  telefone: string,
  entrada: Entrada,
  contexto: Record<string, unknown> | null,
  clienteId: number,
) {
  const agendamentoId = lerIdPositivoDoContexto(contexto?.agendamentoId);
  const servicoId = lerIdPositivoDoContexto(contexto?.servicoId);
  const duracaoMinutos = lerIdPositivoDoContexto(contexto?.duracaoMinutos);
  const novaDataHoraIso = typeof contexto?.novaDataHora === 'string' ? contexto.novaDataHora : '';
  const dataContexto = dataValidaDoContexto(contexto?.data) ?? formatarDataYYYYMMDD(new Date());
  const deslocamento = Number(contexto?.deslocamento ?? 0);
  const deslocamentoDatas = Number(contexto?.deslocamentoDatas ?? 0);
  const suportaListaServicos = suportaListaServicosNoContexto(contexto);

  if (agendamentoId === null || servicoId === null || duracaoMinutos === null || !novaDataHoraIso) {
    await resetarSessaoInvalida(telefone);
    return;
  }

  if (entrada.tipo === 'botao' && entrada.id === 'abortar_remarcacao') {
    await exibirHorariosRemarcarDaData(
      telefone,
      agendamentoId,
      servicoId,
      duracaoMinutos,
      dataContexto,
      deslocamento,
      deslocamentoDatas,
      suportaListaServicos,
    );
    return;
  }

  if (entrada.tipo !== 'botao' || entrada.id !== 'confirmar_remarcacao') {
    await enviarMensagemTexto(telefone, 'Por favor, toque em Confirmar ou Escolher outro.');
    return;
  }

  const novaDataHora = new Date(novaDataHoraIso);
  if (Number.isNaN(novaDataHora.getTime())) {
    await resetarSessaoInvalida(telefone);
    return;
  }

  try {
    await buscarAgendamentoDoCliente(agendamentoId, clienteId, telefone);
    await reagendarAgendamento(agendamentoId, novaDataHora, {
      validarLimitesCliente: true,
    });
  } catch (error) {
    if (error instanceof AppError && error.statusCode === 404) {
      await enviarMensagemTexto(telefone, 'Esse agendamento não está mais disponível.');
      await atualizarEstado(telefone, 'menu', contextoMenuComFormatoServicos(suportaListaServicos));
      await enviarMenu(telefone);
      return;
    }
    if (error instanceof AppError && error.statusCode === 429) {
      await enviarMensagemBotoes({
        telefone,
        corpo: error.message,
        botoes: BOTAO_ATENDENTE_E_VOLTAR,
      });
      await atualizarEstado(
        telefone,
        'menu',
        contextoMenuComFormatoServicos(suportaListaServicos, { agendamentoId }),
      );
      return;
    }
    if (error instanceof AppError) {
      // horário ocupado por concorrência, conflito do cliente, prazo de 24h ou antecedência mínima
      await enviarMensagemTexto(telefone, error.message);
      if (error.message.includes('24h')) {
        await iniciarFluxoRemarcar(telefone, agendamentoId, clienteId, suportaListaServicos);
      } else {
        await exibirHorariosRemarcarDaData(
          telefone,
          agendamentoId,
          servicoId,
          duracaoMinutos,
          dataContexto,
          deslocamento,
          deslocamentoDatas,
          suportaListaServicos,
        );
      }
      return;
    }
    throw error;
  }

  await atualizarEstado(telefone, ESTADO_ENCERRADA);
  await enviarMensagemTexto(
    telefone,
    `Agendamento reagendado para ${formatarDataHora(novaDataHora)}. ✅`,
  );
  await encerrarConversaBotAtual(agendamentoId);
}

const MAX_INT4 = 2_147_483_647;

function parseIdPositivo(texto: string): number | null {
  if (!/^\d+$/.test(texto)) return null;
  const valor = Number(texto);
  return Number.isSafeInteger(valor) && valor > 0 && valor <= MAX_INT4 ? valor : null;
}

async function processarGatilhoLembrete(
  telefone: string,
  agendamentoIdRaw: string,
  acao: 'confirmar' | 'nao_comparecer' | 'cancelar' | 'remarcar',
) {
  const agendamentoId = parseIdPositivo(agendamentoIdRaw);
  if (agendamentoId === null) {
    await enviarMensagemTexto(telefone, 'Esse agendamento não está mais disponível.');
    await atualizarEstado(telefone, 'menu');
    await enviarMenu(telefone);
    return;
  }
  const { rows } = await pool.query(
    `SELECT a.*, c.telefone AS cliente_telefone
     FROM agendamentos a
     JOIN clientes c ON c.id = a.cliente_id
     WHERE a.id = $1`,
    [agendamentoId],
  );
  const agendamento = rows[0];

  const variantes = variantesDoTelefone(telefone);
  const valido =
    agendamento &&
    variantes.includes(agendamento.cliente_telefone) &&
    ['agendado', 'confirmado'].includes(agendamento.status) &&
    new Date(agendamento.data_hora).getTime() > Date.now();

  if (!valido) {
    await enviarMensagemTexto(telefone, 'Esse agendamento não está mais disponível.');
    await atualizarEstado(telefone, 'menu');
    await enviarMenu(telefone);
    return;
  }

  await buscarOuCriarConversa(telefone);

  if (acao === 'confirmar') {
    try {
      await marcarComoConfirmado(agendamento.id);
    } catch (error) {
      if (error instanceof AppError) {
        await enviarMensagemTexto(telefone, 'Esse agendamento não está mais disponível.');
        await atualizarEstado(telefone, 'menu');
        await enviarMenu(telefone);
        return;
      }
      throw error;
    }

    await atualizarEstado(telefone, ESTADO_ENCERRADA);
    await enviarMensagemTexto(
      telefone,
      `Presença confirmada para ${formatarDataHora(new Date(agendamento.data_hora))}! Te esperamos lá. ✅`,
    );
    await encerrarConversaBotAtual(agendamento.id);
    return;
  }

  if (acao === 'nao_comparecer') {
    await enviarMensagemBotoes({
      telefone,
      corpo: `Sem problemas! O que você deseja fazer com o agendamento de ${formatarDataHora(new Date(agendamento.data_hora))}?`,
      botoes: [
        { id: 'acao_remarcar', titulo: 'Reagendar' },
        { id: 'acao_cancelar', titulo: 'Cancelar' },
        ...BOTAO_VOLTAR,
      ],
    });
    await atualizarEstado(telefone, 'fluxo_agendamento_acao', { agendamentoId: agendamento.id });
    return;
  }

  if (acao === 'cancelar') {
    await abrirConfirmacaoCancelamento(telefone, agendamento.id, new Date(agendamento.data_hora));
  } else {
    await iniciarFluxoRemarcar(telefone, agendamento.id);
  }
}
