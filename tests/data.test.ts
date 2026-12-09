import {
  criarDataBRT,
  fimDoDiaBRT,
  formatarDataHora,
  formatarDataYYYYMMDD,
  inicioDoDiaBRT,
  paraHorarioLocal,
  paraInstanteReal,
} from '@/infra/data';

describe('infra/data', () => {
  it('formata a data usando o calendário de São Paulo, sem depender do UTC do processo', () => {
    const instante = new Date('2026-10-01T00:30:00.000Z');
    expect(formatarDataYYYYMMDD(instante)).toBe('2026-09-30');
  });

  it('mantém a data BRT informada ao criar uma data', () => {
    const instante = criarDataBRT('2026-10-06');
    expect(formatarDataYYYYMMDD(instante)).toBe('2026-10-06');
  });

  it('rejeita formato inválido e datas impossíveis em criarDataBRT lançando AppError 400', () => {
    for (const [entrada, padrao] of [
      ['06/10/2026', /YYYY-MM-DD/],
      ['2026-1-6', /YYYY-MM-DD/],
      ['2026-02-30', /Data inválida/],
      ['2026-04-31', /Data inválida/],
    ] as const) {
      let capturado: unknown;
      try {
        criarDataBRT(entrada);
      } catch (error) {
        capturado = error;
      }
      expect(capturado).toMatchObject({
        name: 'AppError',
        statusCode: 400,
        message: expect.stringMatching(padrao),
      });
    }
  });

  it('calcula início e fim do dia BRT corretamente mesmo na virada de dia UTC', () => {
    // 00:30 UTC de 01/10 ainda é 21:30 de 30/09 em São Paulo (-03:00)
    const instante = new Date('2026-10-01T00:30:00.000Z');

    expect(inicioDoDiaBRT(instante).toISOString()).toBe('2026-09-30T03:00:00.000Z');
    expect(fimDoDiaBRT(instante).toISOString()).toBe('2026-10-01T02:59:59.999Z');
  });

  it('converte ida e volta entre instante real e horário local BRT sem perda', () => {
    const original = new Date('2026-10-06T15:45:00.000Z');
    const local = paraHorarioLocal(original);

    expect(local.getUTCHours()).toBe(12);
    expect(local.getUTCMinutes()).toBe(45);
    expect(paraInstanteReal(local).getTime()).toBe(original.getTime());
  });

  it('formata data e hora em pt-BR no fuso America/Sao_Paulo', () => {
    const instante = new Date('2026-10-01T01:15:00.000Z'); // 30/09 22:15 BRT
    const formatado = formatarDataHora(instante);

    expect(formatado).toContain('30/09');
    expect(formatado).toContain('22:15');
  });
});
