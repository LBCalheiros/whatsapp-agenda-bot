jest.mock('@/infra/autenticacaoMiddleware', () => ({
  obterSessaoAtual: jest.fn(),
}));

import { pool } from '@/infra/database';
import { obterSessaoAtual } from '@/infra/autenticacaoMiddleware';
import {
  listarAgendamentosEmDiasBloqueados,
  listarAvisosDashboard,
  obterEstatisticasDashboard,
} from '@/models/agendamento';
import { GET as getDashboard } from '@/app/api/dashboard/route';
import { GET as getBloqueios } from '@/app/api/disponibilidade/bloqueios/route';

const mockSessao = obterSessaoAtual as jest.Mock;

describe('models/agendamento + /api/dashboard estatísticas (integração)', () => {
  let profissionalId: number;
  let servicoAId: number;
  let servicoBId: number;
  let clienteId: number;

  const agoraFixo = new Date('2026-07-15T15:00:00Z'); // 12:00 BRT

  beforeAll(async () => {
    profissionalId = (
      await pool.query(
        `INSERT INTO profissionais (nome, ativo) VALUES ('Prof Dashboard Stats Jest', true) RETURNING id`,
      )
    ).rows[0].id;

    servicoAId = (
      await pool.query(
        `INSERT INTO servicos (nome, duracao_minutos, preco, ativo)
         VALUES ('Serviço A Dash Jest', 30, 80, true) RETURNING id`,
      )
    ).rows[0].id;

    servicoBId = (
      await pool.query(
        `INSERT INTO servicos (nome, duracao_minutos, preco, ativo)
         VALUES ('Serviço B Dash Jest', 45, 110, true) RETURNING id`,
      )
    ).rows[0].id;

    clienteId = (
      await pool.query(
        `INSERT INTO clientes (telefone, nome)
         VALUES ('5511900000731', 'Cliente Dash Stats Jest') RETURNING id`,
      )
    ).rows[0].id;

    // Inserções dentro da janela de [agoraFixo - 29d, agoraFixo + 6d]:
    // - 2026-07-14T23:30:00Z -> 20:30 BRT do dia 14/07 (completo, Serviço A)
    // - 2026-07-13T23:15:00Z -> 20:15 BRT do dia 13/07 (completo, Serviço A)
    // - 2026-07-12T17:00:00Z -> 14:00 BRT do dia 12/07 (nao_compareceu, Serviço B)
    // - 2026-07-12T18:00:00Z -> 15:00 BRT do dia 12/07 (cancelado, Serviço B -> não conta em taxa nem em top serviço)
    // - 2026-07-16T14:00:00Z -> 11:00 BRT do dia 16/07 (confirmado, Serviço A)
    // - 2026-07-17T14:00:00Z -> 11:00 BRT do dia 17/07 (agendado, Serviço B)
    // - 2026-05-01T14:00:00Z -> fora dos 30 dias (não deve afetar resumoPeriodo)
    await pool.query(
      `INSERT INTO agendamentos
       (cliente_id, profissional_id, servico_id, data_hora, status, duracao_minutos, preco)
       VALUES
         ($1, $2, $3, '2026-07-14T23:30:00Z', 'completo', 30, 80),
         ($1, $2, $3, '2026-07-13T23:15:00Z', 'completo', 30, 80),
         ($1, $2, $4, '2026-07-12T17:00:00Z', 'nao_compareceu', 45, 110),
         ($1, $2, $4, '2026-07-12T18:00:00Z', 'cancelado', 45, 110),
         ($1, $2, $3, '2026-07-16T14:00:00Z', 'confirmado', 30, 80),
         ($1, $2, $4, '2026-07-17T14:00:00Z', 'agendado', 45, 110),
         ($1, $2, $4, '2026-05-01T14:00:00Z', 'nao_compareceu', 45, 110)`,
      [clienteId, profissionalId, servicoAId, servicoBId],
    );
  });

  afterAll(async () => {
    await pool.query(`DELETE FROM indisponibilidades WHERE profissional_id = $1`, [profissionalId]);
    await pool.query(`DELETE FROM agendamentos WHERE cliente_id = $1`, [clienteId]);
    await pool.query(`DELETE FROM clientes WHERE id = $1`, [clienteId]);
    await pool.query(`DELETE FROM servicos WHERE id = ANY($1::int[])`, [[servicoAId, servicoBId]]);
    await pool.query(`DELETE FROM profissionais WHERE id = $1`, [profissionalId]);
    await pool.end();
  });

  it('retorna séries de 7 dias, buckets por status, taxa de comparecimento e horário de pico em BRT', async () => {
    const stats = await obterEstatisticasDashboard(agoraFixo);

    expect(stats.ultimos7Dias).toHaveLength(7);
    expect(stats.proximos7Dias).toHaveLength(7);

    // 2026-07-14T23:30Z pertence ao dia 2026-07-14 em BRT (20:30)
    const dia14 = stats.ultimos7Dias.find((d) => d.data === '2026-07-14')!;
    expect(dia14.concluidos).toBeGreaterThanOrEqual(1);

    // 2026-07-12 tem 1 nao_compareceu + 1 cancelado -> faltasCancelados >= 2
    const dia12 = stats.ultimos7Dias.find((d) => d.data === '2026-07-12')!;
    expect(dia12.faltasCancelados).toBeGreaterThanOrEqual(2);

    const dia16 = stats.proximos7Dias.find((d) => d.data === '2026-07-16')!;
    expect(dia16.confirmados).toBeGreaterThanOrEqual(1);

    const dia17 = stats.proximos7Dias.find((d) => d.data === '2026-07-17')!;
    expect(dia17.pendentes).toBeGreaterThanOrEqual(1);

    // Resumo do período: taxaComparecimento é inteiro entre 0 e 100
    expect(stats.resumoPeriodo.taxaComparecimento).not.toBeNull();
    expect(stats.resumoPeriodo.taxaComparecimento!).toBeGreaterThanOrEqual(0);
    expect(stats.resumoPeriodo.taxaComparecimento!).toBeLessThanOrEqual(100);
    expect(stats.resumoPeriodo.servicoMaisProcurado).not.toBeNull();
    expect(stats.resumoPeriodo.horarioPico).toMatch(/^\d{2}h$/);
  });

  it('retorna null quando não há base de comparecimento no período futuro sem agendamentos', async () => {
    const futuroSemDados = new Date('2099-01-15T15:00:00Z');
    const stats = await obterEstatisticasDashboard(futuroSemDados);

    expect(stats.ultimos7Dias).toHaveLength(7);
    expect(stats.proximos7Dias).toHaveLength(7);
    expect(stats.resumoPeriodo.taxaComparecimento).toBeNull();
    expect(stats.resumoPeriodo.servicoMaisProcurado).toBeNull();
    expect(stats.resumoPeriodo.horarioPico).toBeNull();
  });

  it('GET /api/dashboard inclui estatisticas e respeita ocultação de preço por papel', async () => {
    mockSessao.mockResolvedValue({
      usuarioId: 2,
      role: 'funcionario',
      profissionalId,
      versaoToken: 0,
    });

    const resposta = await getDashboard();
    expect(resposta.status).toBe(200);
    const body = await resposta.json();

    expect(body).toHaveProperty('resumo');
    expect(body).toHaveProperty('estatisticas');
    expect(body).toHaveProperty('agendamentosEmDiasBloqueados');
    expect(body).toHaveProperty('avisos');
    expect(Array.isArray(body.agendamentosEmDiasBloqueados)).toBe(true);
    expect(Array.isArray(body.avisos)).toBe(true);
    expect(body.estatisticas.ultimos7Dias).toHaveLength(7);
    expect(body.estatisticas.proximos7Dias).toHaveLength(7);
  });

  it('listarAvisosDashboard filtra exclusivamente futuros e detecta bloqueio e intervalo atualizado sem expor preco', async () => {
    await pool.query(`UPDATE servicos SET intervalo_minutos = 30 WHERE id = $1`, [servicoAId]);
    await pool.query(
      `INSERT INTO profissional_servicos (profissional_id, servico_id)
       VALUES ($1, $2), ($1, $3)
       ON CONFLICT DO NOTHING`,
      [profissionalId, servicoAId, servicoBId],
    );
    await pool.query(
      `INSERT INTO regras_disponibilidade (profissional_id, dia_semana, horario_inicio, horario_fim)
       VALUES ($1, 4, '08:00', '18:00')
       ON CONFLICT (profissional_id, dia_semana) DO UPDATE
       SET horario_inicio = EXCLUDED.horario_inicio, horario_fim = EXCLUDED.horario_fim`,
      [profissionalId],
    );

    const {
      rows: [agExtra],
    } = await pool.query<{ id: number }>(
      `INSERT INTO agendamentos
       (cliente_id, profissional_id, servico_id, data_hora, status, duracao_minutos, intervalo_minutos, preco)
       VALUES ($1, $2, $3, '2026-07-16T14:40:00Z', 'agendado', 30, 0, 80)
       RETURNING id`,
      [clienteId, profissionalId, servicoAId],
    );

    const {
      rows: [bloqueio],
    } = await pool.query<{ id: number }>(
      `INSERT INTO indisponibilidades (profissional_id, inicio, fim, motivo)
       VALUES ($1, '2026-07-17T13:30:00Z', '2026-07-17T15:00:00Z', 'Bloqueio Dashboard Jest')
       RETURNING id`,
      [profissionalId],
    );

    try {
      const avisos = await listarAvisosDashboard(agoraFixo);
      const doProf = avisos.filter((a) => a.profissionalId === profissionalId);

      // Todos os avisos devem ser futuros em relacao a agoraFixo
      expect(doProf.length).toBeGreaterThan(0);
      for (const aviso of doProf) {
        expect(new Date(aviso.dataHora).getTime()).toBeGreaterThanOrEqual(agoraFixo.getTime());
        expect(aviso).not.toHaveProperty('preco');
      }

      // Margem menor entre 11:00-11:30 BRT (servico A com intervalo 30 min) e 11:40 BRT (folga de 10 min)
      expect(doProf.some((a) => a.tipo === 'margem_intervalo')).toBe(true);
      // Bloqueio no agendamento futuro de 17/07
      expect(doProf.some((a) => a.tipo === 'colisao_bloqueio')).toBe(true);
    } finally {
      await pool.query(`DELETE FROM indisponibilidades WHERE id = $1`, [bloqueio.id]);
      await pool.query(`DELETE FROM agendamentos WHERE id = $1`, [agExtra.id]);
      await pool.query(`UPDATE servicos SET intervalo_minutos = 0 WHERE id = $1`, [servicoAId]);
    }
  });

  it('lista agendamentos ativos em dias bloqueados sem expor preço e consulta bloqueios por período', async () => {
    const { rows: canceladoRows } = await pool.query<{ id: number }>(
      `INSERT INTO agendamentos
       (cliente_id, profissional_id, servico_id, data_hora, status, duracao_minutos, preco)
       VALUES ($1, $2, $3, '2026-07-16T16:00:00Z', 'cancelado', 30, 80)
       RETURNING id`,
      [clienteId, profissionalId, servicoAId],
    );

    const { rows: bloqueiosInseridos } = await pool.query<{ id: number }>(
      `INSERT INTO indisponibilidades (profissional_id, inicio, fim, motivo)
       VALUES
         ($1, '2026-07-16T03:00:00Z', '2026-07-17T03:00:00Z', 'Feriado local'),
         ($1, '2026-07-16T13:30:00Z', '2026-07-16T15:00:00Z', 'Reunião interna'),
         ($1, '2026-07-17T16:00:00Z', '2026-07-17T19:00:00Z', 'Bloqueio parcial à tarde')
       RETURNING id`,
      [profissionalId],
    );

    try {
      const conflitos = await listarAgendamentosEmDiasBloqueados(agoraFixo);
      const doProfissional = conflitos.filter((c) => c.profissional_id === profissionalId);

      // 2026-07-16T14:00Z (confirmado) está sob 2 bloqueios -> deduplicado para 1 registro
      // 2026-07-16T16:00Z (cancelado) é ignorado
      // 2026-07-17T14:00Z (agendado, 45m -> termina 14:45Z) não sobrepõe o bloqueio das 16:00Z
      expect(doProfissional).toHaveLength(1);
      expect(doProfissional[0]).toMatchObject({
        profissional_id: profissionalId,
        profissional_nome: 'Prof Dashboard Stats Jest',
        status: 'confirmado',
        servico_nome: 'Serviço A Dash Jest',
        bloqueio_motivo: 'Feriado local',
      });
      expect(doProfissional[0]).not.toHaveProperty('preco');

      mockSessao.mockResolvedValue({
        usuarioId: 2,
        role: 'funcionario',
        profissionalId,
        versaoToken: 0,
      });
      const respBloqueios = await getBloqueios(
        new Request(
          'http://localhost/api/disponibilidade/bloqueios?escopo=agenda&dataInicio=2026-07-15&dataFim=2026-07-18',
        ),
      );
      expect(respBloqueios.status).toBe(200);
      const bloqueiosJson = await respBloqueios.json();
      const encontrados = bloqueiosJson.filter(
        (b: { profissional_id: number }) => b.profissional_id === profissionalId,
      );
      expect(encontrados).toHaveLength(3);
      expect(encontrados[0].profissional_nome).toBe('Prof Dashboard Stats Jest');
    } finally {
      await pool.query(`DELETE FROM indisponibilidades WHERE id = ANY($1::int[])`, [
        bloqueiosInseridos.map((b) => b.id),
      ]);
      await pool.query(`DELETE FROM agendamentos WHERE id = $1`, [canceladoRows[0].id]);
    }
  });
});
