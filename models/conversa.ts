import { pool } from '@/infra/database';
import { AppError } from '@/infra/errors';
import { comLockDeConversa } from '@/infra/lockConversa';
import {
  criarDataBRT,
  formatarDataHora,
  formatarDataYYYYMMDD,
  paraHorarioLocal,
} from '@/infra/data';
import { variantesDoTelefone } from '@/infra/telefone';
import { buscarOuCriarClientePorTelefone } from '@/models/cliente';
import {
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
  buscarOuCriarConversa,
  conversaExpirou,
  DIAS_BUSCA_HORARIOS,
  DIAS_MAXIMOS_AGENDAMENTO,
  Entrada,
  EstadoConversa,
  PASSO_HORARIOS_MINUTOS,
  enviarBotoesBot as enviarMensagemBotoes,
  enviarListaBot as enviarMensagemLista,
  enviarMenu,
  enviarTextoBot as enviarMensagemTexto,
  executarComConversaBot,
  MAX_AGENDAMENTOS_LISTADOS,
  MAX_HORARIOS_EXIBIDOS,
  MAX_BOTOES_WHATSAPP,
  obterConversaBotAtual,
  saudacaoInicial,
  truncarTituloBotao,
} from '@/models/conversa/repositorio';

// conversa finalizada (após confirmar agendamento ou cancelamento): nada é enviado até
// o cliente mandar uma nova mensagem, que reabre o atendimento pelo menu
const ESTADO_ENCERRADA = 'encerrada';

const ROTULOS_BOTOES_CONHECIDOS: Record<string, string> = {
  menu_agendar: 'Agendar horário',
  menu_ver_agendamentos: 'Ver agendamentos',
  menu_atendente: 'Falar com atendente',
  voltar_menu: 'Voltar',
  confirmar_agendamento: 'Confirmar',
  abortar_agendamento: 'Escolher outro',
  escolher_outra_data: 'Escolher outra data',
  proxima_pagina_datas: 'Próximo',
  pagina_anterior_datas: 'Anterior',
  mais_horarios: 'Mais horários',
  horarios_anteriores: 'Horários anteriores',
  acao_cancelar: 'Cancelar',
  acao_remarcar: 'Remarcar',
  confirmar_cancelamento: 'Confirmar',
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

export async function processarMensagem(telefone: string, entrada: Entrada) {
  return comLockDeConversa(telefone, () => processarMensagemInterna(telefone, entrada));
}

async function processarMensagemInterna(telefone: string, entrada: Entrada) {
  const atendimentoAberto = await buscarAtendimentoAbertoPorTelefone(telefone);
  if (atendimentoAberto) {
    // cliente em atendimento humano: tudo que ele manda vira mensagem no ticket,
    // o bot não processa nada disso (nem menu, nem atalhos do lembrete)
    await registrarMensagem(atendimentoAberto.id, 'cliente', formatarEntradaCliente(entrada));
    return;
  }

  const cliente = await buscarOuCriarClientePorTelefone(telefone);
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

  const conversaBot = await buscarOuCriarConversaBot(cliente.id);
  await registrarMensagem(conversaBot.id, 'cliente', formatarEntradaCliente(entrada));

  await executarComConversaBot(conversaBot.id, () =>
    processarFluxoBot(telefone, entrada, contextoConversa),
  );
}

async function processarFluxoBot(
  telefone: string,
  entrada: Entrada,
  contextoConversa: { conversa: EstadoConversa; novaConversa: boolean } | null,
) {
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
  const precisaResetar = novaConversa || cliqueVoltar || expirou;

  if (precisaResetar) {
    await atualizarEstado(telefone, 'menu');
    const saudacao = novaConversa || expirou ? await saudacaoInicial() : '';
    await enviarMenu(telefone, saudacao);
    return;
  }

  switch (conversa.estado) {
    case ESTADO_ENCERRADA:
      await atualizarEstado(telefone, 'menu');
      await enviarMenu(telefone, await saudacaoInicial());
      break;

    case 'menu':
      await processarMenu(telefone, entrada, conversa.contexto);
      break;

    case 'fluxo_agendamento_escolhendo_servico':
      await processarEscolhaServico(telefone, entrada);
      break;

    case 'fluxo_agendamento_escolhendo_data':
      await processarEscolhaData(telefone, entrada, conversa.contexto);
      break;

    case 'fluxo_agendamento_escolhendo_horario':
      await processarEscolhaHorario(telefone, entrada, conversa.contexto);
      break;

    case 'fluxo_agendamento_confirmando':
      await processarConfirmacao(telefone, entrada, conversa.contexto);
      break;

    case 'fluxo_ver_agendamentos':
      await processarEscolhaAgendamento(telefone, entrada, conversa.contexto);
      break;

    case 'fluxo_agendamento_acao':
      await processarAcaoAgendamento(telefone, entrada, conversa.contexto);
      break;

    case 'fluxo_cancelamento_confirmando':
      await processarConfirmacaoCancelamento(telefone, entrada, conversa.contexto);
      break;

    case 'fluxo_remarcar_escolhendo_horario':
      await processarEscolhaHorarioRemarcar(telefone, entrada, conversa.contexto);
      break;

    case 'fluxo_remarcar_escolhendo_data':
      await processarEscolhaDataRemarcar(telefone, entrada, conversa.contexto);
      break;

    case 'fluxo_remarcar_confirmando':
      await processarConfirmacaoRemarcacao(telefone, entrada, conversa.contexto);
      break;

    // 'aguardando_atendente' não tem case aqui de propósito: enquanto existe um
    // atendimento aberto pro telefone, processarMensagem já retorna lá no topo,
    // antes de chegar nesse switch. Se cair aqui mesmo assim (estado desalinhado
    // do atendimento, por algum motivo), o default abaixo reseta pro menu.

    default:
      await atualizarEstado(telefone, 'menu');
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

async function processarMenu(
  telefone: string,
  entrada: Entrada,
  contexto: Record<string, unknown> | null,
) {
  if (entrada.tipo === 'botao') {
    switch (entrada.id) {
      case 'menu_agendar':
        await iniciarFluxoAgendamento(telefone);
        return;
      case 'menu_ver_agendamentos':
        await iniciarFluxoVerAgendamentos(telefone);
        return;
      case 'menu_atendente': {
        const cliente = await buscarOuCriarClientePorTelefone(telefone);
        const agendamentoId =
          (await obterAgendamentoDoContexto(cliente.id, contexto)) ??
          (await buscarProximoAgendamentoFuturoDoCliente(cliente.id));
        await iniciarAtendimento(cliente.id, agendamentoId);
        await atualizarEstado(telefone, 'aguardando_atendente');
        try {
          await enviarMensagemTexto(
            telefone,
            'Ok, um atendente vai falar com você em breve. Em que posso te ajudar?',
          );
        } catch (error) {
          logger.error(
            { error, telefone },
            'Falha ao enviar confirmação de atendimento ao cliente',
          );
        }
        return;
      }
    }
  }

  // reseta o estado pra limpar um agendamento que tenha ficado no contexto do menu
  await atualizarEstado(telefone, 'menu');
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

// Horários livres pro serviço num dia, em passos de 30 min, agregando TODOS os
// profissionais que atendem ele (não um profissional fixo) — o cliente escolhe o
// horário, o sistema decide quem atende na hora de confirmar. Respeita expediente,
// bloqueios, antecedência mínima e conflitos (consultarHorariosDisponiveis).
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
    PASSO_HORARIOS_MINUTOS,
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
  const datas: string[] = [];
  for (let dia = inicio; dia <= ultimoDia; dia = somarDias(dia, 1)) {
    const horarios = await buscarHorariosDoDia(
      servicoId,
      duracaoMinutos,
      dia,
      agendamentoIdIgnorado,
    );
    if (horarios.length > 0) datas.push(dia);
  }
  return datas;
}

async function montarOpcoesHorarios(
  servicoId: number,
  duracaoMinutos: number,
  data: string,
  agendamentoIdIgnorado?: number,
  deslocamento = 0,
): Promise<OpcoesHorarios> {
  const todos = await buscarHorariosDoDia(servicoId, duracaoMinutos, data, agendamentoIdIgnorado);
  const horarios = todos.slice(deslocamento, deslocamento + MAX_HORARIOS_EXIBIDOS);
  return {
    data,
    horarios,
    temMaisHorarios: deslocamento + horarios.length < todos.length,
    deslocamento,
  };
}

function formatarDiaMes(data: string): string {
  const [, mes, dia] = data.split('-');
  return `${dia}/${mes}`;
}

function formatarDataLista(data: string): string {
  const diasSemana = ['dom', 'seg', 'ter', 'quar', 'qui', 'sex', 'sab'];
  const diaSemana = diasSemana[criarDataBRT(data).getUTCDay()];
  return truncarTituloBotao(`${formatarDiaMes(data)} (${diaSemana})`);
}

async function iniciarFluxoAgendamento(telefone: string) {
  const servicos = await listarServicosAtivos();

  if (servicos.length === 0) {
    await enviarMensagemBotoes({
      telefone,
      corpo: 'No momento não há serviços configurados.',
      botoes: BOTAO_ATENDENTE_E_VOLTAR,
    });
    await atualizarEstado(telefone, 'menu');
    return;
  }

  if (servicos.length === 1) {
    await exibirHorariosDisponiveis(telefone, servicos[0].id, servicos[0].duracaoMinutos);
    return;
  }

  // mais de um serviço: cliente escolhe primeiro. Limite de 3 botões por
  // mensagem do WhatsApp — com mais de 3 serviços ativos, só os 3 primeiros
  // (por nome) aparecem aqui; não existe paginação ainda.
  await enviarMensagemBotoes({
    telefone,
    corpo: 'Qual serviço você quer agendar?',
    botoes: servicos.slice(0, MAX_BOTOES_WHATSAPP).map((s) => ({
      id: `servico_${s.id}`,
      titulo: truncarTituloBotao(s.nome),
    })),
  });
  await atualizarEstado(telefone, 'fluxo_agendamento_escolhendo_servico');
}

async function processarEscolhaServico(telefone: string, entrada: Entrada) {
  if (entrada.tipo !== 'botao' || !entrada.id.startsWith('servico_')) {
    await enviarMensagemTexto(
      telefone,
      'Por favor, escolha um dos serviços enviados, ou toque em Voltar.',
    );
    return;
  }

  const servicoId = parseIdPositivo(entrada.id.slice('servico_'.length));
  if (servicoId === null) {
    await enviarMensagemTexto(telefone, 'Esse serviço não está mais disponível.');
    await atualizarEstado(telefone, 'menu');
    await enviarMenu(telefone);
    return;
  }

  const { rows } = await pool.query(
    `SELECT duracao_minutos FROM servicos WHERE id = $1 AND ativo = true`,
    [servicoId],
  );

  if (rows.length === 0) {
    await enviarMensagemTexto(telefone, 'Esse serviço não está mais disponível.');
    await atualizarEstado(telefone, 'menu');
    await enviarMenu(telefone);
    return;
  }

  await exibirHorariosDisponiveis(telefone, servicoId, rows[0].duracao_minutos);
}

async function exibirHorariosDisponiveis(
  telefone: string,
  servicoId: number,
  duracaoMinutos: number,
  deslocamentoDatas = 0,
) {
  const dataInicial = somarDias(formatarDataYYYYMMDD(new Date()), deslocamentoDatas);
  const datas = await buscarDatasDisponiveis(servicoId, duracaoMinutos, dataInicial);
  const podeVoltar = deslocamentoDatas > 0;
  const podeAvancar = deslocamentoDatas + DIAS_BUSCA_HORARIOS < DIAS_MAXIMOS_AGENDAMENTO;
  await enviarMensagemLista({
    telefone,
    corpo:
      datas.length > 0
        ? 'Escolha uma data disponível:'
        : `Não há horários disponíveis nesta semana. Avance para consultar os próximos ${DIAS_BUSCA_HORARIOS} dias:`,
    tituloBotao: 'Ver datas',
    secoes: [
      {
        titulo: 'Datas disponíveis',
        linhas: [
          ...datas.map((data) => ({ id: `data_${data}`, titulo: formatarDataLista(data) })),
          ...(podeVoltar ? [{ id: 'pagina_anterior_datas', titulo: 'Anterior' }] : []),
          ...(podeAvancar ? [{ id: 'proxima_pagina_datas', titulo: 'Próximo' }] : []),
        ],
      },
    ],
  });
  await atualizarEstado(telefone, 'fluxo_agendamento_escolhendo_data', {
    servicoId,
    duracaoMinutos,
    deslocamentoDatas,
  });
}

async function processarEscolhaData(
  telefone: string,
  entrada: Entrada,
  contexto: Record<string, unknown> | null,
) {
  const servicoId = contexto?.servicoId as number;
  const duracaoMinutos = contexto?.duracaoMinutos as number;
  if (entrada.tipo === 'botao' && entrada.id === 'proxima_pagina_datas') {
    await exibirHorariosDisponiveis(
      telefone,
      servicoId,
      duracaoMinutos,
      Number(contexto?.deslocamentoDatas ?? 0) + DIAS_BUSCA_HORARIOS,
    );
    return;
  }
  if (entrada.tipo === 'botao' && entrada.id === 'pagina_anterior_datas') {
    await exibirHorariosDisponiveis(
      telefone,
      servicoId,
      duracaoMinutos,
      Math.max(0, Number(contexto?.deslocamentoDatas ?? 0) - DIAS_BUSCA_HORARIOS),
    );
    return;
  }
  if (entrada.tipo !== 'botao' || !entrada.id.startsWith('data_')) {
    await enviarMensagemTexto(telefone, 'Por favor, escolha uma das datas enviadas.');
    return;
  }
  const data = dataValidaDoContexto(entrada.id.slice('data_'.length));
  const deslocamentoDatas = Number(contexto?.deslocamentoDatas ?? 0);
  const dataInicial = somarDias(formatarDataYYYYMMDD(new Date()), deslocamentoDatas);
  const datas = await buscarDatasDisponiveis(servicoId, duracaoMinutos, dataInicial);
  if (!data || !datas.includes(data)) {
    await enviarMensagemTexto(telefone, 'Essa data não está mais disponível.');
    await exibirHorariosDisponiveis(telefone, servicoId, duracaoMinutos, deslocamentoDatas);
    return;
  }
  await exibirHorariosDaData(telefone, servicoId, duracaoMinutos, data, 0, deslocamentoDatas);
}

async function exibirHorariosDaData(
  telefone: string,
  servicoId: number,
  duracaoMinutos: number,
  data: string,
  deslocamento = 0,
  deslocamentoDatas = 0,
) {
  const opcoes = await montarOpcoesHorarios(
    servicoId,
    duracaoMinutos,
    data,
    undefined,
    deslocamento,
  );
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

  await atualizarEstado(telefone, 'fluxo_agendamento_escolhendo_horario', {
    servicoId,
    duracaoMinutos,
    data: opcoes.data,
    deslocamento: opcoes.deslocamento,
    deslocamentoDatas,
  });
}

async function processarEscolhaHorario(
  telefone: string,
  entrada: Entrada,
  contexto: Record<string, unknown> | null,
) {
  if (entrada.tipo === 'botao' && entrada.id === 'mais_horarios') {
    const dataAtual = dataValidaDoContexto(contexto?.data) ?? formatarDataYYYYMMDD(new Date());
    await exibirHorariosDaData(
      telefone,
      contexto?.servicoId as number,
      contexto?.duracaoMinutos as number,
      dataAtual,
      Number(contexto?.deslocamento ?? 0) + MAX_HORARIOS_EXIBIDOS,
    );
    return;
  }
  if (entrada.tipo === 'botao' && entrada.id === 'horarios_anteriores') {
    const dataAtual = dataValidaDoContexto(contexto?.data) ?? formatarDataYYYYMMDD(new Date());
    await exibirHorariosDaData(
      telefone,
      contexto?.servicoId as number,
      contexto?.duracaoMinutos as number,
      dataAtual,
      Math.max(0, Number(contexto?.deslocamento ?? 0) - MAX_HORARIOS_EXIBIDOS),
      Number(contexto?.deslocamentoDatas ?? 0),
    );
    return;
  }
  if (entrada.tipo === 'botao' && entrada.id === 'escolher_outra_data') {
    await exibirHorariosDisponiveis(
      telefone,
      contexto?.servicoId as number,
      contexto?.duracaoMinutos as number,
      Number(contexto?.deslocamentoDatas ?? 0),
    );
    return;
  }

  if (entrada.tipo !== 'botao' || !entrada.id.startsWith('slot_')) {
    await enviarMensagemTexto(
      telefone,
      'Por favor, escolha um dos horários enviados, ou toque em Voltar.',
    );
    return;
  }

  const dataHoraIso = entrada.id.slice('slot_'.length);
  const dataSlot = new Date(dataHoraIso);
  if (Number.isNaN(dataSlot.getTime())) {
    await enviarMensagemTexto(
      telefone,
      'Por favor, escolha um dos horários enviados, ou toque em Voltar.',
    );
    return;
  }

  const servicoId = contexto?.servicoId as number;
  const duracaoMinutos = contexto?.duracaoMinutos as number;

  await enviarMensagemBotoes({
    telefone,
    corpo: `Confirmar agendamento para ${formatarDataHora(new Date(dataHoraIso))}?`,
    botoes: [
      { id: 'confirmar_agendamento', titulo: 'Confirmar' },
      { id: 'abortar_agendamento', titulo: 'Escolher outro' },
    ],
  });

  await atualizarEstado(telefone, 'fluxo_agendamento_confirmando', {
    servicoId,
    duracaoMinutos,
    dataHora: dataHoraIso,
    data: dataValidaDoContexto(contexto?.data) ?? formatarDataYYYYMMDD(dataSlot),
    deslocamentoDatas: Number(contexto?.deslocamentoDatas ?? 0),
  });
}

// Mesmo dia (horário de Brasília) == sem janela normal de 24h pra cancelar/remarcar,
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
    return `${base}\n\n⚠️ Esse horário é hoje — confira com atenção se a data e o horário estão certos. Por ser no mesmo dia, não é possível cancelar nem remarcar pelo prazo normal de 24h; qualquer ajuste precisa ser feito falando com um atendente.${adicional}`;
  }

  return `${base}\n\nLembrando: cancelamentos e remarcações só podem ser feitos até 24h antes do horário marcado.${adicional}`;
}

async function processarConfirmacao(
  telefone: string,
  entrada: Entrada,
  contexto: Record<string, unknown> | null,
) {
  const servicoId = contexto?.servicoId as number;
  const duracaoMinutos = contexto?.duracaoMinutos as number;
  const dataHoraIso = contexto?.dataHora as string;

  if (entrada.tipo === 'botao' && entrada.id === 'abortar_agendamento') {
    await exibirHorariosDaData(
      telefone,
      servicoId,
      duracaoMinutos,
      dataValidaDoContexto(contexto?.data) ?? formatarDataYYYYMMDD(new Date()),
    );
    return;
  }

  if (entrada.tipo !== 'botao' || entrada.id !== 'confirmar_agendamento') {
    await enviarMensagemTexto(telefone, 'Por favor, toque em Confirmar ou Escolher outro.');
    return;
  }

  const dataHora = new Date(dataHoraIso);
  let agendamentoCriadoId: number;
  try {
    // decide AGORA (não na listagem) qual profissional específico atende —
    // reconfere do zero, porque o tempo passou entre o cliente ver a lista
    // e confirmar, e outro agendamento pode ter ocupado esse horário
    const profissionalId = await obterProfissionalDisponivel(
      servicoId,
      dataHora,
      duracaoMinutos,
      undefined,
      undefined,
      PASSO_HORARIOS_MINUTOS,
    );

    const cliente = await buscarOuCriarClientePorTelefone(telefone);
    const agendamento = await criarAgendamento({
      clienteId: cliente.id,
      profissionalId,
      servicoId,
      dataHora,
      passoMinutos: PASSO_HORARIOS_MINUTOS,
    });
    agendamentoCriadoId = agendamento.id;
  } catch (error) {
    if (error instanceof AppError) {
      // horário ocupado por concorrência, ou caiu abaixo da antecedência mínima
      // enquanto o cliente decidia: informa e mostra horários atualizados.
      await enviarMensagemTexto(telefone, error.message);
      await exibirHorariosDisponiveis(telefone, servicoId, duracaoMinutos);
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

async function iniciarFluxoVerAgendamentos(telefone: string) {
  const variantes = variantesDoTelefone(telefone);
  const { rows: clientes } = await pool.query(
    `SELECT id FROM clientes
     WHERE telefone = ANY($1::text[])
     ORDER BY CASE WHEN telefone = $2 THEN 0 ELSE 1 END
     LIMIT 1`,
    [variantes, telefone],
  );

  if (clientes.length === 0) {
    await enviarMensagemBotoes({
      telefone,
      corpo: 'Você ainda não tem nenhum agendamento.',
      botoes: BOTAO_VOLTAR,
    });
    await atualizarEstado(telefone, 'menu');
    return;
  }

  const agendamentos = await listarAgendamentos({
    clienteId: clientes[0].id,
    apenasFuturos: true,
  });

  if (agendamentos.length === 0) {
    await enviarMensagemBotoes({
      telefone,
      corpo: 'Você não tem agendamentos futuros.',
      botoes: BOTAO_VOLTAR,
    });
    await atualizarEstado(telefone, 'menu');
    return;
  }

  // já vem ordenado por data_hora crescente; cobre os mais próximos primeiro
  const selecionaveis = agendamentos.slice(0, MAX_AGENDAMENTOS_LISTADOS);

  const lista = agendamentos
    .map((a) => `• ${formatarDataHora(new Date(a.data_hora))} — ${a.servico_nome}`)
    .join('\n');

  const aviso =
    agendamentos.length > MAX_AGENDAMENTOS_LISTADOS
      ? `\n\nMostrando os ${MAX_AGENDAMENTOS_LISTADOS} mais próximos por aqui. Pra mexer nos outros, fale com um atendente.`
      : '';

  await enviarMensagemBotoes({
    telefone,
    corpo: `Seus agendamentos:\n${lista}${aviso}\n\nToque em um agendamento abaixo pra ver as opções:`,
    botoes: [
      ...selecionaveis.map((a) => ({
        id: `agendamento_${a.id}`,
        titulo: formatarDataHora(new Date(a.data_hora)),
      })),
      ...BOTAO_VOLTAR,
    ],
  });

  await atualizarEstado(telefone, 'fluxo_ver_agendamentos', {
    agendamentoIds: selecionaveis.map((a) => a.id),
  });
}

async function processarEscolhaAgendamento(
  telefone: string,
  entrada: Entrada,
  contexto: Record<string, unknown> | null,
) {
  const agendamentoIds = (contexto?.agendamentoIds as number[]) ?? [];

  if (entrada.tipo !== 'botao' || !entrada.id.startsWith('agendamento_')) {
    await enviarMensagemTexto(
      telefone,
      'Por favor, toque em um dos agendamentos enviados, ou em Voltar.',
    );
    return;
  }

  const agendamentoId = Number(entrada.id.slice('agendamento_'.length));

  if (!agendamentoIds.includes(agendamentoId)) {
    // proteção contra id fora da lista que foi oferecida (payload adulterado ou conversa velha)
    await enviarMensagemTexto(telefone, 'Esse agendamento não está mais disponível por aqui.');
    await atualizarEstado(telefone, 'menu');
    await enviarMenu(telefone);
    return;
  }

  let agendamento;
  try {
    agendamento = await buscarPorId(agendamentoId);
  } catch (error) {
    if (error instanceof AppError && error.statusCode === 404) {
      await enviarMensagemTexto(telefone, 'Esse agendamento não está mais disponível.');
      await atualizarEstado(telefone, 'menu');
      await enviarMenu(telefone);
      return;
    }
    throw error;
  }

  await enviarMensagemBotoes({
    telefone,
    corpo: `O que você quer fazer com o agendamento de ${formatarDataHora(new Date(agendamento.data_hora))}?`,
    botoes: [
      { id: 'acao_cancelar', titulo: 'Cancelar' },
      { id: 'acao_remarcar', titulo: 'Remarcar' },
      ...BOTAO_VOLTAR,
    ],
  });
  await atualizarEstado(telefone, 'fluxo_agendamento_acao', { agendamentoId });
}

async function processarAcaoAgendamento(
  telefone: string,
  entrada: Entrada,
  contexto: Record<string, unknown> | null,
) {
  const agendamentoId = contexto?.agendamentoId as number;

  if (entrada.tipo === 'botao' && entrada.id === 'acao_cancelar') {
    let agendamento;
    try {
      agendamento = await buscarPorId(agendamentoId);
    } catch (error) {
      if (error instanceof AppError && error.statusCode === 404) {
        await enviarMensagemTexto(telefone, 'Esse agendamento não está mais disponível.');
        await atualizarEstado(telefone, 'menu');
        await enviarMenu(telefone);
        return;
      }
      throw error;
    }
    await abrirConfirmacaoCancelamento(telefone, agendamentoId, new Date(agendamento.data_hora));
    return;
  }

  if (entrada.tipo === 'botao' && entrada.id === 'acao_remarcar') {
    await iniciarFluxoRemarcar(telefone, agendamentoId);
    return;
  }

  await enviarMensagemTexto(telefone, 'Por favor, toque em Cancelar, Remarcar ou Voltar.');
}

async function abrirConfirmacaoCancelamento(
  telefone: string,
  agendamentoId: number,
  dataHora: Date,
) {
  await enviarMensagemBotoes({
    telefone,
    corpo: `Confirmar cancelamento do agendamento de ${formatarDataHora(dataHora)}?`,
    botoes: [
      { id: 'confirmar_cancelamento', titulo: 'Confirmar' },
      { id: 'manter_agendamento', titulo: 'Manter agendamento' },
    ],
  });
  await atualizarEstado(telefone, 'fluxo_cancelamento_confirmando', { agendamentoId });
}

async function processarConfirmacaoCancelamento(
  telefone: string,
  entrada: Entrada,
  contexto: Record<string, unknown> | null,
) {
  const agendamentoId = contexto?.agendamentoId as number;

  if (entrada.tipo === 'botao' && entrada.id === 'manter_agendamento') {
    await iniciarFluxoVerAgendamentos(telefone);
    return;
  }

  if (entrada.tipo !== 'botao' || entrada.id !== 'confirmar_cancelamento') {
    await enviarMensagemTexto(telefone, 'Por favor, toque em Confirmar ou Manter agendamento.');
    return;
  }

  try {
    await cancelarComoCliente(agendamentoId);
  } catch (error) {
    if (error instanceof AppError) {
      // ex: regra de 24h não cumprida (pode ter mudado entre a listagem e a confirmação)
      await enviarMensagemBotoes({
        telefone,
        corpo: error.message,
        botoes: BOTAO_ATENDENTE_E_VOLTAR,
      });
      await atualizarEstado(telefone, 'menu', { agendamentoId });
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

async function iniciarFluxoRemarcar(telefone: string, agendamentoId: number) {
  let agendamento;
  try {
    agendamento = await buscarPorId(agendamentoId);
  } catch (error) {
    if (error instanceof AppError && error.statusCode === 404) {
      await enviarMensagemTexto(telefone, 'Esse agendamento não está mais disponível.');
      await atualizarEstado(telefone, 'menu');
      await enviarMenu(telefone);
      return;
    }
    throw error;
  }

  if (!dentroDoPrazoDeAlteracaoDoCliente(new Date(agendamento.data_hora))) {
    await enviarMensagemBotoes({
      telefone,
      corpo:
        'Remarcações só podem ser feitas até 24h antes do horário marcado. Pra ajustar esse agendamento, fale com um atendente.',
      botoes: BOTAO_ATENDENTE_E_VOLTAR,
    });
    await atualizarEstado(telefone, 'menu', { agendamentoId });
    return;
  }

  // Usa o snapshot histórico de duração do agendamento para ficar consistente com reagendarAgendamento
  const duracaoMinutos = agendamento.duracao_minutos;

  if (!duracaoMinutos) {
    await enviarMensagemBotoes({
      telefone,
      corpo: 'Não foi possível remarcar esse agendamento agora.',
      botoes: BOTAO_ATENDENTE_E_VOLTAR,
    });
    await atualizarEstado(telefone, 'menu', { agendamentoId });
    return;
  }

  await exibirHorariosParaRemarcar(telefone, agendamentoId, agendamento.servico_id, duracaoMinutos);
}

async function exibirHorariosParaRemarcar(
  telefone: string,
  agendamentoId: number,
  servicoId: number,
  duracaoMinutos: number,
  deslocamentoDatas = 0,
) {
  const dataInicial = somarDias(formatarDataYYYYMMDD(new Date()), deslocamentoDatas);
  const datas = await buscarDatasDisponiveis(servicoId, duracaoMinutos, dataInicial, agendamentoId);
  const podeVoltar = deslocamentoDatas > 0;
  const podeAvancar = deslocamentoDatas + DIAS_BUSCA_HORARIOS < DIAS_MAXIMOS_AGENDAMENTO;
  if (datas.length === 0 && !podeVoltar && !podeAvancar) {
    await enviarMensagemBotoes({
      telefone,
      corpo: `Não há horários disponíveis nos próximos ${DIAS_MAXIMOS_AGENDAMENTO} dias pra remarcar.`,
      botoes: BOTAO_ATENDENTE_E_VOLTAR,
    });
    await atualizarEstado(telefone, 'menu', { agendamentoId });
    return;
  }

  await enviarMensagemLista({
    telefone,
    corpo: 'Escolha uma data para remarcar:',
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
        ],
      },
    ],
  });
  await atualizarEstado(telefone, 'fluxo_remarcar_escolhendo_data', {
    agendamentoId,
    servicoId,
    duracaoMinutos,
    deslocamentoDatas,
  });
}

async function processarEscolhaDataRemarcar(
  telefone: string,
  entrada: Entrada,
  contexto: Record<string, unknown> | null,
) {
  const agendamentoId = contexto?.agendamentoId as number;
  const servicoId = contexto?.servicoId as number;
  const duracaoMinutos = contexto?.duracaoMinutos as number;
  if (entrada.tipo === 'botao' && entrada.id === 'remarcar_proxima_pagina_datas') {
    await exibirHorariosParaRemarcar(
      telefone,
      agendamentoId,
      servicoId,
      duracaoMinutos,
      Number(contexto?.deslocamentoDatas ?? 0) + DIAS_BUSCA_HORARIOS,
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
    );
    return;
  }
  if (entrada.tipo !== 'botao' || !entrada.id.startsWith('remarcar_data_')) {
    await enviarMensagemTexto(telefone, 'Por favor, escolha uma das datas enviadas.');
    return;
  }
  const data = dataValidaDoContexto(entrada.id.slice('remarcar_data_'.length));
  const deslocamentoDatas = Number(contexto?.deslocamentoDatas ?? 0);
  const dataInicial = somarDias(formatarDataYYYYMMDD(new Date()), deslocamentoDatas);
  const datas = await buscarDatasDisponiveis(servicoId, duracaoMinutos, dataInicial, agendamentoId);
  if (!data || !datas.includes(data)) {
    await enviarMensagemTexto(telefone, 'Essa data não está mais disponível.');
    await exibirHorariosParaRemarcar(
      telefone,
      agendamentoId,
      servicoId,
      duracaoMinutos,
      deslocamentoDatas,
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
) {
  const opcoes = await montarOpcoesHorarios(
    servicoId,
    duracaoMinutos,
    data,
    agendamentoId,
    deslocamento,
  );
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

  await atualizarEstado(telefone, 'fluxo_remarcar_escolhendo_horario', {
    agendamentoId,
    servicoId,
    duracaoMinutos,
    data: opcoes.data,
    deslocamento: opcoes.deslocamento,
    deslocamentoDatas,
  });
}

async function processarEscolhaHorarioRemarcar(
  telefone: string,
  entrada: Entrada,
  contexto: Record<string, unknown> | null,
) {
  if (entrada.tipo === 'botao' && entrada.id === 'remarcar_mais_horarios') {
    const dataAtual = dataValidaDoContexto(contexto?.data) ?? formatarDataYYYYMMDD(new Date());
    await exibirHorariosRemarcarDaData(
      telefone,
      contexto?.agendamentoId as number,
      contexto?.servicoId as number,
      contexto?.duracaoMinutos as number,
      dataAtual,
      Number(contexto?.deslocamento ?? 0) + MAX_HORARIOS_EXIBIDOS,
    );
    return;
  }
  if (entrada.tipo === 'botao' && entrada.id === 'remarcar_horarios_anteriores') {
    const dataAtual = dataValidaDoContexto(contexto?.data) ?? formatarDataYYYYMMDD(new Date());
    await exibirHorariosRemarcarDaData(
      telefone,
      contexto?.agendamentoId as number,
      contexto?.servicoId as number,
      contexto?.duracaoMinutos as number,
      dataAtual,
      Math.max(0, Number(contexto?.deslocamento ?? 0) - MAX_HORARIOS_EXIBIDOS),
      Number(contexto?.deslocamentoDatas ?? 0),
    );
    return;
  }
  if (entrada.tipo === 'botao' && entrada.id === 'remarcar_escolher_outra_data') {
    await exibirHorariosParaRemarcar(
      telefone,
      contexto?.agendamentoId as number,
      contexto?.servicoId as number,
      contexto?.duracaoMinutos as number,
      Number(contexto?.deslocamentoDatas ?? 0),
    );
    return;
  }

  if (entrada.tipo !== 'botao' || !entrada.id.startsWith('remarcar_slot_')) {
    await enviarMensagemTexto(
      telefone,
      'Por favor, escolha um dos horários enviados, ou toque em Voltar.',
    );
    return;
  }

  const novaDataHoraIso = entrada.id.slice('remarcar_slot_'.length);
  const novaData = new Date(novaDataHoraIso);
  if (Number.isNaN(novaData.getTime())) {
    await enviarMensagemTexto(
      telefone,
      'Por favor, escolha um dos horários enviados, ou toque em Voltar.',
    );
    return;
  }

  const agendamentoId = contexto?.agendamentoId as number;
  const servicoId = contexto?.servicoId as number;
  const duracaoMinutos = contexto?.duracaoMinutos as number;

  await enviarMensagemBotoes({
    telefone,
    corpo: `Remarcar para ${formatarDataHora(new Date(novaDataHoraIso))}?`,
    botoes: [
      { id: 'confirmar_remarcacao', titulo: 'Confirmar' },
      { id: 'abortar_remarcacao', titulo: 'Escolher outro' },
    ],
  });

  await atualizarEstado(telefone, 'fluxo_remarcar_confirmando', {
    agendamentoId,
    servicoId,
    duracaoMinutos,
    novaDataHora: novaDataHoraIso,
    data: dataValidaDoContexto(contexto?.data) ?? formatarDataYYYYMMDD(novaData),
    deslocamentoDatas: Number(contexto?.deslocamentoDatas ?? 0),
  });
}

async function processarConfirmacaoRemarcacao(
  telefone: string,
  entrada: Entrada,
  contexto: Record<string, unknown> | null,
) {
  const agendamentoId = contexto?.agendamentoId as number;
  const servicoId = contexto?.servicoId as number;
  const duracaoMinutos = contexto?.duracaoMinutos as number;
  const novaDataHoraIso = contexto?.novaDataHora as string;

  if (entrada.tipo === 'botao' && entrada.id === 'abortar_remarcacao') {
    await exibirHorariosRemarcarDaData(
      telefone,
      agendamentoId,
      servicoId,
      duracaoMinutos,
      dataValidaDoContexto(contexto?.data) ?? formatarDataYYYYMMDD(new Date()),
    );
    return;
  }

  if (entrada.tipo !== 'botao' || entrada.id !== 'confirmar_remarcacao') {
    await enviarMensagemTexto(telefone, 'Por favor, toque em Confirmar ou Escolher outro.');
    return;
  }

  const novaDataHora = new Date(novaDataHoraIso);
  try {
    await reagendarAgendamento(agendamentoId, novaDataHora);
  } catch (error) {
    if (error instanceof AppError) {
      // horário ocupado por concorrência, ou caiu abaixo da antecedência mínima
      await enviarMensagemTexto(telefone, error.message);
      await iniciarFluxoRemarcar(telefone, agendamentoId);
      return;
    }
    throw error;
  }

  await atualizarEstado(telefone, 'menu');
  await enviarMensagemTexto(
    telefone,
    `Agendamento remarcado para ${formatarDataHora(novaDataHora)}. ✅`,
  );
  await enviarMenu(telefone);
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

    await atualizarEstado(telefone, 'menu');
    await enviarMensagemTexto(
      telefone,
      `Presença confirmada para ${formatarDataHora(new Date(agendamento.data_hora))}! Te esperamos lá. ✅`,
    );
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
