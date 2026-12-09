jest.mock('@/infra/whatsapp', () => ({
  enviarMensagemTemplate: jest.fn().mockResolvedValue({ messages: [{ id: 'mock-tpl-resumo' }] }),
  enviarMensagemTemplateComBotoes: jest.fn().mockResolvedValue({ messages: [{ id: 'mock-tpl' }] }),
}));

import { pool } from '@/infra/database';
import { enviarMensagemTemplate, enviarMensagemTemplateComBotoes } from '@/infra/whatsapp';
import { formatarDataDDMMYYYY, inicioDoDiaBRT } from '@/infra/data';
import { GET } from '@/app/api/cron/lembretes/route';

const mockEnviarTemplateSimples = enviarMensagemTemplate as jest.Mock;
const mockEnviarTemplate = enviarMensagemTemplateComBotoes as jest.Mock;

describe('app/api/cron/lembretes (integração)', () => {
  const CRON_SECRET = 'cron-secret-jest';
  const cronSecretOriginal = process.env.CRON_SECRET;

  let profissionalId: number;
  let servicoId: number;
  let clienteId: number;

  function criarRequest(authHeader?: string) {
    const headers: Record<string, string> = {};
    if (authHeader !== undefined) headers.authorization = authHeader;
    return new Request('http://localhost/api/cron/lembretes', { headers });
  }

  function hojeAs(horasDesdeInicioDoDia: number): Date {
    const inicio = inicioDoDiaBRT(new Date());
    return new Date(inicio.getTime() + horasDesdeInicioDoDia * 60 * 60 * 1000);
  }

  function amanhaAs(horasDesdeInicioDoDia: number): Date {
    const amanha = new Date(Date.now() + 24 * 60 * 60 * 1000);
    const inicio = inicioDoDiaBRT(amanha);
    return new Date(inicio.getTime() + horasDesdeInicioDoDia * 60 * 60 * 1000);
  }

  beforeAll(async () => {
    profissionalId = (
      await pool.query(
        `INSERT INTO profissionais (nome, ativo) VALUES ('Prof Cron Jest', true) RETURNING id`,
      )
    ).rows[0].id;

    servicoId = (
      await pool.query(
        `INSERT INTO servicos (nome, duracao_minutos, preco, ativo)
         VALUES ('Serviço Cron Jest', 30, 50, true) RETURNING id`,
      )
    ).rows[0].id;

    clienteId = (
      await pool.query(
        `INSERT INTO clientes (telefone, nome)
         VALUES ('5511900000401', 'Cliente Cron Jest') RETURNING id`,
      )
    ).rows[0].id;
  });

  beforeEach(async () => {
    process.env.CRON_SECRET = CRON_SECRET;
    mockEnviarTemplate.mockReset().mockResolvedValue({ messages: [{ id: 'mock-tpl' }] });
    mockEnviarTemplateSimples
      .mockReset()
      .mockResolvedValue({ messages: [{ id: 'mock-tpl-resumo' }] });
    await pool.query(`DELETE FROM resumos_diarios_funcionarios WHERE profissional_id = $1`, [
      profissionalId,
    ]);
    await pool.query(`DELETE FROM agendamentos WHERE profissional_id = $1`, [profissionalId]);
  });

  afterAll(async () => {
    await pool.query(`DELETE FROM resumos_diarios_funcionarios WHERE profissional_id = $1`, [
      profissionalId,
    ]);
    await pool.query(`DELETE FROM usuarios_admin WHERE email LIKE '%@cron-lembretes-jest.local'`);
    await pool.query(`DELETE FROM agendamentos WHERE profissional_id = $1`, [profissionalId]);
    await pool.query(`DELETE FROM clientes WHERE id = $1`, [clienteId]);
    await pool.query(`DELETE FROM servicos WHERE id = $1`, [servicoId]);
    await pool.query(`DELETE FROM profissionais WHERE id = $1`, [profissionalId]);

    if (cronSecretOriginal === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = cronSecretOriginal;

    await pool.end();
  });

  it('retorna 401 sem Authorization, com token inválido ou com CRON_SECRET indefinido', async () => {
    expect((await GET(criarRequest())).status).toBe(401);
    expect((await GET(criarRequest('Bearer errado'))).status).toBe(401);

    delete process.env.CRON_SECRET;
    expect((await GET(criarRequest('Bearer undefined'))).status).toBe(401);
  });

  it('envia lembrete apenas para agendamentos ativos de amanhã BRT sem lembrete e não reenvia', async () => {
    async function inserir(dataHora: Date, status: string, lembreteEnviado = false) {
      const { rows } = await pool.query(
        `INSERT INTO agendamentos
         (cliente_id, profissional_id, servico_id, data_hora, status, lembrete_enviado, duracao_minutos, preco)
         VALUES ($1, $2, $3, $4, $5, $6, 30, 50) RETURNING id`,
        [clienteId, profissionalId, servicoId, dataHora, status, lembreteEnviado],
      );
      return rows[0].id as number;
    }

    const elegivelAgendado = await inserir(amanhaAs(10), 'agendado', false);
    const elegivelConfirmado = await inserir(amanhaAs(14), 'confirmado', false);
    const jaEnviado = await inserir(amanhaAs(15), 'agendado', true);
    const cancelado = await inserir(amanhaAs(16), 'cancelado', false);
    const depoisDeAmanha = await inserir(
      new Date(amanhaAs(10).getTime() + 24 * 60 * 60 * 1000),
      'agendado',
      false,
    );

    const primeira = await GET(criarRequest(`Bearer ${CRON_SECRET}`));
    expect(primeira.status).toBe(200);
    const body1 = await primeira.json();
    expect(body1.ok).toBe(true);
    expect(body1.enviados).toBeGreaterThanOrEqual(2);
    expect(body1.falhas).toBe(0);

    const payloadsChamados = mockEnviarTemplate.mock.calls.map(
      (c) => c[0].payloadsBotoes as string[],
    );
    expect(payloadsChamados).toContainEqual([
      `lembrete_confirmar_${elegivelAgendado}`,
      `lembrete_nao_comparecer_${elegivelAgendado}`,
    ]);
    expect(payloadsChamados).toContainEqual([
      `lembrete_confirmar_${elegivelConfirmado}`,
      `lembrete_nao_comparecer_${elegivelConfirmado}`,
    ]);
    for (const ignorado of [jaEnviado, cancelado, depoisDeAmanha]) {
      expect(payloadsChamados).not.toContainEqual([
        `lembrete_confirmar_${ignorado}`,
        `lembrete_nao_comparecer_${ignorado}`,
      ]);
    }

    const { rows: atualizados } = await pool.query(
      `SELECT id, lembrete_enviado FROM agendamentos WHERE id = ANY($1::int[]) ORDER BY id`,
      [[elegivelAgendado, elegivelConfirmado]],
    );
    expect(atualizados.every((r) => r.lembrete_enviado === true)).toBe(true);

    // segunda execução não reenvia nenhum dos nossos agendamentos
    mockEnviarTemplate.mockClear();
    const segunda = await GET(criarRequest(`Bearer ${CRON_SECRET}`));
    expect(segunda.status).toBe(200);
    const payloadsSegunda = mockEnviarTemplate.mock.calls.map(
      (c) => c[0].payloadsBotoes as string[],
    );
    expect(payloadsSegunda).not.toContainEqual([
      `lembrete_confirmar_${elegivelAgendado}`,
      `lembrete_nao_comparecer_${elegivelAgendado}`,
    ]);
  });

  it('contabiliza falhas individualmente sem impedir envio dos demais lembretes', async () => {
    const {
      rows: [primeiro],
    } = await pool.query(
      `INSERT INTO agendamentos
       (cliente_id, profissional_id, servico_id, data_hora, status, lembrete_enviado, duracao_minutos, preco)
       VALUES ($1, $2, $3, $4, 'agendado', false, 30, 50) RETURNING id`,
      [clienteId, profissionalId, servicoId, amanhaAs(9)],
    );
    const {
      rows: [segundo],
    } = await pool.query(
      `INSERT INTO agendamentos
       (cliente_id, profissional_id, servico_id, data_hora, status, lembrete_enviado, duracao_minutos, preco)
       VALUES ($1, $2, $3, $4, 'agendado', false, 30, 50) RETURNING id`,
      [clienteId, profissionalId, servicoId, amanhaAs(11)],
    );

    mockEnviarTemplate.mockImplementation(async (input: { payloadsBotoes: string[] }) => {
      if (input.payloadsBotoes.includes(`lembrete_confirmar_${primeiro.id}`)) {
        throw new Error('erro simulado Meta');
      }
      return { messages: [{ id: 'ok' }] };
    });

    const resposta = await GET(criarRequest(`Bearer ${CRON_SECRET}`));
    const body = await resposta.json();

    expect(resposta.status).toBe(200);
    expect(body.falhas).toBeGreaterThanOrEqual(1);
    expect(body.enviados).toBeGreaterThanOrEqual(1);

    const { rows } = await pool.query(
      `SELECT id, lembrete_enviado FROM agendamentos WHERE id = ANY($1::int[]) ORDER BY id`,
      [[primeiro.id, segundo.id]],
    );
    expect(rows).toEqual([
      { id: primeiro.id, lembrete_enviado: false },
      { id: segundo.id, lembrete_enviado: true },
    ]);
  });

  it('envia resumo diário de agendamentos de hoje para funcionários ativos vinculados com >= 1 agendamento e não reenvia no mesmo dia', async () => {
    const profSemAgendamentosId = (
      await pool.query(
        `INSERT INTO profissionais (nome, ativo) VALUES ('Prof Sem Agendamento Jest', true) RETURNING id`,
      )
    ).rows[0].id as number;

    const telElegivel = '5511900000491';
    const telInativo = '5511900000492';
    const telSemProf = '5511900000493';
    const telSemAgendamentos = '5511900000494';

    try {
      await pool.query(
        `INSERT INTO usuarios_admin (email, senha_hash, role, telefone_notificacao, profissional_id, ativo)
         VALUES
           ('elegivel@cron-lembretes-jest.local', 'hash', 'funcionario', $1, $2, true),
           ('inativo@cron-lembretes-jest.local', 'hash', 'funcionario', $3, $2, false),
           ('gerente-sem-prof@cron-lembretes-jest.local', 'hash', 'gerente', $4, NULL, true),
           ('sem-telefone@cron-lembretes-jest.local', 'hash', 'funcionario', NULL, $2, true),
           ('sem-agendamentos@cron-lembretes-jest.local', 'hash', 'funcionario', $5, $6, true)`,
        [
          telElegivel,
          profissionalId,
          telInativo,
          telSemProf,
          telSemAgendamentos,
          profSemAgendamentosId,
        ],
      );

      // 2 ativos hoje + 1 cancelado hoje + 1 ativo amanhã -> deve contar apenas 2
      await pool.query(
        `INSERT INTO agendamentos
         (cliente_id, profissional_id, servico_id, data_hora, status, lembrete_enviado, duracao_minutos, preco)
         VALUES
           ($1, $2, $3, $4, 'agendado', false, 30, 50),
           ($1, $2, $3, $5, 'confirmado', false, 30, 50),
           ($1, $2, $3, $6, 'cancelado', false, 30, 50),
           ($1, $2, $3, $7, 'agendado', true, 30, 50)`,
        [clienteId, profissionalId, servicoId, hojeAs(9), hojeAs(11), hojeAs(14), amanhaAs(10)],
      );

      const resposta1 = await GET(criarRequest(`Bearer ${CRON_SECRET}`));
      expect(resposta1.status).toBe(200);
      const body1 = await resposta1.json();
      expect(body1.resumoFuncionarios.enviados).toBeGreaterThanOrEqual(1);
      expect(body1.resumoFuncionarios.falhas).toBe(0);

      expect(mockEnviarTemplateSimples).toHaveBeenCalledWith({
        telefone: telElegivel,
        nomeTemplate: 'resumo_agendamentos_dia',
        idiomaCodigo: 'pt_BR',
        parametrosCorpo: ['Prof Cron Jest', formatarDataDDMMYYYY(new Date()), '2'],
      });

      const telefonesChamados = mockEnviarTemplateSimples.mock.calls.map((c) => c[0].telefone);
      expect(telefonesChamados).not.toContain(telInativo);
      expect(telefonesChamados).not.toContain(telSemProf);
      expect(telefonesChamados).not.toContain(telSemAgendamentos);

      // segunda execução no mesmo dia não reenvia
      mockEnviarTemplateSimples.mockClear();
      const resposta2 = await GET(criarRequest(`Bearer ${CRON_SECRET}`));
      expect(resposta2.status).toBe(200);
      const telefonesSegunda = mockEnviarTemplateSimples.mock.calls.map((c) => c[0].telefone);
      expect(telefonesSegunda).not.toContain(telElegivel);
    } finally {
      await pool.query(`DELETE FROM usuarios_admin WHERE email LIKE '%@cron-lembretes-jest.local'`);
      await pool.query(`DELETE FROM profissionais WHERE id = $1`, [profSemAgendamentosId]);
    }
  });

  it('duas execuções simultâneas do cron enviam exatamente 1 resumo diário por funcionário', async () => {
    const telConcorrente = '5511900000495';

    try {
      await pool.query(
        `INSERT INTO usuarios_admin (email, senha_hash, role, telefone_notificacao, profissional_id, ativo)
         VALUES ('concorrente@cron-lembretes-jest.local', 'hash', 'funcionario', $1, $2, true)`,
        [telConcorrente, profissionalId],
      );

      await pool.query(
        `INSERT INTO agendamentos
         (cliente_id, profissional_id, servico_id, data_hora, status, lembrete_enviado, duracao_minutos, preco)
         VALUES ($1, $2, $3, $4, 'agendado', false, 30, 50)`,
        [clienteId, profissionalId, servicoId, hojeAs(10)],
      );

      mockEnviarTemplateSimples.mockImplementation(async () => {
        await new Promise((resolve) => setTimeout(resolve, 60));
        return { messages: [{ id: 'wamid-resumo-concorrente' }] };
      });

      const [r1, r2] = await Promise.all([
        GET(criarRequest(`Bearer ${CRON_SECRET}`)),
        GET(criarRequest(`Bearer ${CRON_SECRET}`)),
      ]);
      expect(r1.status).toBe(200);
      expect(r2.status).toBe(200);

      const chamadasParaNosso = mockEnviarTemplateSimples.mock.calls.filter(
        (c) => c[0].telefone === telConcorrente,
      );
      expect(chamadasParaNosso).toHaveLength(1);
    } finally {
      await pool.query(
        `DELETE FROM usuarios_admin WHERE email = 'concorrente@cron-lembretes-jest.local'`,
      );
    }
  });

  it('contabiliza falha individual no resumo diário sem bloquear outros funcionários e permite retry', async () => {
    const outroProfId = (
      await pool.query(
        `INSERT INTO profissionais (nome, ativo) VALUES ('Prof Resumo Falha Jest', true) RETURNING id`,
      )
    ).rows[0].id as number;

    const telFalha = '5511900000496';
    const telOk = '5511900000497';

    try {
      await pool.query(
        `INSERT INTO usuarios_admin (email, senha_hash, role, telefone_notificacao, profissional_id, ativo)
         VALUES
           ('falha@cron-lembretes-jest.local', 'hash', 'funcionario', $1, $2, true),
           ('ok@cron-lembretes-jest.local', 'hash', 'funcionario', $3, $4, true)`,
        [telFalha, profissionalId, telOk, outroProfId],
      );

      await pool.query(
        `INSERT INTO agendamentos
         (cliente_id, profissional_id, servico_id, data_hora, status, lembrete_enviado, duracao_minutos, preco)
         VALUES
           ($1, $2, $3, $4, 'agendado', false, 30, 50),
           ($1, $5, $3, $6, 'agendado', false, 30, 50)`,
        [clienteId, profissionalId, servicoId, hojeAs(9), outroProfId, hojeAs(10)],
      );

      mockEnviarTemplateSimples.mockImplementation(async (input: { telefone: string }) => {
        if (input.telefone === telFalha) {
          throw new Error('erro simulado Meta resumo');
        }
        return { messages: [{ id: 'wamid-resumo-ok' }] };
      });

      const r1 = await GET(criarRequest(`Bearer ${CRON_SECRET}`));
      expect(r1.status).toBe(200);
      const body1 = await r1.json();
      expect(body1.resumoFuncionarios.falhas).toBeGreaterThanOrEqual(1);
      expect(body1.resumoFuncionarios.enviados).toBeGreaterThanOrEqual(1);

      // retry: agora funciona para telFalha, mas não reenvia para telOk
      mockEnviarTemplateSimples
        .mockReset()
        .mockResolvedValue({ messages: [{ id: 'wamid-resumo-retry' }] });

      const r2 = await GET(criarRequest(`Bearer ${CRON_SECRET}`));
      expect(r2.status).toBe(200);
      const telefonesRetry = mockEnviarTemplateSimples.mock.calls.map((c) => c[0].telefone);
      expect(telefonesRetry).toContain(telFalha);
      expect(telefonesRetry).not.toContain(telOk);
    } finally {
      await pool.query(
        `DELETE FROM resumos_diarios_funcionarios WHERE profissional_id = ANY($1::int[])`,
        [[profissionalId, outroProfId]],
      );
      await pool.query(
        `DELETE FROM usuarios_admin WHERE email IN ('falha@cron-lembretes-jest.local', 'ok@cron-lembretes-jest.local')`,
      );
      await pool.query(`DELETE FROM agendamentos WHERE profissional_id = $1`, [outroProfId]);
      await pool.query(`DELETE FROM profissionais WHERE id = $1`, [outroProfId]);
    }
  });
});
