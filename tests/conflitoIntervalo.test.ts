import {
  slotConflitaComAgendamentos,
  type FaixaAgendamentoOcupado,
} from '@/models/disponibilidade';

function horaUtcMs(hora: number, minuto = 0, dia = 16): number {
  return Date.UTC(2026, 6, dia, hora + 3, minuto, 0, 0); // America/Sao_Paulo (-03:00)
}

describe('slotConflitaComAgendamentos (margem simetrica de intervalo_minutos)', () => {
  const MINUTO_MS = 60_000;
  const duracao180Ms = 180 * MINUTO_MS;
  const duracao60Ms = 60 * MINUTO_MS;

  it('bloqueia de 21:00 ate 23:30 quando ha agendamento das 18:00 (180 min) e intervalo candidato de 180 min mesmo com existente 0 min', () => {
    const faixas: FaixaAgendamentoOcupado[] = [
      {
        inicioMs: horaUtcMs(18, 0),
        fimSemPausaMs: horaUtcMs(21, 0),
        intervaloMs: 0,
      },
    ];

    // Todos os slots de 21:00 ate 23:30 invadem a margem de 180 min pos-atendimento (ate 00:00)
    for (const [h, m] of [
      [21, 0],
      [21, 30],
      [22, 0],
      [22, 30],
      [23, 0],
      [23, 30],
    ]) {
      expect(slotConflitaComAgendamentos(horaUtcMs(h, m), duracao180Ms, duracao180Ms, faixas)).toBe(
        true,
      );
    }

    // 00:00 do dia seguinte ja completou os 180 min de margem
    expect(
      slotConflitaComAgendamentos(horaUtcMs(0, 0, 17), duracao180Ms, duracao180Ms, faixas),
    ).toBe(false);

    // Sentido anterior: candidato de 60 min com pausa 180 min precisa terminar ate 15:00 (15:00 + 180 min = 18:00)
    expect(slotConflitaComAgendamentos(horaUtcMs(14, 0), duracao60Ms, duracao180Ms, faixas)).toBe(
      false,
    );
    expect(slotConflitaComAgendamentos(horaUtcMs(14, 30), duracao60Ms, duracao180Ms, faixas)).toBe(
      true,
    );
  });

  it('bloqueia nos dois sentidos quando apenas o agendamento existente possui intervalo de 180 min', () => {
    const faixas: FaixaAgendamentoOcupado[] = [
      {
        inicioMs: horaUtcMs(18, 0),
        fimSemPausaMs: horaUtcMs(21, 0),
        intervaloMs: duracao180Ms,
      },
    ];

    // Candidato com pausa 0 min ainda deve respeitar os 180 min do servico existente
    expect(slotConflitaComAgendamentos(horaUtcMs(22, 0), duracao60Ms, 0, faixas)).toBe(true);
    expect(slotConflitaComAgendamentos(horaUtcMs(23, 30), duracao60Ms, 0, faixas)).toBe(true);
    expect(slotConflitaComAgendamentos(horaUtcMs(0, 0, 17), duracao60Ms, 0, faixas)).toBe(false);

    // Antes das 18:00: candidato de 60 min as 14:30 termina 15:30 + 180 min = 18:30 > 18:00
    expect(slotConflitaComAgendamentos(horaUtcMs(14, 30), duracao60Ms, 0, faixas)).toBe(true);
    expect(slotConflitaComAgendamentos(horaUtcMs(14, 0), duracao60Ms, 0, faixas)).toBe(false);
  });

  it('permite horarios colados quando ambos os intervalos sao zero', () => {
    const faixas: FaixaAgendamentoOcupado[] = [
      {
        inicioMs: horaUtcMs(18, 0),
        fimSemPausaMs: horaUtcMs(21, 0),
        intervaloMs: 0,
      },
    ];

    expect(slotConflitaComAgendamentos(horaUtcMs(21, 0), duracao60Ms, 0, faixas)).toBe(false);
    expect(slotConflitaComAgendamentos(horaUtcMs(17, 0), duracao60Ms, 0, faixas)).toBe(false);
    expect(slotConflitaComAgendamentos(horaUtcMs(20, 30), duracao60Ms, 0, faixas)).toBe(true);
  });

  it('quando ignorarIntervalo=true libera horarios colados e continua bloqueando sobreposicao de duracao', () => {
    const faixas: FaixaAgendamentoOcupado[] = [
      {
        inicioMs: horaUtcMs(18, 0),
        fimSemPausaMs: horaUtcMs(21, 0),
        intervaloMs: duracao180Ms,
      },
    ];

    // Horarios colados (antes e depois) passam a ser permitidos mesmo com intervalo de 180 min no existente e no candidato
    expect(
      slotConflitaComAgendamentos(horaUtcMs(21, 0), duracao180Ms, duracao180Ms, faixas, true),
    ).toBe(false);
    expect(
      slotConflitaComAgendamentos(horaUtcMs(17, 0), duracao60Ms, duracao180Ms, faixas, true),
    ).toBe(false);

    // Sobreposicao real de duracao continua bloqueada nos dois sentidos e dentro do atendimento
    expect(
      slotConflitaComAgendamentos(horaUtcMs(17, 30), duracao60Ms, duracao180Ms, faixas, true),
    ).toBe(true);
    expect(
      slotConflitaComAgendamentos(horaUtcMs(18, 0), duracao60Ms, duracao180Ms, faixas, true),
    ).toBe(true);
    expect(
      slotConflitaComAgendamentos(horaUtcMs(19, 0), duracao60Ms, duracao180Ms, faixas, true),
    ).toBe(true);
    expect(
      slotConflitaComAgendamentos(horaUtcMs(20, 30), duracao60Ms, duracao180Ms, faixas, true),
    ).toBe(true);
  });
});
