import {
  adicionarDiasYYYYMMDD,
  adicionarMesesYYYYMMDD,
  agendamentoConflitaComBloqueio,
  bloquearSobrepoeDiaBRT,
  bloquearSobrepoePeriodoBRT,
  calcularColunasDia,
  calcularIntervaloHoras,
  calcularLayoutBlocosSemana,
  criarFiltrosStatusPadrao,
  expandirAgendamentoPorDiaBRT,
  extrairDataHoraBRT,
  formatarDataCurtaDDMMYYYY,
  formatarTituloMes,
  formatarTituloSemana,
  gerarGradeMes,
  gerarProximos7Dias,
  gerarSemana,
  montarIntervaloBloqueioBRT,
  normalizarIntervaloDatas,
  obterDiaSemana,
  obterHojeYYYYMMDD,
  obterIdsCanceladosSubstituidos,
  ordenarItensCalendarioDia,
  parsearFiltrosStatus,
  serializarFiltrosStatus,
} from '@/lib/calendario';

describe('lib/calendario', () => {
  test('obterHojeYYYYMMDD respeita fuso America/Sao_Paulo', () => {
    // 2026-12-15T01:30:00Z corresponde a 2026-12-14 22:30 em Brasília (UTC-3)
    expect(obterHojeYYYYMMDD(new Date('2026-12-15T01:30:00.000Z'))).toBe('2026-12-14');
  });

  test('adicionarDiasYYYYMMDD lida com virada de mês e ano bissexto', () => {
    expect(adicionarDiasYYYYMMDD('2024-02-28', 1)).toBe('2024-02-29');
    expect(adicionarDiasYYYYMMDD('2024-02-29', 1)).toBe('2024-03-01');
    expect(adicionarDiasYYYYMMDD('2026-12-31', 1)).toBe('2027-01-01');
    expect(adicionarDiasYYYYMMDD('2026-01-01', -1)).toBe('2025-12-31');
  });

  test('adicionarMesesYYYYMMDD ajusta o último dia do mês sem pular meses', () => {
    expect(adicionarMesesYYYYMMDD('2026-01-31', 1)).toBe('2026-02-28');
    expect(adicionarMesesYYYYMMDD('2024-01-31', 1)).toBe('2024-02-29');
    expect(adicionarMesesYYYYMMDD('2026-03-31', -1)).toBe('2026-02-28');
  });

  test('gerarGradeMes gera semanas completas (domingo a sábado) com 35 ou 42 dias', () => {
    const dez2026 = gerarGradeMes('2026-12-14');
    expect(dez2026.dias).toHaveLength(35);
    expect(dez2026.inicio).toBe('2026-11-29');
    expect(dez2026.fim).toBe('2027-01-02');
    expect(obterDiaSemana(dez2026.inicio)).toBe(0);
    expect(obterDiaSemana(dez2026.fim)).toBe(6);

    const diasMesAtual = dez2026.dias.filter((d) => d.mesAtual);
    expect(diasMesAtual).toHaveLength(31);
    expect(diasMesAtual[0].data).toBe('2026-12-01');
    expect(diasMesAtual[30].data).toBe('2026-12-31');

    // Agosto 2026 começa num sábado (diaSemana=6) e tem 31 dias -> 42 células
    const ago2026 = gerarGradeMes('2026-08-10');
    expect(ago2026.dias).toHaveLength(42);
    expect(ago2026.inicio).toBe('2026-07-26');
    expect(ago2026.fim).toBe('2026-09-05');
  });

  test('gerarSemana retorna 7 dias de domingo a sábado contendo a data de referência', () => {
    // 2026-12-14 é segunda-feira
    const semana = gerarSemana('2026-12-14');
    expect(semana.dias).toHaveLength(7);
    expect(semana.inicio).toBe('2026-12-13');
    expect(semana.fim).toBe('2026-12-19');
    expect(obterDiaSemana(semana.inicio)).toBe(0);
    expect(obterDiaSemana(semana.fim)).toBe(6);
  });

  test('gerarProximos7Dias retorna 7 dias consecutivos começando na data informada', () => {
    // 2026-12-16 é quarta-feira
    const proximos7 = gerarProximos7Dias('2026-12-16');
    expect(proximos7.dias).toHaveLength(7);
    expect(proximos7.inicio).toBe('2026-12-16');
    expect(proximos7.fim).toBe('2026-12-22');
    expect(obterDiaSemana(proximos7.inicio)).toBe(3); // quarta
    expect(obterDiaSemana(proximos7.fim)).toBe(2); // terça
    expect(proximos7.dias.map((d) => d.data)).toEqual([
      '2026-12-16',
      '2026-12-17',
      '2026-12-18',
      '2026-12-19',
      '2026-12-20',
      '2026-12-21',
      '2026-12-22',
    ]);
  });

  test('extrairDataHoraBRT converte ISO UTC para data, hora e minutos em Brasília', () => {
    const info = extrairDataHoraBRT('2026-12-15T00:30:00.000Z');
    expect(info).toEqual({
      data: '2026-12-14',
      hora: '21:30',
      minutosDoDia: 21 * 60 + 30,
    });
  });

  test('formatarTituloMes e formatarTituloSemana formatam títulos legíveis em pt-BR', () => {
    expect(formatarTituloMes('2026-12-14')).toBe('Dezembro 2026');
    expect(formatarTituloSemana('2026-12-13', '2026-12-19')).toMatch(/^13 – 19 dez\.? 2026$/);
    expect(formatarTituloSemana('2026-12-27', '2027-01-02')).toMatch(
      /^27 dez\.? 2026 – 2 jan\.? 2027$/,
    );
  });

  test('calcularIntervaloHoras usa 08-20 por padrão e expande quando há agendamentos fora', () => {
    expect(calcularIntervaloHoras([])).toEqual({ horaInicio: 8, horaFim: 20 });
    expect(
      calcularIntervaloHoras([
        { minutosInicio: 6 * 60 + 30, duracaoMinutos: 45 },
        { minutosInicio: 21 * 60 + 15, duracaoMinutos: 60 },
      ]),
    ).toEqual({ horaInicio: 6, horaFim: 23 });
  });

  test('calcularColunasDia posiciona agendamentos sobrepostos lado a lado', () => {
    const mapa = calcularColunasDia([
      { id: 1, minutosInicio: 9 * 60, duracaoMinutos: 60 },
      { id: 2, minutosInicio: 9 * 60 + 30, duracaoMinutos: 60 },
      { id: 3, minutosInicio: 11 * 60, duracaoMinutos: 30 },
    ]);

    expect(mapa.get(1)).toEqual({ id: 1, coluna: 0, totalColunas: 2 });
    expect(mapa.get(2)).toEqual({ id: 2, coluna: 1, totalColunas: 2 });
    expect(mapa.get(3)).toEqual({ id: 3, coluna: 0, totalColunas: 1 });
  });

  test('serializarFiltrosStatus e parsearFiltrosStatus preservam preferências de filtro', () => {
    expect(parsearFiltrosStatus(undefined)).toEqual(criarFiltrosStatusPadrao());
    expect(parsearFiltrosStatus('')).toEqual(criarFiltrosStatusPadrao());
    expect(parsearFiltrosStatus('invalido')).toEqual(criarFiltrosStatusPadrao());

    const personalizado = {
      agendado: true,
      confirmado: true,
      completo: false,
      nao_compareceu: false,
      cancelado: true,
    };
    const serializado = serializarFiltrosStatus(personalizado);
    expect(serializado).toBe('agendado,confirmado,cancelado');
    expect(parsearFiltrosStatus(serializado)).toEqual(personalizado);

    const todosDesligados = {
      agendado: false,
      confirmado: false,
      completo: false,
      nao_compareceu: false,
      cancelado: false,
    };
    expect(serializarFiltrosStatus(todosDesligados)).toBe('nenhum');
    expect(parsearFiltrosStatus('nenhum')).toEqual(todosDesligados);
  });

  test('ordenarItensCalendarioDia coloca cancelados acima do agendamento substituto no mesmo horário', () => {
    const ordenados = ordenarItensCalendarioDia([
      { id: 1, minutosInicio: 9 * 60 + 30, status: 'cancelado' as const },
      { id: 2, minutosInicio: 9 * 60 + 30, status: 'confirmado' as const },
      { id: 3, minutosInicio: 9 * 60 + 30, status: 'cancelado' as const },
      { id: 4, minutosInicio: 10 * 60, status: 'agendado' as const },
      { id: 5, minutosInicio: 8 * 60, status: 'cancelado' as const },
    ]);

    expect(ordenados.map((i) => i.id)).toEqual([5, 1, 3, 2, 4]);
  });

  test('obterIdsCanceladosSubstituidos identifica apenas cancelamentos substituídos no mesmo horário', () => {
    const ids = obterIdsCanceladosSubstituidos([
      { id: 10, minutosInicio: 9 * 60, duracaoMinutos: 45, status: 'cancelado' },
      { id: 11, minutosInicio: 9 * 60, duracaoMinutos: 45, status: 'confirmado' },
      { id: 12, minutosInicio: 15 * 60, duracaoMinutos: 30, status: 'cancelado' },
    ]);

    expect(ids.has(10)).toBe(true);
    expect(ids.has(11)).toBe(false);
    expect(ids.has(12)).toBe(false);
  });

  test('calcularLayoutBlocosSemana coloca cancelados substituídos acima em faixa compacta e o ativo logo abaixo', () => {
    const layout = calcularLayoutBlocosSemana(
      [
        { id: 10, minutosInicio: 9 * 60, duracaoMinutos: 60, cancelado: true },
        { id: 11, minutosInicio: 9 * 60, duracaoMinutos: 60, cancelado: false },
        { id: 12, minutosInicio: 9 * 60, duracaoMinutos: 30, cancelado: true },
        { id: 13, minutosInicio: 14 * 60, duracaoMinutos: 45, cancelado: true },
      ],
      { horaInicio: 8, alturaHoraPx: 56 },
    );

    const cancelado1 = layout.get(10)!;
    const cancelado2 = layout.get(12)!;
    const ativo = layout.get(11)!;
    const canceladoLivre = layout.get(13)!;

    // Primeiro cancelado das 09:00 abre o horário em faixa compacta
    expect(cancelado1.substituido).toBe(true);
    expect(cancelado1.totalColunas).toBe(1);
    expect(cancelado1.topPx).toBe(56);

    // Segundo cancelado das 09:00 vem imediatamente abaixo do primeiro
    expect(cancelado2.substituido).toBe(true);
    expect(cancelado2.topPx).toBe(cancelado1.topPx + cancelado1.heightPx + 2);

    // Ativo substituto vem imediatamente abaixo dos cancelados, com 100% da largura
    expect(ativo.substituido).toBe(false);
    expect(ativo.totalColunas).toBe(1);
    expect(ativo.topPx).toBe(cancelado2.topPx + cancelado2.heightPx + 2);
    expect(ativo.heightPx).toBe(54);

    // Cancelado em horário livre (14:00) mantém posição e altura normais
    expect(canceladoLivre.substituido).toBe(false);
    expect(canceladoLivre.topPx).toBe(6 * 56);
  });

  test('formatarDataCurtaDDMMYYYY e normalizarIntervaloDatas tratam datas e inversões', () => {
    expect(formatarDataCurtaDDMMYYYY('2026-12-16')).toBe('16/12/2026');
    expect(normalizarIntervaloDatas('2026-12-20', '2026-12-10')).toEqual({
      inicio: '2026-12-10',
      fim: '2026-12-20',
    });
    expect(normalizarIntervaloDatas('2026-12-05', '2026-12-15')).toEqual({
      inicio: '2026-12-05',
      fim: '2026-12-15',
    });
  });

  test('bloquearSobrepoeDiaBRT respeita início/fim em Brasília e fronteira 00:00', () => {
    const inicio = '2026-12-16T03:00:00.000Z'; // 2026-12-16 00:00 BRT
    const fim = '2026-12-17T03:00:00.000Z'; // 2026-12-17 00:00 BRT (exclusivo)

    expect(bloquearSobrepoeDiaBRT(inicio, fim, '2026-12-15')).toBe(false);
    expect(bloquearSobrepoeDiaBRT(inicio, fim, '2026-12-16')).toBe(true);
    expect(bloquearSobrepoeDiaBRT(inicio, fim, '2026-12-17')).toBe(false);
  });

  test('agendamentoConflitaComBloqueio detecta sobreposição apenas para ativos do mesmo profissional', () => {
    const bloqueios = [
      {
        profissional_id: 1,
        inicio: '2026-12-16T12:00:00.000Z',
        fim: '2026-12-16T15:00:00.000Z',
      },
    ];

    expect(
      agendamentoConflitaComBloqueio(
        {
          data_hora: '2026-12-16T13:00:00.000Z',
          duracao_minutos: 30,
          profissional_id: 1,
          status: 'agendado',
        },
        bloqueios,
      ),
    ).toBe(true);

    expect(
      agendamentoConflitaComBloqueio(
        {
          data_hora: '2026-12-16T14:45:00.000Z',
          duracao_minutos: 30,
          profissional_id: 1,
          status: 'confirmado',
        },
        bloqueios,
      ),
    ).toBe(true);

    // Bloqueio parcial fora do horário do agendamento (termina exatamente quando começa)
    expect(
      agendamentoConflitaComBloqueio(
        {
          data_hora: '2026-12-16T15:00:00.000Z',
          duracao_minutos: 30,
          profissional_id: 1,
          status: 'agendado',
        },
        bloqueios,
      ),
    ).toBe(false);

    // Profissional diferente não conflita
    expect(
      agendamentoConflitaComBloqueio(
        {
          data_hora: '2026-12-16T13:00:00.000Z',
          duracao_minutos: 30,
          profissional_id: 2,
          status: 'agendado',
        },
        bloqueios,
      ),
    ).toBe(false);

    // Cancelado ou concluído não conflita
    expect(
      agendamentoConflitaComBloqueio(
        {
          data_hora: '2026-12-16T13:00:00.000Z',
          duracao_minutos: 30,
          profissional_id: 1,
          status: 'cancelado',
        },
        bloqueios,
      ),
    ).toBe(false);
    expect(
      agendamentoConflitaComBloqueio(
        {
          data_hora: '2026-12-16T13:00:00.000Z',
          duracao_minutos: 30,
          profissional_id: 1,
          status: 'completo',
        },
        bloqueios,
      ),
    ).toBe(false);
  });

  test('bloquearSobrepoePeriodoBRT verifica sobreposição em períodos de múltiplos dias e normaliza ordem', () => {
    const inicio = '2026-12-18T10:00:00-03:00';
    const fim = '2026-12-20T14:00:00-03:00';

    // Antes e depois do período selecionado
    expect(bloquearSobrepoePeriodoBRT(inicio, fim, '2026-12-15', '2026-12-17')).toBe(false);
    expect(bloquearSobrepoePeriodoBRT(inicio, fim, '2026-12-21', '2026-12-23')).toBe(false);

    // Sobreposição parcial no fim e no início do período
    expect(bloquearSobrepoePeriodoBRT(inicio, fim, '2026-12-16', '2026-12-18')).toBe(true);
    expect(bloquearSobrepoePeriodoBRT(inicio, fim, '2026-12-20', '2026-12-22')).toBe(true);

    // Bloqueio totalmente dentro do período ou englobando o período
    expect(bloquearSobrepoePeriodoBRT(inicio, fim, '2026-12-17', '2026-12-21')).toBe(true);
    expect(bloquearSobrepoePeriodoBRT(inicio, fim, '2026-12-19', '2026-12-19')).toBe(true);

    // Datas invertidas são normalizadas
    expect(bloquearSobrepoePeriodoBRT(inicio, fim, '2026-12-20', '2026-12-18')).toBe(true);

    // Limites exatos nas bordas (termina às 00:00 do início ou começa às 00:00 do dia seguinte ao fim)
    expect(
      bloquearSobrepoePeriodoBRT(
        '2026-12-17T20:00:00-03:00',
        '2026-12-18T00:00:00-03:00',
        '2026-12-18',
        '2026-12-19',
      ),
    ).toBe(false);
    expect(
      bloquearSobrepoePeriodoBRT(
        '2026-12-20T00:00:00-03:00',
        '2026-12-20T08:00:00-03:00',
        '2026-12-18',
        '2026-12-19',
      ),
    ).toBe(false);

    // Entradas inválidas
    expect(bloquearSobrepoePeriodoBRT('data-invalida', fim, '2026-12-18', '2026-12-19')).toBe(
      false,
    );
    expect(bloquearSobrepoePeriodoBRT(inicio, fim, 'invalida', '2026-12-19')).toBe(false);
  });

  test('montarIntervaloBloqueioBRT gera intervalos válidos para dia inteiro e horários parciais', () => {
    expect(
      montarIntervaloBloqueioBRT({
        dataInicio: '2026-12-18',
        dataFim: '2026-12-18',
        diaInteiro: true,
        horaInicio: '09:00',
        horaFim: '18:00',
      }),
    ).toEqual({
      ok: true,
      inicio: '2026-12-18T00:00:00-03:00',
      fim: '2026-12-18T23:59:00-03:00',
    });

    expect(
      montarIntervaloBloqueioBRT({
        dataInicio: '2026-12-18',
        dataFim: '2026-12-21',
        diaInteiro: true,
        horaInicio: '',
        horaFim: '',
      }),
    ).toEqual({
      ok: true,
      inicio: '2026-12-18T00:00:00-03:00',
      fim: '2026-12-21T23:59:00-03:00',
    });

    expect(
      montarIntervaloBloqueioBRT({
        dataInicio: '2026-12-18',
        dataFim: '2026-12-18',
        diaInteiro: false,
        horaInicio: '09:00',
        horaFim: '12:30',
      }),
    ).toEqual({
      ok: true,
      inicio: '2026-12-18T09:00:00-03:00',
      fim: '2026-12-18T12:30:00-03:00',
    });

    // Período múltiplo pode atravessar virada de dia (ex.: 22:00 do dia 18 até 06:00 do dia 19)
    expect(
      montarIntervaloBloqueioBRT({
        dataInicio: '2026-12-18',
        dataFim: '2026-12-19',
        diaInteiro: false,
        horaInicio: '22:00',
        horaFim: '06:00',
      }),
    ).toEqual({
      ok: true,
      inicio: '2026-12-18T22:00:00-03:00',
      fim: '2026-12-19T06:00:00-03:00',
    });
  });

  test('montarIntervaloBloqueioBRT rejeita horários inválidos, invertidos no mesmo dia ou período inválido', () => {
    expect(
      montarIntervaloBloqueioBRT({
        dataInicio: '2026-12-18',
        dataFim: '2026-12-18',
        diaInteiro: false,
        horaInicio: '',
        horaFim: '18:00',
      }),
    ).toEqual({
      ok: false,
      erro: 'Informe os horários de início e fim.',
    });

    expect(
      montarIntervaloBloqueioBRT({
        dataInicio: '2026-12-18',
        dataFim: '2026-12-18',
        diaInteiro: false,
        horaInicio: '25:00',
        horaFim: '18:00',
      }),
    ).toEqual({
      ok: false,
      erro: 'Informe os horários de início e fim.',
    });

    expect(
      montarIntervaloBloqueioBRT({
        dataInicio: '2026-12-18',
        dataFim: '2026-12-18',
        diaInteiro: false,
        horaInicio: '14:00',
        horaFim: '14:00',
      }),
    ).toEqual({
      ok: false,
      erro: 'O horário inicial precisa ser anterior ao horário final.',
    });

    expect(
      montarIntervaloBloqueioBRT({
        dataInicio: '2026-12-18',
        dataFim: '2026-12-18',
        diaInteiro: false,
        horaInicio: '18:00',
        horaFim: '09:00',
      }),
    ).toEqual({
      ok: false,
      erro: 'O horário inicial precisa ser anterior ao horário final.',
    });

    expect(
      montarIntervaloBloqueioBRT({
        dataInicio: '2026-12-20',
        dataFim: '2026-12-18',
        diaInteiro: true,
        horaInicio: '09:00',
        horaFim: '18:00',
      }),
    ).toEqual({
      ok: false,
      erro: 'Período de bloqueio inválido.',
    });

    expect(
      montarIntervaloBloqueioBRT({
        dataInicio: '2026-99-99',
        dataFim: '2026-12-18',
        diaInteiro: true,
        horaInicio: '09:00',
        horaFim: '18:00',
      }),
    ).toEqual({
      ok: false,
      erro: 'Período de bloqueio inválido.',
    });
  });

  test('expandirAgendamentoPorDiaBRT gera segmentos nos dois dias quando cruza estritamente 00:00 e não gera quando termina exatamente às 00:00', () => {
    const cruza = expandirAgendamentoPorDiaBRT({
      data_hora: '2026-12-18T23:00:00-03:00',
      duracao_minutos: 180,
      status: 'confirmado',
    });

    expect(cruza).toEqual([
      {
        dataBRT: '2026-12-18',
        horaBRT: '23:00',
        horaFimBRT: '02:00',
        minutosInicio: 23 * 60,
        duracaoNoDiaMinutos: 60,
        cruzaMeiaNoite: true,
        ehContinuacao: false,
      },
      {
        dataBRT: '2026-12-19',
        horaBRT: '00:00',
        horaFimBRT: '02:00',
        minutosInicio: 0,
        duracaoNoDiaMinutos: 120,
        cruzaMeiaNoite: true,
        ehContinuacao: true,
      },
    ]);

    const terminaMeiaNoite = expandirAgendamentoPorDiaBRT({
      data_hora: '2026-12-18T23:00:00-03:00',
      duracao_minutos: 60,
      status: 'agendado',
    });

    expect(terminaMeiaNoite).toEqual([
      {
        dataBRT: '2026-12-18',
        horaBRT: '23:00',
        horaFimBRT: '00:00',
        minutosInicio: 23 * 60,
        duracaoNoDiaMinutos: 60,
        cruzaMeiaNoite: false,
        ehContinuacao: false,
      },
    ]);

    const canceladoCruzando = expandirAgendamentoPorDiaBRT({
      data_hora: '2026-12-18T23:00:00-03:00',
      duracao_minutos: 180,
      status: 'cancelado',
    });

    expect(canceladoCruzando).toHaveLength(1);
    expect(canceladoCruzando[0].cruzaMeiaNoite).toBe(false);
  });
});
