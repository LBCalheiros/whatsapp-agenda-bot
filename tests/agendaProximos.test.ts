import { ehPendenciaPassada, separarProximosEPendenciasPassadas } from '@/lib/agendaProximos';

describe('agendaProximos (separacao de pendencias passadas)', () => {
  const agora = new Date('2026-07-15T15:00:00Z'); // 12:00 BRT

  it('identifica como pendencia passada apenas agendado/confirmado com data_hora <= agora', () => {
    expect(
      ehPendenciaPassada({ data_hora: '2026-07-15T14:59:00Z', status: 'agendado' }, agora),
    ).toBe(true);
    expect(
      ehPendenciaPassada({ data_hora: '2026-07-15T15:00:00Z', status: 'confirmado' }, agora),
    ).toBe(true);
    expect(
      ehPendenciaPassada({ data_hora: '2026-07-15T15:01:00Z', status: 'agendado' }, agora),
    ).toBe(false);
    expect(
      ehPendenciaPassada({ data_hora: '2026-07-15T14:00:00Z', status: 'completo' }, agora),
    ).toBe(false);
    expect(
      ehPendenciaPassada({ data_hora: '2026-07-15T14:00:00Z', status: 'cancelado' }, agora),
    ).toBe(false);
    expect(
      ehPendenciaPassada({ data_hora: '2026-07-15T14:00:00Z', status: 'nao_compareceu' }, agora),
    ).toBe(false);
  });

  it('separa pendentes passados dos futuros preservando a ordem original', () => {
    const lista = [
      { id: 1, data_hora: '2026-07-15T12:00:00Z', status: 'agendado' },
      { id: 2, data_hora: '2026-07-15T13:30:00Z', status: 'confirmado' },
      { id: 3, data_hora: '2026-07-15T16:00:00Z', status: 'agendado' },
      { id: 4, data_hora: '2026-07-16T12:00:00Z', status: 'confirmado' },
    ];

    const { pendentesPassados, futuros } = separarProximosEPendenciasPassadas(lista, agora);

    expect(pendentesPassados.map((a) => a.id)).toEqual([1, 2]);
    expect(futuros.map((a) => a.id)).toEqual([3, 4]);
  });
});
