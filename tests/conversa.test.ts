jest.mock('@/infra/whatsapp', () => ({
  enviarMensagemTexto: jest.fn().mockResolvedValue({ messages: [{ id: 'mock-txt' }] }),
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
import { AppError } from '@/infra/errors';
import { enviarMensagemBotoes, enviarMensagemTexto } from '@/infra/whatsapp';
import { processarMensagem } from '@/models/conversa';
import { buscarOuCriarConversa, conversaExpirou } from '@/models/conversa/repositorio';
import { encerrarAtendimento, marcarConversaEncerrada } from '@/models/atendimento';
import { atualizarConfiguracaoEmpresa } from '@/models/configuracaoEmpresa';

const mockEnviarTexto = enviarMensagemTexto as jest.Mock;
const mockEnviarBotoes = enviarMensagemBotoes as jest.Mock;

describe('models/conversa (integração)', () => {
  const TELEFONE = '5511900000201';
  const OUTRO_TELEFONE = '5511900000202';

  let profissionalId: number;
  const servicosIds: number[] = [];
  let configOriginal: Record<string, unknown> | undefined;

  beforeAll(async () => {
    const { rows: cfg } = await pool.query(`SELECT * FROM configuracoes_empresa WHERE id = 1`);
    configOriginal = cfg[0];

    profissionalId = (
      await pool.query(
        `INSERT INTO profissionais (nome, ativo, antecedencia_minima_horas)
         VALUES ('Prof Bot Jest', true, 2) RETURNING id`,
      )
    ).rows[0].id;

    // nomes com prefixo '000' garantem que apareçam primeiro no ORDER BY nome
    for (const nome of [
      '000 Corte Bot Jest',
      '000 Barba Bot Jest',
      '000 Sobrancelha Bot Jest',
      '000 Extra Bot Jest',
    ]) {
      const { rows } = await pool.query(
        `INSERT INTO servicos (nome, duracao_minutos, preco, ativo)
         VALUES ($1, 30, 50, true) RETURNING id`,
        [nome],
      );
      servicosIds.push(rows[0].id);
      await pool.query(
        `INSERT INTO profissional_servicos (profissional_id, servico_id) VALUES ($1, $2)`,
        [profissionalId, rows[0].id],
      );
    }

    await pool.query(
      `INSERT INTO regras_disponibilidade
       (profissional_id, dia_semana, horario_inicio, horario_fim, intervalo_minutos)
       SELECT $1, dia, '00:00', '23:59', 30
       FROM generate_series(0, 6) AS dia`,
      [profissionalId],
    );
  });

  async function limparEstadoTelefones() {
    const telefones = [TELEFONE, OUTRO_TELEFONE];

    await pool.query(
      `DELETE FROM mensagens_atendimento
       WHERE conversa_atendimento_id IN (
         SELECT ca.id FROM conversas_atendimento ca
         JOIN clientes c ON c.id = ca.cliente_id
         WHERE c.telefone = ANY($1::text[])
       )`,
      [telefones],
    );
    await pool.query(
      `DELETE FROM conversas_atendimento
       WHERE cliente_id IN (SELECT id FROM clientes WHERE telefone = ANY($1::text[]))`,
      [telefones],
    );
    await pool.query(
      `DELETE FROM historico_agendamentos
       WHERE agendamento_id IN (
         SELECT id FROM agendamentos WHERE profissional_id = $1
       )`,
      [profissionalId],
    );
    await pool.query(`DELETE FROM agendamentos WHERE profissional_id = $1`, [profissionalId]);
    await pool.query(`DELETE FROM conversas WHERE telefone = ANY($1::text[])`, [telefones]);
    await pool.query(`DELETE FROM clientes WHERE telefone = ANY($1::text[])`, [telefones]);
  }

  beforeEach(async () => {
    mockEnviarTexto.mockClear();
    mockEnviarBotoes.mockClear();
    await limparEstadoTelefones();
    if (configOriginal) {
      await atualizarConfiguracaoEmpresa({
        mensagem_inicial: configOriginal.mensagem_inicial as string | null,
        mensagem_confirmacao: configOriginal.mensagem_confirmacao as string | null,
        mensagem_encerramento: configOriginal.mensagem_encerramento as string | null,
      });
    }
  });

  async function selecionarPrimeiraData(prefixo = 'data_') {
    const chamadas = mockEnviarBotoes.mock.calls;
    const linhaData = chamadas
      .at(-1)?.[0]
      .botoes.find((botao: { id: string }) => botao.id.startsWith(prefixo));
    if (!linhaData) throw new Error(`Lista sem data com prefixo ${prefixo}`);
    mockEnviarBotoes.mockClear();
    await processarMensagem(TELEFONE, { tipo: 'botao', id: linhaData.id });
    return linhaData.id as string;
  }

  afterAll(async () => {
    await limparEstadoTelefones();
    await pool.query(`DELETE FROM regras_disponibilidade WHERE profissional_id = $1`, [
      profissionalId,
    ]);
    await pool.query(`DELETE FROM profissional_servicos WHERE profissional_id = $1`, [
      profissionalId,
    ]);
    await pool.query(`DELETE FROM servicos WHERE id = ANY($1::int[])`, [servicosIds]);
    await pool.query(`DELETE FROM profissionais WHERE id = $1`, [profissionalId]);

    if (configOriginal) {
      await pool.query(
        `UPDATE configuracoes_empresa
         SET nome = $1, telefone = $2, endereco = $3, mensagem_inicial = $4,
             mensagem_confirmacao = $5, mensagem_encerramento = $6
         WHERE id = 1`,
        [
          configOriginal.nome,
          configOriginal.telefone,
          configOriginal.endereco,
          configOriginal.mensagem_inicial,
          configOriginal.mensagem_confirmacao,
          configOriginal.mensagem_encerramento,
        ],
      );
    }

    await pool.end();
  });

  it('saúda cliente novo com mensagem_inicial configurada e envia menu de 3 botões', async () => {
    await atualizarConfiguracaoEmpresa({ mensagem_inicial: 'Bem-vindo à Barbearia Jest!' });

    await processarMensagem(TELEFONE, { tipo: 'texto', valor: 'oi' });

    expect(mockEnviarBotoes).toHaveBeenCalledTimes(1);
    expect(mockEnviarBotoes).toHaveBeenCalledWith(
      expect.objectContaining({
        telefone: TELEFONE,
        corpo: 'Bem-vindo à Barbearia Jest!',
        botoes: [
          { id: 'menu_agendar', titulo: 'Agendar horário' },
          { id: 'menu_ver_agendamentos', titulo: 'Ver agendamentos' },
          { id: 'menu_atendente', titulo: 'Falar com atendente' },
        ],
      }),
    );
  });

  it('executa fluxo completo respeitando limites de botões e lista e grava no banco', async () => {
    await atualizarConfiguracaoEmpresa({ mensagem_confirmacao: 'Chegue 10 min antes.' });

    // 1) primeira mensagem -> menu
    await processarMensagem(TELEFONE, { tipo: 'texto', valor: 'oi' });
    mockEnviarBotoes.mockClear();

    // 2) escolhe agendar -> lista até 3 serviços
    await processarMensagem(TELEFONE, { tipo: 'botao', id: 'menu_agendar' });
    const chamadaServicos = mockEnviarBotoes.mock.calls[0][0];
    expect(chamadaServicos.botoes.length).toBeLessThanOrEqual(3);
    expect(chamadaServicos.botoes[0].id).toMatch(/^servico_\d+$/);

    // 3) escolhe o nosso serviço -> lista até 3 horários
    mockEnviarBotoes.mockClear();
    await processarMensagem(TELEFONE, { tipo: 'botao', id: `servico_${servicosIds[0]}` });
    await selecionarPrimeiraData();
    const chamadaHorarios = mockEnviarBotoes.mock.calls[0][0];
    expect(chamadaHorarios.botoes.length).toBeGreaterThan(0);
    expect(chamadaHorarios.botoes.length).toBeLessThanOrEqual(10);
    const slotId = chamadaHorarios.botoes[0].id as string;
    expect(slotId).toMatch(/^slot_/);

    // 4) escolhe horário -> pede confirmação
    mockEnviarBotoes.mockClear();
    await processarMensagem(TELEFONE, { tipo: 'botao', id: slotId });
    expect(mockEnviarBotoes.mock.calls[0][0].botoes.map((b: { id: string }) => b.id)).toEqual([
      'confirmar_agendamento',
      'abortar_agendamento',
    ]);

    // 5) confirma -> cria agendamento, envia texto com mensagem_confirmacao e volta ao menu
    mockEnviarTexto.mockClear();
    mockEnviarBotoes.mockClear();
    await processarMensagem(TELEFONE, { tipo: 'botao', id: 'confirmar_agendamento' });

    expect(mockEnviarTexto).toHaveBeenCalledWith(
      TELEFONE,
      expect.stringContaining('Agendamento confirmado'),
    );
    expect(mockEnviarTexto).toHaveBeenCalledWith(
      TELEFONE,
      expect.stringContaining('Chegue 10 min antes.'),
    );
    expect(mockEnviarTexto).toHaveBeenCalledTimes(1);
    // conversa encerrada e suspensa: nada de menu nem novo fluxo na mesma resposta
    expect(mockEnviarBotoes).not.toHaveBeenCalled();
    const { rows: estadoConversa } = await pool.query(
      `SELECT estado FROM conversas WHERE telefone = $1`,
      [TELEFONE],
    );
    expect(estadoConversa[0].estado).toBe('encerrada');
    const { rows: conversasEncerradas } = await pool.query(
      `SELECT ca.status FROM conversas_atendimento ca
       JOIN clientes c ON c.id = ca.cliente_id WHERE c.telefone = $1`,
      [TELEFONE],
    );
    expect(conversasEncerradas).toEqual([{ status: 'encerrado' }]);

    const conversaPersistida = await buscarOuCriarConversa(TELEFONE);
    expect(conversaPersistida.novaConversa).toBe(false);
    expect(conversaPersistida.conversa.estado).toBe('encerrada');
    expect(
      conversaExpirou({
        ...conversaPersistida.conversa,
        atualizado_em: new Date(Date.now() - 60 * 60 * 1000).toISOString(),
      }),
    ).toBe(false);

    // Um clique de confirmação atrasado não reabre a conversa nem cria outro ticket bot ativo.
    mockEnviarTexto.mockClear();
    mockEnviarBotoes.mockClear();
    await processarMensagem(TELEFONE, { tipo: 'botao', id: 'confirmar_agendamento' });
    expect(mockEnviarTexto).not.toHaveBeenCalled();
    expect(mockEnviarBotoes).not.toHaveBeenCalled();
    const { rows: ticketsAposCliqueAtrasado } = await pool.query(
      `SELECT ca.status FROM conversas_atendimento ca
       JOIN clientes c ON c.id = ca.cliente_id WHERE c.telefone = $1 ORDER BY ca.criado_em`,
      [TELEFONE],
    );
    expect(ticketsAposCliqueAtrasado).toEqual([{ status: 'encerrado' }]);

    // só uma nova mensagem explícita do cliente reabre o atendimento com a saudação configurada
    await atualizarConfiguracaoEmpresa({ mensagem_inicial: 'Olá de volta à Barbearia Jest!' });
    mockEnviarTexto.mockClear();
    await processarMensagem(TELEFONE, { tipo: 'texto', valor: 'oi' });
    expect(mockEnviarBotoes).toHaveBeenCalledTimes(1);
    expect(mockEnviarBotoes).toHaveBeenCalledWith(
      expect.objectContaining({
        corpo: 'Olá de volta à Barbearia Jest!',
      }),
    );
    const { rows: ticketsAposNovaMensagem } = await pool.query(
      `SELECT ca.status FROM conversas_atendimento ca
       JOIN clientes c ON c.id = ca.cliente_id WHERE c.telefone = $1 ORDER BY ca.criado_em`,
      [TELEFONE],
    );
    expect(ticketsAposNovaMensagem).toEqual([{ status: 'encerrado' }, { status: 'bot_ativo' }]);

    const { rows: agendamentos } = await pool.query(
      `SELECT a.status, a.servico_id FROM agendamentos a
       JOIN clientes c ON c.id = a.cliente_id
       WHERE c.telefone = $1`,
      [TELEFONE],
    );
    expect(agendamentos).toEqual([{ status: 'agendado', servico_id: servicosIds[0] }]);
  });

  it('confirma um slot listado em passo de 30 minutos mesmo com intervalo da regra diferente', async () => {
    await pool.query(
      `UPDATE regras_disponibilidade SET intervalo_minutos = 45 WHERE profissional_id = $1`,
      [profissionalId],
    );

    try {
      await processarMensagem(TELEFONE, { tipo: 'texto', valor: 'oi' });
      await processarMensagem(TELEFONE, { tipo: 'botao', id: 'menu_agendar' });
      await processarMensagem(TELEFONE, { tipo: 'botao', id: `servico_${servicosIds[0]}` });
      const dataMaisDistante = mockEnviarBotoes.mock.calls
        .at(-1)?.[0]
        .botoes.filter((botao: { id: string }) => botao.id.startsWith('data_'))
        .at(-1)?.id;
      if (!dataMaisDistante) throw new Error('Lista sem data disponível');
      mockEnviarBotoes.mockClear();
      await processarMensagem(TELEFONE, { tipo: 'botao', id: dataMaisDistante });

      const slotId = mockEnviarBotoes.mock.calls[0][0].botoes.find((botao: { id: string }) =>
        botao.id.startsWith('slot_'),
      )?.id as string;
      expect(slotId).toMatch(/^slot_/);
      mockEnviarBotoes.mockClear();
      await processarMensagem(TELEFONE, { tipo: 'botao', id: slotId });
      await processarMensagem(TELEFONE, { tipo: 'botao', id: 'confirmar_agendamento' });

      expect(mockEnviarTexto).toHaveBeenCalledWith(
        TELEFONE,
        expect.stringContaining('Agendamento confirmado'),
      );
      const { rows } = await pool.query(
        `SELECT data_hora FROM agendamentos a
         JOIN clientes c ON c.id = a.cliente_id WHERE c.telefone = $1`,
        [TELEFONE],
      );
      expect(rows).toHaveLength(1);
      expect(new Date(rows[0].data_hora).toISOString()).toBe(slotId.slice('slot_'.length));
    } finally {
      await pool.query(
        `UPDATE regras_disponibilidade SET intervalo_minutos = 30 WHERE profissional_id = $1`,
        [profissionalId],
      );
    }
  });

  it('mantém a seleção de datas em janelas de 7 dias com opção de avançar', async () => {
    await processarMensagem(TELEFONE, { tipo: 'texto', valor: 'oi' });
    await processarMensagem(TELEFONE, { tipo: 'botao', id: 'menu_agendar' });
    await processarMensagem(TELEFONE, { tipo: 'botao', id: `servico_${servicosIds[0]}` });

    const primeiraPagina = mockEnviarBotoes.mock.calls.at(-1)?.[0].botoes as {
      id: string;
      titulo: string;
    }[];
    const datasPrimeiraPagina = primeiraPagina.filter((botao) => botao.id.startsWith('data_'));
    expect(datasPrimeiraPagina.length).toBeGreaterThan(0);
    expect(datasPrimeiraPagina.length).toBeLessThanOrEqual(7);
    const abreviacoesDias = ['dom', 'seg', 'ter', 'quar', 'qui', 'sex', 'sab'];
    const dataNumerica = datasPrimeiraPagina[0].id.slice('data_'.length);
    const diaSemana = abreviacoesDias[new Date(`${dataNumerica}T00:00:00Z`).getUTCDay()];
    expect(datasPrimeiraPagina[0].titulo).toBe(
      `${dataNumerica.slice(8, 10)}/${dataNumerica.slice(5, 7)} (${diaSemana})`,
    );
    expect(primeiraPagina.at(-1)).toMatchObject({
      id: 'proxima_pagina_datas',
      titulo: 'Próximo',
    });
    expect(primeiraPagina.some((botao) => botao.id === 'pagina_anterior_datas')).toBe(false);

    mockEnviarBotoes.mockClear();
    await processarMensagem(TELEFONE, { tipo: 'botao', id: 'proxima_pagina_datas' });

    const segundaPagina = mockEnviarBotoes.mock.calls.at(-1)?.[0].botoes as {
      id: string;
      titulo: string;
    }[];
    const datasSegundaPagina = segundaPagina.filter((botao) => botao.id.startsWith('data_'));
    expect(datasSegundaPagina.length).toBeGreaterThan(0);
    expect(datasSegundaPagina[0].id).not.toBe(datasPrimeiraPagina[0].id);
    expect(segundaPagina.some((botao) => botao.id === 'pagina_anterior_datas')).toBe(true);
    expect(segundaPagina.some((botao) => botao.id === 'proxima_pagina_datas')).toBe(true);

    mockEnviarBotoes.mockClear();
    await processarMensagem(TELEFONE, { tipo: 'botao', id: 'pagina_anterior_datas' });
    const paginaAnterior = mockEnviarBotoes.mock.calls.at(-1)?.[0].botoes as { id: string }[];
    expect(paginaAnterior.filter((botao) => botao.id.startsWith('data_'))).toEqual(
      datasPrimeiraPagina,
    );

    for (let pagina = 1; pagina < 4; pagina += 1) {
      mockEnviarBotoes.mockClear();
      await processarMensagem(TELEFONE, { tipo: 'botao', id: 'proxima_pagina_datas' });
    }
    mockEnviarBotoes.mockClear();
    await processarMensagem(TELEFONE, { tipo: 'botao', id: 'proxima_pagina_datas' });
    const ultimaPaginaDatas = mockEnviarBotoes.mock.calls.at(-1)?.[0].botoes as { id: string }[];
    expect(ultimaPaginaDatas.filter((botao) => botao.id.startsWith('data_'))).toHaveLength(2);
    expect(ultimaPaginaDatas.some((botao) => botao.id === 'pagina_anterior_datas')).toBe(true);
    expect(ultimaPaginaDatas.some((botao) => botao.id === 'proxima_pagina_datas')).toBe(false);
  });

  it('ao sofrer conflito na confirmação, informa o cliente e reexibe horários disponíveis', async () => {
    await processarMensagem(TELEFONE, { tipo: 'texto', valor: 'oi' });
    await processarMensagem(TELEFONE, { tipo: 'botao', id: 'menu_agendar' });
    mockEnviarBotoes.mockClear();

    await processarMensagem(TELEFONE, { tipo: 'botao', id: `servico_${servicosIds[0]}` });
    await selecionarPrimeiraData();
    const slotId = mockEnviarBotoes.mock.calls[0][0].botoes[0].id as string;
    const dataSlot = new Date(slotId.slice('slot_'.length));

    await processarMensagem(TELEFONE, { tipo: 'botao', id: slotId });

    // outro cliente ocupa esse exato horário antes da confirmação
    const {
      rows: [outroCliente],
    } = await pool.query(`INSERT INTO clientes (telefone) VALUES ($1) RETURNING id`, [
      OUTRO_TELEFONE,
    ]);
    await pool.query(
      `INSERT INTO agendamentos
       (cliente_id, profissional_id, servico_id, data_hora, status, duracao_minutos, preco)
       VALUES ($1, $2, $3, $4, 'agendado', 30, 50)`,
      [outroCliente.id, profissionalId, servicosIds[0], dataSlot],
    );

    mockEnviarTexto.mockClear();
    mockEnviarBotoes.mockClear();
    await processarMensagem(TELEFONE, { tipo: 'botao', id: 'confirmar_agendamento' });

    expect(mockEnviarTexto).toHaveBeenCalledWith(
      TELEFONE,
      expect.stringContaining('acabou de ser ocupado'),
    );
    expect(mockEnviarBotoes).toHaveBeenCalledWith(
      expect.objectContaining({ corpo: expect.stringContaining('Escolha uma data') }),
    );
  });

  it('lista no máximo 2 agendamentos + Voltar, bloqueia ID fora do contexto e permite cancelar', async () => {
    const {
      rows: [cliente],
    } = await pool.query(`INSERT INTO clientes (telefone) VALUES ($1) RETURNING id`, [TELEFONE]);

    const agendamentoIds: number[] = [];
    for (const horas of [48, 72, 96]) {
      const { rows } = await pool.query(
        `INSERT INTO agendamentos
         (cliente_id, profissional_id, servico_id, data_hora, status, duracao_minutos, preco)
         VALUES ($1, $2, $3, $4, 'agendado', 30, 50) RETURNING id`,
        [cliente.id, profissionalId, servicosIds[0], new Date(Date.now() + horas * 3600_000)],
      );
      agendamentoIds.push(rows[0].id);
    }

    await processarMensagem(TELEFONE, { tipo: 'texto', valor: 'oi' });
    mockEnviarBotoes.mockClear();

    await processarMensagem(TELEFONE, { tipo: 'botao', id: 'menu_ver_agendamentos' });
    const botoes = mockEnviarBotoes.mock.calls[0][0].botoes as { id: string }[];
    expect(botoes).toHaveLength(3); // 2 agendamentos + Voltar
    expect(botoes.map((b) => b.id)).toEqual([
      `agendamento_${agendamentoIds[0]}`,
      `agendamento_${agendamentoIds[1]}`,
      'voltar_menu',
    ]);

    // tentativa de selecionar o 3º agendamento (fora do contexto oferecido) é rejeitada
    mockEnviarTexto.mockClear();
    await processarMensagem(TELEFONE, {
      tipo: 'botao',
      id: `agendamento_${agendamentoIds[2]}`,
    });
    expect(mockEnviarTexto).toHaveBeenCalledWith(
      TELEFONE,
      expect.stringContaining('não está mais disponível'),
    );

    // volta para ver agendamentos e cancela o primeiro (>24h)
    await processarMensagem(TELEFONE, { tipo: 'botao', id: 'menu_ver_agendamentos' });
    await processarMensagem(TELEFONE, {
      tipo: 'botao',
      id: `agendamento_${agendamentoIds[0]}`,
    });
    await processarMensagem(TELEFONE, { tipo: 'botao', id: 'acao_cancelar' });
    mockEnviarTexto.mockClear();
    mockEnviarBotoes.mockClear();
    await processarMensagem(TELEFONE, { tipo: 'botao', id: 'confirmar_cancelamento' });

    expect(mockEnviarTexto).toHaveBeenCalledWith(
      TELEFONE,
      expect.stringContaining('Agendamento cancelado'),
    );
    const { rows } = await pool.query(`SELECT status FROM agendamentos WHERE id = $1`, [
      agendamentoIds[0],
    ]);
    expect(rows[0].status).toBe('cancelado');

    // cancelamento confirmado encerra a conversa e não reenvia o menu
    expect(mockEnviarBotoes).not.toHaveBeenCalled();
    const { rows: conv } = await pool.query(
      `SELECT ca.status FROM conversas_atendimento ca
       JOIN clientes c ON c.id = ca.cliente_id
       WHERE c.telefone = $1 ORDER BY ca.id DESC LIMIT 1`,
      [TELEFONE],
    );
    expect(conv[0].status).toBe('encerrado');
  });

  it('cancelamento confirmado encerra a conversa sem menu e mantém a regra de 24h', async () => {
    const {
      rows: [cliente],
    } = await pool.query(`INSERT INTO clientes (telefone) VALUES ($1) RETURNING id`, [TELEFONE]);
    const {
      rows: [dentroDoPrazo],
    } = await pool.query(
      `INSERT INTO agendamentos
       (cliente_id, profissional_id, servico_id, data_hora, status, duracao_minutos, preco)
       VALUES ($1, $2, $3, $4, 'agendado', 30, 50) RETURNING id`,
      [cliente.id, profissionalId, servicosIds[0], new Date(Date.now() + 48 * 3600_000)],
    );
    const {
      rows: [foraDoPrazo],
    } = await pool.query(
      `INSERT INTO agendamentos
       (cliente_id, profissional_id, servico_id, data_hora, status, duracao_minutos, preco)
       VALUES ($1, $2, $3, $4, 'agendado', 30, 50) RETURNING id`,
      [cliente.id, profissionalId, servicosIds[1], new Date(Date.now() + 6 * 3600_000)],
    );

    // < 24h: continua bloqueado, oferece atendente/voltar e a conversa segue ativa
    await processarMensagem(TELEFONE, {
      tipo: 'botao',
      id: `lembrete_cancelar_${foraDoPrazo.id}`,
    });
    mockEnviarBotoes.mockClear();
    mockEnviarTexto.mockClear();
    await processarMensagem(TELEFONE, { tipo: 'botao', id: 'confirmar_cancelamento' });
    expect(mockEnviarBotoes).toHaveBeenCalledWith(
      expect.objectContaining({ corpo: expect.stringContaining('24h') }),
    );
    const { rows: ainda } = await pool.query(`SELECT status FROM agendamentos WHERE id = $1`, [
      foraDoPrazo.id,
    ]);
    expect(ainda[0].status).toBe('agendado');

    // > 24h: cancela, encerra e suspende
    await processarMensagem(TELEFONE, {
      tipo: 'botao',
      id: `lembrete_cancelar_${dentroDoPrazo.id}`,
    });
    mockEnviarBotoes.mockClear();
    mockEnviarTexto.mockClear();
    await processarMensagem(TELEFONE, { tipo: 'botao', id: 'confirmar_cancelamento' });
    expect(mockEnviarTexto).toHaveBeenCalledTimes(1);
    expect(mockEnviarTexto).toHaveBeenCalledWith(
      TELEFONE,
      expect.stringContaining('Agendamento cancelado'),
    );
    expect(mockEnviarBotoes).not.toHaveBeenCalled();
    const { rows: estado } = await pool.query(`SELECT estado FROM conversas WHERE telefone = $1`, [
      TELEFONE,
    ]);
    expect(estado[0].estado).toBe('encerrada');
  });

  it('pagina horários até o último slot disponível do dia', async () => {
    await processarMensagem(TELEFONE, { tipo: 'texto', valor: 'oi' });
    await processarMensagem(TELEFONE, { tipo: 'botao', id: 'menu_agendar' });
    mockEnviarBotoes.mockClear();
    await processarMensagem(TELEFONE, { tipo: 'botao', id: `servico_${servicosIds[0]}` });

    const primeira = mockEnviarBotoes.mock.calls[0][0].botoes as { id: string; titulo: string }[];
    expect(primeira.length).toBeGreaterThan(0);
    expect(primeira.length).toBeLessThanOrEqual(10);
    expect(primeira[0].id).toMatch(/^data_/);
    expect(primeira[0].titulo.length).toBeLessThanOrEqual(24);
    const dataId = primeira.filter((linha) => linha.id.startsWith('data_')).at(-1)!.id;

    mockEnviarBotoes.mockClear();
    await processarMensagem(TELEFONE, { tipo: 'botao', id: dataId });
    const horarios = mockEnviarBotoes.mock.calls[0][0].botoes as { id: string; titulo: string }[];
    expect(horarios.length).toBeLessThanOrEqual(10);
    expect(horarios[0].id).toMatch(/^slot_/);

    const primeiroHorario = new Date(horarios[0].id.slice('slot_'.length)).getTime();
    const segundoHorario = new Date(horarios[1].id.slice('slot_'.length)).getTime();
    expect(segundoHorario - primeiroHorario).toBe(30 * 60_000);

    const { rows: antes } = await pool.query(`SELECT contexto FROM conversas WHERE telefone = $1`, [
      TELEFONE,
    ]);
    const dataAntes = antes[0].contexto.data as string;
    expect(dataAntes).toMatch(/^\d{4}-\d{2}-\d{2}$/);

    const slotsDaPrimeiraPagina = horarios
      .filter((item) => item.id.startsWith('slot_'))
      .map((item) => item.id);
    mockEnviarBotoes.mockClear();
    await processarMensagem(TELEFONE, { tipo: 'botao', id: 'mais_horarios' });
    const segundaPagina = mockEnviarBotoes.mock.calls[0][0].botoes as {
      id: string;
      titulo: string;
    }[];
    expect(segundaPagina.some((item) => item.id === 'horarios_anteriores')).toBe(true);
    expect(segundaPagina.length).toBeLessThanOrEqual(10);

    mockEnviarBotoes.mockClear();
    await processarMensagem(TELEFONE, { tipo: 'botao', id: 'horarios_anteriores' });
    const paginaAnterior = mockEnviarBotoes.mock.calls[0][0].botoes as { id: string }[];
    expect(
      paginaAnterior.filter((item) => item.id.startsWith('slot_')).map((item) => item.id),
    ).toEqual(slotsDaPrimeiraPagina);

    const slots = [...slotsDaPrimeiraPagina];
    let pagina = paginaAnterior;
    let quantidadePaginas = 0;
    while (pagina.some((item) => item.id === 'mais_horarios')) {
      expect(pagina.length).toBeLessThanOrEqual(10);
      mockEnviarBotoes.mockClear();
      await processarMensagem(TELEFONE, { tipo: 'botao', id: 'mais_horarios' });
      pagina = mockEnviarBotoes.mock.calls[0][0].botoes as { id: string; titulo: string }[];
      slots.push(...pagina.filter((item) => item.id.startsWith('slot_')).map((item) => item.id));
      quantidadePaginas += 1;
      expect(quantidadePaginas).toBeLessThan(10);
    }

    expect(quantidadePaginas).toBeGreaterThan(1);
    expect(new Set(slots).size).toBe(slots.length);
    expect(slots).toHaveLength(47);
    expect(
      new Date(slots.at(-1)!.slice('slot_'.length)).toLocaleTimeString('pt-BR', {
        timeZone: 'America/Sao_Paulo',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      }),
    ).toBe('23:00');

    const { rows: depois } = await pool.query(
      `SELECT contexto FROM conversas WHERE telefone = $1`,
      [TELEFONE],
    );
    expect(depois[0].contexto.data).toBe(dataAntes);
  });

  it('não oferece horários conflitantes ou dentro da antecedência mínima', async () => {
    await processarMensagem(TELEFONE, { tipo: 'texto', valor: 'oi' });
    await processarMensagem(TELEFONE, { tipo: 'botao', id: 'menu_agendar' });
    mockEnviarBotoes.mockClear();
    await processarMensagem(TELEFONE, { tipo: 'botao', id: `servico_${servicosIds[0]}` });
    await selecionarPrimeiraData();
    const primeiro = mockEnviarBotoes.mock.calls[0][0].botoes[0].id as string;
    const dataPrimeiro = new Date(primeiro.slice('slot_'.length));
    expect(dataPrimeiro.getTime() - Date.now()).toBeGreaterThanOrEqual(2 * 3600_000);

    // ocupa o primeiro horário: ele não pode mais aparecer
    const {
      rows: [cliente],
    } = await pool.query(`INSERT INTO clientes (telefone) VALUES ($1) RETURNING id`, [
      OUTRO_TELEFONE,
    ]);
    await pool.query(
      `INSERT INTO agendamentos
       (cliente_id, profissional_id, servico_id, data_hora, status, duracao_minutos, preco)
       VALUES ($1, $2, $3, $4, 'agendado', 30, 50)`,
      [cliente.id, profissionalId, servicosIds[0], dataPrimeiro],
    );

    mockEnviarBotoes.mockClear();
    await processarMensagem(TELEFONE, { tipo: 'botao', id: 'voltar_menu' });
    await processarMensagem(TELEFONE, { tipo: 'botao', id: 'menu_agendar' });
    mockEnviarBotoes.mockClear();
    await processarMensagem(TELEFONE, { tipo: 'botao', id: `servico_${servicosIds[0]}` });
    await selecionarPrimeiraData();
    const ids = (mockEnviarBotoes.mock.calls[0][0].botoes as { id: string }[]).map((b) => b.id);
    expect(ids).not.toContain(primeiro);
  });

  it('remarcação seleciona data e retorna à seleção de horários desse dia', async () => {
    const {
      rows: [cliente],
    } = await pool.query(`INSERT INTO clientes (telefone) VALUES ($1) RETURNING id`, [TELEFONE]);
    const {
      rows: [agendamento],
    } = await pool.query(
      `INSERT INTO agendamentos
       (cliente_id, profissional_id, servico_id, data_hora, status, duracao_minutos, preco)
       VALUES ($1, $2, $3, $4, 'agendado', 30, 50) RETURNING id`,
      [cliente.id, profissionalId, servicosIds[0], new Date(Date.now() + 48 * 3600_000)],
    );

    await processarMensagem(TELEFONE, {
      tipo: 'botao',
      id: `lembrete_remarcar_${agendamento.id}`,
    });
    const primeira = mockEnviarBotoes.mock.calls.at(-1)?.[0].botoes as {
      id: string;
      titulo: string;
    }[];
    expect(primeira.length).toBeGreaterThan(0);
    expect(primeira.length).toBeLessThanOrEqual(10);
    expect(primeira[0].id).toMatch(/^remarcar_data_/);

    mockEnviarBotoes.mockClear();
    await processarMensagem(TELEFONE, { tipo: 'botao', id: primeira[0].id });
    const segunda = mockEnviarBotoes.mock.calls[0][0].botoes as { id: string }[];
    expect(segunda[0].id).toMatch(/^remarcar_slot_/);
    expect(segunda.at(-1)?.id).toBe('remarcar_escolher_outra_data');

    mockEnviarBotoes.mockClear();
    await processarMensagem(TELEFONE, { tipo: 'botao', id: 'remarcar_escolher_outra_data' });
    expect((mockEnviarBotoes.mock.calls[0][0].botoes as { id: string }[])[0].id).toMatch(
      /^remarcar_data_/,
    );

    const { rows: depois } = await pool.query(
      `SELECT contexto FROM conversas WHERE telefone = $1`,
      [TELEFONE],
    );
    expect(depois[0].contexto.data).toBeUndefined();
    expect(depois[0].contexto.agendamentoId).toBe(agendamento.id);
  });

  it('valida titularidade nos gatilhos de lembrete (cancelar/remarcar)', async () => {
    const {
      rows: [cliente],
    } = await pool.query(`INSERT INTO clientes (telefone) VALUES ($1) RETURNING id`, [TELEFONE]);
    const {
      rows: [agendamento],
    } = await pool.query(
      `INSERT INTO agendamentos
       (cliente_id, profissional_id, servico_id, data_hora, status, duracao_minutos, preco)
       VALUES ($1, $2, $3, $4, 'agendado', 30, 50) RETURNING id`,
      [cliente.id, profissionalId, servicosIds[0], new Date(Date.now() + 48 * 3600_000)],
    );

    // outro telefone tentando usar gatilho de lembrete -> recusado
    await processarMensagem(OUTRO_TELEFONE, {
      tipo: 'botao',
      id: `lembrete_cancelar_${agendamento.id}`,
    });
    expect(mockEnviarTexto).toHaveBeenCalledWith(
      OUTRO_TELEFONE,
      expect.stringContaining('não está mais disponível'),
    );

    // dono do agendamento -> abre confirmação de cancelamento
    mockEnviarBotoes.mockClear();
    await processarMensagem(TELEFONE, {
      tipo: 'botao',
      id: `lembrete_cancelar_${agendamento.id}`,
    });
    expect(mockEnviarBotoes).toHaveBeenCalledWith(
      expect.objectContaining({
        telefone: TELEFONE,
        corpo: expect.stringContaining('Confirmar cancelamento'),
      }),
    );
  });

  it('confirma agendamento pelo botão confirmar do lembrete de 24h e valida titularidade', async () => {
    const {
      rows: [cliente],
    } = await pool.query(`INSERT INTO clientes (telefone) VALUES ($1) RETURNING id`, [TELEFONE]);
    const {
      rows: [agendamento],
    } = await pool.query(
      `INSERT INTO agendamentos
       (cliente_id, profissional_id, servico_id, data_hora, status, duracao_minutos, preco)
       VALUES ($1, $2, $3, $4, 'agendado', 30, 50) RETURNING id`,
      [cliente.id, profissionalId, servicosIds[0], new Date(Date.now() + 48 * 3600_000)],
    );

    // outro telefone tentando confirmar -> recusado
    await processarMensagem(OUTRO_TELEFONE, {
      tipo: 'botao',
      id: `lembrete_confirmar_${agendamento.id}`,
    });
    expect(mockEnviarTexto).toHaveBeenCalledWith(
      OUTRO_TELEFONE,
      expect.stringContaining('não está mais disponível'),
    );

    // dono confirma presença -> status vira 'confirmado'
    mockEnviarTexto.mockClear();
    await processarMensagem(TELEFONE, {
      tipo: 'botao',
      id: `lembrete_confirmar_${agendamento.id}`,
    });
    expect(mockEnviarTexto).toHaveBeenCalledWith(
      TELEFONE,
      expect.stringContaining('Presença confirmada'),
    );

    const { rows } = await pool.query(`SELECT status FROM agendamentos WHERE id = $1`, [
      agendamento.id,
    ]);
    expect(rows[0].status).toBe('confirmado');

    // duplo clique em confirmar é idempotente
    mockEnviarTexto.mockClear();
    await processarMensagem(TELEFONE, {
      tipo: 'botao',
      id: `lembrete_confirmar_${agendamento.id}`,
    });
    expect(mockEnviarTexto).toHaveBeenCalledWith(
      TELEFONE,
      expect.stringContaining('Presença confirmada'),
    );

    // após cancelado, tentar confirmar novamente é recusado
    await pool.query(`UPDATE agendamentos SET status = 'cancelado' WHERE id = $1`, [
      agendamento.id,
    ]);
    mockEnviarTexto.mockClear();
    await processarMensagem(TELEFONE, {
      tipo: 'botao',
      id: `lembrete_confirmar_${agendamento.id}`,
    });
    expect(mockEnviarTexto).toHaveBeenCalledWith(
      TELEFONE,
      expect.stringContaining('não está mais disponível'),
    );
  });

  it('botão não posso comparecer seguido de Reagendar oferece horários (ou atendente se < 24h)', async () => {
    const {
      rows: [cliente],
    } = await pool.query(`INSERT INTO clientes (telefone) VALUES ($1) RETURNING id`, [TELEFONE]);
    const {
      rows: [agendamentoForaPrazo],
    } = await pool.query(
      `INSERT INTO agendamentos
       (cliente_id, profissional_id, servico_id, data_hora, status, duracao_minutos, preco)
       VALUES ($1, $2, $3, $4, 'agendado', 30, 50) RETURNING id`,
      [cliente.id, profissionalId, servicosIds[0], new Date(Date.now() + 6 * 3600_000)],
    );

    await processarMensagem(TELEFONE, {
      tipo: 'botao',
      id: `lembrete_nao_comparecer_${agendamentoForaPrazo.id}`,
    });

    mockEnviarBotoes.mockClear();
    await processarMensagem(TELEFONE, { tipo: 'botao', id: 'acao_remarcar' });
    expect(mockEnviarBotoes).toHaveBeenCalledWith(
      expect.objectContaining({
        telefone: TELEFONE,
        corpo: expect.stringContaining('24h'),
        botoes: expect.arrayContaining([expect.objectContaining({ id: 'menu_atendente' })]),
      }),
    );

    // agora um agendamento com mais de 24h -> exibe horários para remarcar
    const {
      rows: [agendamentoNoPrazo],
    } = await pool.query(
      `INSERT INTO agendamentos
       (cliente_id, profissional_id, servico_id, data_hora, status, duracao_minutos, preco)
       VALUES ($1, $2, $3, $4, 'agendado', 30, 50) RETURNING id`,
      [cliente.id, profissionalId, servicosIds[0], new Date(Date.now() + 48 * 3600_000)],
    );

    await processarMensagem(TELEFONE, {
      tipo: 'botao',
      id: `lembrete_nao_comparecer_${agendamentoNoPrazo.id}`,
    });

    mockEnviarBotoes.mockClear();
    await processarMensagem(TELEFONE, { tipo: 'botao', id: 'acao_remarcar' });
    expect(mockEnviarBotoes).toHaveBeenCalledWith(
      expect.objectContaining({
        telefone: TELEFONE,
        corpo: expect.stringContaining('Escolha uma data'),
      }),
    );
  });

  it('botão não posso comparecer do lembrete exibe opções de reagendar ou cancelar', async () => {
    const {
      rows: [cliente],
    } = await pool.query(`INSERT INTO clientes (telefone) VALUES ($1) RETURNING id`, [TELEFONE]);
    const {
      rows: [agendamento],
    } = await pool.query(
      `INSERT INTO agendamentos
       (cliente_id, profissional_id, servico_id, data_hora, status, duracao_minutos, preco)
       VALUES ($1, $2, $3, $4, 'agendado', 30, 50) RETURNING id`,
      [cliente.id, profissionalId, servicosIds[0], new Date(Date.now() + 48 * 3600_000)],
    );

    // outro telefone -> recusado
    await processarMensagem(OUTRO_TELEFONE, {
      tipo: 'botao',
      id: `lembrete_nao_comparecer_${agendamento.id}`,
    });
    expect(mockEnviarTexto).toHaveBeenCalledWith(
      OUTRO_TELEFONE,
      expect.stringContaining('não está mais disponível'),
    );

    // dono toca em "Não posso comparecer" -> mostra Reagendar e Cancelar
    mockEnviarBotoes.mockClear();
    await processarMensagem(TELEFONE, {
      tipo: 'botao',
      id: `lembrete_nao_comparecer_${agendamento.id}`,
    });
    expect(mockEnviarBotoes).toHaveBeenCalledWith(
      expect.objectContaining({
        telefone: TELEFONE,
        botoes: expect.arrayContaining([
          expect.objectContaining({ id: 'acao_remarcar', titulo: 'Reagendar' }),
          expect.objectContaining({ id: 'acao_cancelar', titulo: 'Cancelar' }),
        ]),
      }),
    );

    // seguindo para Cancelar -> abre confirmação e cancela
    mockEnviarBotoes.mockClear();
    await processarMensagem(TELEFONE, { tipo: 'botao', id: 'acao_cancelar' });
    expect(mockEnviarBotoes).toHaveBeenCalledWith(
      expect.objectContaining({
        telefone: TELEFONE,
        corpo: expect.stringContaining('Confirmar cancelamento'),
      }),
    );

    await processarMensagem(TELEFONE, { tipo: 'botao', id: 'confirmar_cancelamento' });
    const { rows } = await pool.query(`SELECT status FROM agendamentos WHERE id = $1`, [
      agendamento.id,
    ]);
    expect(rows[0].status).toBe('cancelado');
  });

  it('expira estado temporal após 10 minutos, mas não expira estado menu', async () => {
    await atualizarConfiguracaoEmpresa({ mensagem_inicial: 'Vamos recomeçar!' });
    await processarMensagem(TELEFONE, { tipo: 'texto', valor: 'oi' });
    await processarMensagem(TELEFONE, { tipo: 'botao', id: 'menu_agendar' });

    // simula 15 min de inatividade no estado fluxo_agendamento_escolhendo_servico
    await pool.query(
      `UPDATE conversas SET atualizado_em = now() - interval '15 minutes' WHERE telefone = $1`,
      [TELEFONE],
    );

    mockEnviarBotoes.mockClear();
    await processarMensagem(TELEFONE, { tipo: 'botao', id: `servico_${servicosIds[0]}` });
    expect(mockEnviarBotoes).toHaveBeenCalledWith(
      expect.objectContaining({
        corpo: 'Vamos recomeçar!',
      }),
    );

    // agora em 'menu', simula 30 min de inatividade -> clique em botão do menu deve funcionar normal
    await pool.query(
      `UPDATE conversas SET atualizado_em = now() - interval '30 minutes' WHERE telefone = $1`,
      [TELEFONE],
    );
    mockEnviarBotoes.mockClear();
    await processarMensagem(TELEFONE, { tipo: 'botao', id: 'menu_agendar' });
    expect(mockEnviarBotoes).toHaveBeenCalledWith(
      expect.objectContaining({ corpo: 'Qual serviço você quer agendar?' }),
    );
  });

  it('desvia mensagens para atendimento humano enquanto ticket estiver aberto e retoma bot após encerrar', async () => {
    await atualizarConfiguracaoEmpresa({ mensagem_inicial: 'Olá novamente, cliente!' });
    await processarMensagem(TELEFONE, { tipo: 'texto', valor: 'oi' });
    mockEnviarTexto.mockClear();
    mockEnviarBotoes.mockClear();

    await processarMensagem(TELEFONE, { tipo: 'botao', id: 'menu_atendente' });
    expect(mockEnviarTexto).toHaveBeenCalledWith(
      TELEFONE,
      expect.stringContaining('atendente vai falar com você'),
    );

    const { rows: atendimentos } = await pool.query(
      `SELECT ca.id FROM conversas_atendimento ca
       JOIN clientes c ON c.id = ca.cliente_id
       WHERE c.telefone = $1`,
      [TELEFONE],
    );
    expect(atendimentos).toHaveLength(1);
    const atendimentoId = atendimentos[0].id as number;

    // cliente envia mensagem enquanto atendimento está aberto -> bot NÃO responde, só grava no ticket
    mockEnviarTexto.mockClear();
    mockEnviarBotoes.mockClear();
    await processarMensagem(TELEFONE, { tipo: 'texto', valor: 'Preciso mudar meu horário' });
    await processarMensagem(TELEFONE, { tipo: 'botao', id: 'menu_agendar' });

    expect(mockEnviarTexto).not.toHaveBeenCalled();
    expect(mockEnviarBotoes).not.toHaveBeenCalled();

    const { rows: mensagens } = await pool.query(
      `SELECT remetente, texto FROM mensagens_atendimento
       WHERE conversa_atendimento_id = $1 ORDER BY id`,
      [atendimentoId],
    );
    expect(mensagens).toEqual([
      { remetente: 'cliente', texto: 'oi' },
      {
        remetente: 'bot',
        texto:
          'Olá novamente, cliente!\n\n• Agendar horário\n• Ver agendamentos\n• Falar com atendente',
      },
      { remetente: 'cliente', texto: 'Falar com atendente' },
      {
        remetente: 'bot',
        texto: 'Ok, um atendente vai falar com você em breve. Em que posso te ajudar?',
      },
      { remetente: 'cliente', texto: 'Preciso mudar meu horário' },
      { remetente: 'cliente', texto: 'Agendar horário' },
    ]);

    // após encerrar o atendimento, o bot volta a responder o cliente
    await encerrarAtendimento(atendimentoId);
    await marcarConversaEncerrada(TELEFONE);
    await processarMensagem(TELEFONE, { tipo: 'texto', valor: 'oi de novo' });
    expect(mockEnviarBotoes).toHaveBeenCalledWith(
      expect.objectContaining({
        corpo: 'Olá novamente, cliente!',
      }),
    );
  });

  it('acompanha conversa do bot em tempo real, permite assumir antes de pedir atendente e encerra ao concluir agendamento', async () => {
    // 1) Cliente interage com o bot: cria conversa bot_ativo registrando cliente + bot
    await processarMensagem(TELEFONE, { tipo: 'texto', valor: 'oi' });
    await processarMensagem(TELEFONE, {
      tipo: 'botao',
      id: 'menu_agendar',
      titulo: 'Agendar horário',
    });

    const { rows: conversasBot } = await pool.query(
      `SELECT ca.id, ca.status FROM conversas_atendimento ca
       JOIN clientes c ON c.id = ca.cliente_id
       WHERE c.telefone = $1
       ORDER BY ca.id ASC`,
      [TELEFONE],
    );
    expect(conversasBot).toHaveLength(1);
    expect(conversasBot[0].status).toBe('bot_ativo');

    const { rows: mensagensBot } = await pool.query(
      `SELECT remetente, texto FROM mensagens_atendimento
       WHERE conversa_atendimento_id = $1 ORDER BY id`,
      [conversasBot[0].id],
    );
    expect(mensagensBot.map((m) => m.remetente)).toEqual(['cliente', 'bot', 'cliente', 'bot']);
    expect(mensagensBot[0].texto).toBe('oi');
    expect(mensagensBot[2].texto).toBe('Agendar horário');

    // 2) Ao concluir um agendamento pelo bot, a conversa bot_ativo é encerrada automaticamente e vinculada ao agendamento
    mockEnviarBotoes.mockClear();
    await processarMensagem(TELEFONE, { tipo: 'botao', id: `servico_${servicosIds[0]}` });
    await selecionarPrimeiraData();
    const slotId = mockEnviarBotoes.mock.calls[0][0].botoes.find((botao: { id: string }) =>
      botao.id.startsWith('slot_'),
    ).id as string;
    await processarMensagem(TELEFONE, { tipo: 'botao', id: slotId });
    await processarMensagem(TELEFONE, { tipo: 'botao', id: 'confirmar_agendamento' });

    const { rows: aposAgendar } = await pool.query(
      `SELECT status, agendamento_id FROM conversas_atendimento WHERE id = $1`,
      [conversasBot[0].id],
    );
    expect(aposAgendar[0].status).toBe('encerrado');
    expect(aposAgendar[0].agendamento_id).toBeTruthy();

    // 3) Nova mensagem abre nova conversa bot_ativo; se um atendente assumir, o bot silencia imediatamente
    await processarMensagem(TELEFONE, { tipo: 'texto', valor: 'tenho uma dúvida' });
    const { rows: novaConversa } = await pool.query(
      `SELECT ca.id, ca.status FROM conversas_atendimento ca
       JOIN clientes c ON c.id = ca.cliente_id
       WHERE c.telefone = $1 AND ca.status = 'bot_ativo'`,
      [TELEFONE],
    );
    expect(novaConversa).toHaveLength(1);
    expect(novaConversa[0].id).not.toBe(conversasBot[0].id);

    await pool.query(`UPDATE conversas_atendimento SET status = 'humano_ativo' WHERE id = $1`, [
      novaConversa[0].id,
    ]);

    mockEnviarTexto.mockClear();
    mockEnviarBotoes.mockClear();
    await processarMensagem(TELEFONE, { tipo: 'texto', valor: 'vocês atendem sábado?' });
    expect(mockEnviarTexto).not.toHaveBeenCalled();
    expect(mockEnviarBotoes).not.toHaveBeenCalled();

    const { rows: msgsAssumida } = await pool.query(
      `SELECT remetente, texto FROM mensagens_atendimento
       WHERE conversa_atendimento_id = $1 ORDER BY id`,
      [novaConversa[0].id],
    );
    expect(msgsAssumida[msgsAssumida.length - 1]).toEqual({
      remetente: 'cliente',
      texto: 'vocês atendem sábado?',
    });
  });

  it('rajada concorrente de mensagens do mesmo telefone cria apenas uma conversa bot_ativo e não grava resposta fantasma se Meta falhar', async () => {
    await Promise.all([
      processarMensagem(TELEFONE, { tipo: 'texto', valor: 'oi 1' }),
      processarMensagem(TELEFONE, { tipo: 'texto', valor: 'oi 2' }),
      processarMensagem(TELEFONE, { tipo: 'texto', valor: 'oi 3' }),
    ]);

    const { rows: conversas } = await pool.query(
      `SELECT ca.id, ca.status FROM conversas_atendimento ca
       JOIN clientes c ON c.id = ca.cliente_id
       WHERE c.telefone = $1`,
      [TELEFONE],
    );
    expect(conversas).toHaveLength(1);
    expect(conversas[0].status).toBe('bot_ativo');

    const { rows: antesFalha } = await pool.query(
      `SELECT remetente, texto FROM mensagens_atendimento
       WHERE conversa_atendimento_id = $1 ORDER BY id`,
      [conversas[0].id],
    );
    const totalBotAntes = antesFalha.filter((m) => m.remetente === 'bot').length;
    expect(totalBotAntes).toBeGreaterThan(0);

    // Simula falha da API da Meta: mensagem da cliente é registrada, mas bot NÃO grava mensagem fantasma
    mockEnviarTexto.mockRejectedValueOnce(new Error('Meta 502'));
    await expect(
      processarMensagem(TELEFONE, { tipo: 'texto', valor: 'texto qualquer' }),
    ).rejects.toThrow('Meta 502');

    const { rows: aposFalha } = await pool.query(
      `SELECT remetente, texto FROM mensagens_atendimento
       WHERE conversa_atendimento_id = $1 ORDER BY id`,
      [conversas[0].id],
    );
    const totalBotDepois = aposFalha.filter((m) => m.remetente === 'bot').length;
    expect(totalBotDepois).toBe(totalBotAntes);
  });

  it('botão voltar_menu retorna ao menu a partir de estado intermediário', async () => {
    await processarMensagem(TELEFONE, { tipo: 'texto', valor: 'oi' });
    await processarMensagem(TELEFONE, { tipo: 'botao', id: 'menu_agendar' });

    mockEnviarBotoes.mockClear();
    await processarMensagem(TELEFONE, { tipo: 'botao', id: 'voltar_menu' });

    expect(mockEnviarBotoes).toHaveBeenCalledWith(expect.objectContaining({ corpo: 'Olá!' }));

    const { rows } = await pool.query(`SELECT estado FROM conversas WHERE telefone = $1`, [
      TELEFONE,
    ]);
    expect(rows[0].estado).toBe('menu');
  });

  it('trata payloads de botão malformados (NaN, INT4 overflow e data inválida) sem quebrar o bot', async () => {
    await processarMensagem(TELEFONE, { tipo: 'botao', id: 'lembrete_confirmar_abc' });
    await processarMensagem(TELEFONE, { tipo: 'botao', id: 'lembrete_nao_comparecer_9999999999' });
    await processarMensagem(TELEFONE, { tipo: 'botao', id: 'lembrete_cancelar_abc' });
    await processarMensagem(TELEFONE, { tipo: 'botao', id: 'lembrete_remarcar_9999999999' });

    expect(mockEnviarTexto).toHaveBeenCalledWith(
      TELEFONE,
      expect.stringContaining('não está mais disponível'),
    );

    // serviço inválido no estado de escolha de serviço
    await processarMensagem(TELEFONE, { tipo: 'texto', valor: 'oi' });
    await processarMensagem(TELEFONE, { tipo: 'botao', id: 'menu_agendar' });
    mockEnviarTexto.mockClear();
    await processarMensagem(TELEFONE, { tipo: 'botao', id: 'servico_nao-numero' });
    expect(mockEnviarTexto).toHaveBeenCalledWith(
      TELEFONE,
      expect.stringContaining('não está mais disponível'),
    );

    // slot com data inválida no estado de escolha de horário
    await processarMensagem(TELEFONE, { tipo: 'botao', id: 'menu_agendar' });
    await processarMensagem(TELEFONE, { tipo: 'botao', id: `servico_${servicosIds[0]}` });
    await selecionarPrimeiraData();
    mockEnviarTexto.mockClear();
    await processarMensagem(TELEFONE, { tipo: 'botao', id: 'slot_data-invalida' });
    expect(mockEnviarTexto).toHaveBeenCalledWith(
      TELEFONE,
      expect.stringContaining('escolha um dos horários'),
    );
  });

  it('não trata falha de envio da Meta após criar agendamento como erro de horário ocupado', async () => {
    await processarMensagem(TELEFONE, { tipo: 'texto', valor: 'oi' });
    await processarMensagem(TELEFONE, { tipo: 'botao', id: 'menu_agendar' });
    await processarMensagem(TELEFONE, { tipo: 'botao', id: `servico_${servicosIds[0]}` });
    await selecionarPrimeiraData();

    const chamadaHorarios = mockEnviarBotoes.mock.calls.at(-1)?.[0];
    const slotId = chamadaHorarios.botoes.find((b: { id: string }) => b.id.startsWith('slot_')).id;
    await processarMensagem(TELEFONE, { tipo: 'botao', id: slotId });

    mockEnviarTexto.mockClear();
    mockEnviarBotoes.mockClear();
    mockEnviarTexto.mockRejectedValueOnce(
      new AppError('Token de acesso do WhatsApp expirado ou inválido', 401),
    );

    await expect(
      processarMensagem(TELEFONE, { tipo: 'botao', id: 'confirmar_agendamento' }),
    ).rejects.toMatchObject({
      statusCode: 401,
      message: expect.stringMatching(/expirado ou inválido/i),
    });

    // O agendamento foi criado e o estado foi movido para 'encerrada' (não voltou para escolha de horário)
    const { rows: agendamentos } = await pool.query(
      `SELECT id FROM agendamentos WHERE profissional_id = $1`,
      [profissionalId],
    );
    expect(agendamentos).toHaveLength(1);

    const { rows: conversas } = await pool.query(
      `SELECT estado FROM conversas WHERE telefone = $1`,
      [TELEFONE],
    );
    expect(conversas[0].estado).toBe('encerrada');

    // Não tentou reenviar lista de horários nem mensagem de erro de domínio ao cliente
    expect(mockEnviarTexto).toHaveBeenCalledTimes(1);
    expect(mockEnviarBotoes).not.toHaveBeenCalled();
  });

  it('menu_atendente direto do menu principal associa próximo agendamento futuro ativo', async () => {
    const {
      rows: [cliente],
    } = await pool.query(`INSERT INTO clientes (telefone) VALUES ($1) RETURNING id`, [TELEFONE]);
    const {
      rows: [outroCliente],
    } = await pool.query(`INSERT INTO clientes (telefone) VALUES ($1) RETURNING id`, [
      OUTRO_TELEFONE,
    ]);

    // agendamento futuro mais próximo de OUTRO cliente (não deve vazar para o cliente atual)
    await pool.query(
      `INSERT INTO agendamentos
       (cliente_id, profissional_id, servico_id, data_hora, status, duracao_minutos, preco)
       VALUES ($1, $2, $3, $4, 'agendado', 30, 50)`,
      [outroCliente.id, profissionalId, servicosIds[0], new Date(Date.now() + 6 * 3600_000)],
    );
    // agendamento passado (ignorado)
    await pool.query(
      `INSERT INTO agendamentos
       (cliente_id, profissional_id, servico_id, data_hora, status, duracao_minutos, preco)
       VALUES ($1, $2, $3, $4, 'agendado', 30, 50)`,
      [cliente.id, profissionalId, servicosIds[0], new Date(Date.now() - 24 * 3600_000)],
    );
    // agendamento futuro cancelado (ignorado)
    await pool.query(
      `INSERT INTO agendamentos
       (cliente_id, profissional_id, servico_id, data_hora, status, duracao_minutos, preco)
       VALUES ($1, $2, $3, $4, 'cancelado', 30, 50)`,
      [cliente.id, profissionalId, servicosIds[0], new Date(Date.now() + 12 * 3600_000)],
    );
    // próximo agendamento futuro ativo (deve ser associado)
    const {
      rows: [proximoAtivo],
    } = await pool.query(
      `INSERT INTO agendamentos
       (cliente_id, profissional_id, servico_id, data_hora, status, duracao_minutos, preco)
       VALUES ($1, $2, $3, $4, 'confirmado', 30, 50) RETURNING id`,
      [cliente.id, profissionalId, servicosIds[0], new Date(Date.now() + 24 * 3600_000)],
    );
    // agendamento futuro ativo mais distante (não deve ser escolhido)
    await pool.query(
      `INSERT INTO agendamentos
       (cliente_id, profissional_id, servico_id, data_hora, status, duracao_minutos, preco)
       VALUES ($1, $2, $3, $4, 'agendado', 30, 50)`,
      [cliente.id, profissionalId, servicosIds[0], new Date(Date.now() + 48 * 3600_000)],
    );

    await processarMensagem(TELEFONE, { tipo: 'texto', valor: 'oi' });
    await processarMensagem(TELEFONE, { tipo: 'botao', id: 'menu_atendente' });

    const { rows: atendimentos } = await pool.query(
      `SELECT status, agendamento_id FROM conversas_atendimento WHERE cliente_id = $1`,
      [cliente.id],
    );
    expect(atendimentos).toEqual([
      { status: 'aguardando_humano', agendamento_id: proximoAtivo.id },
    ]);
  });

  it('menu_atendente direto do menu principal grava agendamento_id null sem agendamento futuro ativo', async () => {
    const {
      rows: [cliente],
    } = await pool.query(`INSERT INTO clientes (telefone) VALUES ($1) RETURNING id`, [TELEFONE]);

    // apenas agendamento passado e agendamento futuro cancelado
    await pool.query(
      `INSERT INTO agendamentos
       (cliente_id, profissional_id, servico_id, data_hora, status, duracao_minutos, preco)
       VALUES ($1, $2, $3, $4, 'agendado', 30, 50)`,
      [cliente.id, profissionalId, servicosIds[0], new Date(Date.now() - 12 * 3600_000)],
    );
    await pool.query(
      `INSERT INTO agendamentos
       (cliente_id, profissional_id, servico_id, data_hora, status, duracao_minutos, preco)
       VALUES ($1, $2, $3, $4, 'cancelado', 30, 50)`,
      [cliente.id, profissionalId, servicosIds[0], new Date(Date.now() + 24 * 3600_000)],
    );

    await processarMensagem(TELEFONE, { tipo: 'texto', valor: 'oi' });
    await processarMensagem(TELEFONE, { tipo: 'botao', id: 'menu_atendente' });

    const { rows: atendimentos } = await pool.query(
      `SELECT status, agendamento_id FROM conversas_atendimento WHERE cliente_id = $1`,
      [cliente.id],
    );
    expect(atendimentos).toEqual([{ status: 'aguardando_humano', agendamento_id: null }]);
  });

  it('erro de cancelamento menor que 24h oferece botão de atendente e associa o agendamento ao atendimento', async () => {
    const {
      rows: [cliente],
    } = await pool.query(`INSERT INTO clientes (telefone) VALUES ($1) RETURNING id`, [TELEFONE]);

    // outro agendamento ainda mais próximo para garantir que o contexto preserva o agendamento específico
    await pool.query(
      `INSERT INTO agendamentos
       (cliente_id, profissional_id, servico_id, data_hora, status, duracao_minutos, preco)
       VALUES ($1, $2, $3, $4, 'agendado', 30, 50)`,
      [cliente.id, profissionalId, servicosIds[0], new Date(Date.now() + 2 * 3600_000)],
    );
    const {
      rows: [agendamentoAlvo],
    } = await pool.query(
      `INSERT INTO agendamentos
       (cliente_id, profissional_id, servico_id, data_hora, status, duracao_minutos, preco)
       VALUES ($1, $2, $3, $4, 'agendado', 30, 50) RETURNING id`,
      [cliente.id, profissionalId, servicosIds[0], new Date(Date.now() + 6 * 3600_000)],
    );

    await processarMensagem(TELEFONE, { tipo: 'texto', valor: 'oi' });
    await processarMensagem(TELEFONE, { tipo: 'botao', id: 'menu_ver_agendamentos' });
    await processarMensagem(TELEFONE, {
      tipo: 'botao',
      id: `agendamento_${agendamentoAlvo.id}`,
    });
    await processarMensagem(TELEFONE, { tipo: 'botao', id: 'acao_cancelar' });

    mockEnviarTexto.mockClear();
    mockEnviarBotoes.mockClear();
    await processarMensagem(TELEFONE, { tipo: 'botao', id: 'confirmar_cancelamento' });

    expect(mockEnviarBotoes).toHaveBeenCalledWith(
      expect.objectContaining({
        telefone: TELEFONE,
        corpo: expect.stringContaining('24h'),
        botoes: [
          { id: 'menu_atendente', titulo: 'Falar com atendente' },
          { id: 'voltar_menu', titulo: 'Voltar' },
        ],
      }),
    );

    const { rows: conversas } = await pool.query(
      `SELECT estado, contexto FROM conversas WHERE telefone = $1`,
      [TELEFONE],
    );
    expect(conversas[0]).toEqual({
      estado: 'menu',
      contexto: { agendamentoId: agendamentoAlvo.id },
    });

    await processarMensagem(TELEFONE, { tipo: 'botao', id: 'menu_atendente' });

    const { rows: atendimentos } = await pool.query(
      `SELECT status, agendamento_id FROM conversas_atendimento WHERE cliente_id = $1`,
      [cliente.id],
    );
    expect(atendimentos).toEqual([
      { status: 'aguardando_humano', agendamento_id: agendamentoAlvo.id },
    ]);
  });
});
