import { pool } from '@/infra/database';
import { AppError } from '@/infra/errors';
import {
  ANTECEDENCIA_MINIMA_HORAS,
  criarAgendamento,
  cancelarAgendamento,
  cancelarComoCliente,
  reagendarAgendamento,
  reagendarComoAdmin,
  marcarComoCompleto,
  marcarComoConfirmado,
  marcarComoNaoCompareceu,
  alterarServicoDoAgendamento,
  atualizarObservacoes,
  listarAgendamentos,
  calcularReceita,
  contarAgendamentosAntigos,
  excluirAgendamento,
  limparAgendamentosAntigos,
} from '@/models/agendamento';
import { criarDataBRT, paraHorarioLocal } from '@/infra/data';
import { atualizarServico } from '@/models/servico';

describe('models/agendamento (integração)', () => {
  let profissionalId: number;
  let servicoId: number;
  let clienteId: number;
  let servicoConflitoId: number;
  let servicoSnapshotId: number;
  const servicosExtrasIds: number[] = [];

  beforeAll(async () => {
    const profissional = await pool.query(
      `INSERT INTO profissionais (nome, ativo)
       VALUES ('Teste Jest', true)
       RETURNING id`,
    );

    profissionalId = profissional.rows[0].id;

    const servicoSnapshot = await pool.query(
      `INSERT INTO servicos (nome, duracao_minutos, preco, ativo)
       VALUES ('Serviço Snapshot Jest', 30, 50, true)
       RETURNING id`,
    );

    servicoSnapshotId = servicoSnapshot.rows[0].id;

    await pool.query(
      `INSERT INTO profissional_servicos (profissional_id, servico_id)
       VALUES ($1, $2)`,
      [profissionalId, servicoSnapshotId],
    );

    const servicoConflito = await pool.query(
      `INSERT INTO servicos (nome, duracao_minutos, preco, ativo)
       VALUES ('Serviço Conflito Jest', 60, 80, true)
       RETURNING id`,
    );

    servicoConflitoId = servicoConflito.rows[0].id;

    await pool.query(
      `INSERT INTO profissional_servicos (profissional_id, servico_id)
       VALUES ($1, $2)`,
      [profissionalId, servicoConflitoId],
    );

    const servico = await pool.query(
      `INSERT INTO servicos (nome, duracao_minutos, preco, ativo)
       VALUES ('Serviço Jest', 30, 50, true)
       RETURNING id`,
    );

    servicoId = servico.rows[0].id;

    await pool.query(
      `INSERT INTO profissional_servicos (profissional_id, servico_id)
       VALUES ($1, $2)`,
      [profissionalId, servicoId],
    );

    const cliente = await pool.query(
      `INSERT INTO clientes (telefone, nome)
       VALUES ('5511900000001', 'Cliente Jest')
       RETURNING id`,
    );

    clienteId = cliente.rows[0].id;

    // expediente 24h todo dia, pra não depender de regras de disponibilidade
    await pool.query(
      `INSERT INTO regras_disponibilidade
       (profissional_id, dia_semana, horario_inicio, horario_fim)
       SELECT $1, dia, '00:00', '23:59'
       FROM generate_series(0, 6) AS dia`,
      [profissionalId],
    );
  });

  afterEach(async () => {
    jest.restoreAllMocks();

    await pool.query(`UPDATE profissionais SET antecedencia_minima_horas = $2 WHERE id = $1`, [
      profissionalId,
      ANTECEDENCIA_MINIMA_HORAS,
    ]);

    await pool.query(
      `DELETE FROM historico_agendamentos
       WHERE agendamento_id IN (
         SELECT id FROM agendamentos WHERE profissional_id = $1
       )`,
      [profissionalId],
    );

    await pool.query(`DELETE FROM agendamentos WHERE profissional_id = $1`, [profissionalId]);

    if (servicosExtrasIds.length > 0) {
      await pool.query(`DELETE FROM servicos WHERE id = ANY($1::int[])`, [servicosExtrasIds]);
      servicosExtrasIds.length = 0;
    }
  });

  afterAll(async () => {
    await pool.query(`DELETE FROM profissional_servicos WHERE profissional_id = $1`, [
      profissionalId,
    ]);

    await pool.query(
      `DELETE FROM historico_agendamentos
       WHERE agendamento_id IN (
         SELECT id FROM agendamentos WHERE profissional_id = $1
       )`,
      [profissionalId],
    );

    await pool.query(`DELETE FROM agendamentos WHERE profissional_id = $1`, [profissionalId]);

    await pool.query(`DELETE FROM regras_disponibilidade WHERE profissional_id = $1`, [
      profissionalId,
    ]);

    if (servicosExtrasIds.length > 0) {
      await pool.query(`DELETE FROM servicos WHERE id = ANY($1::int[])`, [servicosExtrasIds]);
    }

    await pool.query(`DELETE FROM clientes WHERE id = $1`, [clienteId]);
    await pool.query(`DELETE FROM servicos WHERE id = ANY($1::int[])`, [
      [servicoId, servicoConflitoId, servicoSnapshotId],
    ]);
    await pool.query(`DELETE FROM profissionais WHERE id = $1`, [profissionalId]);

    await pool.end();
  });

  async function inserirAgendamentoPassado(minutosAtras: number): Promise<number> {
    return inserirAgendamentoEm(-minutosAtras);
  }

  async function inserirAgendamentoEm(minutosAPartirDeAgora: number): Promise<number> {
    const inicio = new Date(Date.now() + minutosAPartirDeAgora * 60 * 1000);
    const { rows } = await pool.query(
      `INSERT INTO agendamentos
       (cliente_id, profissional_id, servico_id, data_hora, duracao_minutos, preco)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id`,
      [clienteId, profissionalId, servicoId, inicio, 30, 50],
    );
    return rows[0].id;
  }

  async function criarServicoExtra(opcoes: {
    duracaoMinutos: number;
    preco: number | null;
    ativo?: boolean;
    vincular?: boolean;
  }): Promise<number> {
    const { rows } = await pool.query(
      `INSERT INTO servicos (nome, duracao_minutos, preco, ativo)
       VALUES ($1, $2, $3, $4)
       RETURNING id`,
      [
        `Serviço extra Jest ${Date.now()}-${Math.random()}`,
        opcoes.duracaoMinutos,
        opcoes.preco,
        opcoes.ativo ?? true,
      ],
    );

    const id = rows[0].id as number;
    servicosExtrasIds.push(id);

    if (opcoes.vincular ?? true) {
      await pool.query(
        `INSERT INTO profissional_servicos (profissional_id, servico_id) VALUES ($1, $2)`,
        [profissionalId, id],
      );
    }

    return id;
  }

  it('mantém duração e preço do agendamento mesmo após alteração do serviço', async () => {
    const dataHora = dataFutura(240);

    const agendamento = await criarAgendamento({
      clienteId,
      profissionalId,
      servicoId: servicoSnapshotId,
      dataHora,
    });

    expect(agendamento.duracao_minutos).toBe(30);
    expect(Number(agendamento.preco)).toBe(50);

    await atualizarServico(servicoSnapshotId, {
      duracaoMinutos: 60,
      preco: 80,
    });

    const { rows } = await pool.query(
      `SELECT duracao_minutos, preco
       FROM agendamentos
       WHERE id = $1`,
      [agendamento.id],
    );

    expect(rows[0].duracao_minutos).toBe(30);
    expect(Number(rows[0].preco)).toBe(50);

    const { rows: servicos } = await pool.query(
      `SELECT duracao_minutos, preco
       FROM servicos
       WHERE id = $1`,
      [servicoSnapshotId],
    );

    expect(servicos[0].duracao_minutos).toBe(60);
    expect(Number(servicos[0].preco)).toBe(80);
  });

  it('cria um agendamento válido', async () => {
    const dataHora = dataFutura(48);

    const agendamento = await criarAgendamento({
      clienteId,
      profissionalId,
      servicoId,
      dataHora,
    });

    expect(agendamento.status).toBe('agendado');
    expect(new Date(agendamento.data_hora).getTime()).toBe(dataHora.getTime());
  });

  it('rejeita agendamento com menos da antecedência mínima', async () => {
    const dataHora = dataFutura(ANTECEDENCIA_MINIMA_HORAS - 1);

    await expect(
      criarAgendamento({
        clienteId,
        profissionalId,
        servicoId,
        dataHora,
      }),
    ).rejects.toMatchObject({
      name: 'AppError',
      message: expect.stringContaining(`${ANTECEDENCIA_MINIMA_HORAS}h de antecedência`),
    });
  });

  it('respeita antecedência mínima personalizada do profissional', async () => {
    await pool.query(`UPDATE profissionais SET antecedencia_minima_horas = 6 WHERE id = $1`, [
      profissionalId,
    ]);

    await expect(
      criarAgendamento({
        clienteId,
        profissionalId,
        servicoId,
        dataHora: dataFutura(4),
      }),
    ).rejects.toMatchObject({
      name: 'AppError',
      message: expect.stringContaining('6h de antecedência'),
    });
  });

  it('rejeita agendamento para serviço não atendido pelo profissional ou serviço inativo', async () => {
    const naoVinculadoId = await criarServicoExtra({
      duracaoMinutos: 30,
      preco: 40,
      vincular: false,
    });
    const inativoId = await criarServicoExtra({
      duracaoMinutos: 30,
      preco: 40,
      ativo: false,
      vincular: true,
    });

    await expect(
      criarAgendamento({
        clienteId,
        profissionalId,
        servicoId: naoVinculadoId,
        dataHora: dataFutura(48),
      }),
    ).rejects.toMatchObject({
      name: 'AppError',
      message: expect.stringContaining('não atende'),
    });

    await expect(
      criarAgendamento({
        clienteId,
        profissionalId,
        servicoId: inativoId,
        dataHora: dataFutura(48),
      }),
    ).rejects.toMatchObject({
      name: 'AppError',
      message: expect.stringContaining('não encontrado ou inativo'),
    });
  });

  it('rejeita dois agendamentos no mesmo horário pro mesmo profissional (conflito)', async () => {
    const dataHora = dataFutura(72);

    await criarAgendamento({
      clienteId,
      profissionalId,
      servicoId,
      dataHora,
    });

    await expect(
      criarAgendamento({
        clienteId,
        profissionalId,
        servicoId,
        dataHora,
      }),
    ).rejects.toMatchObject({
      name: 'AppError',
      message: expect.stringContaining('indisponível'),
    });
  });

  it('não permite dois agendamentos concorrentes que se sobrepõem', async () => {
    const dataHora = dataFutura(240);
    const novaDataHora = new Date(dataHora.getTime() + 30 * 60_000);

    const resultados = await Promise.allSettled([
      criarAgendamento({
        clienteId,
        profissionalId,
        servicoId: servicoConflitoId,
        dataHora,
      }),
      criarAgendamento({
        clienteId,
        profissionalId,
        servicoId: servicoConflitoId,
        dataHora: novaDataHora,
      }),
    ]);

    const sucessos = resultados.filter((resultado) => resultado.status === 'fulfilled');
    const erros = resultados.filter((resultado) => resultado.status === 'rejected');

    expect(sucessos).toHaveLength(1);
    expect(erros).toHaveLength(1);
    expect(erros[0].reason).toBeInstanceOf(AppError);
  });

  it('cancela um agendamento com mais de 24h de antecedência', async () => {
    const dataHora = dataFutura(96);

    const agendamento = await criarAgendamento({
      clienteId,
      profissionalId,
      servicoId,
      dataHora,
    });

    await cancelarComoCliente(agendamento.id);

    const { rows } = await pool.query(`SELECT status FROM agendamentos WHERE id = $1`, [
      agendamento.id,
    ]);

    expect(rows[0].status).toBe('cancelado');
  });

  it('rejeita cancelamento com menos de 24h de antecedência', async () => {
    const dataHora = dataFutura(10);

    const agendamento = await criarAgendamento({
      clienteId,
      profissionalId,
      servicoId,
      dataHora,
    });

    await expect(cancelarComoCliente(agendamento.id)).rejects.toMatchObject({
      name: 'AppError',
      message: expect.stringContaining('24h'),
    });
  });

  it('reagenda pra um novo horário válido', async () => {
    const dataHora = dataFutura(120);

    const agendamento = await criarAgendamento({
      clienteId,
      profissionalId,
      servicoId,
      dataHora,
    });

    const novaDataHora = dataFutura(144);

    await reagendarAgendamento(agendamento.id, novaDataHora);

    const { rows } = await pool.query(`SELECT data_hora FROM agendamentos WHERE id = $1`, [
      agendamento.id,
    ]);

    expect(new Date(rows[0].data_hora).getTime()).toBe(novaDataHora.getTime());
  });

  it('rejeita reagendamento pra menos da antecedência mínima com mensagem específica', async () => {
    const dataHora = dataFutura(168);

    const agendamento = await criarAgendamento({
      clienteId,
      profissionalId,
      servicoId,
      dataHora,
    });

    await expect(
      reagendarAgendamento(agendamento.id, dataFutura(ANTECEDENCIA_MINIMA_HORAS - 1)),
    ).rejects.toMatchObject({
      name: 'AppError',
      message: expect.stringContaining(`${ANTECEDENCIA_MINIMA_HORAS}h de antecedência`),
    });
  });

  it('registra histórico detalhado ao reagendar e ao cancelar', async () => {
    const dataOriginal = dataFutura(200);
    const agendamento = await criarAgendamento({
      clienteId,
      profissionalId,
      servicoId,
      dataHora: dataOriginal,
    });

    const dataRemarcada = dataFutura(210);
    await reagendarAgendamento(agendamento.id, dataRemarcada);
    await cancelarAgendamento(agendamento.id);

    const { rows } = await pool.query(
      `SELECT status_anterior, status_novo, data_hora_anterior
       FROM historico_agendamentos
       WHERE agendamento_id = $1
       ORDER BY id`,
      [agendamento.id],
    );

    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      status_anterior: 'agendado',
      status_novo: 'agendado',
    });
    expect(new Date(rows[0].data_hora_anterior).getTime()).toBe(dataOriginal.getTime());

    expect(rows[1]).toEqual({
      status_anterior: 'agendado',
      status_novo: 'cancelado',
      data_hora_anterior: null,
    });
  });

  it('não permite concluir antes do horário do agendamento', async () => {
    const agendamento = await criarAgendamento({
      clienteId,
      profissionalId,
      servicoId,
      dataHora: dataFutura(120),
    });

    await expect(marcarComoCompleto(agendamento.id)).rejects.toMatchObject({
      message: expect.stringContaining('depois do horário'),
    });
  });

  it('não permite concluir um agendamento cancelado', async () => {
    const agendamento = await criarAgendamento({
      clienteId,
      profissionalId,
      servicoId,
      dataHora: dataFutura(120),
    });

    await cancelarAgendamento(agendamento.id);

    await expect(marcarComoCompleto(agendamento.id)).rejects.toMatchObject({
      message: expect.stringContaining('cancelado'),
    });
  });

  it('é idempotente ao concluir novamente um agendamento já concluído', async () => {
    const id = await inserirAgendamentoPassado(10);

    await marcarComoCompleto(id);
    const historicoAntes = await pool.query(
      `SELECT COUNT(*)::int AS total
       FROM historico_agendamentos
       WHERE agendamento_id = $1`,
      [id],
    );

    const resultado = await marcarComoCompleto(id);

    expect(resultado.status).toBe('completo');

    const historicoDepois = await pool.query(
      `SELECT COUNT(*)::int AS total
       FROM historico_agendamentos
       WHERE agendamento_id = $1`,
      [id],
    );

    expect(historicoDepois.rows[0].total).toBe(historicoAntes.rows[0].total);
  });

  it('permite reagendamento administrativo sem antecedência mínima', async () => {
    const agendamento = await criarAgendamento({
      clienteId,
      profissionalId,
      servicoId,
      dataHora: dataFutura(120),
    });

    const novaDataHora = new Date(Date.now() + 30 * 60 * 1000);
    await reagendarComoAdmin(agendamento.id, novaDataHora);

    const { rows } = await pool.query(`SELECT data_hora FROM agendamentos WHERE id = $1`, [
      agendamento.id,
    ]);

    expect(new Date(rows[0].data_hora).getTime()).toBe(novaDataHora.getTime());
  });

  it('não trata agendamento concluído como conflito de horário', async () => {
    const horarioOcupado = dataFutura(180);
    const ocupante = await criarAgendamento({
      clienteId,
      profissionalId,
      servicoId,
      dataHora: horarioOcupado,
    });

    await pool.query(`UPDATE agendamentos SET status = 'completo' WHERE id = $1`, [ocupante.id]);

    const paraReagendar = await criarAgendamento({
      clienteId,
      profissionalId,
      servicoId,
      dataHora: dataFutura(240),
    });

    await expect(reagendarComoAdmin(paraReagendar.id, horarioOcupado)).resolves.toBeUndefined();

    const { rows } = await pool.query(`SELECT data_hora FROM agendamentos WHERE id = $1`, [
      paraReagendar.id,
    ]);
    expect(new Date(rows[0].data_hora).getTime()).toBe(horarioOcupado.getTime());
  });

  it('não permite reagendar um agendamento já concluído pelo admin', async () => {
    const id = await inserirAgendamentoPassado(10);

    await marcarComoCompleto(id);

    await expect(reagendarComoAdmin(id, dataFutura(180))).rejects.toMatchObject({
      message: expect.stringContaining('agendamentos ativos'),
    });
  });

  it('rejeita remarcação pelo cliente a menos de 24h do horário atual', async () => {
    const id = await inserirAgendamentoEm(180);

    await expect(reagendarAgendamento(id, dataFutura(100))).rejects.toMatchObject({
      message: expect.stringContaining('24h'),
    });
  });

  it('marca como não compareceu depois do horário e registra histórico', async () => {
    const id = await inserirAgendamentoPassado(10);

    const resultado = await marcarComoNaoCompareceu(id);

    expect(resultado.status).toBe('nao_compareceu');

    const historico = await pool.query(
      `SELECT status_anterior, status_novo FROM historico_agendamentos WHERE agendamento_id = $1`,
      [id],
    );
    expect(historico.rows).toEqual([
      { status_anterior: 'agendado', status_novo: 'nao_compareceu' },
    ]);
  });

  it('não permite marcar não compareceu antes do horário', async () => {
    const agendamento = await criarAgendamento({
      clienteId,
      profissionalId,
      servicoId,
      dataHora: dataFutura(120),
    });

    await expect(marcarComoNaoCompareceu(agendamento.id)).rejects.toMatchObject({
      message: expect.stringContaining('depois do horário'),
    });
  });

  it('não repete histórico ao marcar não compareceu duas vezes', async () => {
    const id = await inserirAgendamentoPassado(10);

    await marcarComoNaoCompareceu(id);
    await marcarComoNaoCompareceu(id);

    const historico = await pool.query(
      `SELECT COUNT(*)::int AS total FROM historico_agendamentos WHERE agendamento_id = $1`,
      [id],
    );
    expect(historico.rows[0].total).toBe(1);
  });

  it('não permite marcar não compareceu em agendamento cancelado', async () => {
    const cancelado = await inserirAgendamentoPassado(20);
    await cancelarAgendamento(cancelado);

    await expect(marcarComoNaoCompareceu(cancelado)).rejects.toMatchObject({
      message: expect.stringContaining('cancelado'),
    });
  });

  it('permite corrigir entre concluído e não compareceu nos dois sentidos', async () => {
    const id = await inserirAgendamentoPassado(30);

    const concluido = await marcarComoCompleto(id);
    expect(concluido.status).toBe('completo');

    const naoCompareceu = await marcarComoNaoCompareceu(id);
    expect(naoCompareceu.status).toBe('nao_compareceu');

    const deNovoConcluido = await marcarComoCompleto(id);
    expect(deNovoConcluido.status).toBe('completo');

    const historico = await pool.query(
      `SELECT status_anterior, status_novo FROM historico_agendamentos
       WHERE agendamento_id = $1 ORDER BY id`,
      [id],
    );
    expect(historico.rows).toEqual([
      { status_anterior: 'agendado', status_novo: 'completo' },
      { status_anterior: 'completo', status_novo: 'nao_compareceu' },
      { status_anterior: 'nao_compareceu', status_novo: 'completo' },
    ]);
  });

  it('não permite cancelar agendamento já concluído ou não compareceu', async () => {
    const concluido = await inserirAgendamentoPassado(40);
    await marcarComoCompleto(concluido);
    await expect(cancelarAgendamento(concluido)).rejects.toMatchObject({
      message: expect.stringContaining('completo'),
    });

    const faltou = await inserirAgendamentoPassado(50);
    await marcarComoNaoCompareceu(faltou);
    await expect(cancelarAgendamento(faltou)).rejects.toMatchObject({
      message: expect.stringContaining('nao_compareceu'),
    });
  });

  it('conta como antigos só os finalizados fora da janela do histórico', async () => {
    const minutosPorDia = 24 * 60;
    const antes = await contarAgendamentosAntigos();

    async function inserirComStatus(
      diasAtras: number,
      deslocamentoMinutos: number,
      status: string,
      cancelamentoDiasAtras?: number,
    ): Promise<number> {
      const id = await inserirAgendamentoPassado(diasAtras * minutosPorDia + deslocamentoMinutos);
      await pool.query(`UPDATE agendamentos SET status = $2 WHERE id = $1`, [id, status]);
      if (cancelamentoDiasAtras !== undefined) {
        await pool.query(
          `INSERT INTO historico_agendamentos
           (agendamento_id, status_anterior, status_novo, alterado_em)
           VALUES ($1, 'agendado', 'cancelado', now() - make_interval(days => $2))`,
          [id, cancelamentoDiasAtras],
        );
      }
      return id;
    }

    await inserirComStatus(40, 10, 'completo'); // antigo: conta
    await inserirComStatus(40, 70, 'nao_compareceu'); // antigo: conta
    await inserirComStatus(40, 130, 'cancelado', 40); // cancelado há 40 dias: conta
    await inserirComStatus(10, 10, 'completo'); // dentro da janela: não conta
    await inserirComStatus(40, 190, 'agendado'); // ativo antigo: nunca conta
    await inserirComStatus(40, 250, 'cancelado', 2); // cancelado há 2 dias: não conta

    const depois = await contarAgendamentosAntigos();
    expect(depois.total - antes.total).toBe(3);
  });

  it('limpa apenas agendamentos finalizados antigos, preservando ativos e janela recente', async () => {
    const minutosPorDia = 24 * 60;
    const client = await pool.connect();

    try {
      await client.query('BEGIN');
      jest
        .spyOn(pool, 'query')
        .mockImplementation(((...args: unknown[]) =>
          (client.query as (...a: unknown[]) => unknown)(...args)) as typeof pool.query);

      async function inserirNoTx(
        diasAtras: number,
        deslocamentoMinutos: number,
        status: string,
        cancelamentoDiasAtras?: number,
      ): Promise<number> {
        const inicio = new Date(
          Date.now() - (diasAtras * minutosPorDia + deslocamentoMinutos) * 60_000,
        );
        const { rows } = await client.query(
          `INSERT INTO agendamentos
           (cliente_id, profissional_id, servico_id, data_hora, status, duracao_minutos, preco)
           VALUES ($1, $2, $3, $4, $5, 30, 50)
           RETURNING id`,
          [clienteId, profissionalId, servicoId, inicio, status],
        );
        const id = rows[0].id as number;
        if (cancelamentoDiasAtras !== undefined) {
          await client.query(
            `INSERT INTO historico_agendamentos
             (agendamento_id, status_anterior, status_novo, alterado_em)
             VALUES ($1, 'agendado', 'cancelado', now() - make_interval(days => $2))`,
            [id, cancelamentoDiasAtras],
          );
        }
        return id;
      }

      const antes = await contarAgendamentosAntigos();

      const completoAntigo = await inserirNoTx(45, 10, 'completo');
      const faltaAntiga = await inserirNoTx(45, 70, 'nao_compareceu');
      const canceladoAntigo = await inserirNoTx(45, 130, 'cancelado', 45);
      const completoRecente = await inserirNoTx(5, 10, 'completo');
      const ativoAntigo = await inserirNoTx(45, 190, 'agendado');
      const canceladoRecente = await inserirNoTx(45, 250, 'cancelado', 3);

      const { removidos } = await limparAgendamentosAntigos();
      expect(removidos).toBe(antes.total + 3);

      const { rows: restantes } = await client.query(
        `SELECT id FROM agendamentos WHERE id = ANY($1::int[]) ORDER BY id`,
        [
          [
            completoAntigo,
            faltaAntiga,
            canceladoAntigo,
            completoRecente,
            ativoAntigo,
            canceladoRecente,
          ],
        ],
      );

      expect(restantes.map((r) => r.id)).toEqual(
        [completoRecente, ativoAntigo, canceladoRecente].sort((a, b) => a - b),
      );
    } finally {
      jest.restoreAllMocks();
      await client.query('ROLLBACK');
      client.release();
    }
  });

  it('impede excluir agendamento pendente e remove apenas agendamentos finalizados', async () => {
    const idAtivo = await inserirAgendamentoEm(60 * 24 * 6);
    await pool.query(
      `INSERT INTO historico_agendamentos (agendamento_id, status_anterior, status_novo)
       VALUES ($1, NULL, 'agendado')`,
      [idAtivo],
    );

    await expect(excluirAgendamento(idAtivo)).rejects.toMatchObject({
      statusCode: 409,
      message: expect.stringContaining('Finalize o agendamento'),
    });
    const { rows: restanteAtivo } = await pool.query(
      `SELECT id, status FROM agendamentos WHERE id = $1`,
      [idAtivo],
    );
    expect(restanteAtivo).toEqual([{ id: idAtivo, status: 'agendado' }]);

    const { rows: histRestante } = await pool.query(
      `SELECT id FROM historico_agendamentos WHERE agendamento_id = $1`,
      [idAtivo],
    );
    expect(histRestante).toHaveLength(1);

    await pool.query(`UPDATE agendamentos SET status = 'completo' WHERE id = $1`, [idAtivo]);
    await expect(excluirAgendamento(idAtivo)).resolves.toEqual({ id: idAtivo });
    const { rows: historicoRemovido } = await pool.query(
      `SELECT id FROM historico_agendamentos WHERE agendamento_id = $1`,
      [idAtivo],
    );
    expect(historicoRemovido).toHaveLength(0);

    for (const status of ['cancelado', 'nao_compareceu']) {
      const idFinalizado = await inserirAgendamentoEm(-60 * 24 * 5);
      await pool.query(`UPDATE agendamentos SET status = $2 WHERE id = $1`, [idFinalizado, status]);
      await expect(excluirAgendamento(idFinalizado)).resolves.toEqual({ id: idFinalizado });
      const { rows: restante } = await pool.query(`SELECT id FROM agendamentos WHERE id = $1`, [
        idFinalizado,
      ]);
      expect(restante).toHaveLength(0);
    }

    await expect(excluirAgendamento(idAtivo)).rejects.toMatchObject({
      statusCode: 404,
      message: expect.stringContaining('não encontrado'),
    });
  });

  it('troca o serviço antes da confirmação e passa a usar duração e preço do novo serviço', async () => {
    const novoServicoId = await criarServicoExtra({ duracaoMinutos: 45, preco: 80 });
    const id = await inserirAgendamentoEm(60 * 24 * 7);

    const resultado = await alterarServicoDoAgendamento(id, novoServicoId);

    expect(resultado.servico_id).toBe(novoServicoId);
    expect(resultado.duracao_minutos).toBe(45);
    expect(Number(resultado.preco)).toBe(80);
    expect(resultado.status).toBe('agendado');
  });

  it('não permite trocar o serviço depois da confirmação', async () => {
    const novoServicoId = await criarServicoExtra({ duracaoMinutos: 30, preco: 60 });
    const id = await inserirAgendamentoEm(60 * 24 * 7);

    await marcarComoConfirmado(id);

    await expect(alterarServicoDoAgendamento(id, novoServicoId)).rejects.toMatchObject({
      message: expect.stringContaining('antes da confirmação'),
    });
  });

  it('confirma o agendamento uma única vez e registra no histórico', async () => {
    const id = await inserirAgendamentoEm(60 * 24 * 7);

    const primeira = await marcarComoConfirmado(id);
    const segunda = await marcarComoConfirmado(id);

    expect(primeira.status).toBe('confirmado');
    expect(segunda.status).toBe('confirmado');

    const historico = await pool.query(
      `SELECT status_anterior, status_novo FROM historico_agendamentos WHERE agendamento_id = $1`,
      [id],
    );
    expect(historico.rows).toEqual([{ status_anterior: 'agendado', status_novo: 'confirmado' }]);
  });

  it('não permite confirmar um agendamento cancelado', async () => {
    const id = await inserirAgendamentoEm(60 * 24 * 7);
    await cancelarAgendamento(id);

    await expect(marcarComoConfirmado(id)).rejects.toMatchObject({
      message: expect.stringContaining('cancelado'),
    });
  });

  it('recusa trocar para serviço que o profissional não atende ou que está desativado', async () => {
    const naoAtendido = await criarServicoExtra({
      duracaoMinutos: 30,
      preco: 50,
      vincular: false,
    });
    const desativado = await criarServicoExtra({ duracaoMinutos: 30, preco: 50, ativo: false });
    const id = await inserirAgendamentoEm(60 * 24 * 7);

    await expect(alterarServicoDoAgendamento(id, naoAtendido)).rejects.toMatchObject({
      message: expect.stringContaining('não atende'),
    });
    await expect(alterarServicoDoAgendamento(id, desativado)).rejects.toMatchObject({
      message: expect.stringContaining('desativado'),
    });
  });

  it('recusa trocar para um serviço mais longo que invade o próximo agendamento', async () => {
    const longo = await criarServicoExtra({ duracaoMinutos: 60, preco: 90 });
    const base = 60 * 24 * 8;
    const primeiro = await inserirAgendamentoEm(base);
    await inserirAgendamentoEm(base + 30);

    await expect(alterarServicoDoAgendamento(primeiro, longo)).rejects.toMatchObject({
      message: expect.stringContaining('mais longo'),
    });

    const { rows } = await pool.query(`SELECT servico_id FROM agendamentos WHERE id = $1`, [
      primeiro,
    ]);
    expect(rows[0].servico_id).toBe(servicoId);
  });

  it('atualiza observações e retorna 404 para agendamento inexistente', async () => {
    const id = await inserirAgendamentoEm(60 * 24 * 7);

    const atualizado = await atualizarObservacoes(id, 'Cliente prefere manhã');
    expect(atualizado.observacoes).toBe('Cliente prefere manhã');

    const limpo = await atualizarObservacoes(id, null);
    expect(limpo.observacoes).toBeNull();

    await expect(atualizarObservacoes(999999999, 'teste')).rejects.toMatchObject({
      name: 'AppError',
      statusCode: 404,
    });
  });

  it('lista agendamento ativo já passado só com incluirAtivosPassados', async () => {
    const id = await inserirAgendamentoPassado(60);

    const semFlag = await listarAgendamentos({ apenasFuturos: true });
    const comFlag = await listarAgendamentos({ apenasFuturos: true, incluirAtivosPassados: true });

    expect(semFlag.some((a) => a.id === id)).toBe(false);
    expect(comFlag.some((a) => a.id === id)).toBe(true);

    await marcarComoNaoCompareceu(id);
    const depois = await listarAgendamentos({ apenasFuturos: true, incluirAtivosPassados: true });
    expect(depois.some((a) => a.id === id)).toBe(false);
  });

  it('filtra histórico, buscaCliente e intervalo BRT em listarAgendamentos', async () => {
    const concluidoRecente = await inserirAgendamentoPassado(120);
    await marcarComoCompleto(concluidoRecente);

    const canceladoRecente = await inserirAgendamentoEm(60 * 48);
    await cancelarAgendamento(canceladoRecente);

    const futuroAtivo = await inserirAgendamentoEm(60 * 72);

    const historico = await listarAgendamentos({
      profissionalId,
      historico: true,
      buscaCliente: 'Cliente Jest',
    });
    const idsHistorico = historico.map((a) => a.id);

    expect(idsHistorico).toContain(concluidoRecente);
    expect(idsHistorico).toContain(canceladoRecente);
    expect(idsHistorico).not.toContain(futuroAtivo);

    // filtro por data em BRT: 00:30Z de 2020-02-11 ainda é 2020-02-10 em Brasília
    const {
      rows: [borda],
    } = await pool.query(
      `INSERT INTO agendamentos
       (cliente_id, profissional_id, servico_id, data_hora, status, duracao_minutos, preco)
       VALUES ($1, $2, $3, '2020-02-11T00:30:00.000Z', 'completo', 30, 50)
       RETURNING id`,
      [clienteId, profissionalId, servicoId],
    );

    const dia10 = await listarAgendamentos({
      profissionalId,
      dataInicio: criarDataBRT('2020-02-10'),
      dataFim: criarDataBRT('2020-02-10'),
    });
    const dia11 = await listarAgendamentos({
      profissionalId,
      dataInicio: criarDataBRT('2020-02-11'),
      dataFim: criarDataBRT('2020-02-11'),
    });

    expect(dia10.some((a) => a.id === borda.id)).toBe(true);
    expect(dia11.some((a) => a.id === borda.id)).toBe(false);
  });

  it('calcula receita apenas de agendamentos concluídos no período BRT, contando sem preço', async () => {
    const servicoCaroId = await criarServicoExtra({ duracaoMinutos: 30, preco: 120 });

    const registros = [
      // dentro de 2020-01-15 BRT (00:00 BRT) — completo com preço
      { servico: servicoId, data: '2020-01-15T03:00:00.000Z', status: 'completo', preco: 50 },
      // dentro de 2020-01-15 BRT (23:30 BRT = 02:30Z do dia 16) — completo sem preço
      { servico: servicoId, data: '2020-01-16T02:30:00.000Z', status: 'completo', preco: null },
      // dentro de 2020-01-15 BRT — outro serviço completo
      { servico: servicoCaroId, data: '2020-01-15T15:00:00.000Z', status: 'completo', preco: 120 },
      // fora do dia BRT (23:59 de 14/01 BRT = 02:59Z de 15/01) — não deve contar
      { servico: servicoCaroId, data: '2020-01-15T02:59:00.000Z', status: 'completo', preco: 999 },
      // status não concluídos no mesmo dia — não devem contar
      { servico: servicoId, data: '2020-01-15T16:00:00.000Z', status: 'agendado', preco: 200 },
      { servico: servicoId, data: '2020-01-15T17:00:00.000Z', status: 'cancelado', preco: 200 },
      {
        servico: servicoId,
        data: '2020-01-15T18:00:00.000Z',
        status: 'nao_compareceu',
        preco: 200,
      },
    ];

    for (const r of registros) {
      await pool.query(
        `INSERT INTO agendamentos
         (cliente_id, profissional_id, servico_id, data_hora, status, duracao_minutos, preco)
         VALUES ($1, $2, $3, $4, $5, 30, $6)`,
        [clienteId, profissionalId, r.servico, r.data, r.status, r.preco],
      );
    }

    const dia = criarDataBRT('2020-01-15');
    const receita = await calcularReceita({ dataInicio: dia, dataFim: dia });

    expect(receita.totalGeral).toBe(170);
    expect(receita.quantidadeSemPreco).toBe(1);
    expect(receita.porServico).toEqual([
      expect.objectContaining({
        servicoId: servicoCaroId,
        quantidade: 1,
        total: 120,
        quantidadeSemPreco: 0,
      }),
      expect.objectContaining({
        servicoId,
        quantidade: 2,
        total: 50,
        quantidadeSemPreco: 1,
      }),
    ]);
  });

  it('salva e atualiza meio de pagamento ao concluir, limpa ao marcar falta e agrupa na receita', async () => {
    const id = await inserirAgendamentoPassado(90);

    const concluido = await marcarComoCompleto(id, 'pix');
    expect(concluido.status).toBe('completo');
    expect(concluido.meio_pagamento).toBe('pix');

    const atualizado = await marcarComoCompleto(id, 'cartao');
    expect(atualizado.status).toBe('completo');
    expect(atualizado.meio_pagamento).toBe('cartao');

    const dataAgendamento = new Date(atualizado.data_hora);
    const receita = await calcularReceita({
      dataInicio: dataAgendamento,
      dataFim: dataAgendamento,
    });
    expect(receita.porMeioPagamento).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          meioPagamento: 'cartao',
          quantidade: 1,
        }),
      ]),
    );

    const falta = await marcarComoNaoCompareceu(id);
    expect(falta.status).toBe('nao_compareceu');
    expect(falta.meio_pagamento).toBeNull();
  });
});

function dataFutura(horasNoFuturo: number): Date {
  const data = new Date(Date.now() + horasNoFuturo * 60 * 60 * 1000);

  data.setMinutes(data.getMinutes() < 30 ? 0 : 30, 0, 0);

  const local = paraHorarioLocal(data);

  // garante folga de 2h antes da meia-noite BRT para serviços de 60 min + offset de 30 min
  if (local.getUTCHours() >= 22) {
    data.setTime(data.getTime() - 2 * 60 * 60_000);
  }

  return data;
}
