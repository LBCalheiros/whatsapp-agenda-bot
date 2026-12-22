import { formatarDataDDMMYYYY, paraHorarioLocal } from '@/infra/data';
import { AbaXlsx, CelulaXlsx, gerarXlsx } from '@/infra/xlsx';
import { ROTULOS_MEIO_PAGAMENTO, type MeioPagamento } from '@/lib/pagamento';
import type { AgendamentoParaPlanilha } from '@/models/agendamento/consultas';

const ROTULOS_STATUS: Record<AgendamentoParaPlanilha['status'], string> = {
  completo: 'Concluído',
  confirmado: 'Confirmado',
  agendado: 'Agendado',
  cancelado: 'Cancelado',
  nao_compareceu: 'Não compareceu',
};

const DIAS_SEMANA = [
  'Domingo',
  'Segunda-feira',
  'Terça-feira',
  'Quarta-feira',
  'Quinta-feira',
  'Sexta-feira',
  'Sábado',
];

function formatarHoraBRT(data: Date): string {
  const local = paraHorarioLocal(data);
  const hh = String(local.getUTCHours()).padStart(2, '0');
  const mm = String(local.getUTCMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

function formatarDataHoraBRTCompleta(data: Date): string {
  return `${formatarDataDDMMYYYY(data)} ${formatarHoraBRT(data)}`;
}

function formatarDiaSemanaBRT(data: Date): string {
  return DIAS_SEMANA[paraHorarioLocal(data).getUTCDay()];
}

function formatarTelefoneLegivel(telefone: string): string {
  const digitos = telefone.replace(/\D/g, '');
  if (/^55\d{11}$/.test(digitos)) {
    return `+55 (${digitos.slice(2, 4)}) ${digitos.slice(4, 9)}-${digitos.slice(9)}`;
  }
  if (/^55\d{10}$/.test(digitos)) {
    return `+55 (${digitos.slice(2, 4)}) ${digitos.slice(4, 8)}-${digitos.slice(8)}`;
  }
  return digitos.length > 0 ? `+${digitos}` : telefone;
}

function converterPreco(preco: string | null): number | null {
  if (preco === null) return null;
  const valor = Number(preco);
  return Number.isFinite(valor) ? valor : null;
}

function arredondarCentavos(valor: number): number {
  return Math.round(valor * 100) / 100;
}

type AgregadoGrupo = {
  nome: string;
  total: number;
  concluidos: number;
  cancelados: number;
  faltas: number;
  receitaConcluida: number;
};

function agregarPorChave(
  agendamentos: AgendamentoParaPlanilha[],
  obterChave: (a: AgendamentoParaPlanilha) => { id: number; nome: string },
): AgregadoGrupo[] {
  const mapa = new Map<number, AgregadoGrupo>();

  for (const a of agendamentos) {
    const { id, nome } = obterChave(a);
    let grupo = mapa.get(id);
    if (!grupo) {
      grupo = {
        nome,
        total: 0,
        concluidos: 0,
        cancelados: 0,
        faltas: 0,
        receitaConcluida: 0,
      };
      mapa.set(id, grupo);
    }

    grupo.total += 1;
    if (a.status === 'completo') {
      grupo.concluidos += 1;
      const preco = converterPreco(a.preco);
      if (preco !== null) grupo.receitaConcluida += preco;
    } else if (a.status === 'cancelado') {
      grupo.cancelados += 1;
    } else if (a.status === 'nao_compareceu') {
      grupo.faltas += 1;
    }
  }

  return Array.from(mapa.values())
    .map((g) => ({ ...g, receitaConcluida: arredondarCentavos(g.receitaConcluida) }))
    .sort((a, b) => {
      if (b.receitaConcluida !== a.receitaConcluida) return b.receitaConcluida - a.receitaConcluida;
      if (b.total !== a.total) return b.total - a.total;
      return a.nome.localeCompare(b.nome, 'pt-BR');
    });
}

function montarSecaoAgregada(
  titulo: string,
  rotuloPrimeiraColuna: string,
  grupos: AgregadoGrupo[],
  receitaTotal: number,
): CelulaXlsx[][] {
  const linhas: CelulaXlsx[][] = [
    [{ tipo: 'texto', valor: titulo, estilo: 'titulo' }],
    [
      { tipo: 'texto', valor: rotuloPrimeiraColuna, estilo: 'cabecalho' },
      { tipo: 'texto', valor: 'Total', estilo: 'cabecalho' },
      { tipo: 'texto', valor: 'Concluídos', estilo: 'cabecalho' },
      { tipo: 'texto', valor: 'Cancelados', estilo: 'cabecalho' },
      { tipo: 'texto', valor: 'Faltas', estilo: 'cabecalho' },
      { tipo: 'texto', valor: 'Receita concluída', estilo: 'cabecalho' },
      { tipo: 'texto', valor: '% da receita', estilo: 'cabecalho' },
    ],
  ];

  if (grupos.length === 0) {
    linhas.push([
      { tipo: 'texto', valor: 'Nenhum agendamento no período.', estilo: 'texto' },
      { tipo: 'vazio', estilo: 'texto' },
      { tipo: 'vazio', estilo: 'texto' },
      { tipo: 'vazio', estilo: 'texto' },
      { tipo: 'vazio', estilo: 'texto' },
      { tipo: 'vazio', estilo: 'texto' },
      { tipo: 'vazio', estilo: 'texto' },
    ]);
    return linhas;
  }

  let somaTotal = 0;
  let somaConcluidos = 0;
  let somaCancelados = 0;
  let somaFaltas = 0;
  let somaReceita = 0;

  grupos.forEach((grupo, idx) => {
    const zebra = idx % 2 === 1;
    const percentual = receitaTotal > 0 ? grupo.receitaConcluida / receitaTotal : 0;

    somaTotal += grupo.total;
    somaConcluidos += grupo.concluidos;
    somaCancelados += grupo.cancelados;
    somaFaltas += grupo.faltas;
    somaReceita += grupo.receitaConcluida;

    linhas.push([
      { tipo: 'texto', valor: grupo.nome, estilo: zebra ? 'textoZebra' : 'texto' },
      { tipo: 'inteiro', valor: grupo.total, estilo: zebra ? 'inteiroZebra' : 'inteiro' },
      { tipo: 'inteiro', valor: grupo.concluidos, estilo: zebra ? 'inteiroZebra' : 'inteiro' },
      { tipo: 'inteiro', valor: grupo.cancelados, estilo: zebra ? 'inteiroZebra' : 'inteiro' },
      { tipo: 'inteiro', valor: grupo.faltas, estilo: zebra ? 'inteiroZebra' : 'inteiro' },
      { tipo: 'moeda', valor: grupo.receitaConcluida, estilo: zebra ? 'moedaZebra' : 'moeda' },
      {
        tipo: 'percentual',
        valor: percentual,
        estilo: zebra ? 'percentualZebra' : 'percentual',
      },
    ]);
  });

  linhas.push([
    { tipo: 'texto', valor: 'Total', estilo: 'totalTexto' },
    { tipo: 'inteiro', valor: somaTotal, estilo: 'totalInteiro' },
    { tipo: 'inteiro', valor: somaConcluidos, estilo: 'totalInteiro' },
    { tipo: 'inteiro', valor: somaCancelados, estilo: 'totalInteiro' },
    { tipo: 'inteiro', valor: somaFaltas, estilo: 'totalInteiro' },
    { tipo: 'moeda', valor: arredondarCentavos(somaReceita), estilo: 'totalMoeda' },
    {
      tipo: 'percentual',
      valor: receitaTotal > 0 ? somaReceita / receitaTotal : 0,
      estilo: 'totalPercentual',
    },
  ]);

  return linhas;
}

type ChaveMeioPagamento = MeioPagamento | 'nao_informado';

type AgregadoMeioPagamento = {
  nome: string;
  concluidos: number;
  receitaConcluida: number;
};

function agregarPorMeioPagamento(agendamentos: AgendamentoParaPlanilha[]): AgregadoMeioPagamento[] {
  const mapa = new Map<ChaveMeioPagamento, AgregadoMeioPagamento>();

  for (const a of agendamentos) {
    if (a.status !== 'completo') continue;

    const chave: ChaveMeioPagamento = a.meio_pagamento ?? 'nao_informado';
    const nome = a.meio_pagamento ? ROTULOS_MEIO_PAGAMENTO[a.meio_pagamento] : 'Não informado';
    let grupo = mapa.get(chave);
    if (!grupo) {
      grupo = {
        nome,
        concluidos: 0,
        receitaConcluida: 0,
      };
      mapa.set(chave, grupo);
    }

    grupo.concluidos += 1;
    const preco = converterPreco(a.preco);
    if (preco !== null) grupo.receitaConcluida += preco;
  }

  return Array.from(mapa.values())
    .map((g) => ({ ...g, receitaConcluida: arredondarCentavos(g.receitaConcluida) }))
    .sort((a, b) => {
      if (b.receitaConcluida !== a.receitaConcluida) return b.receitaConcluida - a.receitaConcluida;
      if (b.concluidos !== a.concluidos) return b.concluidos - a.concluidos;
      return a.nome.localeCompare(b.nome, 'pt-BR');
    });
}

function montarSecaoMeioPagamento(
  grupos: AgregadoMeioPagamento[],
  receitaTotal: number,
): CelulaXlsx[][] {
  const linhas: CelulaXlsx[][] = [
    [{ tipo: 'texto', valor: 'Por meio de pagamento', estilo: 'titulo' }],
    [
      { tipo: 'texto', valor: 'Meio de pagamento', estilo: 'cabecalho' },
      { tipo: 'texto', valor: 'Concluídos', estilo: 'cabecalho' },
      { tipo: 'texto', valor: 'Receita concluída', estilo: 'cabecalho' },
      { tipo: 'texto', valor: '% da receita', estilo: 'cabecalho' },
    ],
  ];

  if (grupos.length === 0) {
    linhas.push([
      { tipo: 'texto', valor: 'Nenhum agendamento concluído no período.', estilo: 'texto' },
      { tipo: 'vazio', estilo: 'texto' },
      { tipo: 'vazio', estilo: 'texto' },
      { tipo: 'vazio', estilo: 'texto' },
    ]);
    return linhas;
  }

  let somaConcluidos = 0;
  let somaReceita = 0;

  grupos.forEach((grupo, idx) => {
    const zebra = idx % 2 === 1;
    const percentual = receitaTotal > 0 ? grupo.receitaConcluida / receitaTotal : 0;

    somaConcluidos += grupo.concluidos;
    somaReceita += grupo.receitaConcluida;

    linhas.push([
      { tipo: 'texto', valor: grupo.nome, estilo: zebra ? 'textoZebra' : 'texto' },
      { tipo: 'inteiro', valor: grupo.concluidos, estilo: zebra ? 'inteiroZebra' : 'inteiro' },
      { tipo: 'moeda', valor: grupo.receitaConcluida, estilo: zebra ? 'moedaZebra' : 'moeda' },
      {
        tipo: 'percentual',
        valor: percentual,
        estilo: zebra ? 'percentualZebra' : 'percentual',
      },
    ]);
  });

  linhas.push([
    { tipo: 'texto', valor: 'Total', estilo: 'totalTexto' },
    { tipo: 'inteiro', valor: somaConcluidos, estilo: 'totalInteiro' },
    { tipo: 'moeda', valor: arredondarCentavos(somaReceita), estilo: 'totalMoeda' },
    {
      tipo: 'percentual',
      valor: receitaTotal > 0 ? somaReceita / receitaTotal : 0,
      estilo: 'totalPercentual',
    },
  ]);

  return linhas;
}

export function gerarPlanilhaReceita(params: {
  agendamentos: AgendamentoParaPlanilha[];
  rotuloPeriodo: string;
  geradoEm?: Date;
}): Buffer {
  const { agendamentos, rotuloPeriodo } = params;
  const geradoEm = params.geradoEm ?? new Date();

  let concluidos = 0;
  let confirmados = 0;
  let agendados = 0;
  let cancelados = 0;
  let naoCompareceu = 0;
  let receitaConcluida = 0;
  let receitaPrevista = 0;
  let concluidosComPreco = 0;
  let concluidosSemPreco = 0;

  for (const a of agendamentos) {
    const preco = converterPreco(a.preco);

    if (a.status === 'completo') {
      concluidos += 1;
      if (preco !== null) {
        receitaConcluida += preco;
        if (preco > 0) {
          concluidosComPreco += 1;
        } else {
          concluidosSemPreco += 1;
        }
      } else {
        concluidosSemPreco += 1;
      }
    } else if (a.status === 'confirmado') {
      confirmados += 1;
      if (preco !== null) receitaPrevista += preco;
    } else if (a.status === 'agendado') {
      agendados += 1;
      if (preco !== null) receitaPrevista += preco;
    } else if (a.status === 'cancelado') {
      cancelados += 1;
    } else if (a.status === 'nao_compareceu') {
      naoCompareceu += 1;
    }
  }

  receitaConcluida = arredondarCentavos(receitaConcluida);
  receitaPrevista = arredondarCentavos(receitaPrevista);
  const ticketMedio =
    concluidosComPreco > 0 ? arredondarCentavos(receitaConcluida / concluidosComPreco) : 0;
  const baseComparecimento = concluidos + naoCompareceu;
  const taxaComparecimento = baseComparecimento > 0 ? concluidos / baseComparecimento : null;

  const linhasResumo: CelulaXlsx[][] = [
    [{ tipo: 'texto', valor: 'Relatório de Receita e Agendamentos', estilo: 'titulo' }],
    [
      { tipo: 'texto', valor: 'Período analisado:', estilo: 'subtitulo' },
      { tipo: 'texto', valor: rotuloPeriodo, estilo: 'subtitulo' },
    ],
    [
      { tipo: 'texto', valor: 'Gerado em:', estilo: 'subtitulo' },
      {
        tipo: 'texto',
        valor: `${formatarDataHoraBRTCompleta(geradoEm)} (BRT)`,
        estilo: 'subtitulo',
      },
    ],
    [],
    [{ tipo: 'texto', valor: 'Indicadores do período', estilo: 'titulo' }],
    [
      { tipo: 'texto', valor: 'Indicador', estilo: 'cabecalho' },
      { tipo: 'texto', valor: 'Valor', estilo: 'cabecalho' },
    ],
    [
      { tipo: 'texto', valor: 'Total de agendamentos', estilo: 'kpiRotulo' },
      { tipo: 'inteiro', valor: agendamentos.length, estilo: 'inteiro' },
    ],
    [
      { tipo: 'texto', valor: 'Concluídos', estilo: 'kpiRotulo' },
      { tipo: 'inteiro', valor: concluidos, estilo: 'inteiro' },
    ],
    [
      { tipo: 'texto', valor: 'Confirmados', estilo: 'kpiRotulo' },
      { tipo: 'inteiro', valor: confirmados, estilo: 'inteiro' },
    ],
    [
      { tipo: 'texto', valor: 'Agendados', estilo: 'kpiRotulo' },
      { tipo: 'inteiro', valor: agendados, estilo: 'inteiro' },
    ],
    [
      { tipo: 'texto', valor: 'Cancelados', estilo: 'kpiRotulo' },
      { tipo: 'inteiro', valor: cancelados, estilo: 'inteiro' },
    ],
    [
      { tipo: 'texto', valor: 'Não compareceu', estilo: 'kpiRotulo' },
      { tipo: 'inteiro', valor: naoCompareceu, estilo: 'inteiro' },
    ],
    [
      { tipo: 'texto', valor: 'Taxa de comparecimento', estilo: 'kpiRotulo' },
      taxaComparecimento !== null
        ? { tipo: 'percentual', valor: taxaComparecimento, estilo: 'percentual' }
        : { tipo: 'texto', valor: '—', estilo: 'texto' },
    ],
    [
      { tipo: 'texto', valor: 'Receita concluída', estilo: 'kpiRotulo' },
      { tipo: 'moeda', valor: receitaConcluida, estilo: 'moeda' },
    ],
    [
      { tipo: 'texto', valor: 'Receita prevista (agendados + confirmados)', estilo: 'kpiRotulo' },
      { tipo: 'moeda', valor: receitaPrevista, estilo: 'moeda' },
    ],
    [
      { tipo: 'texto', valor: 'Ticket médio', estilo: 'kpiRotulo' },
      { tipo: 'moeda', valor: ticketMedio, estilo: 'moeda' },
    ],
    [
      { tipo: 'texto', valor: 'Concluídos sem preço definido', estilo: 'kpiRotulo' },
      { tipo: 'inteiro', valor: concluidosSemPreco, estilo: 'inteiro' },
    ],
    [],
    ...montarSecaoAgregada(
      'Por serviço',
      'Serviço',
      agregarPorChave(agendamentos, (a) => ({ id: a.servico_id, nome: a.servico_nome })),
      receitaConcluida,
    ),
    [],
    ...montarSecaoAgregada(
      'Por profissional',
      'Profissional',
      agregarPorChave(agendamentos, (a) => ({ id: a.profissional_id, nome: a.profissional_nome })),
      receitaConcluida,
    ),
    [],
    ...montarSecaoMeioPagamento(agregarPorMeioPagamento(agendamentos), receitaConcluida),
  ];

  const abaResumo: AbaXlsx = {
    nome: 'Resumo',
    largurasColunas: [42, 16, 18, 14, 12, 20, 14],
    linhas: linhasResumo,
  };

  const cabecalhoAgendamentos: CelulaXlsx[] = [
    { tipo: 'texto', valor: 'ID', estilo: 'cabecalho' },
    { tipo: 'texto', valor: 'Data', estilo: 'cabecalho' },
    { tipo: 'texto', valor: 'Hora', estilo: 'cabecalho' },
    { tipo: 'texto', valor: 'Dia da semana', estilo: 'cabecalho' },
    { tipo: 'texto', valor: 'Status', estilo: 'cabecalho' },
    { tipo: 'texto', valor: 'Cliente', estilo: 'cabecalho' },
    { tipo: 'texto', valor: 'Telefone', estilo: 'cabecalho' },
    { tipo: 'texto', valor: 'Profissional', estilo: 'cabecalho' },
    { tipo: 'texto', valor: 'Serviço', estilo: 'cabecalho' },
    { tipo: 'texto', valor: 'Duração (min)', estilo: 'cabecalho' },
    { tipo: 'texto', valor: 'Intervalo (min)', estilo: 'cabecalho' },
    { tipo: 'texto', valor: 'Preço (R$)', estilo: 'cabecalho' },
    { tipo: 'texto', valor: 'Meio de pagamento', estilo: 'cabecalho' },
    { tipo: 'texto', valor: 'Lembrete enviado', estilo: 'cabecalho' },
    { tipo: 'texto', valor: 'Observações', estilo: 'cabecalho' },
    { tipo: 'texto', valor: 'Criado em', estilo: 'cabecalho' },
  ];

  const linhasDadosAgendamentos: CelulaXlsx[][] = agendamentos.map((a, idx) => {
    const zebra = idx % 2 === 1;
    const estiloTexto = zebra ? 'textoZebra' : 'texto';
    const estiloInteiro = zebra ? 'inteiroZebra' : 'inteiro';
    const estiloMoeda = zebra ? 'moedaZebra' : 'moeda';

    const dataHora = new Date(a.data_hora);
    const criadoEm = new Date(a.criado_em);
    const preco = converterPreco(a.preco);
    const clienteNome = a.cliente_nome?.trim() ? a.cliente_nome.trim() : 'Sem nome';

    const celulaPagamento: CelulaXlsx = a.meio_pagamento
      ? { tipo: 'texto', valor: ROTULOS_MEIO_PAGAMENTO[a.meio_pagamento], estilo: estiloTexto }
      : a.status === 'completo'
        ? { tipo: 'texto', valor: 'Não informado', estilo: estiloTexto }
        : { tipo: 'vazio', estilo: estiloTexto };

    return [
      { tipo: 'inteiro', valor: a.id, estilo: estiloInteiro },
      { tipo: 'texto', valor: formatarDataDDMMYYYY(dataHora), estilo: estiloTexto },
      { tipo: 'texto', valor: formatarHoraBRT(dataHora), estilo: estiloTexto },
      { tipo: 'texto', valor: formatarDiaSemanaBRT(dataHora), estilo: estiloTexto },
      { tipo: 'texto', valor: ROTULOS_STATUS[a.status] ?? a.status, estilo: estiloTexto },
      { tipo: 'texto', valor: clienteNome, estilo: estiloTexto },
      { tipo: 'texto', valor: formatarTelefoneLegivel(a.cliente_telefone), estilo: estiloTexto },
      { tipo: 'texto', valor: a.profissional_nome, estilo: estiloTexto },
      { tipo: 'texto', valor: a.servico_nome, estilo: estiloTexto },
      { tipo: 'inteiro', valor: a.duracao_minutos, estilo: estiloInteiro },
      { tipo: 'inteiro', valor: a.intervalo_minutos, estilo: estiloInteiro },
      preco !== null
        ? { tipo: 'moeda', valor: arredondarCentavos(preco), estilo: estiloMoeda }
        : { tipo: 'vazio', estilo: estiloMoeda },
      celulaPagamento,
      { tipo: 'texto', valor: a.lembrete_enviado ? 'Sim' : 'Não', estilo: estiloTexto },
      { tipo: 'texto', valor: a.observacoes ?? '', estilo: estiloTexto },
      { tipo: 'texto', valor: formatarDataHoraBRTCompleta(criadoEm), estilo: estiloTexto },
    ];
  });

  const abaAgendamentos: AbaXlsx = {
    nome: 'Agendamentos',
    largurasColunas: [10, 13, 9, 16, 17, 26, 22, 22, 24, 15, 16, 15, 18, 17, 36, 19],
    linhas: [cabecalhoAgendamentos, ...linhasDadosAgendamentos],
    congelarCabecalho: true,
    autoFiltroColunas: 16,
  };

  return gerarXlsx([abaResumo, abaAgendamentos]);
}
