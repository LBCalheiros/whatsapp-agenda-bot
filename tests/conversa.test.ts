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
import { criarDataBRT, formatarDataYYYYMMDD } from '@/infra/data';
import { enviarMensagemBotoes, enviarMensagemLista, enviarMensagemTexto } from '@/infra/whatsapp';
import { processarMensagem } from '@/models/conversa';
import {
  buscarOuCriarConversa,
  conversaExpirou,
  MAX_HORARIOS_EXIBIDOS,
  TEXTO_MENU_RETORNO,
} from '@/models/conversa/repositorio';
import { atualizarNomeCliente } from '@/models/cliente';
import { encerrarAtendimento, marcarConversaEncerrada } from '@/models/atendimento';
import { atualizarConfiguracaoEmpresa } from '@/models/configuracaoEmpresa';

const mockEnviarTexto = enviarMensagemTexto as jest.Mock;
const mockEnviarBotoes = enviarMensagemBotoes as jest.Mock;
const mockEnviarLista = enviarMensagemLista as jest.Mock;

const BOTOES_FORA_DO_PRAZO = [
  { id: 'menu_atendente', titulo: 'Falar com atendente' },
  { id: 'cancelamento_outros_agendamentos', titulo: 'Outros agendamentos' },
  { id: 'cancelamento_encerrar_bot', titulo: 'Encerrar atendimento' },
];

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
       (profissional_id, dia_semana, horario_inicio, horario_fim)
       SELECT $1, dia, '00:00', '23:59'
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
    mockEnviarLista.mockClear();
    await limparEstadoTelefones();
    if (configOriginal) {
      await atualizarConfiguracaoEmpresa({
        mensagem_inicial: configOriginal.mensagem_inicial as string | null,
        mensagem_retorno: configOriginal.mensagem_retorno as string | null,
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
             mensagem_retorno = $5, mensagem_confirmacao = $6, mensagem_encerramento = $7
         WHERE id = 1`,
        [
          configOriginal.nome,
          configOriginal.telefone,
          configOriginal.endereco,
          configOriginal.mensagem_inicial,
          configOriginal.mensagem_retorno,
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

    // 2) escolhe agendar -> com 4 serviços ativos em nova conversa, exibe lista (até 10 linhas + Voltar)
    await processarMensagem(TELEFONE, { tipo: 'botao', id: 'menu_agendar' });
    const chamadaServicos = mockEnviarBotoes.mock.calls[0][0];
    expect(mockEnviarLista).toHaveBeenCalledTimes(1);
    expect(chamadaServicos.botoes.length).toBeLessThanOrEqual(10);
    expect(chamadaServicos.botoes[0].id).toMatch(/^servico_\d+$/);
    expect(chamadaServicos.botoes.at(-1)).toEqual({ id: 'voltar_menu', titulo: 'Voltar' });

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

  it('gera e confirma slots seguindo exclusivamente a duração configurada do serviço (45 min)', async () => {
    const servico45Id = (
      await pool.query(
        `INSERT INTO servicos (nome, duracao_minutos, preco, ativo)
         VALUES ('000 Serviço 45min Jest', 45, 70, true) RETURNING id`,
      )
    ).rows[0].id as number;
    await pool.query(
      `INSERT INTO profissional_servicos (profissional_id, servico_id) VALUES ($1, $2)`,
      [profissionalId, servico45Id],
    );

    try {
      await processarMensagem(TELEFONE, { tipo: 'texto', valor: 'oi' });
      await processarMensagem(TELEFONE, { tipo: 'botao', id: 'menu_agendar' });
      await processarMensagem(TELEFONE, { tipo: 'botao', id: `servico_${servico45Id}` });
      const dataMaisDistante = mockEnviarBotoes.mock.calls
        .at(-1)?.[0]
        .botoes.filter((botao: { id: string }) => botao.id.startsWith('data_'))
        .at(-1)?.id;
      if (!dataMaisDistante) throw new Error('Lista sem data disponível');
      mockEnviarBotoes.mockClear();
      await processarMensagem(TELEFONE, { tipo: 'botao', id: dataMaisDistante });

      const slots = mockEnviarBotoes.mock.calls[0][0].botoes.filter((botao: { id: string }) =>
        botao.id.startsWith('slot_'),
      ) as { id: string; titulo: string }[];
      expect(slots[0].titulo).toContain('00:00');
      expect(slots[1].titulo).toContain('00:30');

      const slotId = slots[1].id;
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
      await pool.query(`DELETE FROM agendamentos WHERE servico_id = $1`, [servico45Id]);
      await pool.query(`DELETE FROM profissional_servicos WHERE servico_id = $1`, [servico45Id]);
      await pool.query(`DELETE FROM servicos WHERE id = $1`, [servico45Id]);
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
    const abreviacoesDias = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
    const dataNumerica = datasPrimeiraPagina[0].id.slice('data_'.length);
    const diaSemana = abreviacoesDias[new Date(`${dataNumerica}T00:00:00Z`).getUTCDay()];
    expect(datasPrimeiraPagina[0].titulo).toBe(
      `${dataNumerica.slice(8, 10)}/${dataNumerica.slice(5, 7)} (${diaSemana})`,
    );
    expect(primeiraPagina).toContainEqual(
      expect.objectContaining({
        id: 'proxima_pagina_datas',
        titulo: 'Próximo',
      }),
    );
    expect(primeiraPagina.at(-1)).toMatchObject({
      id: 'voltar_menu',
      titulo: 'Voltar',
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
      expect.objectContaining({ corpo: expect.stringContaining('Escolha um horário para') }),
    );
  });

  it('exibe lista interativa com mais de 3 agendamentos, permite selecionar o 4º e usa fluxo Alterar ou Encerrar com Voltar', async () => {
    const {
      rows: [cliente],
    } = await pool.query(`INSERT INTO clientes (telefone) VALUES ($1) RETURNING id`, [TELEFONE]);

    const agendamentoIds: number[] = [];
    for (const horas of [48, 72, 96, 120]) {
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
    mockEnviarLista.mockClear();

    await processarMensagem(TELEFONE, { tipo: 'botao', id: 'menu_ver_agendamentos' });
    expect(mockEnviarLista).toHaveBeenCalledTimes(1);
    const linhasLista = mockEnviarLista.mock.calls[0][0].secoes[0].linhas as { id: string }[];
    expect(linhasLista.map((l) => l.id)).toEqual([
      `agendamento_${agendamentoIds[0]}`,
      `agendamento_${agendamentoIds[1]}`,
      `agendamento_${agendamentoIds[2]}`,
      `agendamento_${agendamentoIds[3]}`,
      'voltar_menu',
    ]);

    // tentativa de selecionar um ID fora da lista do cliente é rejeitada
    mockEnviarTexto.mockClear();
    await processarMensagem(TELEFONE, {
      tipo: 'botao',
      id: `agendamento_${agendamentoIds[3] + 9999}`,
    });
    expect(mockEnviarTexto).toHaveBeenCalledWith(
      TELEFONE,
      expect.stringContaining('não está mais disponível'),
    );

    // volta para ver agendamentos e seleciona o 4º agendamento pela lista
    await processarMensagem(TELEFONE, { tipo: 'botao', id: 'menu_ver_agendamentos' });
    mockEnviarBotoes.mockClear();
    await processarMensagem(TELEFONE, {
      tipo: 'botao',
      id: `agendamento_${agendamentoIds[3]}`,
    });
    const botoesCompactos = mockEnviarBotoes.mock.calls[0][0].botoes as {
      id: string;
      titulo: string;
    }[];
    expect(botoesCompactos.map((b) => b.id)).toEqual([
      'acao_cancelar_remarcar',
      'menu_atendente',
      'voltar_menu',
    ]);
    for (const botao of botoesCompactos) {
      expect(botao.titulo.length).toBeLessThanOrEqual(20);
    }

    // texto livre no submenu compacto orienta com as opções exibidas
    mockEnviarTexto.mockClear();
    await processarMensagem(TELEFONE, { tipo: 'texto', valor: 'ajuda' });
    expect(mockEnviarTexto).toHaveBeenCalledWith(
      TELEFONE,
      'Por favor, toque em Alterar ou Encerrar, Falar com atendente ou Voltar.',
    );

    // entra em Alterar ou Encerrar e vê Cancelar, Reagendar e Encerrar atendimento
    mockEnviarBotoes.mockClear();
    await processarMensagem(TELEFONE, { tipo: 'botao', id: 'acao_cancelar_remarcar' });
    const botoesFinais = mockEnviarBotoes.mock.calls[0][0].botoes as {
      id: string;
      titulo: string;
    }[];
    expect(botoesFinais.map((b) => b.id)).toEqual([
      'acao_cancelar',
      'acao_remarcar',
      'cancelamento_encerrar_bot',
    ]);
    for (const botao of botoesFinais) {
      expect(botao.titulo.length).toBeLessThanOrEqual(20);
    }

    mockEnviarTexto.mockClear();
    await processarMensagem(TELEFONE, { tipo: 'texto', valor: 'ajuda' });
    expect(mockEnviarTexto).toHaveBeenCalledWith(
      TELEFONE,
      'Por favor, toque em Cancelar, Reagendar ou Encerrar atendimento.',
    );

    // Voltar a partir do menu de opções retorna à lista de agendamentos
    mockEnviarLista.mockClear();
    await processarMensagem(TELEFONE, { tipo: 'botao', id: `agendamento_${agendamentoIds[2]}` });
    // ainda estava em fluxo_agendamento_acao, então seleciona voltar no menu compacto
    await processarMensagem(TELEFONE, { tipo: 'botao', id: 'voltar_menu' });
    expect(mockEnviarLista).toHaveBeenCalledWith(
      expect.objectContaining({
        corpo: expect.stringContaining('Seus agendamentos:'),
      }),
    );

    // seleciona e cancela o primeiro (>24h)
    await processarMensagem(TELEFONE, {
      tipo: 'botao',
      id: `agendamento_${agendamentoIds[0]}`,
    });
    await processarMensagem(TELEFONE, { tipo: 'botao', id: 'acao_cancelar_remarcar' });
    mockEnviarBotoes.mockClear();
    await processarMensagem(TELEFONE, { tipo: 'botao', id: 'acao_cancelar' });
    expect(mockEnviarBotoes).toHaveBeenCalledWith(
      expect.objectContaining({
        botoes: [
          { id: 'confirmar_cancelamento', titulo: 'Cancelar' },
          { id: 'manter_agendamento', titulo: 'Manter agendamento' },
        ],
      }),
    );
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

  it('mantém botões para exatamente 3 agendamentos e encerra pelo fluxo final de Alterar ou Encerrar', async () => {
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
    mockEnviarLista.mockClear();

    await processarMensagem(TELEFONE, { tipo: 'botao', id: 'menu_ver_agendamentos' });
    expect(mockEnviarLista).not.toHaveBeenCalled();
    const botoes = mockEnviarBotoes.mock.calls[0][0].botoes as { id: string }[];
    expect(botoes.map((b) => b.id)).toEqual([
      `agendamento_${agendamentoIds[0]}`,
      `agendamento_${agendamentoIds[1]}`,
      `agendamento_${agendamentoIds[2]}`,
    ]);

    mockEnviarBotoes.mockClear();
    await processarMensagem(TELEFONE, {
      tipo: 'botao',
      id: `agendamento_${agendamentoIds[1]}`,
    });
    expect(mockEnviarBotoes.mock.calls[0][0].botoes.map((b: { id: string }) => b.id)).toEqual([
      'acao_cancelar_remarcar',
      'menu_atendente',
      'voltar_menu',
    ]);

    mockEnviarBotoes.mockClear();
    await processarMensagem(TELEFONE, { tipo: 'botao', id: 'acao_cancelar_remarcar' });
    expect(mockEnviarBotoes.mock.calls[0][0].botoes.map((b: { id: string }) => b.id)).toEqual([
      'acao_cancelar',
      'acao_remarcar',
      'cancelamento_encerrar_bot',
    ]);

    mockEnviarTexto.mockClear();
    await processarMensagem(TELEFONE, { tipo: 'botao', id: 'cancelamento_encerrar_bot' });
    expect(mockEnviarTexto).toHaveBeenCalledWith(TELEFONE, expect.any(String));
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

    // < 24h: continua bloqueado, oferece as 3 opções e a conversa segue ativa
    mockEnviarBotoes.mockClear();
    mockEnviarTexto.mockClear();
    await processarMensagem(TELEFONE, {
      tipo: 'botao',
      id: `lembrete_cancelar_${foraDoPrazo.id}`,
    });
    expect(mockEnviarBotoes).toHaveBeenCalledWith(
      expect.objectContaining({
        corpo: expect.stringContaining('24h'),
        botoes: BOTOES_FORA_DO_PRAZO,
      }),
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

    expect(mockEnviarBotoes).toHaveBeenCalledWith(
      expect.objectContaining({ corpo: TEXTO_MENU_RETORNO }),
    );
    expect(mockEnviarBotoes).not.toHaveBeenCalledWith(expect.objectContaining({ corpo: 'Olá!' }));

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

    mockEnviarTexto.mockClear();
    mockEnviarBotoes.mockClear();
    await processarMensagem(TELEFONE, { tipo: 'botao', id: 'acao_cancelar' });

    expect(mockEnviarBotoes).toHaveBeenCalledWith(
      expect.objectContaining({
        telefone: TELEFONE,
        corpo: expect.stringContaining('24h'),
        botoes: BOTOES_FORA_DO_PRAZO,
      }),
    );
    for (const botao of BOTOES_FORA_DO_PRAZO) {
      expect(botao.titulo.length).toBeLessThanOrEqual(20);
    }

    const { rows: conversas } = await pool.query(
      `SELECT estado, contexto FROM conversas WHERE telefone = $1`,
      [TELEFONE],
    );
    expect(conversas[0]).toEqual({
      estado: 'menu',
      contexto: { agendamentoId: agendamentoAlvo.id, suportaListaServicos: true },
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

  describe('cancelamento fora do prazo de 24h', () => {
    async function prepararForaDoPrazo() {
      const {
        rows: [cliente],
      } = await pool.query(`INSERT INTO clientes (telefone) VALUES ($1) RETURNING id`, [TELEFONE]);
      const {
        rows: [proximo],
      } = await pool.query(
        `INSERT INTO agendamentos
         (cliente_id, profissional_id, servico_id, data_hora, status, duracao_minutos, preco)
         VALUES ($1, $2, $3, $4, 'agendado', 30, 50) RETURNING id`,
        [cliente.id, profissionalId, servicosIds[0], new Date(Date.now() + 6 * 3600_000)],
      );
      const {
        rows: [distante],
      } = await pool.query(
        `INSERT INTO agendamentos
         (cliente_id, profissional_id, servico_id, data_hora, status, duracao_minutos, preco)
         VALUES ($1, $2, $3, $4, 'agendado', 30, 50) RETURNING id`,
        [cliente.id, profissionalId, servicosIds[1], new Date(Date.now() + 72 * 3600_000)],
      );

      await processarMensagem(TELEFONE, { tipo: 'texto', valor: 'oi' });
      await processarMensagem(TELEFONE, { tipo: 'botao', id: 'menu_ver_agendamentos' });
      await processarMensagem(TELEFONE, { tipo: 'botao', id: `agendamento_${proximo.id}` });
      mockEnviarBotoes.mockClear();
      mockEnviarTexto.mockClear();
      await processarMensagem(TELEFONE, { tipo: 'botao', id: 'acao_cancelar' });
      return { clienteId: cliente.id as number, proximo, distante };
    }

    it('botão Outros agendamentos volta à lista de agendamentos futuros', async () => {
      const { distante } = await prepararForaDoPrazo();
      expect(mockEnviarBotoes).toHaveBeenCalledWith(
        expect.objectContaining({ botoes: BOTOES_FORA_DO_PRAZO }),
      );

      mockEnviarBotoes.mockClear();
      await processarMensagem(TELEFONE, {
        tipo: 'botao',
        id: 'cancelamento_outros_agendamentos',
      });

      const chamada = mockEnviarBotoes.mock.calls.at(-1)?.[0];
      expect(chamada.botoes).toEqual(
        expect.arrayContaining([expect.objectContaining({ id: `agendamento_${distante.id}` })]),
      );
    });

    it('botão Encerrar atendimento encerra a conversa com o bot sem cancelar o agendamento', async () => {
      const { proximo } = await prepararForaDoPrazo();

      mockEnviarTexto.mockClear();
      await processarMensagem(TELEFONE, { tipo: 'botao', id: 'cancelamento_encerrar_bot' });

      expect(mockEnviarTexto).toHaveBeenCalledWith(
        TELEFONE,
        expect.stringContaining('Atendimento encerrado'),
      );
      const { rows: conversas } = await pool.query(
        `SELECT estado FROM conversas WHERE telefone = $1`,
        [TELEFONE],
      );
      expect(conversas[0].estado).toBe('encerrada');
      const { rows: agendamentos } = await pool.query(
        `SELECT status FROM agendamentos WHERE id = $1`,
        [proximo.id],
      );
      expect(agendamentos[0].status).toBe('agendado');
    });
  });

  it('exibe todos os horários até o fim do expediente às 19h com serviço Combo preservando paginação', async () => {
    const profComboId = (
      await pool.query(
        `INSERT INTO profissionais (nome, ativo, antecedencia_minima_horas)
         VALUES ('Prof Combo Audit Jest', true, 0) RETURNING id`,
      )
    ).rows[0].id as number;
    const servicoComboId = (
      await pool.query(
        `INSERT INTO servicos (nome, duracao_minutos, preco, ativo)
         VALUES ('000 Combo Audit Jest', 60, 120, true) RETURNING id`,
      )
    ).rows[0].id as number;

    try {
      await pool.query(
        `INSERT INTO profissional_servicos (profissional_id, servico_id) VALUES ($1, $2)`,
        [profComboId, servicoComboId],
      );
      // Expediente 09:00 às 19:00: com serviço de 60 min gera 09:00 até 18:00 (10 slots)
      await pool.query(
        `INSERT INTO regras_disponibilidade
         (profissional_id, dia_semana, horario_inicio, horario_fim)
         SELECT $1, dia, '09:00', '19:00' FROM generate_series(0, 6) AS dia`,
        [profComboId],
      );

      // Cria um agendamento já existente no dia alvo (daqui a 8 dias -> 2a página de datas!) das 09:00 às 10:00 BRT
      const dataAlvo = formatarDataYYYYMMDD(new Date(Date.now() + 8 * 24 * 3600_000));
      const {
        rows: [outroCliente],
      } = await pool.query(`INSERT INTO clientes (telefone) VALUES ($1) RETURNING id`, [
        OUTRO_TELEFONE,
      ]);
      const dataBaseMeioDia = criarDataBRT(dataAlvo);
      const inicioOcupado = new Date(dataBaseMeioDia.getTime() - 3 * 3600_000); // 09:00 BRT
      await pool.query(
        `INSERT INTO agendamentos
         (cliente_id, profissional_id, servico_id, data_hora, status, duracao_minutos, preco)
         VALUES ($1, $2, $3, $4, 'agendado', 60, 50)`,
        [outroCliente.id, profComboId, servicoComboId, inicioOcupado],
      );

      await processarMensagem(TELEFONE, { tipo: 'texto', valor: 'oi' });
      await processarMensagem(TELEFONE, { tipo: 'botao', id: 'menu_agendar' });
      await processarMensagem(TELEFONE, { tipo: 'botao', id: `servico_${servicoComboId}` });

      // Avança para a 2ª página de datas (deslocamentoDatas = 7)
      mockEnviarBotoes.mockClear();
      await processarMensagem(TELEFONE, { tipo: 'botao', id: 'proxima_pagina_datas' });
      const botoesDatas = mockEnviarBotoes.mock.calls.at(-1)?.[0].botoes as { id: string }[];
      expect(botoesDatas.some((b) => b.id === `data_${dataAlvo}`)).toBe(true);

      // Seleciona a dataAlvo e confere a 1ª página de horários para o Combo (60 min)
      // Ocupado 09:00-10:00 -> livres de 30 em 30 min: 10:00..18:00 (17 slots -> 7 na pág 1, 7 na pág 2, 3 na pág 3)
      mockEnviarBotoes.mockClear();
      await processarMensagem(TELEFONE, { tipo: 'botao', id: `data_${dataAlvo}` });
      const pag1 = mockEnviarBotoes.mock.calls.at(-1)?.[0].botoes as {
        id: string;
        titulo: string;
      }[];
      const slotsPag1 = pag1.filter((b) => b.id.startsWith('slot_'));
      expect(slotsPag1).toHaveLength(MAX_HORARIOS_EXIBIDOS);
      expect(slotsPag1[0].titulo).toContain('10:00');
      expect(slotsPag1[6].titulo).toContain('13:00');
      expect(pag1.some((b) => b.id === 'mais_horarios')).toBe(true);

      // Avança para a 2ª página de horários (deslocamento = 7, deslocamentoDatas = 7)
      mockEnviarBotoes.mockClear();
      await processarMensagem(TELEFONE, { tipo: 'botao', id: 'mais_horarios' });
      const pag2 = mockEnviarBotoes.mock.calls.at(-1)?.[0].botoes as {
        id: string;
        titulo: string;
      }[];
      const slotsPag2 = pag2.filter((b) => b.id.startsWith('slot_'));
      expect(slotsPag2).toHaveLength(MAX_HORARIOS_EXIBIDOS);
      expect(slotsPag2[0].titulo).toContain('13:30');
      expect(slotsPag2[6].titulo).toContain('16:30');
      expect(pag2.some((b) => b.id === 'horarios_anteriores')).toBe(true);
      expect(pag2.some((b) => b.id === 'mais_horarios')).toBe(true);

      // Avança para a 3ª página de horários (deslocamento = 14)
      mockEnviarBotoes.mockClear();
      await processarMensagem(TELEFONE, { tipo: 'botao', id: 'mais_horarios' });
      const pag3 = mockEnviarBotoes.mock.calls.at(-1)?.[0].botoes as {
        id: string;
        titulo: string;
      }[];
      const slotsPag3 = pag3.filter((b) => b.id.startsWith('slot_'));
      expect(slotsPag3.map((s) => s.titulo)).toEqual([
        expect.stringContaining('17:00'),
        expect.stringContaining('17:30'),
        expect.stringContaining('18:00'),
      ]);
      expect(pag3.some((b) => b.id === 'horarios_anteriores')).toBe(true);

      // Escolhe slot na 3ª página e clica em "Escolher outro": deve voltar para a 3ª página preservando deslocamento e deslocamentoDatas
      await processarMensagem(TELEFONE, { tipo: 'botao', id: slotsPag3[0].id });
      mockEnviarBotoes.mockClear();
      await processarMensagem(TELEFONE, { tipo: 'botao', id: 'abortar_agendamento' });
      const botoesVoltou = mockEnviarBotoes.mock.calls.at(-1)?.[0].botoes as {
        id: string;
        titulo: string;
      }[];
      expect(botoesVoltou.filter((b) => b.id.startsWith('slot_'))).toHaveLength(3);

      // Escolher outra data preserva deslocamentoDatas = 7
      mockEnviarBotoes.mockClear();
      await processarMensagem(TELEFONE, { tipo: 'botao', id: 'escolher_outra_data' });
      const { rows: conv } = await pool.query(
        `SELECT contexto FROM conversas WHERE telefone = $1`,
        [TELEFONE],
      );
      expect(conv[0].contexto.deslocamentoDatas).toBe(7);
    } finally {
      await pool.query(`DELETE FROM agendamentos WHERE profissional_id = $1`, [profComboId]);
      await pool.query(`DELETE FROM regras_disponibilidade WHERE profissional_id = $1`, [
        profComboId,
      ]);
      await pool.query(`DELETE FROM profissional_servicos WHERE profissional_id = $1`, [
        profComboId,
      ]);
      await pool.query(`DELETE FROM servicos WHERE id = $1`, [servicoComboId]);
      await pool.query(`DELETE FROM profissionais WHERE id = $1`, [profComboId]);
    }
  });

  it('confirma remarcação em slot guiado pela duração do serviço (45 min) e encerra sem reabrir menu', async () => {
    const prof45Id = (
      await pool.query(
        `INSERT INTO profissionais (nome, ativo, antecedencia_minima_horas)
         VALUES ('Prof 45min Remarcar Jest', true, 2) RETURNING id`,
      )
    ).rows[0].id as number;
    const servico45Id = (
      await pool.query(
        `INSERT INTO servicos (nome, duracao_minutos, preco, ativo)
         VALUES ('000 Servico 45min Jest', 45, 60, true) RETURNING id`,
      )
    ).rows[0].id as number;

    try {
      await pool.query(
        `INSERT INTO profissional_servicos (profissional_id, servico_id) VALUES ($1, $2)`,
        [prof45Id, servico45Id],
      );
      await pool.query(
        `INSERT INTO regras_disponibilidade
         (profissional_id, dia_semana, horario_inicio, horario_fim)
         SELECT $1, dia, '08:00', '18:00' FROM generate_series(0, 6) AS dia`,
        [prof45Id],
      );

      const {
        rows: [cliente],
      } = await pool.query(`INSERT INTO clientes (telefone) VALUES ($1) RETURNING id`, [TELEFONE]);
      const dataAtual = new Date(Date.now() + 72 * 3600_000);
      const {
        rows: [agendamento],
      } = await pool.query(
        `INSERT INTO agendamentos
         (cliente_id, profissional_id, servico_id, data_hora, status, duracao_minutos, preco)
         VALUES ($1, $2, $3, $4, 'agendado', 45, 60) RETURNING id`,
        [cliente.id, prof45Id, servico45Id, dataAtual],
      );

      await processarMensagem(TELEFONE, {
        tipo: 'botao',
        id: `lembrete_remarcar_${agendamento.id}`,
      });
      const datas = mockEnviarBotoes.mock.calls.at(-1)?.[0].botoes as { id: string }[];
      const datasDisponiveis = datas.filter((b) => b.id.startsWith('remarcar_data_'));
      const dataId = datasDisponiveis[1]?.id ?? datasDisponiveis[0].id;
      await processarMensagem(TELEFONE, { tipo: 'botao', id: dataId });

      const slots = mockEnviarBotoes.mock.calls.at(-1)?.[0].botoes as {
        id: string;
        titulo: string;
      }[];
      // slots[1] é 08:30 (grade de 30 em 30 min para serviço de 45 min)
      expect(slots[1].titulo).toContain('08:30');
      const slot45Min = slots[1].id;
      await processarMensagem(TELEFONE, { tipo: 'botao', id: slot45Min });

      mockEnviarTexto.mockClear();
      mockEnviarBotoes.mockClear();
      await processarMensagem(TELEFONE, { tipo: 'botao', id: 'confirmar_remarcacao' });

      expect(mockEnviarTexto).toHaveBeenCalledTimes(1);
      expect(mockEnviarTexto).toHaveBeenCalledWith(
        TELEFONE,
        expect.stringContaining('Agendamento reagendado'),
      );
      expect(mockEnviarBotoes).not.toHaveBeenCalled();

      const { rows: conv } = await pool.query(`SELECT estado FROM conversas WHERE telefone = $1`, [
        TELEFONE,
      ]);
      expect(conv[0].estado).toBe('encerrada');

      const { rows: botAtend } = await pool.query(
        `SELECT status FROM conversas_atendimento WHERE cliente_id = $1`,
        [cliente.id],
      );
      expect(botAtend).toEqual([{ status: 'encerrado' }]);
    } finally {
      await pool.query(
        `DELETE FROM historico_agendamentos WHERE agendamento_id IN (SELECT id FROM agendamentos WHERE profissional_id = $1)`,
        [prof45Id],
      );
      await pool.query(`DELETE FROM agendamentos WHERE profissional_id = $1`, [prof45Id]);
      await pool.query(`DELETE FROM regras_disponibilidade WHERE profissional_id = $1`, [prof45Id]);
      await pool.query(`DELETE FROM profissional_servicos WHERE profissional_id = $1`, [prof45Id]);
      await pool.query(`DELETE FROM servicos WHERE id = $1`, [servico45Id]);
      await pool.query(`DELETE FROM profissionais WHERE id = $1`, [prof45Id]);
    }
  });

  it('voltar_menu em acao/remarcacao/bloqueio 24h retorna para Ver agendamentos sem enviar Olá!', async () => {
    const {
      rows: [cliente],
    } = await pool.query(`INSERT INTO clientes (telefone) VALUES ($1) RETURNING id`, [TELEFONE]);
    const {
      rows: [agendamento],
    } = await pool.query(
      `INSERT INTO agendamentos
       (cliente_id, profissional_id, servico_id, data_hora, status, duracao_minutos, preco)
       VALUES ($1, $2, $3, $4, 'agendado', 30, 50) RETURNING id`,
      [cliente.id, profissionalId, servicosIds[0], new Date(Date.now() + 6 * 3600_000)],
    );

    await processarMensagem(TELEFONE, { tipo: 'texto', valor: 'oi' });
    await processarMensagem(TELEFONE, { tipo: 'botao', id: 'menu_ver_agendamentos' });
    await processarMensagem(TELEFONE, { tipo: 'botao', id: `agendamento_${agendamento.id}` });

    // Voltar a partir de fluxo_agendamento_acao -> retorna para Ver agendamentos
    mockEnviarBotoes.mockClear();
    await processarMensagem(TELEFONE, { tipo: 'botao', id: 'voltar_menu' });
    expect(mockEnviarBotoes).toHaveBeenCalledWith(
      expect.objectContaining({ corpo: expect.stringContaining('Seus agendamentos') }),
    );
    expect(mockEnviarBotoes).not.toHaveBeenCalledWith(expect.objectContaining({ corpo: 'Olá!' }));

    // Entra no bloqueio de 24h ao tentar remarcar e toca em Voltar -> retorna para Ver agendamentos sem "Olá!"
    await processarMensagem(TELEFONE, { tipo: 'botao', id: `agendamento_${agendamento.id}` });
    await processarMensagem(TELEFONE, { tipo: 'botao', id: 'acao_remarcar' });
    expect(mockEnviarBotoes.mock.calls.at(-1)?.[0].corpo).toContain('24h');

    mockEnviarBotoes.mockClear();
    await processarMensagem(TELEFONE, { tipo: 'botao', id: 'voltar_menu' });
    expect(mockEnviarBotoes).toHaveBeenCalledWith(
      expect.objectContaining({ corpo: expect.stringContaining('Seus agendamentos') }),
    );
    expect(mockEnviarBotoes).not.toHaveBeenCalledWith(expect.objectContaining({ corpo: 'Olá!' }));
  });

  it('captura nomePerfil do WhatsApp antes de edição manual e nunca sobrescreve nome editado na Agenda', async () => {
    await processarMensagem(
      TELEFONE,
      { tipo: 'texto', valor: 'oi' },
      { nomePerfil: '  Maria Silva  ' },
    );
    const { rows: inicial } = await pool.query(
      `SELECT id, nome, nome_editado_manualmente FROM clientes WHERE telefone = $1`,
      [TELEFONE],
    );
    expect(inicial[0].nome).toBe('Maria Silva');
    expect(inicial[0].nome_editado_manualmente).toBe(false);

    // Enquanto não houver edição manual, novo profile.name atualiza normalmente
    await processarMensagem(
      TELEFONE,
      { tipo: 'botao', id: 'menu_ver_agendamentos' },
      { nomePerfil: 'Maria Souza' },
    );
    const { rows: atualizadoPerfil } = await pool.query(
      `SELECT nome, nome_editado_manualmente FROM clientes WHERE id = $1`,
      [inicial[0].id],
    );
    expect(atualizadoPerfil[0]).toEqual({ nome: 'Maria Souza', nome_editado_manualmente: false });

    // Edição manual na Agenda trava futuras sobrescritas pelo webhook
    await atualizarNomeCliente(inicial[0].id, 'Maria VIP');
    await processarMensagem(
      TELEFONE,
      { tipo: 'botao', id: 'voltar_menu' },
      { nomePerfil: 'Outro Nome Webhook' },
    );
    const { rows: aposManual } = await pool.query(
      `SELECT nome, nome_editado_manualmente FROM clientes WHERE id = $1`,
      [inicial[0].id],
    );
    expect(aposManual[0]).toEqual({ nome: 'Maria VIP', nome_editado_manualmente: true });
  });

  it('bloqueia anti-spam de agendamentos ativos por telefone (incluindo variante 9o dígito), duplo clique e trata opt-out', async () => {
    const TEL_COM_NOVE = '5511990000209';
    const TEL_SEM_NOVE = '551190000209';
    const limiteOriginal = process.env.LIMITE_AGENDAMENTOS_ATIVOS_CLIENTE;
    const janelaOriginal = process.env.BOT_JANELA_DUPLO_CLIQUE_SEGUNDOS;

    try {
      process.env.LIMITE_AGENDAMENTOS_ATIVOS_CLIENTE = '2';

      const {
        rows: [clienteNove],
      } = await pool.query(`INSERT INTO clientes (telefone) VALUES ($1) RETURNING id`, [
        TEL_COM_NOVE,
      ]);
      for (const h of [48, 72]) {
        await pool.query(
          `INSERT INTO agendamentos
           (cliente_id, profissional_id, servico_id, data_hora, status, duracao_minutos, preco)
           VALUES ($1, $2, $3, $4, 'agendado', 30, 50)`,
          [clienteNove.id, profissionalId, servicosIds[0], new Date(Date.now() + h * 3600_000)],
        );
      }

      // Tentativa usando a grafia sem 9º dígito deve respeitar o limite acumulado do mesmo cliente
      await processarMensagem(TEL_SEM_NOVE, { tipo: 'texto', valor: 'oi' });
      mockEnviarBotoes.mockClear();
      await processarMensagem(TEL_SEM_NOVE, { tipo: 'botao', id: 'menu_agendar' });
      expect(mockEnviarBotoes).toHaveBeenCalledWith(
        expect.objectContaining({
          corpo: expect.stringContaining('limite de 2 agendamentos ativos'),
          botoes: [
            { id: 'menu_ver_agendamentos', titulo: 'Ver agendamentos' },
            { id: 'menu_atendente', titulo: 'Falar com atendente' },
            { id: 'cancelamento_encerrar_bot', titulo: 'Encerrar agendamento' },
          ],
        }),
      );

      // Duplo clique idêntico dentro da janela deve ser ignorado sem envio repetido
      process.env.BOT_JANELA_DUPLO_CLIQUE_SEGUNDOS = '5';
      await processarMensagem(TELEFONE, { tipo: 'texto', valor: 'oi' });
      mockEnviarBotoes.mockClear();
      await processarMensagem(TELEFONE, { tipo: 'botao', id: 'menu_ver_agendamentos' });
      expect(mockEnviarBotoes).toHaveBeenCalledTimes(1);
      mockEnviarBotoes.mockClear();
      await processarMensagem(TELEFONE, { tipo: 'botao', id: 'menu_ver_agendamentos' });
      expect(mockEnviarBotoes).not.toHaveBeenCalled();

      // Opt-out e opt-in de lembretes
      mockEnviarTexto.mockClear();
      mockEnviarBotoes.mockClear();
      await processarMensagem(TELEFONE, { tipo: 'texto', valor: 'parar' });
      expect(mockEnviarTexto).toHaveBeenCalledWith(
        TELEFONE,
        expect.stringContaining('desativados'),
      );
      expect(mockEnviarBotoes).not.toHaveBeenCalled();
      const { rows: prefOff } = await pool.query(
        `SELECT aceita_lembretes FROM clientes WHERE telefone = $1`,
        [TELEFONE],
      );
      expect(prefOff[0].aceita_lembretes).toBe(false);

      await processarMensagem(TELEFONE, { tipo: 'texto', valor: 'ativar lembretes' });
      const { rows: prefOn } = await pool.query(
        `SELECT aceita_lembretes FROM clientes WHERE telefone = $1`,
        [TELEFONE],
      );
      expect(prefOn[0].aceita_lembretes).toBe(true);
    } finally {
      if (limiteOriginal === undefined) delete process.env.LIMITE_AGENDAMENTOS_ATIVOS_CLIENTE;
      else process.env.LIMITE_AGENDAMENTOS_ATIVOS_CLIENTE = limiteOriginal;
      if (janelaOriginal === undefined) delete process.env.BOT_JANELA_DUPLO_CLIQUE_SEGUNDOS;
      else process.env.BOT_JANELA_DUPLO_CLIQUE_SEGUNDOS = janelaOriginal;

      await pool.query(
        `DELETE FROM mensagens_atendimento WHERE conversa_atendimento_id IN (
           SELECT ca.id FROM conversas_atendimento ca JOIN clientes c ON c.id = ca.cliente_id
           WHERE c.telefone = ANY($1::text[])
         )`,
        [[TEL_COM_NOVE, TEL_SEM_NOVE]],
      );
      await pool.query(
        `DELETE FROM conversas_atendimento WHERE cliente_id IN (
           SELECT id FROM clientes WHERE telefone = ANY($1::text[])
         )`,
        [[TEL_COM_NOVE, TEL_SEM_NOVE]],
      );
      await pool.query(
        `DELETE FROM agendamentos WHERE cliente_id IN (
           SELECT id FROM clientes WHERE telefone = ANY($1::text[])
         )`,
        [[TEL_COM_NOVE, TEL_SEM_NOVE]],
      );
      await pool.query(`DELETE FROM conversas WHERE telefone = ANY($1::text[])`, [
        [TEL_COM_NOVE, TEL_SEM_NOVE],
      ]);
      await pool.query(`DELETE FROM clientes WHERE telefone = ANY($1::text[])`, [
        [TEL_COM_NOVE, TEL_SEM_NOVE],
      ]);
    }
  });

  it('não envia lista vazia quando não há nenhuma data disponível nos próximos 30 dias', async () => {
    const profSemHorariosId = (
      await pool.query(
        `INSERT INTO profissionais (nome, ativo) VALUES ('Prof Sem Grade Jest', true) RETURNING id`,
      )
    ).rows[0].id as number;
    const servicoSemHorariosId = (
      await pool.query(
        `INSERT INTO servicos (nome, duracao_minutos, preco, ativo)
         VALUES ('000 Sem Grade Jest', 30, 50, true) RETURNING id`,
      )
    ).rows[0].id as number;

    try {
      await pool.query(
        `INSERT INTO profissional_servicos (profissional_id, servico_id) VALUES ($1, $2)`,
        [profSemHorariosId, servicoSemHorariosId],
      );
      await processarMensagem(TELEFONE, { tipo: 'texto', valor: 'oi' });
      await processarMensagem(TELEFONE, { tipo: 'botao', id: 'menu_agendar' });
      mockEnviarBotoes.mockClear();
      await processarMensagem(TELEFONE, {
        tipo: 'botao',
        id: `servico_${servicoSemHorariosId}`,
      });

      expect(mockEnviarBotoes).toHaveBeenCalledWith(
        expect.objectContaining({
          corpo: expect.stringContaining('Não há horários disponíveis nos próximos 30 dias'),
          botoes: [
            { id: 'menu_atendente', titulo: 'Falar com atendente' },
            { id: 'voltar_menu', titulo: 'Voltar' },
          ],
        }),
      );
    } finally {
      await pool.query(`DELETE FROM profissional_servicos WHERE profissional_id = $1`, [
        profSemHorariosId,
      ]);
      await pool.query(`DELETE FROM servicos WHERE id = $1`, [servicoSemHorariosId]);
      await pool.query(`DELETE FROM profissionais WHERE id = $1`, [profSemHorariosId]);
    }
  });

  it('lista de datas inclui Voltar no novo agendamento e na remarcacao sem enviar Ola!', async () => {
    await processarMensagem(TELEFONE, { tipo: 'texto', valor: 'oi' });
    await processarMensagem(TELEFONE, { tipo: 'botao', id: 'menu_agendar' });
    mockEnviarBotoes.mockClear();
    await processarMensagem(TELEFONE, { tipo: 'botao', id: `servico_${servicosIds[0]}` });

    const listaDatasNovo = mockEnviarBotoes.mock.calls.at(-1)?.[0].botoes as {
      id: string;
      titulo: string;
    }[];
    expect(listaDatasNovo.length).toBeLessThanOrEqual(10);
    expect(listaDatasNovo.at(-1)).toEqual({ id: 'voltar_menu', titulo: 'Voltar' });

    mockEnviarBotoes.mockClear();
    await processarMensagem(TELEFONE, { tipo: 'botao', id: 'voltar_menu' });
    expect(mockEnviarBotoes).toHaveBeenCalledWith(
      expect.objectContaining({ corpo: TEXTO_MENU_RETORNO }),
    );
    expect(mockEnviarBotoes).not.toHaveBeenCalledWith(expect.objectContaining({ corpo: 'Olá!' }));

    const {
      rows: [cliente],
    } = await pool.query(`SELECT id FROM clientes WHERE telefone = $1`, [TELEFONE]);
    const {
      rows: [agendamento],
    } = await pool.query(
      `INSERT INTO agendamentos
       (cliente_id, profissional_id, servico_id, data_hora, status, duracao_minutos, preco)
       VALUES ($1, $2, $3, $4, 'agendado', 30, 50) RETURNING id`,
      [cliente.id, profissionalId, servicosIds[0], new Date(Date.now() + 72 * 3600_000)],
    );

    await processarMensagem(TELEFONE, { tipo: 'botao', id: 'menu_ver_agendamentos' });
    await processarMensagem(TELEFONE, { tipo: 'botao', id: `agendamento_${agendamento.id}` });
    mockEnviarBotoes.mockClear();
    await processarMensagem(TELEFONE, { tipo: 'botao', id: 'acao_remarcar' });

    const listaDatasRemarcar = mockEnviarBotoes.mock.calls.at(-1)?.[0].botoes as {
      id: string;
      titulo: string;
    }[];
    expect(listaDatasRemarcar.length).toBeLessThanOrEqual(10);
    expect(listaDatasRemarcar.at(-1)).toEqual({ id: 'voltar_menu', titulo: 'Voltar' });

    mockEnviarBotoes.mockClear();
    await processarMensagem(TELEFONE, { tipo: 'botao', id: 'voltar_menu' });
    expect(mockEnviarBotoes).toHaveBeenCalledWith(
      expect.objectContaining({ corpo: expect.stringContaining('Seus agendamentos') }),
    );
    expect(mockEnviarBotoes).not.toHaveBeenCalledWith(expect.objectContaining({ corpo: 'Olá!' }));
  });

  it('bloqueia remarcacao ja na entrada quando limite 24h anti-spam foi atingido e preserva data em conflito na confirmacao', async () => {
    const limiteOpOriginal = process.env.LIMITE_OPERACOES_AGENDAMENTO_24H;

    try {
      const {
        rows: [cliente],
      } = await pool.query(`INSERT INTO clientes (telefone) VALUES ($1) RETURNING id`, [TELEFONE]);
      const dataBase = new Date(Date.now() + 72 * 3600_000);
      const {
        rows: [agendamento],
      } = await pool.query(
        `INSERT INTO agendamentos
         (cliente_id, profissional_id, servico_id, data_hora, status, duracao_minutos, preco)
         VALUES ($1, $2, $3, $4, 'agendado', 30, 50) RETURNING id`,
        [cliente.id, profissionalId, servicosIds[0], dataBase],
      );

      // 1) Bloqueio antecipado ao atingir limite de operacoes em 24h (antes de listar datas)
      process.env.LIMITE_OPERACOES_AGENDAMENTO_24H = '1';
      await processarMensagem(TELEFONE, { tipo: 'texto', valor: 'oi' });
      mockEnviarBotoes.mockClear();
      await processarMensagem(TELEFONE, {
        tipo: 'botao',
        id: `lembrete_remarcar_${agendamento.id}`,
      });
      expect(mockEnviarBotoes).toHaveBeenCalledWith(
        expect.objectContaining({
          corpo: expect.stringContaining('limite'),
          botoes: [
            { id: 'menu_atendente', titulo: 'Falar com atendente' },
            { id: 'voltar_menu', titulo: 'Voltar' },
          ],
        }),
      );

      // 2) Libera limite e simula conflito de concorrencia entre escolha do slot e confirmacao
      process.env.LIMITE_OPERACOES_AGENDAMENTO_24H = '10';
      mockEnviarBotoes.mockClear();
      await processarMensagem(TELEFONE, {
        tipo: 'botao',
        id: `lembrete_remarcar_${agendamento.id}`,
      });
      const datas = mockEnviarBotoes.mock.calls.at(-1)?.[0].botoes as { id: string }[];
      const datasDisponiveis = datas.filter((b) => b.id.startsWith('remarcar_data_'));
      const dataId = datasDisponiveis[1]?.id ?? datasDisponiveis[0].id;
      await processarMensagem(TELEFONE, { tipo: 'botao', id: dataId });

      const slots = mockEnviarBotoes.mock.calls.at(-1)?.[0].botoes as { id: string }[];
      const slotEscolhidoId = slots.find((b) => b.id.startsWith('remarcar_slot_'))!.id;
      const horarioEscolhido = new Date(slotEscolhidoId.slice('remarcar_slot_'.length));
      await processarMensagem(TELEFONE, { tipo: 'botao', id: slotEscolhidoId });

      // Outro cliente ocupa o mesmo horario antes da confirmacao
      const {
        rows: [outroCliente],
      } = await pool.query(`INSERT INTO clientes (telefone) VALUES ($1) RETURNING id`, [
        OUTRO_TELEFONE,
      ]);
      await pool.query(
        `INSERT INTO agendamentos
         (cliente_id, profissional_id, servico_id, data_hora, status, duracao_minutos, preco)
         VALUES ($1, $2, $3, $4, 'agendado', 30, 50)`,
        [outroCliente.id, profissionalId, servicosIds[0], horarioEscolhido],
      );

      mockEnviarTexto.mockClear();
      mockEnviarBotoes.mockClear();
      await processarMensagem(TELEFONE, { tipo: 'botao', id: 'confirmar_remarcacao' });

      expect(mockEnviarTexto).toHaveBeenCalledWith(TELEFONE, expect.stringContaining('horário'));
      const { rows: conv } = await pool.query(
        `SELECT estado, contexto FROM conversas WHERE telefone = $1`,
        [TELEFONE],
      );
      expect(conv[0].estado).toBe('fluxo_remarcar_escolhendo_horario');
      expect(conv[0].contexto.data).toBe(dataId.slice('remarcar_data_'.length));
    } finally {
      if (limiteOpOriginal === undefined) delete process.env.LIMITE_OPERACOES_AGENDAMENTO_24H;
      else process.env.LIMITE_OPERACOES_AGENDAMENTO_24H = limiteOpOriginal;
    }
  });

  it('usa enviarMensagemBotoes com até 3 serviços, enviarMensagemLista (>3) com paginação e preserva fluxo legado em andamento', async () => {
    const servicosExtrasIds: number[] = [];

    try {
      // 1) Conversa já em andamento antes da atualização (sem flag suportaListaServicos no contexto):
      // mesmo com 4 serviços ativos, mantém enviarMensagemBotoes até encerrar
      await pool.query(
        `INSERT INTO clientes (telefone) VALUES ($1) ON CONFLICT (telefone) DO NOTHING`,
        [TELEFONE],
      );
      await pool.query(
        `INSERT INTO conversas (telefone, estado, contexto)
         VALUES ($1, 'menu', NULL)
         ON CONFLICT (telefone) DO UPDATE SET estado = 'menu', contexto = NULL, atualizado_em = now()`,
        [TELEFONE],
      );

      mockEnviarBotoes.mockClear();
      mockEnviarLista.mockClear();
      await processarMensagem(TELEFONE, { tipo: 'botao', id: 'menu_agendar' });
      expect(mockEnviarLista).not.toHaveBeenCalled();
      expect(mockEnviarBotoes).toHaveBeenCalledTimes(1);
      expect(mockEnviarBotoes.mock.calls[0][0].botoes).toHaveLength(3);

      // Volta ao menu na mesma conversa em andamento e verifica que continua no formato legado
      await processarMensagem(TELEFONE, { tipo: 'botao', id: 'voltar_menu' });
      mockEnviarBotoes.mockClear();
      mockEnviarLista.mockClear();
      await processarMensagem(TELEFONE, { tipo: 'botao', id: 'menu_agendar' });
      expect(mockEnviarLista).not.toHaveBeenCalled();

      // Encerra a conversa e inicia uma nova conversa: agora adota o formato de lista para >3 serviços
      await pool.query(`UPDATE conversas SET estado = 'encerrada' WHERE telefone = $1`, [TELEFONE]);
      await processarMensagem(TELEFONE, { tipo: 'texto', valor: 'oi' });

      // Adiciona mais 4 serviços extras (total = 8 ativos) para exercitar paginação (> 7 serviços)
      for (let i = 1; i <= 4; i += 1) {
        const { rows } = await pool.query(
          `INSERT INTO servicos (nome, duracao_minutos, preco, ativo)
           VALUES ($1, 30, 50, true) RETURNING id`,
          [`001 Extra Lista ${i} Jest`],
        );
        servicosExtrasIds.push(rows[0].id);
        await pool.query(
          `INSERT INTO profissional_servicos (profissional_id, servico_id) VALUES ($1, $2)`,
          [profissionalId, rows[0].id],
        );
      }

      mockEnviarLista.mockClear();
      mockEnviarBotoes.mockClear();
      await processarMensagem(TELEFONE, { tipo: 'botao', id: 'menu_agendar' });
      expect(mockEnviarLista).toHaveBeenCalledTimes(1);
      const pag1Linhas = mockEnviarLista.mock.calls[0][0].secoes[0].linhas as {
        id: string;
        titulo: string;
      }[];
      expect(pag1Linhas.length).toBeLessThanOrEqual(10);
      expect(pag1Linhas.filter((l) => l.id.startsWith('servico_'))).toHaveLength(7);
      expect(pag1Linhas.some((l) => l.id === 'mais_servicos')).toBe(true);
      expect(pag1Linhas.at(-1)).toEqual({ id: 'voltar_menu', titulo: 'Voltar' });

      // Avança para página 2 e volta para página 1
      mockEnviarLista.mockClear();
      await processarMensagem(TELEFONE, { tipo: 'botao', id: 'mais_servicos' });
      const pag2Linhas = mockEnviarLista.mock.calls[0][0].secoes[0].linhas as { id: string }[];
      expect(pag2Linhas.some((l) => l.id === 'servicos_anteriores')).toBe(true);
      expect(pag2Linhas.some((l) => l.id === 'mais_servicos')).toBe(false);

      // Com apenas 3 serviços ativos em nova conversa, volta a usar enviarMensagemBotoes
      await pool.query(`UPDATE servicos SET ativo = false WHERE id = ANY($1::int[])`, [
        [servicosIds[3], ...servicosExtrasIds],
      ]);
      await pool.query(`UPDATE conversas SET estado = 'encerrada' WHERE telefone = $1`, [TELEFONE]);
      await processarMensagem(TELEFONE, { tipo: 'texto', valor: 'oi' });

      mockEnviarLista.mockClear();
      mockEnviarBotoes.mockClear();
      await processarMensagem(TELEFONE, { tipo: 'botao', id: 'menu_agendar' });
      expect(mockEnviarLista).not.toHaveBeenCalled();
      expect(mockEnviarBotoes).toHaveBeenCalledTimes(1);
      expect(mockEnviarBotoes.mock.calls[0][0].botoes).toHaveLength(3);
    } finally {
      await pool.query(`UPDATE servicos SET ativo = true WHERE id = $1`, [servicosIds[3]]);
      if (servicosExtrasIds.length > 0) {
        await pool.query(`DELETE FROM profissional_servicos WHERE servico_id = ANY($1::int[])`, [
          servicosExtrasIds,
        ]);
        await pool.query(`DELETE FROM servicos WHERE id = ANY($1::int[])`, [servicosExtrasIds]);
      }
    }
  });

  it('unifica rotulo Reagendar em acao de agendamento e lembretes', async () => {
    const {
      rows: [cliente],
    } = await pool.query(`INSERT INTO clientes (telefone) VALUES ($1) RETURNING id`, [TELEFONE]);
    const {
      rows: [agendamento],
    } = await pool.query(
      `INSERT INTO agendamentos
       (cliente_id, profissional_id, servico_id, data_hora, status, duracao_minutos, preco)
       VALUES ($1, $2, $3, $4, 'agendado', 30, 50) RETURNING id`,
      [cliente.id, profissionalId, servicosIds[0], new Date(Date.now() + 72 * 3600_000)],
    );

    await processarMensagem(TELEFONE, { tipo: 'texto', valor: 'oi' });
    await processarMensagem(TELEFONE, { tipo: 'botao', id: 'menu_ver_agendamentos' });
    mockEnviarBotoes.mockClear();
    await processarMensagem(TELEFONE, { tipo: 'botao', id: `agendamento_${agendamento.id}` });

    expect(mockEnviarBotoes).toHaveBeenCalledWith(
      expect.objectContaining({
        botoes: expect.arrayContaining([
          expect.objectContaining({ id: 'acao_cancelar', titulo: 'Cancelar' }),
          expect.objectContaining({ id: 'acao_remarcar', titulo: 'Reagendar' }),
        ]),
      }),
    );

    mockEnviarTexto.mockClear();
    await processarMensagem(TELEFONE, { tipo: 'texto', valor: 'texto invalido' });
    expect(mockEnviarTexto).toHaveBeenCalledWith(
      TELEFONE,
      'Por favor, toque em Cancelar, Reagendar ou Voltar.',
    );
  });

  it('usa mensagem_retorno personalizada ao voltar ao menu com fallback e preserva retorno contextual em Ver agendamentos', async () => {
    await atualizarConfiguracaoEmpresa({
      mensagem_inicial: 'Boas-vindas personalizadas!',
      mensagem_retorno: 'O que deseja fazer agora?',
    });

    await processarMensagem(TELEFONE, { tipo: 'texto', valor: 'oi' });
    expect(mockEnviarBotoes).toHaveBeenCalledWith(
      expect.objectContaining({ corpo: 'Boas-vindas personalizadas!' }),
    );

    await processarMensagem(TELEFONE, { tipo: 'botao', id: 'menu_agendar' });
    mockEnviarBotoes.mockClear();
    await processarMensagem(TELEFONE, { tipo: 'botao', id: 'voltar_menu' });
    expect(mockEnviarBotoes).toHaveBeenCalledWith(
      expect.objectContaining({
        corpo: 'O que deseja fazer agora?',
        botoes: [
          { id: 'menu_agendar', titulo: 'Agendar horário' },
          { id: 'menu_ver_agendamentos', titulo: 'Ver agendamentos' },
          { id: 'menu_atendente', titulo: 'Falar com atendente' },
        ],
      }),
    );

    // Fallback para TEXTO_MENU_RETORNO quando mensagem_retorno for limpa
    await atualizarConfiguracaoEmpresa({ mensagem_retorno: null });
    await processarMensagem(TELEFONE, { tipo: 'botao', id: 'menu_agendar' });
    mockEnviarBotoes.mockClear();
    await processarMensagem(TELEFONE, { tipo: 'botao', id: 'voltar_menu' });
    expect(mockEnviarBotoes).toHaveBeenCalledWith(
      expect.objectContaining({ corpo: TEXTO_MENU_RETORNO }),
    );

    // Preserva retorno contextual para Ver agendamentos no erro de 24h durante reagendamento
    const {
      rows: [cliente],
    } = await pool.query(`SELECT id FROM clientes WHERE telefone = $1`, [TELEFONE]);
    const {
      rows: [agendamentoCurto],
    } = await pool.query(
      `INSERT INTO agendamentos
       (cliente_id, profissional_id, servico_id, data_hora, status, duracao_minutos, preco)
       VALUES ($1, $2, $3, $4, 'agendado', 30, 50) RETURNING id`,
      [cliente.id, profissionalId, servicosIds[0], new Date(Date.now() + 10 * 3600_000)],
    );

    await processarMensagem(TELEFONE, { tipo: 'botao', id: 'menu_ver_agendamentos' });
    await processarMensagem(TELEFONE, { tipo: 'botao', id: `agendamento_${agendamentoCurto.id}` });
    await processarMensagem(TELEFONE, { tipo: 'botao', id: 'acao_remarcar' });
    mockEnviarBotoes.mockClear();
    await processarMensagem(TELEFONE, { tipo: 'botao', id: 'voltar_menu' });
    expect(mockEnviarBotoes).toHaveBeenCalledWith(
      expect.objectContaining({
        corpo: expect.stringContaining('Seus agendamentos:'),
      }),
    );
  });

  it('filtra corretamente horários de Combo (90 min) com regra semanal, bloqueio, antecedência em BRT e paginação no agendamento e reagendamento', async () => {
    const profEspecialId = (
      await pool.query(
        `INSERT INTO profissionais (nome, ativo, antecedencia_minima_horas)
         VALUES ('Prof Combo Bloqueio Jest', true, 2) RETURNING id`,
      )
    ).rows[0].id as number;
    const servicoComboId = (
      await pool.query(
        `INSERT INTO servicos (nome, duracao_minutos, preco, ativo)
         VALUES ('000 Combo Especial Jest', 60, 150, true) RETURNING id`,
      )
    ).rows[0].id as number;

    try {
      await pool.query(
        `INSERT INTO profissional_servicos (profissional_id, servico_id) VALUES ($1, $2)`,
        [profEspecialId, servicoComboId],
      );
      await pool.query(
        `INSERT INTO regras_disponibilidade
         (profissional_id, dia_semana, horario_inicio, horario_fim)
         SELECT $1, dia, '09:00', '19:00' FROM generate_series(0, 6) AS dia`,
        [profEspecialId],
      );

      // Bloqueio parcial de 11:30 às 12:30 BRT daqui a 3 dias
      const dataAlvo = formatarDataYYYYMMDD(new Date(Date.now() + 3 * 24 * 3600_000));
      const baseMeioDia = criarDataBRT(dataAlvo);
      const bloqueioIni = new Date(baseMeioDia.getTime() - 30 * 60_000); // 11:30 BRT
      const bloqueioFim = new Date(baseMeioDia.getTime() + 30 * 60_000); // 12:30 BRT
      await pool.query(
        `INSERT INTO indisponibilidades (profissional_id, inicio, fim, motivo)
         VALUES ($1, $2, $3, 'Almoço Jest')`,
        [profEspecialId, bloqueioIni, bloqueioFim],
      );

      // Valida antecedência mínima no dia atual em BRT: com 24h de antecedência, hoje não deve aparecer na lista de datas
      const hojeBRT = formatarDataYYYYMMDD(new Date());
      await pool.query(`UPDATE profissionais SET antecedencia_minima_horas = 24 WHERE id = $1`, [
        profEspecialId,
      ]);
      await processarMensagem(TELEFONE, { tipo: 'texto', valor: 'oi' });
      await processarMensagem(TELEFONE, { tipo: 'botao', id: 'menu_agendar' });
      mockEnviarBotoes.mockClear();
      await processarMensagem(TELEFONE, { tipo: 'botao', id: `servico_${servicoComboId}` });
      const datasCom24h = mockEnviarBotoes.mock.calls.at(-1)?.[0].botoes as { id: string }[];
      expect(datasCom24h.some((b) => b.id === `data_${hojeBRT}`)).toBe(false);

      await pool.query(`UPDATE profissionais SET antecedencia_minima_horas = 2 WHERE id = $1`, [
        profEspecialId,
      ]);
      await processarMensagem(TELEFONE, { tipo: 'botao', id: 'voltar_menu' });

      // Para 60 min em 09:00-19:00 com bloqueio 11:30-12:30 (grade de 30 em 30 min):
      // Livres antes do bloqueio: 09:00, 09:30, 10:00, 10:30 (11:00-12:00 e 11:30-12:30 e 12:00-13:00 colidem com 11:30-12:30)
      // Livres depois do bloqueio: 12:30..18:00 (12 slots -> total 16 slots -> 7 na pág 1, 7 na pág 2, 2 na pág 3)
      await processarMensagem(TELEFONE, { tipo: 'botao', id: 'menu_agendar' });
      await processarMensagem(TELEFONE, { tipo: 'botao', id: `servico_${servicoComboId}` });
      await processarMensagem(TELEFONE, { tipo: 'botao', id: `data_${dataAlvo}` });

      const pag1 = mockEnviarBotoes.mock.calls.at(-1)?.[0].botoes as {
        id: string;
        titulo: string;
      }[];
      const slotsPag1 = pag1.filter((b) => b.id.startsWith('slot_'));
      expect(slotsPag1).toHaveLength(MAX_HORARIOS_EXIBIDOS);
      expect(slotsPag1.map((s) => s.titulo)).toEqual([
        expect.stringContaining('09:00'),
        expect.stringContaining('09:30'),
        expect.stringContaining('10:00'),
        expect.stringContaining('10:30'),
        expect.stringContaining('12:30'),
        expect.stringContaining('13:00'),
        expect.stringContaining('13:30'),
      ]);
      expect(pag1.some((b) => b.id === 'mais_horarios')).toBe(true);

      mockEnviarBotoes.mockClear();
      await processarMensagem(TELEFONE, { tipo: 'botao', id: 'mais_horarios' });
      const pag2 = mockEnviarBotoes.mock.calls.at(-1)?.[0].botoes as {
        id: string;
        titulo: string;
      }[];
      const slotsPag2 = pag2.filter((b) => b.id.startsWith('slot_'));
      expect(slotsPag2).toHaveLength(MAX_HORARIOS_EXIBIDOS);
      expect(slotsPag2[0].titulo).toContain('14:00');
      expect(slotsPag2[6].titulo).toContain('17:00');
      expect(pag2.some((b) => b.id === 'horarios_anteriores')).toBe(true);
      expect(pag2.some((b) => b.id === 'mais_horarios')).toBe(true);

      mockEnviarBotoes.mockClear();
      await processarMensagem(TELEFONE, { tipo: 'botao', id: 'mais_horarios' });
      const pag3 = mockEnviarBotoes.mock.calls.at(-1)?.[0].botoes as {
        id: string;
        titulo: string;
      }[];
      const slotsPag3 = pag3.filter((b) => b.id.startsWith('slot_'));
      expect(slotsPag3.map((s) => s.titulo)).toEqual([
        expect.stringContaining('17:30'),
        expect.stringContaining('18:00'),
      ]);
      expect(pag3.some((b) => b.id === 'horarios_anteriores')).toBe(true);

      // Confirma às 17:30 e depois testa paginação no fluxo de reagendamento
      await processarMensagem(TELEFONE, { tipo: 'botao', id: slotsPag3[0].id });
      await processarMensagem(TELEFONE, { tipo: 'botao', id: 'confirmar_agendamento' });

      const {
        rows: [agendamentoCriado],
      } = await pool.query(
        `SELECT id FROM agendamentos WHERE profissional_id = $1 ORDER BY id DESC LIMIT 1`,
        [profEspecialId],
      );

      await processarMensagem(TELEFONE, { tipo: 'texto', valor: 'oi' });
      await processarMensagem(TELEFONE, { tipo: 'botao', id: 'menu_ver_agendamentos' });
      await processarMensagem(TELEFONE, {
        tipo: 'botao',
        id: `agendamento_${agendamentoCriado.id}`,
      });
      await processarMensagem(TELEFONE, { tipo: 'botao', id: 'acao_remarcar' });

      mockEnviarBotoes.mockClear();
      await processarMensagem(TELEFONE, { tipo: 'botao', id: `remarcar_data_${dataAlvo}` });
      const remarcarPag1 = mockEnviarBotoes.mock.calls.at(-1)?.[0].botoes as {
        id: string;
        titulo: string;
      }[];
      expect(remarcarPag1.filter((b) => b.id.startsWith('remarcar_slot_'))).toHaveLength(
        MAX_HORARIOS_EXIBIDOS,
      );
      expect(remarcarPag1.some((b) => b.id === 'remarcar_mais_horarios')).toBe(true);

      mockEnviarBotoes.mockClear();
      await processarMensagem(TELEFONE, { tipo: 'botao', id: 'remarcar_mais_horarios' });
      const remarcarPag2 = mockEnviarBotoes.mock.calls.at(-1)?.[0].botoes as {
        id: string;
        titulo: string;
      }[];
      expect(remarcarPag2.filter((b) => b.id.startsWith('remarcar_slot_'))).toHaveLength(
        MAX_HORARIOS_EXIBIDOS,
      );
      expect(remarcarPag2.some((b) => b.id === 'remarcar_horarios_anteriores')).toBe(true);
      expect(remarcarPag2.some((b) => b.id === 'remarcar_mais_horarios')).toBe(true);

      mockEnviarBotoes.mockClear();
      await processarMensagem(TELEFONE, { tipo: 'botao', id: 'remarcar_mais_horarios' });
      const remarcarPag3 = mockEnviarBotoes.mock.calls.at(-1)?.[0].botoes as {
        id: string;
        titulo: string;
      }[];
      expect(remarcarPag3.filter((b) => b.id.startsWith('remarcar_slot_'))).toHaveLength(2);
      expect(remarcarPag3.some((b) => b.id === 'remarcar_horarios_anteriores')).toBe(true);
    } finally {
      await pool.query(`DELETE FROM agendamentos WHERE profissional_id = $1`, [profEspecialId]);
      await pool.query(`DELETE FROM indisponibilidades WHERE profissional_id = $1`, [
        profEspecialId,
      ]);
      await pool.query(`DELETE FROM regras_disponibilidade WHERE profissional_id = $1`, [
        profEspecialId,
      ]);
      await pool.query(`DELETE FROM profissional_servicos WHERE profissional_id = $1`, [
        profEspecialId,
      ]);
      await pool.query(`DELETE FROM servicos WHERE id = $1`, [servicoComboId]);
      await pool.query(`DELETE FROM profissionais WHERE id = $1`, [profEspecialId]);
    }
  });

  it('mantém Voltar com até 2 agendamentos, exibe 3 exatos sem aviso e trata Voltar sem retorno vazio com variantes de telefone', async () => {
    const {
      rows: [cliente],
    } = await pool.query(`INSERT INTO clientes (telefone) VALUES ($1) RETURNING id`, [TELEFONE]);

    // 1) Com 2 agendamentos, mantém botão Voltar
    const ids: number[] = [];
    for (const horas of [48, 72]) {
      const { rows } = await pool.query(
        `INSERT INTO agendamentos
         (cliente_id, profissional_id, servico_id, data_hora, status, duracao_minutos, preco)
         VALUES ($1, $2, $3, $4, 'agendado', 30, 50) RETURNING id`,
        [cliente.id, profissionalId, servicosIds[0], new Date(Date.now() + horas * 3600_000)],
      );
      ids.push(rows[0].id);
    }

    await processarMensagem(TELEFONE, { tipo: 'texto', valor: 'oi' });
    mockEnviarBotoes.mockClear();
    await processarMensagem(TELEFONE, { tipo: 'botao', id: 'menu_ver_agendamentos' });
    const botoesDois = mockEnviarBotoes.mock.calls[0][0].botoes as { id: string }[];
    expect(botoesDois.map((b) => b.id)).toEqual([
      `agendamento_${ids[0]}`,
      `agendamento_${ids[1]}`,
      'voltar_menu',
    ]);

    // 2) Com 3 agendamentos exatos, exibe os 3 botões selecionáveis sem Voltar e sem aviso de truncamento
    const {
      rows: [terceiro],
    } = await pool.query(
      `INSERT INTO agendamentos
       (cliente_id, profissional_id, servico_id, data_hora, status, duracao_minutos, preco)
       VALUES ($1, $2, $3, $4, 'agendado', 30, 50) RETURNING id`,
      [cliente.id, profissionalId, servicosIds[0], new Date(Date.now() + 96 * 3600_000)],
    );
    ids.push(terceiro.id);

    await processarMensagem(TELEFONE, { tipo: 'botao', id: 'voltar_menu' });
    mockEnviarBotoes.mockClear();
    await processarMensagem(TELEFONE, { tipo: 'botao', id: 'menu_ver_agendamentos' });
    const envioTres = mockEnviarBotoes.mock.calls[0][0];
    expect(envioTres.botoes.map((b: { id: string }) => b.id)).toEqual([
      `agendamento_${ids[0]}`,
      `agendamento_${ids[1]}`,
      `agendamento_${ids[2]}`,
    ]);
    expect(envioTres.corpo).not.toContain('Mostrando os');

    // Selecionar qualquer um dos 3 e clicar em Voltar retorna à lista completa
    await processarMensagem(TELEFONE, { tipo: 'botao', id: `agendamento_${ids[2]}` });
    mockEnviarBotoes.mockClear();
    await processarMensagem(TELEFONE, { tipo: 'botao', id: 'voltar_menu' });
    expect(mockEnviarBotoes.mock.calls[0][0].corpo).toContain('Seus agendamentos:');
    expect(mockEnviarBotoes.mock.calls[0][0].botoes.map((b: { id: string }) => b.id)).toEqual([
      `agendamento_${ids[0]}`,
      `agendamento_${ids[1]}`,
      `agendamento_${ids[2]}`,
    ]);

    // Tocar em Encerrar atendimento no submenu de 3 agendamentos encerra a conversa do bot
    await processarMensagem(TELEFONE, { tipo: 'botao', id: `agendamento_${ids[1]}` });
    mockEnviarTexto.mockClear();
    await processarMensagem(TELEFONE, { tipo: 'botao', id: 'cancelamento_encerrar_bot' });
    expect(mockEnviarTexto).toHaveBeenCalledWith(
      TELEFONE,
      expect.stringContaining('Atendimento encerrado'),
    );

    // Reabre e testa passo 3
    await processarMensagem(TELEFONE, { tipo: 'texto', valor: 'oi' });
    await processarMensagem(TELEFONE, { tipo: 'botao', id: 'menu_ver_agendamentos' });

    // 3) Se os agendamentos não forem mais futuros quando clicar em Voltar, volta ao menu principal sem mensagem de vazio
    await processarMensagem(TELEFONE, { tipo: 'botao', id: `agendamento_${ids[0]}` });
    await pool.query(`UPDATE agendamentos SET status = 'cancelado' WHERE id = ANY($1::int[])`, [
      ids,
    ]);
    mockEnviarBotoes.mockClear();
    await processarMensagem(TELEFONE, { tipo: 'botao', id: 'voltar_menu' });
    expect(mockEnviarBotoes).toHaveBeenCalledWith(
      expect.objectContaining({
        corpo: TEXTO_MENU_RETORNO,
        botoes: [
          { id: 'menu_agendar', titulo: 'Agendar horário' },
          { id: 'menu_ver_agendamentos', titulo: 'Ver agendamentos' },
          { id: 'menu_atendente', titulo: 'Falar com atendente' },
        ],
      }),
    );
    expect(mockEnviarBotoes).not.toHaveBeenCalledWith(
      expect.objectContaining({ corpo: 'Você não tem agendamentos futuros.' }),
    );

    // 4) Quando não há agendamentos futuros, exibe Voltar e Encerrar atendimento, permitindo encerrar
    mockEnviarBotoes.mockClear();
    await processarMensagem(TELEFONE, { tipo: 'botao', id: 'menu_ver_agendamentos' });
    expect(mockEnviarBotoes).toHaveBeenCalledWith(
      expect.objectContaining({
        corpo: 'Você não tem agendamentos futuros.',
        botoes: [
          { id: 'voltar_menu', titulo: 'Voltar' },
          { id: 'cancelamento_encerrar_bot', titulo: 'Encerrar atendimento' },
        ],
      }),
    );

    mockEnviarTexto.mockClear();
    await processarMensagem(TELEFONE, { tipo: 'botao', id: 'cancelamento_encerrar_bot' });
    expect(mockEnviarTexto).toHaveBeenCalledWith(
      TELEFONE,
      expect.stringContaining('Atendimento encerrado'),
    );

    // 4) Agendamento salvo em cliente legado sem 9º dígito continua acessível e Voltar não cai em vazio
    const TEL_COM_NOVE = '5511990000299';
    const TEL_SEM_NOVE = '551190000299';
    const {
      rows: [clienteComNove],
    } = await pool.query(`INSERT INTO clientes (telefone) VALUES ($1) RETURNING id`, [
      TEL_COM_NOVE,
    ]);
    const {
      rows: [clienteSemNove],
    } = await pool.query(`INSERT INTO clientes (telefone) VALUES ($1) RETURNING id`, [
      TEL_SEM_NOVE,
    ]);
    try {
      const {
        rows: [agLegado],
      } = await pool.query(
        `INSERT INTO agendamentos
         (cliente_id, profissional_id, servico_id, data_hora, status, duracao_minutos, preco)
         VALUES ($1, $2, $3, $4, 'agendado', 30, 50) RETURNING id`,
        [clienteSemNove.id, profissionalId, servicosIds[0], new Date(Date.now() + 48 * 3600_000)],
      );

      await processarMensagem(TEL_COM_NOVE, { tipo: 'texto', valor: 'oi' });
      await processarMensagem(TEL_COM_NOVE, { tipo: 'botao', id: 'menu_ver_agendamentos' });
      await processarMensagem(TEL_COM_NOVE, {
        tipo: 'botao',
        id: `agendamento_${agLegado.id}`,
      });
      mockEnviarBotoes.mockClear();
      await processarMensagem(TEL_COM_NOVE, { tipo: 'botao', id: 'voltar_menu' });
      expect(mockEnviarBotoes).toHaveBeenCalledWith(
        expect.objectContaining({
          corpo: expect.stringContaining('Seus agendamentos:'),
        }),
      );
      expect(mockEnviarBotoes).not.toHaveBeenCalledWith(
        expect.objectContaining({ corpo: 'Você não tem agendamentos futuros.' }),
      );
    } finally {
      await pool.query(
        `DELETE FROM mensagens_atendimento WHERE conversa_atendimento_id IN (
        SELECT id FROM conversas_atendimento WHERE cliente_id = ANY($1::int[])
      )`,
        [[clienteComNove.id, clienteSemNove.id]],
      );
      await pool.query(`DELETE FROM conversas_atendimento WHERE cliente_id = ANY($1::int[])`, [
        [clienteComNove.id, clienteSemNove.id],
      ]);
      await pool.query(`DELETE FROM agendamentos WHERE cliente_id = ANY($1::int[])`, [
        [clienteComNove.id, clienteSemNove.id],
      ]);
      await pool.query(`DELETE FROM conversas WHERE telefone = ANY($1::text[])`, [
        [TEL_COM_NOVE, TEL_SEM_NOVE],
      ]);
      await pool.query(`DELETE FROM clientes WHERE id = ANY($1::int[])`, [
        [clienteComNove.id, clienteSemNove.id],
      ]);
    }
  });

  it('lista horários de 30 em 30 min para serviço de 180 min após agendamento de 90 min às 09:00 com paginação bidirecional', async () => {
    const { rows: ativosAntes } = await pool.query<{ id: number }>(
      `SELECT id FROM profissionais WHERE ativo = true`,
    );
    const idsAtivosAntes = ativosAntes.map((p) => p.id);
    await pool.query(`UPDATE profissionais SET ativo = false`);

    const {
      rows: [profTeste],
    } = await pool.query(
      `INSERT INTO profissionais (nome, ativo, padrao, antecedencia_minima_horas)
       VALUES ('Prof Grade 180 Jest', true, false, 2) RETURNING id`,
    );
    const {
      rows: [servico180],
    } = await pool.query(
      `INSERT INTO servicos (nome, duracao_minutos, preco, ativo)
       VALUES ('000 Serviço 180min Jest', 180, 150, true) RETURNING id`,
    );
    const {
      rows: [outroCliente],
    } = await pool.query(`INSERT INTO clientes (telefone) VALUES ('5511966665555') RETURNING id`);

    const dataAlvo = formatarDataYYYYMMDD(new Date(Date.now() + 8 * 24 * 3600_000));
    const diaSemanaAlvo = criarDataBRT(dataAlvo).getUTCDay();

    try {
      await pool.query(
        `INSERT INTO profissional_servicos (profissional_id, servico_id) VALUES ($1, $2)`,
        [profTeste.id, servico180.id],
      );
      await pool.query(
        `INSERT INTO regras_disponibilidade (profissional_id, dia_semana, horario_inicio, horario_fim)
         VALUES ($1, $2, '09:00', '19:00')`,
        [profTeste.id, diaSemanaAlvo],
      );

      const inicioOcupado = new Date(criarDataBRT(dataAlvo).getTime() - 3 * 3600_000); // 09:00 BRT
      await pool.query(
        `INSERT INTO agendamentos
         (cliente_id, profissional_id, servico_id, data_hora, status, duracao_minutos, preco)
         VALUES ($1, $2, $3, $4, 'agendado', 90, 90)`,
        [outroCliente.id, profTeste.id, servico180.id, inicioOcupado],
      );

      await processarMensagem(TELEFONE, { tipo: 'texto', valor: 'oi' });
      await processarMensagem(TELEFONE, { tipo: 'botao', id: 'menu_agendar' });
      await processarMensagem(TELEFONE, { tipo: 'botao', id: `servico_${servico180.id}` });
      await processarMensagem(TELEFONE, { tipo: 'botao', id: 'proxima_pagina_datas' });

      mockEnviarBotoes.mockClear();
      await processarMensagem(TELEFONE, { tipo: 'botao', id: `data_${dataAlvo}` });
      const pag1 = mockEnviarBotoes.mock.calls.at(-1)?.[0].botoes as {
        id: string;
        titulo: string;
      }[];
      const slotsPag1 = pag1.filter((b) => b.id.startsWith('slot_'));
      expect(slotsPag1).toHaveLength(MAX_HORARIOS_EXIBIDOS);
      expect(slotsPag1.map((s) => s.titulo)).toEqual([
        expect.stringContaining('10:30'),
        expect.stringContaining('11:00'),
        expect.stringContaining('11:30'),
        expect.stringContaining('12:00'),
        expect.stringContaining('12:30'),
        expect.stringContaining('13:00'),
        expect.stringContaining('13:30'),
      ]);
      expect(pag1.some((b) => b.id === 'mais_horarios')).toBe(true);

      mockEnviarBotoes.mockClear();
      await processarMensagem(TELEFONE, { tipo: 'botao', id: 'mais_horarios' });
      const pag2 = mockEnviarBotoes.mock.calls.at(-1)?.[0].botoes as {
        id: string;
        titulo: string;
      }[];
      const slotsPag2 = pag2.filter((b) => b.id.startsWith('slot_'));
      expect(slotsPag2.map((s) => s.titulo)).toEqual([
        expect.stringContaining('14:00'),
        expect.stringContaining('14:30'),
        expect.stringContaining('15:00'),
        expect.stringContaining('15:30'),
        expect.stringContaining('16:00'),
      ]);
      expect(pag2.some((b) => b.id === 'horarios_anteriores')).toBe(true);
      expect(pag2.some((b) => b.id === 'mais_horarios')).toBe(false);

      mockEnviarBotoes.mockClear();
      await processarMensagem(TELEFONE, { tipo: 'botao', id: 'horarios_anteriores' });
      const voltouPag1 = mockEnviarBotoes.mock.calls.at(-1)?.[0].botoes as {
        id: string;
        titulo: string;
      }[];
      expect(voltouPag1.filter((b) => b.id.startsWith('slot_'))).toHaveLength(
        MAX_HORARIOS_EXIBIDOS,
      );
      expect(voltouPag1.some((b) => b.id === 'mais_horarios')).toBe(true);
    } finally {
      await pool.query(`DELETE FROM agendamentos WHERE profissional_id = $1`, [profTeste.id]);
      await pool.query(`DELETE FROM regras_disponibilidade WHERE profissional_id = $1`, [
        profTeste.id,
      ]);
      await pool.query(`DELETE FROM profissional_servicos WHERE profissional_id = $1`, [
        profTeste.id,
      ]);
      await pool.query(`DELETE FROM servicos WHERE id = $1`, [servico180.id]);
      await pool.query(`DELETE FROM profissionais WHERE id = $1`, [profTeste.id]);
      await pool.query(`DELETE FROM clientes WHERE id = $1`, [outroCliente.id]);
      if (idsAtivosAntes.length > 0) {
        await pool.query(`UPDATE profissionais SET ativo = true WHERE id = ANY($1::int[])`, [
          idsAtivosAntes,
        ]);
      }
    }
  });

  it('lista no WhatsApp apenas horários da grade de 30 min respeitando expediente, bloqueio e intervalo_minutos como margem', async () => {
    const { rows: ativosAntes } = await pool.query<{ id: number }>(
      `SELECT id FROM profissionais WHERE ativo = true`,
    );
    const idsAtivosAntes = ativosAntes.map((p) => p.id);
    await pool.query(`UPDATE profissionais SET ativo = false`);

    const {
      rows: [profTeste],
    } = await pool.query(
      `INSERT INTO profissionais (nome, ativo, padrao, antecedencia_minima_horas)
       VALUES ('Prof Intervalo Jest', true, false, 2) RETURNING id`,
    );
    const {
      rows: [servico30],
    } = await pool.query(
      `INSERT INTO servicos (nome, duracao_minutos, intervalo_minutos, preco, ativo)
       VALUES ('000 Serviço 30min Intervalo Jest', 30, 15, 40, true) RETURNING id`,
    );
    const {
      rows: [outroCliente],
    } = await pool.query(`INSERT INTO clientes (telefone) VALUES ('5511966664444') RETURNING id`);

    const dataAlvo = formatarDataYYYYMMDD(new Date(Date.now() + 8 * 24 * 3600_000));
    const diaSemanaAlvo = criarDataBRT(dataAlvo).getUTCDay();
    const horaBRT = (hora: number, minuto = 0) =>
      // criarDataBRT devolve o meio-dia de Brasília (15:00Z)
      new Date(criarDataBRT(dataAlvo).getTime() + (hora - 12) * 3600_000 + minuto * 60_000);

    try {
      await pool.query(
        `INSERT INTO profissional_servicos (profissional_id, servico_id) VALUES ($1, $2)`,
        [profTeste.id, servico30.id],
      );
      // expediente 09:00 às 15:00; pausa de 15 min configurada no serviço
      await pool.query(
        `INSERT INTO regras_disponibilidade
         (profissional_id, dia_semana, horario_inicio, horario_fim)
         VALUES ($1, $2, '09:00', '15:00')`,
        [profTeste.id, diaSemanaAlvo],
      );
      for (const hora of [9, 12]) {
        await pool.query(
          `INSERT INTO agendamentos
           (cliente_id, profissional_id, servico_id, data_hora, status, duracao_minutos, intervalo_minutos, preco)
           VALUES ($1, $2, $3, $4, 'agendado', 60, 15, 60)`,
          [outroCliente.id, profTeste.id, servico30.id, horaBRT(hora)],
        );
      }
      // bloqueio 14:00 às 14:30 remove apenas esse encaixe
      await pool.query(
        `INSERT INTO indisponibilidades (profissional_id, inicio, fim, motivo)
         VALUES ($1, $2, $3, 'Bloqueio WhatsApp Jest')`,
        [profTeste.id, horaBRT(14), horaBRT(14, 30)],
      );

      await processarMensagem(TELEFONE, { tipo: 'texto', valor: 'oi' });
      await processarMensagem(TELEFONE, { tipo: 'botao', id: 'menu_agendar' });
      await processarMensagem(TELEFONE, { tipo: 'botao', id: `servico_${servico30.id}` });
      await processarMensagem(TELEFONE, { tipo: 'botao', id: 'proxima_pagina_datas' });

      mockEnviarBotoes.mockClear();
      await processarMensagem(TELEFONE, { tipo: 'botao', id: `data_${dataAlvo}` });
      const opcoes = mockEnviarBotoes.mock.calls.at(-1)?.[0].botoes as {
        id: string;
        titulo: string;
      }[];
      const slots = opcoes.filter((b) => b.id.startsWith('slot_')).map((b) => b.id);

      // 09:00-10:00 e 12:00-13:00 ocupados com folga de 15 min: a grade segue de 30 em 30
      expect(slots).toEqual(
        [horaBRT(10, 30), horaBRT(11), horaBRT(13, 30), horaBRT(14, 30)].map(
          (h) => `slot_${h.toISOString()}`,
        ),
      );
      expect(opcoes.some((b) => b.id === 'mais_horarios')).toBe(false);
      expect(opcoes.some((b) => b.id === 'escolher_outra_data')).toBe(true);
    } finally {
      await pool.query(`DELETE FROM agendamentos WHERE profissional_id = $1`, [profTeste.id]);
      await pool.query(`DELETE FROM indisponibilidades WHERE profissional_id = $1`, [profTeste.id]);
      await pool.query(`DELETE FROM regras_disponibilidade WHERE profissional_id = $1`, [
        profTeste.id,
      ]);
      await pool.query(`DELETE FROM profissional_servicos WHERE profissional_id = $1`, [
        profTeste.id,
      ]);
      await pool.query(`DELETE FROM servicos WHERE id = $1`, [servico30.id]);
      await pool.query(`DELETE FROM profissionais WHERE id = $1`, [profTeste.id]);
      await pool.query(`DELETE FROM clientes WHERE id = $1`, [outroCliente.id]);
      if (idsAtivosAntes.length > 0) {
        await pool.query(`UPDATE profissionais SET ativo = true WHERE id = ANY($1::int[])`, [
          idsAtivosAntes,
        ]);
      }
    }
  });

  it('preserva o emoji composto "💇🏻‍♀️" em "Tintura de Cabelo 💇🏻‍♀️" na lista interativa e na selecao do WhatsApp', async () => {
    const {
      rows: [servicoEmoji],
    } = await pool.query(
      `INSERT INTO servicos (nome, duracao_minutos, preco, ativo)
       VALUES ($1, 60, 120, true) RETURNING id`,
      ['Tintura de Cabelo 💇🏻‍♀️'],
    );

    try {
      await pool.query(
        `INSERT INTO profissional_servicos (profissional_id, servico_id) VALUES ($1, $2)`,
        [profissionalId, servicoEmoji.id],
      );

      await pool.query(
        `INSERT INTO clientes (telefone) VALUES ($1) ON CONFLICT (telefone) DO NOTHING`,
        [TELEFONE],
      );
      await pool.query(`UPDATE conversas SET estado = 'encerrada' WHERE telefone = $1`, [TELEFONE]);
      await processarMensagem(TELEFONE, { tipo: 'texto', valor: 'oi' });

      mockEnviarLista.mockClear();
      await processarMensagem(TELEFONE, { tipo: 'botao', id: 'menu_agendar' });

      expect(mockEnviarLista).toHaveBeenCalledTimes(1);
      const linhas = mockEnviarLista.mock.calls[0][0].secoes[0].linhas as {
        id: string;
        titulo: string;
      }[];
      const linhaEmoji = linhas.find((l) => l.id === `servico_${servicoEmoji.id}`);
      expect(linhaEmoji).toEqual({
        id: `servico_${servicoEmoji.id}`,
        titulo: 'Tintura de Cabelo 💇🏻‍♀️',
      });

      mockEnviarLista.mockClear();
      mockEnviarBotoes.mockClear();
      await processarMensagem(TELEFONE, { tipo: 'botao', id: `servico_${servicoEmoji.id}` });

      const {
        rows: [conversa],
      } = await pool.query(`SELECT estado, contexto FROM conversas WHERE telefone = $1`, [
        TELEFONE,
      ]);
      expect(conversa.estado).toBe('fluxo_agendamento_escolhendo_data');
      expect(conversa.contexto?.servicoId).toBe(servicoEmoji.id);
    } finally {
      await pool.query(`DELETE FROM profissional_servicos WHERE servico_id = $1`, [
        servicoEmoji.id,
      ]);
      await pool.query(`DELETE FROM servicos WHERE id = $1`, [servicoEmoji.id]);
    }
  });
});
