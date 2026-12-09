jest.mock('@/infra/whatsapp', () => ({
  enviarMensagemTemplateComBotoes: jest.fn().mockResolvedValue({ messages: [{ id: 'mock-tpl' }] }),
}));

import { pool } from '@/infra/database';
import { enviarMensagemTemplateComBotoes } from '@/infra/whatsapp';
import { inicioDoDiaBRT } from '@/infra/data';
import { GET } from '@/app/api/cron/lembretes/route';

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
    await pool.query(`DELETE FROM agendamentos WHERE profissional_id = $1`, [profissionalId]);
  });

  afterAll(async () => {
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
      `lembrete_remarcar_${elegivelAgendado}`,
      `lembrete_cancelar_${elegivelAgendado}`,
    ]);
    expect(payloadsChamados).toContainEqual([
      `lembrete_remarcar_${elegivelConfirmado}`,
      `lembrete_cancelar_${elegivelConfirmado}`,
    ]);
    for (const ignorado of [jaEnviado, cancelado, depoisDeAmanha]) {
      expect(payloadsChamados).not.toContainEqual([
        `lembrete_remarcar_${ignorado}`,
        `lembrete_cancelar_${ignorado}`,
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
      `lembrete_remarcar_${elegivelAgendado}`,
      `lembrete_cancelar_${elegivelAgendado}`,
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
      if (input.payloadsBotoes.includes(`lembrete_cancelar_${primeiro.id}`)) {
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
});
