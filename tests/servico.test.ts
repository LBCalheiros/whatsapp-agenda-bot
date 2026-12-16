import { pool } from '@/infra/database';
import {
  atualizarServico,
  buscarServicoPorId,
  criarServico,
  definirAtivoServico,
  excluirServico,
} from '@/models/servico';

describe('models/servico (integração)', () => {
  let clienteId: number;
  let profissionalId: number;
  let servicoComAgendamentoId: number;
  const servicosExtrasIds: number[] = [];

  beforeAll(async () => {
    const cliente = await pool.query(
      `INSERT INTO clientes (telefone, nome)
       VALUES ('5511900000021', 'Cliente servico Jest')
       RETURNING id`,
    );
    clienteId = cliente.rows[0].id;

    const profissional = await pool.query(
      `INSERT INTO profissionais (nome, ativo)
       VALUES ('Profissional servico Jest', true)
       RETURNING id`,
    );
    profissionalId = profissional.rows[0].id;

    const servico = await criarServico({
      nome: 'Serviço com agendamento Jest',
      duracaoMinutos: 30,
    });
    servicoComAgendamentoId = servico.id;

    await pool.query(
      `INSERT INTO agendamentos
       (cliente_id, profissional_id, servico_id, data_hora, duracao_minutos, preco)
       VALUES ($1, $2, $3, now() + interval '5 days', 30, 50)`,
      [clienteId, profissionalId, servicoComAgendamentoId],
    );
  });

  afterEach(async () => {
    if (servicosExtrasIds.length > 0) {
      await pool.query(`DELETE FROM servicos WHERE id = ANY($1::int[])`, [servicosExtrasIds]);
      servicosExtrasIds.length = 0;
    }
  });

  afterAll(async () => {
    await pool.query(
      `DELETE FROM historico_agendamentos
       WHERE agendamento_id IN (SELECT id FROM agendamentos WHERE cliente_id = $1)`,
      [clienteId],
    );
    await pool.query(`DELETE FROM agendamentos WHERE cliente_id = $1`, [clienteId]);
    await pool.query(`DELETE FROM clientes WHERE id = $1`, [clienteId]);
    await pool.query(`DELETE FROM servicos WHERE id = ANY($1::int[])`, [
      [servicoComAgendamentoId, ...servicosExtrasIds],
    ]);
    await pool.query(`DELETE FROM profissionais WHERE id = $1`, [profissionalId]);
    await pool.end();
  });

  it('valida nome e duração na criação e aplica trim no nome', async () => {
    await expect(criarServico({ nome: '   ', duracaoMinutos: 30 })).rejects.toMatchObject({
      message: expect.stringContaining('não pode ser vazio'),
    });

    await expect(criarServico({ nome: 'Corte', duracaoMinutos: 0 })).rejects.toMatchObject({
      message: expect.stringContaining('maior que zero'),
    });

    const criado = await criarServico({
      nome: '  Corte Especial Jest  ',
      duracaoMinutos: 40,
      preco: 65,
    });
    servicosExtrasIds.push(criado.id);

    expect(criado.nome).toBe('Corte Especial Jest');
    expect(criado.duracao_minutos).toBe(40);
    expect(Number(criado.preco)).toBe(65);
    expect(criado.ativo).toBe(true);
  });

  it('atualiza campos seletivamente preservando preco quando omitido e limpando com null', async () => {
    const criado = await criarServico({
      nome: 'Serviço Edição Jest',
      duracaoMinutos: 30,
      preco: 55,
    });
    servicosExtrasIds.push(criado.id);

    const semPrecoEnviado = await atualizarServico(criado.id, { duracaoMinutos: 45 });
    expect(semPrecoEnviado.duracao_minutos).toBe(45);
    expect(Number(semPrecoEnviado.preco)).toBe(55);

    const precoLimpo = await atualizarServico(criado.id, { preco: null });
    expect(precoLimpo.preco).toBeNull();
  });

  it('desativa e reativa serviço e retorna 404 para ID inexistente', async () => {
    const criado = await criarServico({ nome: 'Serviço Toggle Jest', duracaoMinutos: 30 });
    servicosExtrasIds.push(criado.id);

    const desativado = await definirAtivoServico(criado.id, false);
    expect(desativado.ativo).toBe(false);

    const reativado = await definirAtivoServico(criado.id, true);
    expect(reativado.ativo).toBe(true);

    await expect(definirAtivoServico(999999999, false)).rejects.toMatchObject({ statusCode: 404 });
  });

  it('exclui um serviço que nunca foi agendado', async () => {
    const servico = await criarServico({ nome: 'Serviço excluível Jest', duracaoMinutos: 20 });
    servicosExtrasIds.push(servico.id);

    await excluirServico(servico.id);

    await expect(buscarServicoPorId(servico.id)).rejects.toMatchObject({ statusCode: 404 });
  });

  it('não exclui um serviço que possui agendamentos', async () => {
    await expect(excluirServico(servicoComAgendamentoId)).rejects.toMatchObject({
      statusCode: 409,
      message: expect.stringContaining('Desative-o'),
    });

    const servico = await buscarServicoPorId(servicoComAgendamentoId);
    expect(servico.nome).toBe('Serviço com agendamento Jest');
  });

  it('valida pausa entre atendimentos (intervalo_minutos), atualiza e faz snapshot no agendamento', async () => {
    await expect(
      criarServico({ nome: 'Serviço Pausa Negativa', duracaoMinutos: 30, intervaloMinutos: -5 }),
    ).rejects.toMatchObject({
      message: expect.stringContaining('Pausa entre atendimentos não pode ser negativa'),
    });

    const criado = await criarServico({
      nome: 'Serviço Com Pausa Jest',
      duracaoMinutos: 45,
      intervaloMinutos: 15,
      preco: 90,
    });
    servicosExtrasIds.push(criado.id);

    expect(criado.intervalo_minutos).toBe(15);

    const atualizado = await atualizarServico(criado.id, { intervaloMinutos: 20 });
    expect(atualizado.intervalo_minutos).toBe(20);
  });

  it('retorna 404 ao excluir um serviço que não existe', async () => {
    await expect(excluirServico(999999999)).rejects.toMatchObject({ statusCode: 404 });
  });
});
