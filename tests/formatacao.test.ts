import { formatarDataHoraBRT, paraInputDatetimeLocalBRT } from '@/lib/formatacao';

describe('lib/formatacao', () => {
  it('formata data e hora em America/Sao_Paulo mesmo na virada de dia UTC', () => {
    // 2026-10-01 01:30 UTC corresponde a 30/09 22:30 em Brasília (-03:00)
    const formatado = formatarDataHoraBRT('2026-10-01T01:30:00.000Z');
    expect(formatado).toContain('30/09');
    expect(formatado).toContain('22:30');
  });

  it('converte Date para formato de input datetime-local (YYYY-MM-DDTHH:mm) em BRT', () => {
    // 2026-10-06 17:45 UTC = 2026-10-06 14:45 BRT
    const valor = paraInputDatetimeLocalBRT(new Date('2026-10-06T17:45:00.000Z'));
    expect(valor).toBe('2026-10-06T14:45');
  });

  it('normaliza meia-noite em BRT para 00:00 mesmo se Intl retornar hour="24"', () => {
    // 2026-10-07 03:00 UTC = 2026-10-07 00:00 BRT
    expect(paraInputDatetimeLocalBRT(new Date('2026-10-07T03:00:00.000Z'))).toBe(
      '2026-10-07T00:00',
    );

    const spy = jest.spyOn(Intl.DateTimeFormat.prototype, 'formatToParts').mockReturnValue([
      { type: 'year', value: '2026' },
      { type: 'month', value: '10' },
      { type: 'day', value: '07' },
      { type: 'hour', value: '24' },
      { type: 'minute', value: '00' },
    ]);
    try {
      expect(paraInputDatetimeLocalBRT(new Date('2026-10-07T03:00:00.000Z'))).toBe(
        '2026-10-07T00:00',
      );
    } finally {
      spy.mockRestore();
    }
  });
});
