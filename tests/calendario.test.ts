import {
  adicionarDiasYYYYMMDD,
  adicionarMesesYYYYMMDD,
  calcularColunasDia,
  calcularIntervaloHoras,
  criarFiltrosStatusPadrao,
  extrairDataHoraBRT,
  formatarTituloMes,
  formatarTituloSemana,
  gerarGradeMes,
  gerarSemana,
  obterDiaSemana,
  obterHojeYYYYMMDD,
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
});
