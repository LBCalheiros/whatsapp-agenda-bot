jest.mock('@/infra/autenticacaoMiddleware', () => ({
  obterSessaoAtual: jest.fn(),
}));

import { pool } from '@/infra/database';
import { obterSessaoAtual } from '@/infra/autenticacaoMiddleware';
import {
  criarDataBRT,
  formatarDataYYYYMMDD,
  paraHorarioLocal,
  paraInstanteReal,
} from '@/infra/data';
import { POST as postAgendamentoManual } from '@/app/api/agendamentos/manual/route';

const mockSessao = obterSessaoAtual as jest.Mock;

function horarioBRT(diaBase: Date, hora: number, minuto: number): Date {
  const local = paraHorarioLocal(diaBase);
  local.setUTCHours(hora, minuto, 0, 0);
  return paraInstanteReal(local);
}

describe('app/api/agendamentos/manual (integração)', () => {
  let profissionalId: number;
  let servicoId: number;

  const sessaoGerente = { usuarioId: 1, role: 'gerente', profissionalId: null, versaoToken: 0 };
  const sessaoFuncionario = {
    usuarioId: 2,
    role: 'funcionario',
    profissionalId: null as number | null,
    versaoToken: 0,
  };

  const diaFuturoStr = formatarDataYYYYMMDD(new Date(Date.now() + 11 * 24 * 60 * 60 * 1000));
  const diaFuturo = criarDataBRT(diaFuturoStr);
  const TELEFONES = ['5511900000601', '5511900000602', '5511900000603', '5511900000604'];

  beforeAll(async () => {
    profissionalId = (
      await pool.query(
        `INSERT INTO profissionais (nome, ativo) VALUES ('Prof Manual API Jest', true) RETURNING id`,
      )
    ).rows[0].id;
    sessaoFuncionario.profissionalId = profissionalId;

    servicoId = (
      await pool.query(
        `INSERT INTO servicos (nome, duracao_minutos, intervalo_minutos, preco, ativo)
         VALUES ('Serviço Manual API Jest', 60, 30, 150, true) RETURNING id`,
      )
    ).rows[0].id;

    await pool.query(
      `INSERT INTO profissional_servicos (profissional_id, servico_id) VALUES ($1, $2)`,
      [profissionalId, servicoId],
    );
  });

  afterEach(async () => {
    mockSessao.mockReset();
    await pool.query(`DELETE FROM agendamentos WHERE profissional_id = $1`, [profissionalId]);
  });

  afterAll(async () => {
    await pool.query(`DELETE FROM agendamentos WHERE profissional_id = $1`, [profissionalId]);
    await pool.query(`DELETE FROM clientes WHERE telefone = ANY($1::text[])`, [TELEFONES]);
    await pool.query(`DELETE FROM profissional_servicos WHERE profissional_id = $1`, [
      profissionalId,
    ]);
    await pool.query(`DELETE FROM servicos WHERE id = $1`, [servicoId]);
    await pool.query(`DELETE FROM profissionais WHERE id = $1`, [profissionalId]);
    await pool.end();
  });

  it('rejeita conflito de intervalo quando ignorarIntervalo é omitido ou false', async () => {
    mockSessao.mockResolvedValue(sessaoGerente);

    const base = horarioBRT(diaFuturo, 10, 0);
    const respBase = await postAgendamentoManual(
      new Request('http://localhost/api/agendamentos/manual', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          telefone: TELEFONES[0],
          profissionalId,
          servicoId,
          dataHora: base.toISOString(),
        }),
      }),
    );
    expect(respBase.status).toBe(201);

    const colado = horarioBRT(diaFuturo, 11, 0);

    const respOmitido = await postAgendamentoManual(
      new Request('http://localhost/api/agendamentos/manual', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          telefone: TELEFONES[1],
          profissionalId,
          servicoId,
          dataHora: colado.toISOString(),
        }),
      }),
    );
    expect(respOmitido.status).toBe(400);

    const respFalse = await postAgendamentoManual(
      new Request('http://localhost/api/agendamentos/manual', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          telefone: TELEFONES[1],
          profissionalId,
          servicoId,
          dataHora: colado.toISOString(),
          ignorarIntervalo: false,
        }),
      }),
    );
    expect(respFalse.status).toBe(400);
  });

  it('permite horário colado com ignorarIntervalo=true para gerente e funcionário, bloqueando sobreposição de duração', async () => {
    mockSessao.mockResolvedValue(sessaoGerente);

    const base = horarioBRT(diaFuturo, 10, 0);
    const respBase = await postAgendamentoManual(
      new Request('http://localhost/api/agendamentos/manual', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          telefone: TELEFONES[0],
          profissionalId,
          servicoId,
          dataHora: base.toISOString(),
        }),
      }),
    );
    expect(respBase.status).toBe(201);

    // Gerente encaixa colado logo após (11:00)
    const respGerenteColado = await postAgendamentoManual(
      new Request('http://localhost/api/agendamentos/manual', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          telefone: TELEFONES[1],
          profissionalId,
          servicoId,
          dataHora: horarioBRT(diaFuturo, 11, 0).toISOString(),
          ignorarIntervalo: true,
        }),
      }),
    );
    expect(respGerenteColado.status).toBe(201);

    // Funcionário encaixa colado logo antes (09:00)
    mockSessao.mockResolvedValue(sessaoFuncionario);
    const respFuncColado = await postAgendamentoManual(
      new Request('http://localhost/api/agendamentos/manual', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          telefone: TELEFONES[2],
          profissionalId,
          servicoId,
          dataHora: horarioBRT(diaFuturo, 9, 0).toISOString(),
          ignorarIntervalo: true,
        }),
      }),
    );
    expect(respFuncColado.status).toBe(201);

    // Sobreposição real de duração (10:30) continua sendo rejeitada mesmo com ignorarIntervalo=true
    const respSobreposicao = await postAgendamentoManual(
      new Request('http://localhost/api/agendamentos/manual', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          telefone: TELEFONES[3],
          profissionalId,
          servicoId,
          dataHora: horarioBRT(diaFuturo, 10, 30).toISOString(),
          ignorarIntervalo: true,
        }),
      }),
    );
    expect(respSobreposicao.status).toBe(400);
  });
});
