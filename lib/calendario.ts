// Utilitários puros de calendário em America/Sao_Paulo (sem imports de servidor).

const FUSO_BRASILIA = 'America/Sao_Paulo';

export const DIAS_SEMANA_CURTOS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'] as const;

export const MESES_NOMES = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro',
] as const;

export const TODOS_STATUS_CALENDARIO = [
  'agendado',
  'confirmado',
  'completo',
  'nao_compareceu',
  'cancelado',
] as const;

export type StatusAgendamentoCalendario = (typeof TODOS_STATUS_CALENDARIO)[number];
export type FiltrosStatusCalendario = Record<StatusAgendamentoCalendario, boolean>;

export function criarFiltrosStatusPadrao(): FiltrosStatusCalendario {
  return {
    agendado: true,
    confirmado: true,
    completo: true,
    nao_compareceu: true,
    cancelado: true,
  };
}

export function serializarFiltrosStatus(filtros: FiltrosStatusCalendario): string {
  const ativos = TODOS_STATUS_CALENDARIO.filter((status) => filtros[status]);
  return ativos.length > 0 ? ativos.join(',') : 'nenhum';
}

export function parsearFiltrosStatus(
  valorBruto: string | null | undefined,
): FiltrosStatusCalendario {
  if (!valorBruto) return criarFiltrosStatusPadrao();
  if (valorBruto === 'nenhum') {
    return {
      agendado: false,
      confirmado: false,
      completo: false,
      nao_compareceu: false,
      cancelado: false,
    };
  }
  const conjunto = new Set(valorBruto.split(','));
  const algumValido = TODOS_STATUS_CALENDARIO.some((status) => conjunto.has(status));
  if (!algumValido) return criarFiltrosStatusPadrao();

  return {
    agendado: conjunto.has('agendado'),
    confirmado: conjunto.has('confirmado'),
    completo: conjunto.has('completo'),
    nao_compareceu: conjunto.has('nao_compareceu'),
    cancelado: conjunto.has('cancelado'),
  };
}

export type DiaGradeCalendario = {
  data: string; // YYYY-MM-DD
  diaNumero: number;
  mesAtual: boolean;
};

export type IntervaloCalendario = {
  inicio: string;
  fim: string;
  dias: DiaGradeCalendario[];
};

export type DataHoraBRT = {
  data: string; // YYYY-MM-DD
  hora: string; // HH:mm
  minutosDoDia: number; // 0..1439
};

export type BlocoPosicionavel = {
  id: number;
  minutosInicio: number;
  duracaoMinutos: number;
};

export type PosicaoBlocoSemana = {
  id: number;
  coluna: number;
  totalColunas: number;
};

export type BlocoSemanaEntrada = {
  id: number;
  minutosInicio: number;
  duracaoMinutos: number;
  cancelado: boolean;
};

export type LayoutBlocoSemana = {
  id: number;
  topPx: number;
  heightPx: number;
  coluna: number;
  totalColunas: number;
  substituido: boolean;
};

export function ordenarItensCalendarioDia<
  T extends { minutosInicio: number; status: StatusAgendamentoCalendario; id: number },
>(itens: T[]): T[] {
  return [...itens].sort((a, b) => {
    if (a.minutosInicio !== b.minutosInicio) return a.minutosInicio - b.minutosInicio;
    const aCancelado = a.status === 'cancelado' ? 0 : 1;
    const bCancelado = b.status === 'cancelado' ? 0 : 1;
    if (aCancelado !== bCancelado) return aCancelado - bCancelado;
    return a.id - b.id;
  });
}

export function obterIdsCanceladosSubstituidos(
  itensDia: {
    id: number;
    minutosInicio: number;
    duracaoMinutos: number;
    status: StatusAgendamentoCalendario;
  }[],
): Set<number> {
  const ativos = itensDia.filter((item) => item.status !== 'cancelado');
  const substituidos = new Set<number>();

  for (const item of itensDia) {
    if (item.status !== 'cancelado') continue;
    const foiSubstituido = ativos.some(
      (a) =>
        a.minutosInicio === item.minutosInicio ||
        (a.minutosInicio <= item.minutosInicio &&
          a.minutosInicio + Math.max(a.duracaoMinutos, 20) > item.minutosInicio),
    );
    if (foiSubstituido) {
      substituidos.add(item.id);
    }
  }

  return substituidos;
}

function parsearYYYYMMDD(dataStr: string): { ano: number; mes: number; dia: number } {
  const [ano, mes, dia] = dataStr.split('-').map(Number);
  return { ano, mes, dia };
}

function formatarPartesYYYYMMDD(ano: number, mes: number, dia: number): string {
  return `${String(ano).padStart(4, '0')}-${String(mes).padStart(2, '0')}-${String(dia).padStart(2, '0')}`;
}

function paraDataUTC(dataStr: string): Date {
  const { ano, mes, dia } = parsearYYYYMMDD(dataStr);
  return new Date(Date.UTC(ano, mes - 1, dia, 12, 0, 0));
}

export function obterHojeYYYYMMDD(agora: Date = new Date()): string {
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone: FUSO_BRASILIA,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(agora);
}

export function adicionarDiasYYYYMMDD(dataStr: string, dias: number): string {
  const d = paraDataUTC(dataStr);
  d.setUTCDate(d.getUTCDate() + dias);
  return formatarPartesYYYYMMDD(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
}

export function adicionarMesesYYYYMMDD(dataStr: string, meses: number): string {
  const { ano, mes, dia } = parsearYYYYMMDD(dataStr);
  const primeiroAlvo = new Date(Date.UTC(ano, mes - 1 + meses, 1, 12, 0, 0));
  const ultimoDiaAlvo = new Date(
    Date.UTC(primeiroAlvo.getUTCFullYear(), primeiroAlvo.getUTCMonth() + 1, 0, 12, 0, 0),
  ).getUTCDate();
  const diaAjustado = Math.min(dia, ultimoDiaAlvo);
  return formatarPartesYYYYMMDD(
    primeiroAlvo.getUTCFullYear(),
    primeiroAlvo.getUTCMonth() + 1,
    diaAjustado,
  );
}

export function obterDiaSemana(dataStr: string): number {
  return paraDataUTC(dataStr).getUTCDay();
}

export function gerarGradeMes(dataReferenciaStr: string): IntervaloCalendario {
  const { ano, mes } = parsearYYYYMMDD(dataReferenciaStr);
  const primeiroDiaStr = formatarPartesYYYYMMDD(ano, mes, 1);
  const ultimoDiaNumero = new Date(Date.UTC(ano, mes, 0, 12, 0, 0)).getUTCDate();
  const diaSemanaInicio = obterDiaSemana(primeiroDiaStr);

  const totalCelulas = diaSemanaInicio + ultimoDiaNumero <= 35 ? 35 : 42;
  const inicioGrade = adicionarDiasYYYYMMDD(primeiroDiaStr, -diaSemanaInicio);
  const mesPrefixo = primeiroDiaStr.slice(0, 7);

  const dias: DiaGradeCalendario[] = [];
  for (let i = 0; i < totalCelulas; i += 1) {
    const data = adicionarDiasYYYYMMDD(inicioGrade, i);
    dias.push({
      data,
      diaNumero: Number(data.slice(8, 10)),
      mesAtual: data.startsWith(mesPrefixo),
    });
  }

  return {
    inicio: dias[0].data,
    fim: dias[dias.length - 1].data,
    dias,
  };
}

export function gerarSemana(dataReferenciaStr: string): IntervaloCalendario {
  const diaSemana = obterDiaSemana(dataReferenciaStr);
  const inicioSemana = adicionarDiasYYYYMMDD(dataReferenciaStr, -diaSemana);
  const mesPrefixo = dataReferenciaStr.slice(0, 7);

  const dias: DiaGradeCalendario[] = [];
  for (let i = 0; i < 7; i += 1) {
    const data = adicionarDiasYYYYMMDD(inicioSemana, i);
    dias.push({
      data,
      diaNumero: Number(data.slice(8, 10)),
      mesAtual: data.startsWith(mesPrefixo),
    });
  }

  return {
    inicio: dias[0].data,
    fim: dias[6].data,
    dias,
  };
}

export function gerarProximos7Dias(dataInicioStr: string): IntervaloCalendario {
  const mesPrefixo = dataInicioStr.slice(0, 7);

  const dias: DiaGradeCalendario[] = [];
  for (let i = 0; i < 7; i += 1) {
    const data = adicionarDiasYYYYMMDD(dataInicioStr, i);
    dias.push({
      data,
      diaNumero: Number(data.slice(8, 10)),
      mesAtual: data.startsWith(mesPrefixo),
    });
  }

  return {
    inicio: dias[0].data,
    fim: dias[6].data,
    dias,
  };
}

export function extrairDataHoraBRT(iso: string): DataHoraBRT {
  const partes = new Intl.DateTimeFormat('en-CA', {
    timeZone: FUSO_BRASILIA,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(new Date(iso));

  const obter = (tipo: Intl.DateTimeFormatPartTypes) =>
    partes.find((p) => p.type === tipo)?.value ?? '00';

  const horaStr = obter('hour') === '24' ? '00' : obter('hour');
  const minutoStr = obter('minute');
  const horaNum = Number(horaStr);
  const minutoNum = Number(minutoStr);

  return {
    data: `${obter('year')}-${obter('month')}-${obter('day')}`,
    hora: `${horaStr}:${minutoStr}`,
    minutosDoDia: horaNum * 60 + minutoNum,
  };
}

export type SegmentoDiaAgendamento = {
  dataBRT: string;
  horaBRT: string;
  horaFimBRT: string;
  minutosInicio: number;
  duracaoNoDiaMinutos: number;
  cruzaMeiaNoite: boolean;
  ehContinuacao: boolean;
};

/**
 * Divide um agendamento ativo que ultrapassa estritamente 00:00 (America/Sao_Paulo)
 * em dois segmentos visuais (dia de início e continuação no dia seguinte),
 * usando apenas `data_hora + duracao_minutos` (sem somar `intervalo_minutos`).
 */
export function expandirAgendamentoPorDiaBRT(agendamento: {
  data_hora: string;
  duracao_minutos: number;
  status: StatusAgendamentoCalendario;
}): SegmentoDiaAgendamento[] {
  const inicioMs = new Date(agendamento.data_hora).getTime();
  const duracao = Math.max(0, agendamento.duracao_minutos);
  const inicioBRT = extrairDataHoraBRT(agendamento.data_hora);
  const fimBRT = extrairDataHoraBRT(new Date(inicioMs + duracao * 60_000).toISOString());

  const ehAtivo = agendamento.status === 'agendado' || agendamento.status === 'confirmado';
  const cruzaMeiaNoite = ehAtivo && fimBRT.data > inicioBRT.data && fimBRT.minutosDoDia > 0;

  const segmentoInicial: SegmentoDiaAgendamento = {
    dataBRT: inicioBRT.data,
    horaBRT: inicioBRT.hora,
    horaFimBRT: fimBRT.hora,
    minutosInicio: inicioBRT.minutosDoDia,
    duracaoNoDiaMinutos: cruzaMeiaNoite ? Math.max(1, 1440 - inicioBRT.minutosDoDia) : duracao,
    cruzaMeiaNoite,
    ehContinuacao: false,
  };

  if (!cruzaMeiaNoite) {
    return [segmentoInicial];
  }

  return [
    segmentoInicial,
    {
      dataBRT: adicionarDiasYYYYMMDD(inicioBRT.data, 1),
      horaBRT: '00:00',
      horaFimBRT: fimBRT.hora,
      minutosInicio: 0,
      duracaoNoDiaMinutos: fimBRT.minutosDoDia,
      cruzaMeiaNoite: true,
      ehContinuacao: true,
    },
  ];
}

export function formatarDataCurtaDDMMYYYY(dataYYYYMMDD: string): string {
  const [ano, mes, dia] = dataYYYYMMDD.split('-');
  if (!ano || !mes || !dia) return dataYYYYMMDD;
  return `${dia}/${mes}/${ano}`;
}

export function normalizarIntervaloDatas(a: string, b: string): { inicio: string; fim: string } {
  return a <= b ? { inicio: a, fim: b } : { inicio: b, fim: a };
}

export function bloquearSobrepoePeriodoBRT(
  inicioIso: string,
  fimIso: string,
  dataInicioYYYYMMDD: string,
  dataFimYYYYMMDD: string,
): boolean {
  const [inicioPeriodo, fimPeriodo] =
    dataFimYYYYMMDD < dataInicioYYYYMMDD
      ? [dataFimYYYYMMDD, dataInicioYYYYMMDD]
      : [dataInicioYYYYMMDD, dataFimYYYYMMDD];
  const inicioPeriodoMs = new Date(`${inicioPeriodo}T00:00:00-03:00`).getTime();
  const fimDiaBaseMs = new Date(`${fimPeriodo}T00:00:00-03:00`).getTime();
  if (Number.isNaN(inicioPeriodoMs) || Number.isNaN(fimDiaBaseMs)) return false;
  const fimPeriodoExclusivoMs = fimDiaBaseMs + 24 * 60 * 60 * 1000;
  const inicioBloqueioMs = new Date(inicioIso).getTime();
  const fimBloqueioMs = new Date(fimIso).getTime();
  if (Number.isNaN(inicioBloqueioMs) || Number.isNaN(fimBloqueioMs)) return false;
  return inicioBloqueioMs < fimPeriodoExclusivoMs && fimBloqueioMs > inicioPeriodoMs;
}

export function bloquearSobrepoeDiaBRT(
  inicioIso: string,
  fimIso: string,
  diaYYYYMMDD: string,
): boolean {
  return bloquearSobrepoePeriodoBRT(inicioIso, fimIso, diaYYYYMMDD, diaYYYYMMDD);
}

export type ResultadoIntervaloBloqueio =
  { ok: true; inicio: string; fim: string } | { ok: false; erro: string };

export function montarIntervaloBloqueioBRT(input: {
  dataInicio: string;
  dataFim: string;
  diaInteiro: boolean;
  horaInicio: string;
  horaFim: string;
}): ResultadoIntervaloBloqueio {
  const { dataInicio, dataFim, diaInteiro, horaInicio, horaFim } = input;
  const formatoData = /^\d{4}-\d{2}-\d{2}$/;

  if (
    !formatoData.test(dataInicio) ||
    !formatoData.test(dataFim) ||
    Number.isNaN(new Date(`${dataInicio}T00:00:00-03:00`).getTime()) ||
    Number.isNaN(new Date(`${dataFim}T00:00:00-03:00`).getTime()) ||
    dataInicio > dataFim
  ) {
    return { ok: false, erro: 'Período de bloqueio inválido.' };
  }

  if (diaInteiro) {
    return {
      ok: true,
      inicio: `${dataInicio}T00:00:00-03:00`,
      fim: `${dataFim}T23:59:00-03:00`,
    };
  }

  const formatoHora = /^([01]\d|2[0-3]):[0-5]\d$/;
  if (!formatoHora.test(horaInicio) || !formatoHora.test(horaFim)) {
    return { ok: false, erro: 'Informe os horários de início e fim.' };
  }

  if (dataInicio === dataFim && horaInicio >= horaFim) {
    return { ok: false, erro: 'O horário inicial precisa ser anterior ao horário final.' };
  }

  return {
    ok: true,
    inicio: `${dataInicio}T${horaInicio}:00-03:00`,
    fim: `${dataFim}T${horaFim}:00-03:00`,
  };
}

export function agendamentoConflitaComBloqueio(
  agendamento: {
    data_hora: string;
    duracao_minutos: number;
    profissional_id: number;
    status: StatusAgendamentoCalendario;
  },
  bloqueios: { profissional_id: number; inicio: string; fim: string }[],
): boolean {
  if (agendamento.status !== 'agendado' && agendamento.status !== 'confirmado') {
    return false;
  }

  const inicioAgMs = new Date(agendamento.data_hora).getTime();
  if (Number.isNaN(inicioAgMs)) return false;
  const fimAgMs = inicioAgMs + Math.max(0, agendamento.duracao_minutos) * 60_000;

  return bloqueios.some((b) => {
    if (b.profissional_id !== agendamento.profissional_id) return false;
    const inicioBloqueioMs = new Date(b.inicio).getTime();
    const fimBloqueioMs = new Date(b.fim).getTime();
    if (Number.isNaN(inicioBloqueioMs) || Number.isNaN(fimBloqueioMs)) return false;
    return inicioAgMs < fimBloqueioMs && fimAgMs > inicioBloqueioMs;
  });
}

function capitalizar(texto: string): string {
  if (!texto) return texto;
  return texto.charAt(0).toUpperCase() + texto.slice(1);
}

export function formatarTituloMes(dataStr: string): string {
  const data = paraDataUTC(dataStr);
  const mes = new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'UTC',
    month: 'long',
  }).format(data);
  const ano = data.getUTCFullYear();
  return `${capitalizar(mes)} ${ano}`;
}

export function formatarTituloSemana(inicio: string, fim: string): string {
  const dInicio = paraDataUTC(inicio);
  const dFim = paraDataUTC(fim);
  const mesmoMes =
    dInicio.getUTCFullYear() === dFim.getUTCFullYear() &&
    dInicio.getUTCMonth() === dFim.getUTCMonth();
  const mesmoAno = dInicio.getUTCFullYear() === dFim.getUTCFullYear();

  const fmtMesCurto = new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'UTC',
    month: 'short',
  });

  const diaInicio = dInicio.getUTCDate();
  const diaFim = dFim.getUTCDate();
  const mesInicio = fmtMesCurto.format(dInicio);
  const mesFim = fmtMesCurto.format(dFim);
  const anoFim = dFim.getUTCFullYear();

  if (mesmoMes) {
    return `${diaInicio} – ${diaFim} ${mesFim} ${anoFim}`;
  }
  if (mesmoAno) {
    return `${diaInicio} ${mesInicio} – ${diaFim} ${mesFim} ${anoFim}`;
  }
  return `${diaInicio} ${mesInicio} ${dInicio.getUTCFullYear()} – ${diaFim} ${mesFim} ${anoFim}`;
}

export function formatarCabecalhoDia(dataStr: string): string {
  const data = paraDataUTC(dataStr);
  const formatado = new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'UTC',
    weekday: 'long',
    day: 'numeric',
    month: 'short',
  }).format(data);
  return capitalizar(formatado);
}

export function calcularIntervaloHoras(
  itens: { minutosInicio: number; duracaoMinutos: number }[],
  padraoInicio = 8,
  padraoFim = 20,
): { horaInicio: number; horaFim: number } {
  let horaInicio = padraoInicio;
  let horaFim = padraoFim;

  for (const item of itens) {
    const inicioHora = Math.floor(item.minutosInicio / 60);
    const fimHora = Math.ceil((item.minutosInicio + Math.max(item.duracaoMinutos, 15)) / 60);
    if (inicioHora < horaInicio) horaInicio = inicioHora;
    if (fimHora > horaFim) horaFim = fimHora;
  }

  return {
    horaInicio: Math.max(0, horaInicio),
    horaFim: Math.min(24, Math.max(horaInicio + 1, horaFim)),
  };
}

// Distribui blocos sobrepostos no mesmo dia em colunas lado a lado para evitar sobreposição visual.
export function calcularColunasDia(blocos: BlocoPosicionavel[]): Map<number, PosicaoBlocoSemana> {
  const resultado = new Map<number, PosicaoBlocoSemana>();
  if (blocos.length === 0) return resultado;

  const ordenados = [...blocos].sort((a, b) => {
    if (a.minutosInicio !== b.minutosInicio) return a.minutosInicio - b.minutosInicio;
    return b.duracaoMinutos - a.duracaoMinutos;
  });

  // Agrupa em clusters de sobreposição transitiva
  let grupoAtual: BlocoPosicionavel[] = [];
  let fimGrupoAtual = -1;

  const processarGrupo = (grupo: BlocoPosicionavel[]) => {
    const finsPorColuna: number[] = [];
    const alocacoes: { id: number; coluna: number }[] = [];

    for (const bloco of grupo) {
      const fimBloco = bloco.minutosInicio + Math.max(bloco.duracaoMinutos, 20);
      let colunaEncontrada = finsPorColuna.findIndex((fim) => fim <= bloco.minutosInicio);
      if (colunaEncontrada === -1) {
        colunaEncontrada = finsPorColuna.length;
        finsPorColuna.push(fimBloco);
      } else {
        finsPorColuna[colunaEncontrada] = fimBloco;
      }
      alocacoes.push({ id: bloco.id, coluna: colunaEncontrada });
    }

    const totalColunas = Math.max(1, finsPorColuna.length);
    for (const aloc of alocacoes) {
      resultado.set(aloc.id, { id: aloc.id, coluna: aloc.coluna, totalColunas });
    }
  };

  for (const bloco of ordenados) {
    const fimBloco = bloco.minutosInicio + Math.max(bloco.duracaoMinutos, 20);
    if (grupoAtual.length === 0) {
      grupoAtual = [bloco];
      fimGrupoAtual = fimBloco;
    } else if (bloco.minutosInicio < fimGrupoAtual) {
      grupoAtual.push(bloco);
      if (fimBloco > fimGrupoAtual) fimGrupoAtual = fimBloco;
    } else {
      processarGrupo(grupoAtual);
      grupoAtual = [bloco];
      fimGrupoAtual = fimBloco;
    }
  }

  if (grupoAtual.length > 0) {
    processarGrupo(grupoAtual);
  }

  return resultado;
}

const ALTURA_CANCELADO_SUBSTITUIDO_PX = 22;
const ESPACO_EMPILHADO_PX = 2;

// Posiciona blocos na grade horária semanal em ordem cronológica:
// quando um agendamento substitui um cancelamento no mesmo horário, o(s) cancelado(s)
// aparecem em faixas compactas logo acima e o agendamento substituto fica logo abaixo,
// sem comprimir a largura.
export function calcularLayoutBlocosSemana(
  blocos: BlocoSemanaEntrada[],
  opcoes: { horaInicio: number; alturaHoraPx: number; alturaMinimaPx?: number },
): Map<number, LayoutBlocoSemana> {
  const { horaInicio, alturaHoraPx, alturaMinimaPx = 26 } = opcoes;
  const resultado = new Map<number, LayoutBlocoSemana>();
  if (blocos.length === 0) return resultado;

  const naoCancelados = blocos.filter((b) => !b.cancelado);
  const cancelados = blocos
    .filter((b) => b.cancelado)
    .sort((a, b) =>
      a.minutosInicio !== b.minutosInicio ? a.minutosInicio - b.minutosInicio : a.id - b.id,
    );

  const colunasAtivos = calcularColunasDia(naoCancelados);
  const deslocamentoTopoAtivo = new Map<number, number>();
  const fundoPorHorarioLivre = new Map<number, number>();
  const fundoCanceladosPorGrupo = new Map<string, number>();

  // 1) Posiciona cancelamentos primeiro: se houver substituto no mesmo horário,
  // ocupa faixa compacta no topo do horário e empurra o substituto logo abaixo.
  for (const bloco of cancelados) {
    const topNatural = ((bloco.minutosInicio - horaInicio * 60) / 60) * alturaHoraPx;
    const heightNatural = Math.max(alturaMinimaPx, (bloco.duracaoMinutos / 60) * alturaHoraPx - 2);

    const mesmosHorarios = naoCancelados.filter((a) => a.minutosInicio === bloco.minutosInicio);
    const sobrepostos =
      mesmosHorarios.length > 0
        ? mesmosHorarios
        : naoCancelados.filter(
            (a) =>
              a.minutosInicio <= bloco.minutosInicio &&
              a.minutosInicio + Math.max(a.duracaoMinutos, 20) > bloco.minutosInicio,
          );

    if (sobrepostos.length > 0) {
      const ancoraUnica = sobrepostos.length === 1 ? sobrepostos[0] : null;
      const posAncora = ancoraUnica ? colunasAtivos.get(ancoraUnica.id) : undefined;
      const coluna = posAncora?.coluna ?? 0;
      const totalColunas = posAncora?.totalColunas ?? 1;
      const chaveGrupo = `${bloco.minutosInicio}:${coluna}:${totalColunas}`;

      const topPx = fundoCanceladosPorGrupo.has(chaveGrupo)
        ? fundoCanceladosPorGrupo.get(chaveGrupo)! + ESPACO_EMPILHADO_PX
        : topNatural;
      const heightPx = ALTURA_CANCELADO_SUBSTITUIDO_PX;
      const fundo = topPx + heightPx;
      fundoCanceladosPorGrupo.set(chaveGrupo, fundo);

      resultado.set(bloco.id, {
        id: bloco.id,
        topPx,
        heightPx,
        coluna,
        totalColunas,
        substituido: true,
      });

      // Empurra os agendamentos do mesmo horário para logo abaixo da faixa de cancelamento
      for (const ativo of mesmosHorarios) {
        const atual = deslocamentoTopoAtivo.get(ativo.id) ?? 0;
        const novoTopo = fundo + ESPACO_EMPILHADO_PX;
        if (novoTopo > atual) {
          deslocamentoTopoAtivo.set(ativo.id, novoTopo);
        }
      }
    } else {
      const fundoAnterior = fundoPorHorarioLivre.get(bloco.minutosInicio);
      if (fundoAnterior !== undefined) {
        const topPx = fundoAnterior + ESPACO_EMPILHADO_PX;
        const heightPx = ALTURA_CANCELADO_SUBSTITUIDO_PX;
        fundoPorHorarioLivre.set(bloco.minutosInicio, topPx + heightPx);

        resultado.set(bloco.id, {
          id: bloco.id,
          topPx,
          heightPx,
          coluna: 0,
          totalColunas: 1,
          substituido: false,
        });
      } else {
        fundoPorHorarioLivre.set(bloco.minutosInicio, topNatural + heightNatural);
        resultado.set(bloco.id, {
          id: bloco.id,
          topPx: topNatural,
          heightPx: heightNatural,
          coluna: 0,
          totalColunas: 1,
          substituido: false,
        });
      }
    }
  }

  // 2) Posiciona agendamentos ativos (imediatamente abaixo dos cancelados do mesmo horário)
  for (const bloco of naoCancelados) {
    const topNatural = ((bloco.minutosInicio - horaInicio * 60) / 60) * alturaHoraPx;
    const topPx = deslocamentoTopoAtivo.get(bloco.id) ?? topNatural;
    const heightPx = Math.max(alturaMinimaPx, (bloco.duracaoMinutos / 60) * alturaHoraPx - 2);
    const pos = colunasAtivos.get(bloco.id);

    resultado.set(bloco.id, {
      id: bloco.id,
      topPx,
      heightPx,
      coluna: pos?.coluna ?? 0,
      totalColunas: pos?.totalColunas ?? 1,
      substituido: false,
    });
  }

  return resultado;
}
