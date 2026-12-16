import {
  avaliarAvisosAgendamentosFuturos,
  type AgendamentoParaAviso,
  type BloqueioParaAviso,
  type RegraParaAviso,
} from '@/models/agendamento/avisos';

const AGORA = new Date('2026-07-15T15:00:00Z'); // 12:00 BRT

function criarAgendamentoBase(overrides: Partial<AgendamentoParaAviso> = {}): AgendamentoParaAviso {
  return {
    id: 1,
    data_hora: '2026-07-16T12:00:00Z', // 09:00 BRT
    duracao_minutos: 60,
    intervalo_minutos: 0,
    status: 'agendado',
    cliente_id: 10,
    cliente_nome: 'Cliente Teste',
    cliente_telefone: '5511999990000',
    profissional_id: 1,
    profissional_nome: 'Ana',
    profissional_ativo: true,
    servico_id: 100,
    servico_nome: 'Corte',
    servico_ativo: true,
    servico_intervalo_minutos: 0,
    profissional_atende_servico: true,
    ...overrides,
  };
}

function criarRegraPadrao(profissionalId = 1, diaSemana = 4): RegraParaAviso {
  return {
    profissional_id: profissionalId,
    dia_semana: diaSemana, // quinta-feira (2026-07-16)
    horario_inicio: '08:00:00',
    horario_fim: '18:00:00',
  };
}

describe('avaliarAvisosAgendamentosFuturos', () => {
  it('ignora totalmente agendamentos passados e status inativos', () => {
    const agendamentos: AgendamentoParaAviso[] = [
      // Passado fora do expediente e em bloqueio, mas < AGORA: nunca deve gerar aviso
      criarAgendamentoBase({
        id: 1,
        data_hora: '2026-07-15T11:00:00Z', // 08:00 BRT (passado)
        status: 'agendado',
        servico_ativo: false,
        profissional_ativo: false,
      }),
      // Futuro cancelado/completo/nao_compareceu: nunca deve gerar aviso
      criarAgendamentoBase({
        id: 2,
        data_hora: '2026-07-16T12:00:00Z',
        status: 'cancelado',
        servico_ativo: false,
      }),
      criarAgendamentoBase({
        id: 3,
        data_hora: '2026-07-16T13:00:00Z',
        status: 'completo',
        profissional_ativo: false,
      }),
      criarAgendamentoBase({
        id: 4,
        data_hora: '2026-07-16T14:00:00Z',
        status: 'nao_compareceu',
        profissional_atende_servico: false,
      }),
    ];

    const bloqueios: BloqueioParaAviso[] = [
      {
        id: 1,
        profissional_id: 1,
        inicio: '2026-07-15T10:00:00Z',
        fim: '2026-07-15T13:00:00Z',
        motivo: 'Bloqueio passado',
      },
    ];

    const avisos = avaliarAvisosAgendamentosFuturos({ agendamentos, regras: [], bloqueios }, AGORA);

    expect(avisos).toEqual([]);
  });

  it('detecta margem menor que o intervalo atualizado do servico e ignora quando a folga atende', () => {
    const agendamentos: AgendamentoParaAviso[] = [
      // 09:00 as 10:00 BRT, intervalo atualizado do servico agora e 30 min
      criarAgendamentoBase({
        id: 11,
        data_hora: '2026-07-16T12:00:00Z',
        duracao_minutos: 60,
        intervalo_minutos: 0,
        servico_intervalo_minutos: 30,
      }),
      // 10:15 as 10:45 BRT -> folga de apenas 15 min (< 30 min)
      criarAgendamentoBase({
        id: 12,
        data_hora: '2026-07-16T13:15:00Z',
        duracao_minutos: 30,
        cliente_nome: 'Bruno',
      }),
      // 11:30 as 12:00 BRT -> folga de 45 min (atende intervalo 0 do 12)
      criarAgendamentoBase({
        id: 13,
        data_hora: '2026-07-16T14:30:00Z',
        duracao_minutos: 30,
        cliente_nome: 'Carla',
      }),
    ];

    const avisos = avaliarAvisosAgendamentosFuturos(
      { agendamentos, regras: [criarRegraPadrao()], bloqueios: [] },
      AGORA,
    );

    expect(avisos).toHaveLength(1);
    expect(avisos[0]).toMatchObject({
      tipo: 'margem_intervalo',
      severidade: 'aviso',
      agendamentoId: 11,
    });
    expect(avisos[0].descricao).toContain('15 min');
    expect(avisos[0].descricao).toContain('30 min');
    expect(avisos[0].links).toEqual([
      { rotulo: 'Abrir agendamento', href: '/painel/agenda?aba=proximos&agendamento=11' },
      { rotulo: 'Ver serviços', href: '/painel/servicos' },
    ]);
    expect(avisos[0]).not.toHaveProperty('preco');
  });

  it('detecta conflito de horario com proximo atendimento e com atendimento em andamento', () => {
    const agendamentos: AgendamentoParaAviso[] = [
      // Em andamento (11:30 as 12:30 BRT, agora = 12:00 BRT) invadindo o futuro das 12:15
      criarAgendamentoBase({
        id: 21,
        data_hora: '2026-07-15T14:30:00Z',
        duracao_minutos: 60,
        cliente_nome: 'Em Andamento',
      }),
      criarAgendamentoBase({
        id: 22,
        data_hora: '2026-07-15T15:15:00Z', // 12:15 BRT (futuro)
        duracao_minutos: 30,
        cliente_nome: 'Invadido',
      }),
      // Dois futuros no dia seguinte invadindo um ao outro
      criarAgendamentoBase({
        id: 23,
        data_hora: '2026-07-16T13:00:00Z', // 10:00 BRT as 11:30 BRT
        duracao_minutos: 90,
        cliente_nome: 'Longo',
      }),
      criarAgendamentoBase({
        id: 24,
        data_hora: '2026-07-16T14:00:00Z', // 11:00 BRT
        duracao_minutos: 30,
        cliente_nome: 'Colidido',
      }),
    ];

    const regras: RegraParaAviso[] = [
      criarRegraPadrao(1, 3), // quarta 15/07
      criarRegraPadrao(1, 4), // quinta 16/07
    ];

    const avisos = avaliarAvisosAgendamentosFuturos({ agendamentos, regras, bloqueios: [] }, AGORA);

    const conflitos = avisos.filter((a) => a.tipo === 'conflito_horario');
    expect(conflitos).toHaveLength(2);
    expect(conflitos[0]).toMatchObject({
      agendamentoId: 22,
      severidade: 'perigo',
    });
    expect(conflitos[1]).toMatchObject({
      agendamentoId: 23,
      severidade: 'perigo',
    });
  });

  it('detecta colisao com bloqueio posterior (deduplicando multiplos bloqueios) e fora de expediente em BRT', () => {
    const agendamentos: AgendamentoParaAviso[] = [
      // Quinta 16/07 as 19:00 BRT (fora do expediente 08:00-18:00) e dentro de 2 bloqueios
      criarAgendamentoBase({
        id: 31,
        data_hora: '2026-07-16T22:00:00Z',
        duracao_minutos: 60,
      }),
      // Sexta 17/07 sem regra de expediente cadastrada
      criarAgendamentoBase({
        id: 32,
        data_hora: '2026-07-17T13:00:00Z',
        duracao_minutos: 30,
      }),
    ];

    const bloqueios: BloqueioParaAviso[] = [
      {
        id: 1,
        profissional_id: 1,
        inicio: '2026-07-16T21:30:00Z',
        fim: '2026-07-16T23:30:00Z',
        motivo: 'Manutenção',
      },
      {
        id: 2,
        profissional_id: 1,
        inicio: '2026-07-16T22:00:00Z',
        fim: '2026-07-16T23:00:00Z',
        motivo: 'Segundo bloqueio',
      },
    ];

    const avisos = avaliarAvisosAgendamentosFuturos(
      { agendamentos, regras: [criarRegraPadrao(1, 4)], bloqueios },
      AGORA,
    );

    const bloqueios31 = avisos.filter(
      (a) => a.agendamentoId === 31 && a.tipo === 'colisao_bloqueio',
    );
    expect(bloqueios31).toHaveLength(1);
    expect(bloqueios31[0].severidade).toBe('perigo');
    expect(bloqueios31[0].descricao).toContain('Manutenção');
    expect(bloqueios31[0].links).toEqual([
      { rotulo: 'Abrir agendamento', href: '/painel/agenda?aba=proximos&agendamento=31' },
      { rotulo: 'Ver bloqueios', href: '/painel/disponibilidade' },
    ]);

    const exp31 = avisos.find((a) => a.agendamentoId === 31 && a.tipo === 'fora_expediente');
    expect(exp31).toBeDefined();
    expect(exp31!.links).toEqual([
      { rotulo: 'Abrir agendamento', href: '/painel/agenda?aba=proximos&agendamento=31' },
      { rotulo: 'Ver expediente', href: '/painel/disponibilidade' },
    ]);

    const exp32 = avisos.find((a) => a.agendamentoId === 32 && a.tipo === 'fora_expediente');
    expect(exp32).toBeDefined();
    expect(exp32!.descricao).toContain('não possui expediente configurado');
  });

  it('detecta profissional inativo, servico inativo e profissional desvinculado', () => {
    const agendamentos: AgendamentoParaAviso[] = [
      criarAgendamentoBase({
        id: 41,
        data_hora: '2026-07-16T12:00:00Z',
        profissional_ativo: false,
        servico_ativo: false,
        profissional_atende_servico: false,
      }),
      criarAgendamentoBase({
        id: 42,
        data_hora: '2026-07-16T14:00:00Z',
        profissional_ativo: true,
        servico_ativo: true,
        profissional_atende_servico: false,
      }),
    ];

    const avisos = avaliarAvisosAgendamentosFuturos(
      { agendamentos, regras: [criarRegraPadrao()], bloqueios: [] },
      AGORA,
    );

    expect(avisos.map((a) => `${a.agendamentoId}:${a.tipo}`)).toEqual([
      '41:profissional_inativo',
      '41:servico_inativo',
      '42:profissional_sem_servico',
    ]);
  });
});
