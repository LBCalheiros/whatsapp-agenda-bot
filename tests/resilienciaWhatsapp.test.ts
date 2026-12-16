jest.mock('@/infra/whatsapp', () => ({
  enviarMensagemTexto: jest.fn().mockResolvedValue({ messages: [{ id: 'mock-txt' }] }),
  enviarMensagemBotoes: jest.fn().mockResolvedValue({ messages: [{ id: 'mock-btn' }] }),
  enviarMensagemLista: jest.fn().mockResolvedValue({ messages: [{ id: 'mock-list' }] }),
  enviarMensagemTemplate: jest.fn().mockResolvedValue({ messages: [{ id: 'mock-tpl-simples' }] }),
  enviarMensagemTemplateComBotoes: jest.fn().mockResolvedValue({ messages: [{ id: 'mock-tpl' }] }),
}));

jest.mock('@/infra/autenticacaoMiddleware', () => ({
  obterSessaoAtual: jest.fn().mockResolvedValue({
    id: 1,
    email: 'admin@resiliencia.local',
    papel: 'gerente',
    profissional_id: null,
  }),
}));

import { createHmac } from 'crypto';
import { pool } from '@/infra/database';
import { AppError } from '@/infra/errors';
import { inicioDoDiaBRT } from '@/infra/data';
import {
  enviarMensagemTexto,
  enviarMensagemBotoes,
  enviarMensagemLista,
  enviarMensagemTemplateComBotoes,
} from '@/infra/whatsapp';
import * as idempotencia from '@/infra/idempotenciaWebhook';
import { processarMensagem } from '@/models/conversa';
import {
  buscarOuCriarConversaBot,
  iniciarAtendimento,
  listarMensagens,
} from '@/models/atendimento';
import { POST as postWebhook } from '@/app/api/webhook/route';
import { GET as getCronLembretes } from '@/app/api/cron/lembretes/route';
import { POST as postEncerrarAtendimento } from '@/app/api/atendimentos/[id]/encerrar/route';
import { POST as postMensagemAtendimento } from '@/app/api/atendimentos/[id]/mensagens/route';

const mockEnviarTexto = enviarMensagemTexto as jest.Mock;
const mockEnviarBotoes = enviarMensagemBotoes as jest.Mock;
const mockEnviarLista = enviarMensagemLista as jest.Mock;
const mockEnviarTemplate = enviarMensagemTemplateComBotoes as jest.Mock;

describe('Resiliência e testes adversariais (duplicidade, falhas parciais e concorrência)', () => {
  const SECRET = 'segredo-resiliencia-jest';
  const CRON_SECRET = 'cron-resiliencia-jest';
  const secretOriginal = process.env.WHATSAPP_APP_SECRET;
  const cronSecretOriginal = process.env.CRON_SECRET;

  const TELEFONE_BOT = '5511900000801';
  const TELEFONE_ATEND = '5511900000802';
  const TELEFONE_CRON = '5511900000803';

  let profissionalId: number;
  let servicoId: number;
  let servicoSecundarioId: number;
  let clienteAtendId: number;
  let clienteCronId: number;

  function assinar(payload: string): string {
    const hash = createHmac('sha256', SECRET).update(payload).digest('hex');
    return `sha256=${hash}`;
  }

  function criarWebhookPost(payload: string): Request {
    return new Request('http://localhost/api/webhook', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-hub-signature-256': assinar(payload),
      },
      body: payload,
    });
  }

  function amanhaAs(horasDesdeInicioDoDia: number): Date {
    const amanha = new Date(Date.now() + 24 * 60 * 60 * 1000);
    const inicio = inicioDoDiaBRT(amanha);
    return new Date(inicio.getTime() + horasDesdeInicioDoDia * 60 * 60 * 1000);
  }

  beforeAll(async () => {
    profissionalId = (
      await pool.query(
        `INSERT INTO profissionais (nome, ativo, antecedencia_minima_horas)
         VALUES ('Prof Resiliencia Jest', true, 2) RETURNING id`,
      )
    ).rows[0].id;

    servicoId = (
      await pool.query(
        `INSERT INTO servicos (nome, duracao_minutos, preco, ativo)
         VALUES ('Servico Resiliencia Jest', 30, 80, true) RETURNING id`,
      )
    ).rows[0].id;

    // Segundo serviço ativo garante que menu_agendar sempre abra a escolha de serviço,
    // mesmo em um banco limpo (CI) sem outros serviços pré-cadastrados.
    servicoSecundarioId = (
      await pool.query(
        `INSERT INTO servicos (nome, duracao_minutos, preco, ativo)
         VALUES ('Servico Resiliencia Jest 2', 30, 80, true) RETURNING id`,
      )
    ).rows[0].id;

    await pool.query(
      `INSERT INTO profissional_servicos (profissional_id, servico_id)
       VALUES ($1, $2), ($1, $3)`,
      [profissionalId, servicoId, servicoSecundarioId],
    );

    // Regras de disponibilidade todos os dias 00:00-23:59
    await pool.query(
      `INSERT INTO regras_disponibilidade
       (profissional_id, dia_semana, horario_inicio, horario_fim, intervalo_minutos)
       SELECT $1, dia, '00:00', '23:59', 30
       FROM generate_series(0, 6) AS dia`,
      [profissionalId],
    );

    clienteAtendId = (
      await pool.query(
        `INSERT INTO clientes (telefone, nome) VALUES ($1, 'Cliente Atend Resiliencia') RETURNING id`,
        [TELEFONE_ATEND],
      )
    ).rows[0].id;

    clienteCronId = (
      await pool.query(
        `INSERT INTO clientes (telefone, nome) VALUES ($1, 'Cliente Cron Resiliencia') RETURNING id`,
        [TELEFONE_CRON],
      )
    ).rows[0].id;
  });

  beforeEach(async () => {
    process.env.WHATSAPP_APP_SECRET = SECRET;
    process.env.CRON_SECRET = CRON_SECRET;

    mockEnviarTexto.mockReset().mockResolvedValue({ messages: [{ id: 'mock-txt' }] });
    mockEnviarBotoes.mockReset().mockResolvedValue({ messages: [{ id: 'mock-btn' }] });
    mockEnviarLista.mockReset().mockResolvedValue({ messages: [{ id: 'mock-list' }] });
    mockEnviarTemplate.mockReset().mockResolvedValue({ messages: [{ id: 'mock-tpl' }] });

    await pool.query(`DELETE FROM agendamentos WHERE profissional_id = $1`, [profissionalId]);
    await pool.query(`DELETE FROM conversas WHERE telefone = ANY($1::text[])`, [
      [TELEFONE_BOT, TELEFONE_ATEND, TELEFONE_CRON],
    ]);
    await pool.query(
      `DELETE FROM mensagens_atendimento
       WHERE conversa_atendimento_id IN (
         SELECT id FROM conversas_atendimento WHERE cliente_id = $1
       )`,
      [clienteAtendId],
    );
    await pool.query(`DELETE FROM conversas_atendimento WHERE cliente_id = $1`, [clienteAtendId]);
    await pool.query(
      `DELETE FROM mensagens_whatsapp_processadas WHERE id LIKE 'wamid.resiliencia-%'`,
    );
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  afterAll(async () => {
    await pool.query(`DELETE FROM agendamentos WHERE profissional_id = $1`, [profissionalId]);
    await pool.query(`DELETE FROM conversas WHERE telefone = ANY($1::text[])`, [
      [TELEFONE_BOT, TELEFONE_ATEND, TELEFONE_CRON],
    ]);
    await pool.query(
      `DELETE FROM mensagens_atendimento
       WHERE conversa_atendimento_id IN (
         SELECT id FROM conversas_atendimento WHERE cliente_id = $1
       )`,
      [clienteAtendId],
    );
    await pool.query(`DELETE FROM conversas_atendimento WHERE cliente_id = $1`, [clienteAtendId]);
    await pool.query(`DELETE FROM regras_disponibilidade WHERE profissional_id = $1`, [
      profissionalId,
    ]);
    await pool.query(`DELETE FROM profissional_servicos WHERE profissional_id = $1`, [
      profissionalId,
    ]);
    await pool.query(`DELETE FROM clientes WHERE telefone = ANY($1::text[])`, [
      [TELEFONE_BOT, TELEFONE_ATEND, TELEFONE_CRON],
    ]);
    await pool.query(`DELETE FROM servicos WHERE id = ANY($1::int[])`, [
      [servicoId, servicoSecundarioId],
    ]);
    await pool.query(`DELETE FROM profissionais WHERE id = $1`, [profissionalId]);
    await pool.query(
      `DELETE FROM mensagens_whatsapp_processadas WHERE id LIKE 'wamid.resiliencia-%'`,
    );

    if (secretOriginal === undefined) delete process.env.WHATSAPP_APP_SECRET;
    else process.env.WHATSAPP_APP_SECRET = secretOriginal;

    if (cronSecretOriginal === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = cronSecretOriginal;

    await pool.end();
  });

  // =========================================================================
  // 1. WEBHOOK — FALHAS PARCIAIS, FALHAS DUPLAS E CONCORRÊNCIA
  // =========================================================================

  it('lote com 3 mensagens onde m2 falha: reentrega não reprocessa m1, reprocessa m2 e processa m3', async () => {
    const ts = Date.now();
    const id1 = `wamid.resiliencia-lote-1-${ts}`;
    const id2 = `wamid.resiliencia-lote-2-${ts}`;
    const id3 = `wamid.resiliencia-lote-3-${ts}`;

    // Cria 3 telefones distintos para observar exatamente qual foi chamado
    const tel1 = TELEFONE_BOT;
    const payload = JSON.stringify({
      entry: [
        {
          changes: [
            {
              value: {
                messages: [
                  { id: id1, from: tel1, type: 'text', text: { body: 'oi' } },
                  {
                    id: id2,
                    from: tel1,
                    type: 'interactive',
                    interactive: { type: 'button_reply', button_reply: { id: 'menu_agendar' } },
                  },
                  {
                    id: id3,
                    from: tel1,
                    type: 'interactive',
                    interactive: {
                      type: 'button_reply',
                      button_reply: { id: `servico_${servicoId}` },
                    },
                  },
                ],
              },
            },
          ],
        },
      ],
    });

    // m1 (enviarMenu) passa; m2 (listar serviços -> enviarMensagemBotoes) falha na 1a tentativa
    mockEnviarBotoes
      .mockResolvedValueOnce({ messages: [{ id: 'ok-1' }] })
      .mockRejectedValueOnce(new Error('Meta 500 em m2'));

    const res1 = await postWebhook(criarWebhookPost(payload));
    expect(res1.status).toBe(500);
    // m1 chamou enviarMenu (1), m2 tentou chamar enviarMensagemBotoes (2) e falhou, m3 não rodou
    expect(mockEnviarBotoes).toHaveBeenCalledTimes(2);

    // Reentrega do lote completo pela Meta: m1 já está 'concluida', m2 foi liberada, m3 é nova
    mockEnviarBotoes.mockReset().mockResolvedValue({ messages: [{ id: 'ok' }] });
    const res2 = await postWebhook(criarWebhookPost(payload));
    expect(res2.status).toBe(200);

    // m1 foi ignorada; m2 usa botões e m3 envia a lista de horários.
    expect(mockEnviarBotoes).toHaveBeenCalledTimes(1);
    expect(mockEnviarLista).toHaveBeenCalledTimes(1);
    expect(mockEnviarBotoes.mock.calls[0][0].corpo).toContain('Qual serviço');
    expect(mockEnviarLista.mock.calls[0][0].corpo).toContain('Escolha uma data');
  });

  it('falha dupla (processarMensagem + liberarMensagem falham): retorna 500 sem crash e lease expirado recupera', async () => {
    const id = `wamid.resiliencia-dupla-${Date.now()}`;
    const payload = JSON.stringify({
      entry: [
        {
          changes: [
            {
              value: {
                messages: [{ id, from: TELEFONE_BOT, type: 'text', text: { body: 'oi' } }],
              },
            },
          ],
        },
      ],
    });

    mockEnviarBotoes.mockRejectedValueOnce(new Error('Meta caiu'));
    jest
      .spyOn(idempotencia, 'liberarMensagem')
      .mockRejectedValueOnce(new Error('Postgres caiu na liberação'));

    const res1 = await postWebhook(criarWebhookPost(payload));
    expect(res1.status).toBe(500);
    expect(await res1.json()).toEqual({ ok: false });

    // Mensagem ficou presa em 'processando': reentrega imediata é ignorada
    mockEnviarBotoes.mockReset().mockResolvedValue({ messages: [{ id: 'ok' }] });
    const resImediata = await postWebhook(criarWebhookPost(payload));
    expect(resImediata.status).toBe(200);
    expect(mockEnviarBotoes).not.toHaveBeenCalled();

    // Após expirar o lease (simula 10 min), reentrega consegue recuperar e processar
    await pool.query(
      `UPDATE mensagens_whatsapp_processadas
       SET reivindicado_em = now() - interval '10 minutes'
       WHERE id = $1`,
      [id],
    );

    const resRecuperada = await postWebhook(criarWebhookPost(payload));
    expect(resRecuperada.status).toBe(200);
    expect(mockEnviarBotoes).toHaveBeenCalledTimes(1);
  });

  it('falha em reivindicarMensagem (banco fora do ar): retorna 500 JSON sem exceção não tratada', async () => {
    const id = `wamid.resiliencia-db-down-${Date.now()}`;
    const payload = JSON.stringify({
      entry: [
        {
          changes: [
            {
              value: {
                messages: [{ id, from: TELEFONE_BOT, type: 'text', text: { body: 'oi' } }],
              },
            },
          ],
        },
      ],
    });

    jest
      .spyOn(idempotencia, 'reivindicarMensagem')
      .mockRejectedValueOnce(new Error('connection terminated unexpectedly'));

    const res = await postWebhook(criarWebhookPost(payload));
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ ok: false });
  });

  it('rajada de 10 webhooks concorrentes com mesmo message.id processa exatamente 1 vez', async () => {
    const id = `wamid.resiliencia-rajada-${Date.now()}`;
    const payload = JSON.stringify({
      entry: [
        {
          changes: [
            {
              value: {
                messages: [{ id, from: TELEFONE_BOT, type: 'text', text: { body: 'oi' } }],
              },
            },
          ],
        },
      ],
    });

    const respostas = await Promise.all(
      Array.from({ length: 10 }, () => postWebhook(criarWebhookPost(payload))),
    );

    expect(respostas.every((r) => r.status === 200)).toBe(true);
    expect(mockEnviarBotoes).toHaveBeenCalledTimes(1);
  });

  // =========================================================================
  // 2. BOT — P1 EM CANCELAMENTO, REMARCAÇÃO E FALHA NO 2o ENVIO (enviarMenu)
  // =========================================================================

  it('erro da Meta após cancelarComoCliente não vaza mensagem técnica e mantém cancelamento + conversa encerrada', async () => {
    // Cria agendamento com >48h de antecedência para o cliente poder cancelar
    const clienteId = (
      await pool.query(
        `INSERT INTO clientes (telefone, nome) VALUES ($1, 'Cliente Bot Cancel')
         ON CONFLICT (telefone) DO UPDATE SET nome = EXCLUDED.nome RETURNING id`,
        [TELEFONE_BOT],
      )
    ).rows[0].id;

    const dataFutura = new Date(Date.now() + 72 * 60 * 60 * 1000);
    const agendamentoId = (
      await pool.query(
        `INSERT INTO agendamentos
         (cliente_id, profissional_id, servico_id, data_hora, status, duracao_minutos, preco)
         VALUES ($1, $2, $3, $4, 'agendado', 30, 80) RETURNING id`,
        [clienteId, profissionalId, servicoId, dataFutura],
      )
    ).rows[0].id;

    // Coloca conversa diretamente no estado de confirmação de cancelamento
    await pool.query(
      `INSERT INTO conversas (telefone, estado, contexto)
       VALUES ($1, 'fluxo_cancelamento_confirmando', $2)
       ON CONFLICT (telefone) DO UPDATE SET estado = EXCLUDED.estado, contexto = EXCLUDED.contexto`,
      [TELEFONE_BOT, JSON.stringify({ agendamentoId })],
    );

    mockEnviarTexto.mockRejectedValueOnce(
      new AppError('Token de acesso do WhatsApp expirado ou inválido', 401),
    );

    await expect(
      processarMensagem(TELEFONE_BOT, { tipo: 'botao', id: 'confirmar_cancelamento' }),
    ).rejects.toMatchObject({ statusCode: 401 });

    const { rows: ag } = await pool.query(`SELECT status FROM agendamentos WHERE id = $1`, [
      agendamentoId,
    ]);
    expect(ag[0].status).toBe('cancelado');

    const { rows: conv } = await pool.query(`SELECT estado FROM conversas WHERE telefone = $1`, [
      TELEFONE_BOT,
    ]);
    expect(conv[0].estado).toBe('encerrada');
    expect(mockEnviarTexto).toHaveBeenCalledTimes(1);
    expect(mockEnviarBotoes).not.toHaveBeenCalled();
  });

  it('erro da Meta após reagendarAgendamento não volta para fluxo de remarcação e preserva nova data', async () => {
    const clienteId = (
      await pool.query(
        `INSERT INTO clientes (telefone, nome) VALUES ($1, 'Cliente Bot Remarcar')
         ON CONFLICT (telefone) DO UPDATE SET nome = EXCLUDED.nome RETURNING id`,
        [TELEFONE_BOT],
      )
    ).rows[0].id;

    const dataOriginal = new Date(
      inicioDoDiaBRT(new Date(Date.now() + 72 * 60 * 60 * 1000)).getTime() + 10 * 60 * 60 * 1000,
    );
    const novaData = new Date(dataOriginal.getTime() + 2 * 60 * 60 * 1000);

    const agendamentoId = (
      await pool.query(
        `INSERT INTO agendamentos
         (cliente_id, profissional_id, servico_id, data_hora, status, duracao_minutos, preco)
         VALUES ($1, $2, $3, $4, 'agendado', 30, 80) RETURNING id`,
        [clienteId, profissionalId, servicoId, dataOriginal],
      )
    ).rows[0].id;

    await pool.query(
      `INSERT INTO conversas (telefone, estado, contexto)
       VALUES ($1, 'fluxo_remarcar_confirmando', $2)
       ON CONFLICT (telefone) DO UPDATE SET estado = EXCLUDED.estado, contexto = EXCLUDED.contexto`,
      [
        TELEFONE_BOT,
        JSON.stringify({
          agendamentoId,
          servicoId,
          duracaoMinutos: 30,
          novaDataHora: novaData.toISOString(),
        }),
      ],
    );

    mockEnviarTexto.mockRejectedValueOnce(
      new AppError('Erro ao enviar mensagem pelo WhatsApp', 502),
    );

    await expect(
      processarMensagem(TELEFONE_BOT, { tipo: 'botao', id: 'confirmar_remarcacao' }),
    ).rejects.toMatchObject({ statusCode: 502 });

    const { rows: ag } = await pool.query(`SELECT data_hora FROM agendamentos WHERE id = $1`, [
      agendamentoId,
    ]);
    expect(new Date(ag[0].data_hora).getTime()).toBe(novaData.getTime());

    const { rows: conv } = await pool.query(`SELECT estado FROM conversas WHERE telefone = $1`, [
      TELEFONE_BOT,
    ]);
    expect(conv[0].estado).toBe('encerrada');
    expect(mockEnviarBotoes).not.toHaveBeenCalled();
  });

  it('falha no envio da confirmação + reentrega do webhook não duplica agendamento', async () => {
    // Avança o bot até a tela de confirmação
    await processarMensagem(TELEFONE_BOT, { tipo: 'texto', valor: 'oi' });
    await processarMensagem(TELEFONE_BOT, { tipo: 'botao', id: 'menu_agendar' });
    await processarMensagem(TELEFONE_BOT, { tipo: 'botao', id: `servico_${servicoId}` });

    const escolhaData = mockEnviarLista.mock.calls
      .at(-1)?.[0]
      .secoes[0].linhas.find((linha: { id: string }) => linha.id.startsWith('data_')).id;
    await processarMensagem(TELEFONE_BOT, { tipo: 'botao', id: escolhaData });

    const chamadaHorarios = mockEnviarLista.mock.calls.at(-1)?.[0];
    const slotId = chamadaHorarios.secoes[0].linhas.find((linha: { id: string }) =>
      linha.id.startsWith('slot_'),
    ).id;
    await processarMensagem(TELEFONE_BOT, { tipo: 'botao', id: slotId });

    // Agora simula webhook recebendo o clique em confirmar_agendamento:
    // o envio do texto de confirmação falha (e o bot não envia menu depois dele)
    const id = `wamid.resiliencia-confirm-${Date.now()}`;
    const payload = JSON.stringify({
      entry: [
        {
          changes: [
            {
              value: {
                messages: [
                  {
                    id,
                    from: TELEFONE_BOT,
                    type: 'interactive',
                    interactive: {
                      type: 'button_reply',
                      button_reply: { id: 'confirmar_agendamento' },
                    },
                  },
                ],
              },
            },
          ],
        },
      ],
    });

    mockEnviarTexto.mockReset().mockRejectedValueOnce(new Error('Timeout na confirmação'));
    mockEnviarBotoes.mockReset().mockResolvedValue({ messages: [{ id: 'ok' }] });

    const res1 = await postWebhook(criarWebhookPost(payload));
    expect(res1.status).toBe(500);

    // Meta reentrega o mesmo clique em confirmar_agendamento:
    mockEnviarTexto.mockReset().mockResolvedValue({ messages: [{ id: 'ok' }] });
    const res2 = await postWebhook(criarWebhookPost(payload));
    expect(res2.status).toBe(200);

    // Deve existir EXATAMENTE 1 agendamento (não duplicou!)
    const { rows: agendamentos } = await pool.query(
      `SELECT id FROM agendamentos WHERE profissional_id = $1`,
      [profissionalId],
    );
    expect(agendamentos).toHaveLength(1);
  });

  // =========================================================================
  // 3. CRON DE LEMBRETES — CONCORRÊNCIA E FALHAS FORÇADAS
  // =========================================================================

  it('duas execuções simultâneas do cron enviam exatamente 1 lembrete por agendamento', async () => {
    const agendamentoId = (
      await pool.query(
        `INSERT INTO agendamentos
         (cliente_id, profissional_id, servico_id, data_hora, status, lembrete_enviado, duracao_minutos, preco)
         VALUES ($1, $2, $3, $4, 'agendado', false, 30, 80) RETURNING id`,
        [clienteCronId, profissionalId, servicoId, amanhaAs(10)],
      )
    ).rows[0].id;

    // Atraso simulado no envio para garantir sobreposição real entre as duas execuções
    mockEnviarTemplate.mockImplementation(async () => {
      await new Promise((r) => setTimeout(r, 80));
      return { messages: [{ id: 'wamid-cron-concorrente' }] };
    });

    const req1 = new Request('http://localhost/api/cron/lembretes', {
      headers: { authorization: `Bearer ${CRON_SECRET}` },
    });
    const req2 = new Request('http://localhost/api/cron/lembretes', {
      headers: { authorization: `Bearer ${CRON_SECRET}` },
    });

    const [r1, r2] = await Promise.all([getCronLembretes(req1), getCronLembretes(req2)]);
    expect(r1.status).toBe(200);
    expect(r2.status).toBe(200);

    const chamadasDoNosso = mockEnviarTemplate.mock.calls.filter((c) =>
      (c[0].payloadsBotoes as string[]).includes(`lembrete_confirmar_${agendamentoId}`),
    );
    expect(chamadasDoNosso).toHaveLength(1);
  });

  it('cron retorna 500 estruturado se o SELECT inicial falhar', async () => {
    jest.spyOn(pool, 'query').mockRejectedValueOnce(new Error('DB indisponível') as never);

    const req = new Request('http://localhost/api/cron/lembretes', {
      headers: { authorization: `Bearer ${CRON_SECRET}` },
    });

    const res = await getCronLembretes(req);
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ ok: false, error: 'Erro interno' });
  });

  it('cron contabiliza falha se UPDATE lembrete_enviado falhar após envio da Meta', async () => {
    const agendamentoId = (
      await pool.query(
        `INSERT INTO agendamentos
         (cliente_id, profissional_id, servico_id, data_hora, status, lembrete_enviado, duracao_minutos, preco)
         VALUES ($1, $2, $3, $4, 'agendado', false, 30, 80) RETURNING id`,
        [clienteCronId, profissionalId, servicoId, amanhaAs(13)],
      )
    ).rows[0].id;

    const queryOriginal = pool.query.bind(pool);
    jest.spyOn(pool, 'query').mockImplementation((...args: Parameters<typeof pool.query>) => {
      const sql = typeof args[0] === 'string' ? args[0] : '';
      if (sql.includes('UPDATE agendamentos') && sql.includes('lembrete_enviado = true')) {
        return Promise.reject(new Error('falha simulada no UPDATE')) as never;
      }
      return queryOriginal(...args);
    });

    const req = new Request('http://localhost/api/cron/lembretes', {
      headers: { authorization: `Bearer ${CRON_SECRET}` },
    });
    const res = await getCronLembretes(req);
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.falhas).toBeGreaterThanOrEqual(1);

    const { rows } = await queryOriginal(
      `SELECT lembrete_enviado FROM agendamentos WHERE id = $1`,
      [agendamentoId],
    );
    expect(rows[0].lembrete_enviado).toBe(false);
  });

  it('ATAQUE: agendamento cancelado após SELECT inicial do cron não deveria receber lembrete', async () => {
    const ag1 = (
      await pool.query(
        `INSERT INTO agendamentos
         (cliente_id, profissional_id, servico_id, data_hora, status, lembrete_enviado, duracao_minutos, preco)
         VALUES ($1, $2, $3, $4, 'agendado', false, 30, 80) RETURNING id`,
        [clienteCronId, profissionalId, servicoId, amanhaAs(8)],
      )
    ).rows[0].id;

    const ag2 = (
      await pool.query(
        `INSERT INTO agendamentos
         (cliente_id, profissional_id, servico_id, data_hora, status, lembrete_enviado, duracao_minutos, preco)
         VALUES ($1, $2, $3, $4, 'agendado', false, 30, 80) RETURNING id`,
        [clienteCronId, profissionalId, servicoId, amanhaAs(9)],
      )
    ).rows[0].id;

    // Quando o cron estiver enviando o lembrete do ag1, cancelamos o ag2 no banco!
    mockEnviarTemplate.mockImplementation(async (input: { payloadsBotoes: string[] }) => {
      if (input.payloadsBotoes.includes(`lembrete_confirmar_${ag1}`)) {
        await pool.query(`UPDATE agendamentos SET status = 'cancelado' WHERE id = $1`, [ag2]);
      }
      return { messages: [{ id: 'wamid-ataque-cron' }] };
    });

    const req = new Request('http://localhost/api/cron/lembretes', {
      headers: { authorization: `Bearer ${CRON_SECRET}` },
    });
    await getCronLembretes(req);

    const chamadasParaAg2Cancelado = mockEnviarTemplate.mock.calls.filter((c) =>
      (c[0].payloadsBotoes as string[]).includes(`lembrete_confirmar_${ag2}`),
    );
    // Esse teste DEVE FALHAR se o cron não re-verificar status IN ('agendado', 'confirmado') dentro do lock!
    expect(chamadasParaAg2Cancelado).toHaveLength(0);
  });

  // =========================================================================
  // 4. PAINEL DE ATENDIMENTO — CONCORRÊNCIA E FALHA DE ENVIO
  // =========================================================================

  it('5 cliques concorrentes em encerrar atendimento enviam exatamente 1 mensagem ao cliente', async () => {
    const atendimento = await iniciarAtendimento(clienteAtendId);
    mockEnviarTexto.mockClear();

    const resultados = await Promise.all(
      Array.from({ length: 5 }, () =>
        postEncerrarAtendimento(new Request('http://localhost/api/atendimentos/encerrar'), {
          params: Promise.resolve({ id: String(atendimento.id) }),
        }),
      ),
    );

    const statusCodes = resultados.map((r) => r.status).sort();
    expect(statusCodes).toEqual([200, 400, 400, 400, 400]);
    expect(mockEnviarTexto).toHaveBeenCalledTimes(1);
  });

  it('falha 131047 ao enviar mensagem no atendimento retorna 502 e NÃO grava mensagem fantasma', async () => {
    const atendimento = await iniciarAtendimento(clienteAtendId);
    mockEnviarTexto.mockRejectedValueOnce(
      new AppError('Janela de 24 horas expirada para enviar mensagem livre a este cliente', 502),
    );

    const req = new Request(`http://localhost/api/atendimentos/${atendimento.id}/mensagens`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ texto: 'Olá, ainda precisa de ajuda?' }),
    });

    const res = await postMensagemAtendimento(req, {
      params: Promise.resolve({ id: String(atendimento.id) }),
    });

    expect(res.status).toBe(502);
    const body = await res.json();
    expect(body.error).toMatch(/24 horas/i);

    const mensagens = await listarMensagens(atendimento.id);
    expect(mensagens).toHaveLength(0);
  });

  it('bloqueia envio manual de mensagem pela API enquanto conversa está em bot_ativo (400)', async () => {
    const conversaBot = await buscarOuCriarConversaBot(clienteAtendId);

    const req = new Request(`http://localhost/api/atendimentos/${conversaBot.id}/mensagens`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ texto: 'Tentando furar fila do bot' }),
    });

    const res = await postMensagemAtendimento(req, {
      params: Promise.resolve({ id: String(conversaBot.id) }),
    });

    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toMatch(/Assuma o atendimento/i);
    expect(mockEnviarTexto).not.toHaveBeenCalled();
    expect(await listarMensagens(conversaBot.id)).toHaveLength(0);
  });

  it('falha da Meta ao enviar mensagem de encerramento não impede encerramento nem retorna 500', async () => {
    const atendimento = await iniciarAtendimento(clienteAtendId);
    await pool.query(
      `INSERT INTO conversas (telefone, estado) VALUES ($1, 'aguardando_atendente')
       ON CONFLICT (telefone) DO UPDATE SET estado = 'aguardando_atendente'`,
      [TELEFONE_ATEND],
    );

    mockEnviarTexto.mockRejectedValueOnce(new AppError('Erro na Meta', 502));

    const res = await postEncerrarAtendimento(
      new Request(`http://localhost/api/atendimentos/${atendimento.id}/encerrar`, {
        method: 'POST',
      }),
      { params: Promise.resolve({ id: String(atendimento.id) }) },
    );

    expect(res.status).toBe(200);
    const { rows: conv } = await pool.query(`SELECT estado FROM conversas WHERE telefone = $1`, [
      TELEFONE_ATEND,
    ]);
    expect(conv[0].estado).toBe('encerrada');
  });

  // =========================================================================
  // 5. NOVAS PROTEÇÕES — ERRO PERMANENTE NO LOTE, ÍNDICES ÚNICOS E LIMPEZA CRON
  // =========================================================================

  it('erro permanente (401) em m1 conclui m1 e permite processar m2 no mesmo lote sem travar em 500', async () => {
    const ts = Date.now();
    const id1 = `wamid.resiliencia-perm-1-${ts}`;
    const id2 = `wamid.resiliencia-perm-2-${ts}`;

    const payload = JSON.stringify({
      entry: [
        {
          changes: [
            {
              value: {
                messages: [
                  { id: id1, from: TELEFONE_BOT, type: 'text', text: { body: 'oi 1' } },
                  { id: id2, from: TELEFONE_CRON, type: 'text', text: { body: 'oi 2' } },
                ],
              },
            },
          ],
        },
      ],
    });

    mockEnviarBotoes
      .mockRejectedValueOnce(new AppError('Token de acesso do WhatsApp expirado ou inválido', 401))
      .mockResolvedValueOnce({ messages: [{ id: 'ok-m2' }] });

    const res = await postWebhook(criarWebhookPost(payload));
    expect(res.status).toBe(200);
    expect(mockEnviarBotoes).toHaveBeenCalledTimes(2);

    const { rows } = await pool.query(
      `SELECT id, status FROM mensagens_whatsapp_processadas WHERE id = ANY($1::text[]) ORDER BY id`,
      [[id1, id2]],
    );
    expect(rows).toEqual([
      { id: id1, status: 'concluida' },
      { id: id2, status: 'concluida' },
    ]);
  });

  it('iniciarAtendimento concorrente cria exatamente 1 ticket aberto graças ao índice único parcial', async () => {
    const resultados = await Promise.all(
      Array.from({ length: 5 }, () => iniciarAtendimento(clienteAtendId)),
    );

    const idsUnicos = new Set(resultados.map((a) => a.id));
    expect(idsUnicos.size).toBe(1);

    const { rows } = await pool.query(
      `SELECT id FROM conversas_atendimento
       WHERE cliente_id = $1 AND status IN ('aguardando_humano', 'humano_ativo')`,
      [clienteAtendId],
    );
    expect(rows).toHaveLength(1);
  });

  it('índice único (cliente_id, data_hora) impede segundo agendamento ativo do mesmo cliente no mesmo horário', async () => {
    const { criarAgendamento } = await import('@/models/agendamento');

    const outroProfId = (
      await pool.query(
        `INSERT INTO profissionais (nome, ativo, antecedencia_minima_horas)
         VALUES ('Prof Resiliencia 2', true, 2) RETURNING id`,
      )
    ).rows[0].id;

    try {
      await pool.query(
        `INSERT INTO profissional_servicos (profissional_id, servico_id) VALUES ($1, $2)`,
        [outroProfId, servicoId],
      );
      await pool.query(
        `INSERT INTO regras_disponibilidade
         (profissional_id, dia_semana, horario_inicio, horario_fim, intervalo_minutos)
         SELECT $1, dia, '00:00', '23:59', 30
         FROM generate_series(0, 6) AS dia`,
        [outroProfId],
      );

      const dataHora = amanhaAs(15);

      await criarAgendamento({
        clienteId: clienteCronId,
        profissionalId,
        servicoId,
        dataHora,
      });

      await expect(
        criarAgendamento({
          clienteId: clienteCronId,
          profissionalId: outroProfId,
          servicoId,
          dataHora,
        }),
      ).rejects.toMatchObject({
        statusCode: 409,
        message: expect.stringMatching(/já possui um agendamento nesse horário/i),
      });
    } finally {
      await pool.query(`DELETE FROM agendamentos WHERE profissional_id = $1`, [outroProfId]);
      await pool.query(`DELETE FROM regras_disponibilidade WHERE profissional_id = $1`, [
        outroProfId,
      ]);
      await pool.query(`DELETE FROM profissional_servicos WHERE profissional_id = $1`, [
        outroProfId,
      ]);
      await pool.query(`DELETE FROM profissionais WHERE id = $1`, [outroProfId]);
    }
  });

  it('cron de lembretes limpa registros de idempotência com mais de 30 dias', async () => {
    const idAntigo = `wamid.resiliencia-antigo-${Date.now()}`;
    const idRecente = `wamid.resiliencia-recente-${Date.now()}`;

    await pool.query(
      `INSERT INTO mensagens_whatsapp_processadas (id, status, criado_em)
       VALUES ($1, 'concluida', now() - interval '45 days'),
              ($2, 'concluida', now())`,
      [idAntigo, idRecente],
    );

    const req = new Request('http://localhost/api/cron/lembretes', {
      headers: { authorization: `Bearer ${CRON_SECRET}` },
    });
    const res = await getCronLembretes(req);
    expect(res.status).toBe(200);

    const { rows } = await pool.query(
      `SELECT id FROM mensagens_whatsapp_processadas WHERE id = ANY($1::text[])`,
      [[idAntigo, idRecente]],
    );
    expect(rows.map((r) => r.id)).toEqual([idRecente]);
  });
});
