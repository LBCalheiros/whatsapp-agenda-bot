jest.mock('@/infra/whatsapp', () => ({
  enviarMensagemTexto: jest.fn().mockResolvedValue({ messages: [{ id: 'mock-notif' }] }),
  enviarMensagemBotoes: jest.fn().mockResolvedValue({ messages: [{ id: 'mock-btn' }] }),
  enviarMensagemLista: jest.fn().mockImplementation((input) => {
    const botoes = input.secoes.flatMap((secao: { linhas: { id: string; titulo: string }[] }) =>
      secao.linhas.map((linha) => ({ id: linha.id, titulo: linha.titulo })),
    );
    const { enviarMensagemBotoes } = jest.requireMock('@/infra/whatsapp');
    enviarMensagemBotoes({ telefone: input.telefone, corpo: input.corpo, botoes });
    return Promise.resolve({ messages: [{ id: 'mock-list' }] });
  }),
}));

import { pool } from '@/infra/database';
import { enviarMensagemBotoes, enviarMensagemTexto } from '@/infra/whatsapp';
import {
  assumirAtendimento,
  buscarAtendimentoAbertoPorTelefone,
  buscarAtendimentoPorId,
  buscarOuCriarConversaBot,
  encerrarAtendimento,
  encerrarAtendimentosExpirados,
  encerrarConversaBot,
  excluirAtendimentoEncerrado,
  iniciarAtendimento,
  listarAtendimentos,
  listarMensagens,
  registrarMensagem,
} from '@/models/atendimento';
import { criarUsuarioAdmin } from '@/models/usuarioAdmin';
import { processarMensagem } from '@/models/conversa';

const mockEnviarTexto = enviarMensagemTexto as jest.Mock;
const mockEnviarBotoes = enviarMensagemBotoes as jest.Mock;

describe('models/atendimento (integração)', () => {
  const TELEFONE_CLIENTE = '5511900000601';
  const TELEFONE_NOTIF = '5511900000602';
  const TELEFONE_BOT = '5511900000603';
  let clienteId: number;
  let funcionarioId: number;
  let profissionalId: number;
  let servicoId: number;

  beforeAll(async () => {
    clienteId = (
      await pool.query(
        `INSERT INTO clientes (telefone, nome)
         VALUES ($1, 'Cliente Atendimento Jest') RETURNING id`,
        [TELEFONE_CLIENTE],
      )
    ).rows[0].id;

    const func = await criarUsuarioAdmin(
      `jest-atend-${Date.now()}@teste.local`,
      'senhaSegura123',
      TELEFONE_NOTIF,
      'funcionario',
    );
    funcionarioId = func.id;

    profissionalId = (
      await pool.query(
        `INSERT INTO profissionais (nome, ativo, antecedencia_minima_horas)
         VALUES ('Prof Bot Atendimento Jest', true, 2) RETURNING id`,
      )
    ).rows[0].id;
    servicoId = (
      await pool.query(
        `INSERT INTO servicos (nome, duracao_minutos, preco, ativo)
         VALUES ('000 Serviço Bot Atendimento Jest', 30, 50, true) RETURNING id`,
      )
    ).rows[0].id;
    await pool.query(
      `INSERT INTO profissional_servicos (profissional_id, servico_id) VALUES ($1, $2)`,
      [profissionalId, servicoId],
    );
    await pool.query(
      `INSERT INTO regras_disponibilidade
       (profissional_id, dia_semana, horario_inicio, horario_fim, intervalo_minutos)
       SELECT $1, dia, '00:00', '23:59', 45 FROM generate_series(0, 6) AS dia`,
      [profissionalId],
    );
  });

  beforeEach(async () => {
    mockEnviarTexto.mockReset().mockResolvedValue({ messages: [{ id: 'mock-notif' }] });
    mockEnviarBotoes.mockClear();
    await pool.query(
      `DELETE FROM mensagens_atendimento
       WHERE conversa_atendimento_id IN (
         SELECT id FROM conversas_atendimento WHERE cliente_id = $1
       )`,
      [clienteId],
    );
    await pool.query(`DELETE FROM conversas_atendimento WHERE cliente_id = $1`, [clienteId]);
  });

  afterAll(async () => {
    await pool.query(
      `DELETE FROM mensagens_atendimento
       WHERE conversa_atendimento_id IN (
         SELECT id FROM conversas_atendimento WHERE cliente_id = $1
       )`,
      [clienteId],
    );
    await pool.query(`DELETE FROM conversas_atendimento WHERE cliente_id = $1`, [clienteId]);
    await pool.query(`DELETE FROM usuarios_admin WHERE id = $1`, [funcionarioId]);
    await pool.query(`DELETE FROM clientes WHERE id = $1`, [clienteId]);
    await pool.query(`DELETE FROM regras_disponibilidade WHERE profissional_id = $1`, [
      profissionalId,
    ]);
    await pool.query(`DELETE FROM profissional_servicos WHERE profissional_id = $1`, [
      profissionalId,
    ]);
    await pool.query(`DELETE FROM servicos WHERE id = $1`, [servicoId]);
    await pool.query(`DELETE FROM profissionais WHERE id = $1`, [profissionalId]);
    await pool.end();
  });

  it('inicia atendimento de forma idempotente e não falha se a notificação WhatsApp der erro', async () => {
    mockEnviarTexto.mockRejectedValueOnce(new Error('WhatsApp fora do ar'));

    const primeiro = await iniciarAtendimento(clienteId);
    expect(primeiro.status).toBe('aguardando_humano');
    expect(mockEnviarTexto).toHaveBeenCalledWith(
      TELEFONE_NOTIF,
      expect.stringContaining('Cliente Atendimento Jest'),
    );

    // segunda chamada para o mesmo cliente retorna o mesmo atendimento sem criar duplicado
    mockEnviarTexto.mockClear();
    const segundo = await iniciarAtendimento(clienteId);
    expect(segundo.id).toBe(primeiro.id);
    expect(mockEnviarTexto).not.toHaveBeenCalled();

    const aberto = await buscarAtendimentoAbertoPorTelefone(TELEFONE_CLIENTE);
    expect(aberto?.id).toBe(primeiro.id);
  });

  it('registra o título escolhido em uma lista interativa durante atendimento humano', async () => {
    const atendimento = await iniciarAtendimento(clienteId);

    await processarMensagem(TELEFONE_CLIENTE, {
      tipo: 'botao',
      id: 'data_2026-12-16',
      titulo: 'qua 16/12',
    });

    const mensagens = await listarMensagens(atendimento.id);
    expect(mensagens.at(-1)).toMatchObject({ remetente: 'cliente', texto: 'qua 16/12' });
  });

  it('confirma no bot um horário listado a cada 30 minutos com regra de 45 minutos', async () => {
    const clienteBotId = (
      await pool.query(`INSERT INTO clientes (telefone) VALUES ($1) RETURNING id`, [TELEFONE_BOT])
    ).rows[0].id;

    try {
      await processarMensagem(TELEFONE_BOT, { tipo: 'texto', valor: 'oi' });
      await processarMensagem(TELEFONE_BOT, { tipo: 'botao', id: 'menu_agendar' });

      let botoes = mockEnviarBotoes.mock.calls.at(-1)?.[0].botoes;
      if (botoes.some((botao: { id: string }) => botao.id.startsWith('servico_'))) {
        await processarMensagem(TELEFONE_BOT, { tipo: 'botao', id: `servico_${servicoId}` });
        botoes = mockEnviarBotoes.mock.calls.at(-1)?.[0].botoes;
      }
      const dataId = botoes
        .filter((botao: { id: string }) => botao.id.startsWith('data_'))
        .at(-1).id;
      await processarMensagem(TELEFONE_BOT, { tipo: 'botao', id: dataId });
      botoes = mockEnviarBotoes.mock.calls.at(-1)?.[0].botoes;
      const slotId = botoes[1].id as string;
      expect(slotId).toMatch(/^slot_/);

      await processarMensagem(TELEFONE_BOT, { tipo: 'botao', id: slotId });
      mockEnviarTexto.mockClear();
      await processarMensagem(TELEFONE_BOT, {
        tipo: 'botao',
        id: 'confirmar_agendamento',
      });

      expect(mockEnviarTexto).toHaveBeenCalledWith(
        TELEFONE_BOT,
        expect.stringContaining('Agendamento confirmado'),
      );
      const { rows } = await pool.query(
        `SELECT data_hora FROM agendamentos WHERE cliente_id = $1 AND profissional_id = $2`,
        [clienteBotId, profissionalId],
      );
      expect(rows).toHaveLength(1);
      expect(new Date(rows[0].data_hora).toISOString()).toBe(slotId.slice('slot_'.length));
    } finally {
      await pool.query(
        `DELETE FROM mensagens_atendimento WHERE conversa_atendimento_id IN
        (SELECT id FROM conversas_atendimento WHERE cliente_id = $1)`,
        [clienteBotId],
      );
      await pool.query(`DELETE FROM conversas_atendimento WHERE cliente_id = $1`, [clienteBotId]);
      await pool.query(`DELETE FROM conversas WHERE telefone = $1`, [TELEFONE_BOT]);
      await pool.query(`DELETE FROM agendamentos WHERE cliente_id = $1`, [clienteBotId]);
      await pool.query(`DELETE FROM clientes WHERE id = $1`, [clienteBotId]);
    }
  });

  it('executa ciclo assumir -> registrar mensagens -> encerrar e bloqueia ações após encerramento', async () => {
    const atendimento = await iniciarAtendimento(clienteId);

    const assumido = await assumirAtendimento(atendimento.id, funcionarioId);
    expect(assumido.status).toBe('humano_ativo');
    expect(assumido.funcionario_id).toBe(funcionarioId);

    await registrarMensagem(atendimento.id, 'cliente', 'Oi, preciso de ajuda');
    await registrarMensagem(atendimento.id, 'funcionario', 'Claro, em que posso ajudar?');

    const mensagens = await listarMensagens(atendimento.id);
    expect(mensagens.map((m) => ({ remetente: m.remetente, texto: m.texto }))).toEqual([
      { remetente: 'cliente', texto: 'Oi, preciso de ajuda' },
      { remetente: 'funcionario', texto: 'Claro, em que posso ajudar?' },
    ]);

    const encerrado = await encerrarAtendimento(atendimento.id);
    expect(encerrado.status).toBe('encerrado');
    expect(await buscarAtendimentoAbertoPorTelefone(TELEFONE_CLIENTE)).toBeNull();

    await expect(assumirAtendimento(atendimento.id, funcionarioId)).rejects.toMatchObject({
      message: expect.stringContaining('já foi encerrado'),
    });
    await expect(encerrarAtendimento(atendimento.id)).rejects.toMatchObject({
      message: expect.stringContaining('já está encerrado'),
    });
  });

  it('exclui atendimento encerrado (recente ou com mais de 30 dias) com suas mensagens e recusa os abertos', async () => {
    // recente
    const recente = await iniciarAtendimento(clienteId);
    await registrarMensagem(recente.id, 'cliente', 'mensagem recente');

    // atendimento aberto não pode ser excluído
    await expect(excluirAtendimentoEncerrado(recente.id)).rejects.toMatchObject({
      statusCode: 409,
      message: expect.stringContaining('encerrados'),
    });
    expect((await buscarAtendimentoPorId(recente.id)).status).toBe('aguardando_humano');

    await encerrarAtendimento(recente.id);
    await expect(excluirAtendimentoEncerrado(recente.id)).resolves.toEqual({ id: recente.id });
    await expect(buscarAtendimentoPorId(recente.id)).rejects.toMatchObject({ statusCode: 404 });
    const { rows: msgsRecente } = await pool.query(
      `SELECT id FROM mensagens_atendimento WHERE conversa_atendimento_id = $1`,
      [recente.id],
    );
    expect(msgsRecente).toHaveLength(0);

    // antigo (> 30 dias)
    const antigo = await iniciarAtendimento(clienteId);
    await registrarMensagem(antigo.id, 'cliente', 'mensagem antiga');
    await encerrarAtendimento(antigo.id);
    await pool.query(
      `UPDATE conversas_atendimento
       SET criado_em = now() - interval '45 days', atualizado_em = now() - interval '45 days'
       WHERE id = $1`,
      [antigo.id],
    );
    await expect(excluirAtendimentoEncerrado(antigo.id)).resolves.toEqual({ id: antigo.id });
    await expect(buscarAtendimentoPorId(antigo.id)).rejects.toMatchObject({ statusCode: 404 });

    // inexistente / já excluído
    await expect(excluirAtendimentoEncerrado(antigo.id)).rejects.toMatchObject({
      statusCode: 404,
    });
  });

  it('valida status na listagem e retorna 404 para atendimento inexistente', async () => {
    await iniciarAtendimento(clienteId);

    const aguardando = await listarAtendimentos({ status: 'aguardando_humano' });
    expect(aguardando.some((a) => a.cliente_id === clienteId)).toBe(true);

    await expect(listarAtendimentos({ status: 'invalido' })).rejects.toMatchObject({
      name: 'AppError',
      message: 'Status inválido',
    });

    await expect(buscarAtendimentoPorId(999999999)).rejects.toMatchObject({
      statusCode: 404,
      message: expect.stringContaining('não encontrado'),
    });
  });

  it('encerramento concorrente só permite uma conclusão e rejeita a segunda', async () => {
    const atendimento = await iniciarAtendimento(clienteId);

    const resultados = await Promise.allSettled([
      encerrarAtendimento(atendimento.id),
      encerrarAtendimento(atendimento.id),
    ]);

    const sucessos = resultados.filter((r) => r.status === 'fulfilled');
    const falhas = resultados.filter((r) => r.status === 'rejected');

    expect(sucessos).toHaveLength(1);
    expect(falhas).toHaveLength(1);
  });

  it('não notifica funcionário desativado (ativo = false) ao iniciar atendimento', async () => {
    const telInativo = '5511900000699';
    const funcInativo = await criarUsuarioAdmin(
      `jest-atend-inativo-${Date.now()}@teste.local`,
      'senhaSegura123',
      telInativo,
      'funcionario',
    );

    try {
      await pool.query(`UPDATE usuarios_admin SET ativo = false WHERE id = $1`, [funcInativo.id]);
      await iniciarAtendimento(clienteId);

      const telefonesNotificados = mockEnviarTexto.mock.calls.map((c) => c[0]);
      expect(telefonesNotificados).toContain(TELEFONE_NOTIF);
      expect(telefonesNotificados).not.toContain(telInativo);
    } finally {
      await pool.query(`DELETE FROM usuarios_admin WHERE id = $1`, [funcInativo.id]);
    }
  });

  it('impede outro funcionário de assumir atendimento já humano_ativo (409) e permite idempotência para o mesmo', async () => {
    const outroFunc = await criarUsuarioAdmin(
      `jest-atend-outro-${Date.now()}@teste.local`,
      'senhaSegura123',
      null,
      'funcionario',
    );

    try {
      const atendimento = await iniciarAtendimento(clienteId);
      const assumido = await assumirAtendimento(atendimento.id, funcionarioId);
      expect(assumido.funcionario_id).toBe(funcionarioId);

      // Mesmo funcionário reassumir é idempotente
      const reassumido = await assumirAtendimento(atendimento.id, funcionarioId);
      expect(reassumido.funcionario_id).toBe(funcionarioId);

      // Outro funcionário recebe 409 com mensagem clara
      await expect(assumirAtendimento(atendimento.id, outroFunc.id)).rejects.toMatchObject({
        name: 'AppError',
        statusCode: 409,
        message: expect.stringMatching(/outro funcionário/i),
      });
    } finally {
      await pool.query(`DELETE FROM usuarios_admin WHERE id = $1`, [outroFunc.id]);
    }
  });

  it('encontra atendimento aberto usando variante de telefone sem o 9º dígito e pagina listagem', async () => {
    const telComNove = '5511990000601';
    const telSemNove = '551190000601';
    const { rows } = await pool.query(
      `INSERT INTO clientes (telefone, nome) VALUES ($1, 'Cliente 9o Digito Jest') RETURNING id`,
      [telComNove],
    );
    const clienteCelularId = rows[0].id as number;

    try {
      const atendimento = await iniciarAtendimento(clienteCelularId);
      const encontrado = await buscarAtendimentoAbertoPorTelefone(telSemNove);
      expect(encontrado?.id).toBe(atendimento.id);

      const pagina1 = await listarAtendimentos({
        status: 'aguardando_humano',
        limite: 1,
        offset: 0,
      });
      expect(pagina1.length).toBeLessThanOrEqual(1);
    } finally {
      await pool.query(`DELETE FROM conversas_atendimento WHERE cliente_id = $1`, [
        clienteCelularId,
      ]);
      await pool.query(`DELETE FROM clientes WHERE id = $1`, [clienteCelularId]);
    }
  });

  it('promove conversa bot_ativo para aguardando_humano mantendo histórico, permite assumir direto e expira após 10 min', async () => {
    const bot = await buscarOuCriarConversaBot(clienteId);
    expect(bot.status).toBe('bot_ativo');
    await registrarMensagem(bot.id, 'cliente', 'Oi');
    await registrarMensagem(bot.id, 'bot', 'Olá!');

    // Reutiliza a mesma conversa bot_ativo enquanto ativa
    const mesmoBot = await buscarOuCriarConversaBot(clienteId);
    expect(mesmoBot.id).toBe(bot.id);

    // Promove bot_ativo -> aguardando_humano mantendo o mesmo ID e mensagens
    const promovido = await iniciarAtendimento(clienteId);
    expect(promovido.id).toBe(bot.id);
    expect(promovido.status).toBe('aguardando_humano');
    expect(mockEnviarTexto).toHaveBeenCalledWith(
      TELEFONE_NOTIF,
      expect.stringContaining('Cliente Atendimento Jest'),
    );

    const msgs = await listarMensagens(promovido.id);
    expect(msgs.map((m) => ({ remetente: m.remetente, texto: m.texto }))).toEqual([
      { remetente: 'cliente', texto: 'Oi' },
      { remetente: 'bot', texto: 'Olá!' },
    ]);

    await encerrarAtendimento(promovido.id);

    // Assumir diretamente a partir de bot_ativo
    const bot2 = await buscarOuCriarConversaBot(clienteId);
    const assumidoDireto = await assumirAtendimento(bot2.id, funcionarioId);
    expect(assumidoDireto.status).toBe('humano_ativo');
    expect(assumidoDireto.funcionario_id).toBe(funcionarioId);
    await encerrarAtendimento(bot2.id);

    // Expiração automática após 10 min ao listar atendimentos
    const bot3 = await buscarOuCriarConversaBot(clienteId);
    await pool.query(
      `UPDATE conversas_atendimento SET atualizado_em = now() - interval '11 minutes' WHERE id = $1`,
      [bot3.id],
    );
    const ativosBot = await listarAtendimentos({ status: 'bot_ativo' });
    expect(ativosBot.some((a) => a.id === bot3.id)).toBe(false);

    const bot3Atualizado = await buscarAtendimentoPorId(bot3.id);
    expect(bot3Atualizado.status).toBe('encerrado');

    // Encerramento explícito de bot_ativo
    const bot4 = await buscarOuCriarConversaBot(clienteId);
    const bot4Encerrado = await encerrarConversaBot(bot4.id);
    expect(bot4Encerrado?.status).toBe('encerrado');
  });

  it('resiste a corrida de dois funcionários assumindo bot_ativo simultaneamente e protege encerrarConversaBot', async () => {
    const outroFunc = await criarUsuarioAdmin(
      `jest-atend-corrida-${Date.now()}@teste.local`,
      'senhaSegura123',
      null,
      'funcionario',
    );

    try {
      const bot = await buscarOuCriarConversaBot(clienteId);
      const resultados = await Promise.allSettled([
        assumirAtendimento(bot.id, funcionarioId),
        assumirAtendimento(bot.id, outroFunc.id),
      ]);

      const sucessos = resultados.filter((r) => r.status === 'fulfilled');
      const falhas = resultados.filter((r) => r.status === 'rejected');
      expect(sucessos).toHaveLength(1);
      expect(falhas).toHaveLength(1);

      // encerrarConversaBot NÃO pode encerrar uma conversa que já foi assumida por humano
      const tentativaEncerrarBot = await encerrarConversaBot(bot.id);
      expect(tentativaEncerrarBot).toBeNull();
      const atual = await buscarAtendimentoPorId(bot.id);
      expect(atual.status).toBe('humano_ativo');

      // Expiração automática encerra atendimento humano_ativo após 10 min sem mensagens
      await pool.query(
        `UPDATE conversas_atendimento SET atualizado_em = now() - interval '11 minutes' WHERE id = $1`,
        [bot.id],
      );
      await listarAtendimentos();
      const aposListar = await buscarAtendimentoPorId(bot.id);
      expect(aposListar.status).toBe('encerrado');
    } finally {
      await pool.query(`DELETE FROM conversas_atendimento WHERE cliente_id = $1`, [clienteId]);
      await pool.query(`DELETE FROM usuarios_admin WHERE id = $1`, [outroFunc.id]);
    }
  });

  it('não expira bot_ativo antes de 10 min e abre nova sessão após expirar ao receber nova mensagem', async () => {
    const bot1 = await buscarOuCriarConversaBot(clienteId);

    // 9 minutos: ainda ativa, NÃO expira
    await pool.query(
      `UPDATE conversas_atendimento SET atualizado_em = now() - interval '9 minutes' WHERE id = $1`,
      [bot1.id],
    );
    const aindaAtivo = await buscarOuCriarConversaBot(clienteId);
    expect(aindaAtivo.id).toBe(bot1.id);
    expect(aindaAtivo.status).toBe('bot_ativo');

    // 11 minutos: expira a anterior e cria uma nova conversa bot_ativo
    await pool.query(
      `UPDATE conversas_atendimento SET atualizado_em = now() - interval '11 minutes' WHERE id = $1`,
      [bot1.id],
    );
    const bot2 = await buscarOuCriarConversaBot(clienteId);
    expect(bot2.id).not.toBe(bot1.id);
    expect(bot2.status).toBe('bot_ativo');

    const bot1Depois = await buscarAtendimentoPorId(bot1.id);
    expect(bot1Depois.status).toBe('encerrado');
  });

  it('encerra atendimento humano após 10 min sem mensagem e reinicia contagem quando cliente ou atendente envia mensagem', async () => {
    const atendimento = await iniciarAtendimento(clienteId);
    await assumirAtendimento(atendimento.id, funcionarioId);
    await pool.query(
      `INSERT INTO conversas (telefone, estado)
       VALUES ($1, 'aguardando_atendente')
       ON CONFLICT (telefone) DO UPDATE SET estado = 'aguardando_atendente'`,
      [TELEFONE_CLIENTE],
    );

    // 9 min sem mensagens -> continua aberto
    await pool.query(
      `UPDATE conversas_atendimento SET atualizado_em = now() - interval '9 minutes' WHERE id = $1`,
      [atendimento.id],
    );
    expect(await encerrarAtendimentosExpirados()).toBe(0);
    expect((await buscarAtendimentoPorId(atendimento.id)).status).toBe('humano_ativo');

    // Mensagem do atendente interrompe a contagem (renova atualizado_em)
    await registrarMensagem(atendimento.id, 'funcionario', 'Olá, já vou te responder!');
    expect(await encerrarAtendimentosExpirados()).toBe(0);
    expect((await buscarAtendimentoAbertoPorTelefone(TELEFONE_CLIENTE))?.id).toBe(atendimento.id);

    // Mensagem do cliente também interrompe a contagem
    await pool.query(
      `UPDATE conversas_atendimento SET atualizado_em = now() - interval '9 minutes' WHERE id = $1`,
      [atendimento.id],
    );
    await registrarMensagem(atendimento.id, 'cliente', 'Tudo bem, aguardo');
    expect(await encerrarAtendimentosExpirados()).toBe(0);
    expect((await buscarAtendimentoPorId(atendimento.id)).status).toBe('humano_ativo');

    // 11 min sem nenhuma mensagem -> encerra automaticamente e libera conversa do bot
    await pool.query(
      `UPDATE conversas_atendimento SET atualizado_em = now() - interval '11 minutes' WHERE id = $1`,
      [atendimento.id],
    );
    expect(await buscarAtendimentoAbertoPorTelefone(TELEFONE_CLIENTE)).toBeNull();
    expect((await buscarAtendimentoPorId(atendimento.id)).status).toBe('encerrado');

    const { rows: conv } = await pool.query(`SELECT estado FROM conversas WHERE telefone = $1`, [
      TELEFONE_CLIENTE,
    ]);
    expect(conv[0].estado).toBe('encerrada');
  });

  it('exibe conversas bot_ativo enquanto ativas e oculta encerradas sem contato humano em listarAtendimentos', async () => {
    const {
      rows: [clienteSoBot],
    } = await pool.query(`INSERT INTO clientes (telefone) VALUES ($1) RETURNING id`, [
      '5511900000604',
    ]);
    const {
      rows: [clienteEscalado],
    } = await pool.query(`INSERT INTO clientes (telefone) VALUES ($1) RETURNING id`, [
      '5511900000605',
    ]);

    try {
      // Conversa apenas de bot ativa aparece em listarAtendimentos; ao encerrar sem contato humano, fica oculta
      const soBot = await buscarOuCriarConversaBot(clienteSoBot.id);
      await registrarMensagem(soBot.id, 'cliente', 'oi');
      await registrarMensagem(soBot.id, 'bot', 'Olá!');

      const padraoAtivo = await listarAtendimentos();
      expect(padraoAtivo.some((a) => a.id === soBot.id && a.status === 'bot_ativo')).toBe(true);

      await encerrarConversaBot(soBot.id);
      const padraoEncerrado = await listarAtendimentos();
      expect(padraoEncerrado.some((a) => a.id === soBot.id)).toBe(false);
      const filtroEncerrado = await listarAtendimentos({ status: 'encerrado' });
      expect(filtroEncerrado.some((a) => a.id === soBot.id)).toBe(false);

      // Conversa escalada/assumida por humano aparece normalmente enquanto ativa e após encerrada
      const humano = await iniciarAtendimento(clienteEscalado.id);
      const comAguardando = await listarAtendimentos();
      expect(comAguardando.some((a) => a.id === humano.id)).toBe(true);

      await assumirAtendimento(humano.id, funcionarioId);
      await encerrarAtendimento(humano.id);
      const comHumanoEncerrado = await listarAtendimentos({ status: 'encerrado' });
      expect(comHumanoEncerrado.some((a) => a.id === humano.id)).toBe(true);
    } finally {
      await pool.query(
        `DELETE FROM mensagens_atendimento WHERE conversa_atendimento_id IN (
           SELECT id FROM conversas_atendimento WHERE cliente_id = ANY($1::int[])
         )`,
        [[clienteSoBot.id, clienteEscalado.id]],
      );
      await pool.query(`DELETE FROM conversas_atendimento WHERE cliente_id = ANY($1::int[])`, [
        [clienteSoBot.id, clienteEscalado.id],
      ]);
      await pool.query(`DELETE FROM clientes WHERE id = ANY($1::int[])`, [
        [clienteSoBot.id, clienteEscalado.id],
      ]);
    }
  });
});
