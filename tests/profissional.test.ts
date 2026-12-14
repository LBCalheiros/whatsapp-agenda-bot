import { pool } from '@/infra/database';
import {
  atualizarAntecedenciaMinima,
  atualizarProfissional,
  buscarAntecedenciaMinima,
  criarProfissional,
  definirAtivoProfissional,
  definirServicosDoProfissional,
  excluirProfissional,
  listarServicoIdsDoProfissional,
} from '@/models/profissional';

describe('models/profissional (integração)', () => {
  let profissionalExcluivelId: number;
  let profissionalComAgendamentoId: number;
  let profissionalApoioId: number;
  let profissionalPadraoId: number;
  let profissionalPadraoAtivoOriginal: boolean;
  let servicoId: number;
  let segundoServicoId: number;
  let clienteId: number;
  const profissionaisExtrasIds: number[] = [];

  beforeAll(async () => {
    const padrao = await pool.query(
      `SELECT id, ativo FROM profissionais WHERE padrao = true LIMIT 1`,
    );
    profissionalPadraoId = padrao.rows[0].id;
    profissionalPadraoAtivoOriginal = padrao.rows[0].ativo;

    const apoio = await pool.query(
      `INSERT INTO profissionais (nome, ativo)
       VALUES ('Profissional apoio Jest', true)
       RETURNING id`,
    );
    profissionalApoioId = apoio.rows[0].id;

    const excluivel = await pool.query(
      `INSERT INTO profissionais (nome, ativo)
       VALUES ('Profissional excluível Jest', true)
       RETURNING id`,
    );
    profissionalExcluivelId = excluivel.rows[0].id;

    const comAgendamento = await pool.query(
      `INSERT INTO profissionais (nome, ativo)
       VALUES ('Profissional com agendamento Jest', true)
       RETURNING id`,
    );
    profissionalComAgendamentoId = comAgendamento.rows[0].id;

    const servico = await pool.query(
      `INSERT INTO servicos (nome, duracao_minutos, preco, ativo)
       VALUES ('Serviço profissional Jest', 30, 50, true)
       RETURNING id`,
    );
    servicoId = servico.rows[0].id;

    const segundoServico = await pool.query(
      `INSERT INTO servicos (nome, duracao_minutos, preco, ativo)
       VALUES ('Serviço profissional 2 Jest', 45, 70, true)
       RETURNING id`,
    );
    segundoServicoId = segundoServico.rows[0].id;

    const cliente = await pool.query(
      `INSERT INTO clientes (telefone, nome)
       VALUES ('5511900000014', 'Cliente profissional Jest')
       RETURNING id`,
    );
    clienteId = cliente.rows[0].id;

    await pool.query(
      `INSERT INTO agendamentos
       (cliente_id, profissional_id, servico_id, data_hora, duracao_minutos, preco)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [
        clienteId,
        profissionalComAgendamentoId,
        servicoId,
        new Date(Date.now() + 48 * 60 * 60 * 1000),
        30,
        50,
      ],
    );
  });

  afterEach(async () => {
    await pool.query(`DELETE FROM profissional_servicos WHERE profissional_id = $1`, [
      profissionalApoioId,
    ]);
    await pool.query(
      `UPDATE profissionais
       SET nome = 'Profissional apoio Jest', ativo = true, antecedencia_minima_horas = 2
       WHERE id = $1`,
      [profissionalApoioId],
    );
    await pool.query(`UPDATE profissionais SET ativo = $1 WHERE id = $2`, [
      profissionalPadraoAtivoOriginal,
      profissionalPadraoId,
    ]);
    if (profissionaisExtrasIds.length > 0) {
      await pool.query(`DELETE FROM profissionais WHERE id = ANY($1::int[])`, [
        profissionaisExtrasIds,
      ]);
      profissionaisExtrasIds.length = 0;
    }
  });

  afterAll(async () => {
    await pool.query(
      `DELETE FROM historico_agendamentos
       WHERE agendamento_id IN (
         SELECT id FROM agendamentos WHERE profissional_id = $1
       )`,
      [profissionalComAgendamentoId],
    );
    await pool.query(`DELETE FROM agendamentos WHERE profissional_id = $1`, [
      profissionalComAgendamentoId,
    ]);
    await pool.query(`DELETE FROM clientes WHERE id = $1`, [clienteId]);
    await pool.query(`DELETE FROM servicos WHERE id = ANY($1::int[])`, [
      [servicoId, segundoServicoId],
    ]);
    await pool.query(`DELETE FROM profissionais WHERE id = ANY($1::int[])`, [
      [
        profissionalComAgendamentoId,
        profissionalApoioId,
        profissionalExcluivelId,
        ...profissionaisExtrasIds,
      ],
    ]);
    await pool.end();
  });

  it('exclui profissional sem agendamentos', async () => {
    await excluirProfissional(profissionalExcluivelId);

    const { rows } = await pool.query(`SELECT id FROM profissionais WHERE id = $1`, [
      profissionalExcluivelId,
    ]);

    expect(rows).toHaveLength(0);
  });

  it('impede exclusão de profissional com agendamentos', async () => {
    await expect(excluirProfissional(profissionalComAgendamentoId)).rejects.toMatchObject({
      message: expect.stringContaining('possui agendamentos'),
      statusCode: 409,
    });
  });

  it('impede exclusão do profissional padrão, mas permite desativá-lo quando há outro ativo', async () => {
    await expect(excluirProfissional(profissionalPadraoId)).rejects.toMatchObject({
      message: expect.stringContaining('profissional padrão'),
      statusCode: 409,
    });

    const desativado = await definirAtivoProfissional(profissionalPadraoId, false);
    expect(desativado).toMatchObject({ id: profissionalPadraoId, ativo: false, padrao: true });

    const reativado = await definirAtivoProfissional(profissionalPadraoId, true);
    expect(reativado).toMatchObject({ id: profissionalPadraoId, ativo: true, padrao: true });
  });

  it('cria profissional e vínculos de serviços na mesma transação', async () => {
    const profissional = await criarProfissional({
      nome: 'Profissional vínculo Jest',
      servicoIds: [servicoId],
    });
    profissionaisExtrasIds.push(profissional.id);

    const { rows: vinculos } = await pool.query(
      `SELECT servico_id
       FROM profissional_servicos
       WHERE profissional_id = $1`,
      [profissional.id],
    );

    expect(vinculos).toEqual([{ servico_id: servicoId }]);
  });

  it('não deixa uma criação com vínculo inválido parcialmente persistida', async () => {
    const nome = 'Profissional rollback criação Jest';

    await expect(
      criarProfissional({
        nome,
        servicoIds: [servicoId, 999999999],
      }),
    ).rejects.toMatchObject({ statusCode: 404 });

    const { rows } = await pool.query(`SELECT id FROM profissionais WHERE nome = $1`, [nome]);

    expect(rows).toHaveLength(0);
  });

  it('atualiza dados e substitui vínculos de serviços com sucesso na mesma transação', async () => {
    const atualizado = await atualizarProfissional(profissionalApoioId, {
      nome: '  Profissional atualizado Jest  ',
      servicoIds: [servicoId, segundoServicoId, servicoId],
    });

    expect(atualizado).toMatchObject({
      nome: 'Profissional atualizado Jest',
    });

    const vinculos = await listarServicoIdsDoProfissional(profissionalApoioId);
    expect(vinculos.sort((a, b) => a - b)).toEqual(
      [servicoId, segundoServicoId].sort((a, b) => a - b),
    );
  });

  it('faz rollback completo quando atualização falha por vínculo de serviço inválido', async () => {
    await expect(
      atualizarProfissional(profissionalApoioId, {
        nome: 'Nome que deve sofrer rollback',
        servicoIds: [servicoId, 999999999],
      }),
    ).rejects.toMatchObject({ statusCode: 404 });

    const { rows: profissional } = await pool.query(
      `SELECT nome
       FROM profissionais WHERE id = $1`,
      [profissionalApoioId],
    );

    expect(profissional[0]).toMatchObject({
      nome: 'Profissional apoio Jest',
    });

    const vinculos = await listarServicoIdsDoProfissional(profissionalApoioId);
    expect(vinculos).toHaveLength(0);
  });

  it('substitui e deduplica serviços do profissional e retorna 404 para profissional inexistente', async () => {
    await definirServicosDoProfissional(profissionalApoioId, [servicoId, servicoId]);
    expect(await listarServicoIdsDoProfissional(profissionalApoioId)).toEqual([servicoId]);

    await definirServicosDoProfissional(profissionalApoioId, [segundoServicoId]);
    expect(await listarServicoIdsDoProfissional(profissionalApoioId)).toEqual([segundoServicoId]);

    await definirServicosDoProfissional(profissionalApoioId, []);
    expect(await listarServicoIdsDoProfissional(profissionalApoioId)).toEqual([]);

    await expect(definirServicosDoProfissional(999999999, [servicoId])).rejects.toMatchObject({
      statusCode: 404,
    });
  });

  it('atualiza antecedência mínima e rejeita valor negativo ou profissional inexistente', async () => {
    const atualizada = await atualizarAntecedenciaMinima(profissionalApoioId, 4);
    expect(atualizada).toBe(4);
    expect(await buscarAntecedenciaMinima(profissionalApoioId)).toBe(4);

    await expect(atualizarAntecedenciaMinima(profissionalApoioId, -1)).rejects.toMatchObject({
      name: 'AppError',
      message: expect.stringContaining('negativa'),
    });

    await expect(atualizarAntecedenciaMinima(999999999, 2)).rejects.toMatchObject({
      statusCode: 404,
    });
  });
});
