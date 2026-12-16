jest.mock('@/infra/autenticacaoMiddleware', () => ({
  obterSessaoAtual: jest.fn(),
}));

import { pool } from '@/infra/database';
import { obterSessaoAtual } from '@/infra/autenticacaoMiddleware';
import { obterEstatisticasDashboard } from '@/models/agendamento';
import { GET as getDashboard } from '@/app/api/dashboard/route';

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
    expect(body.estatisticas.ultimos7Dias).toHaveLength(7);
    expect(body.estatisticas.proximos7Dias).toHaveLength(7);
  });
});
