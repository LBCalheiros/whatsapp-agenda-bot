import { pool } from '@/infra/database';
import { calcularReceita, criarAgendamentoManual, listarAgendamentos } from '@/models/agendamento';
import { buscarOuCriarClientePorTelefone } from '@/models/cliente';

describe('models/agendamento: criação manual (integração)', () => {
  let profissionalId: number;
  let outroProfissionalId: number;
  let profissionalInativoId: number;
  let servicoId: number;
  let servicoInativoId: number;

  const TELEFONES = ['5511900000071', '551190000072', '5511990000072', '5511900000073'];

  function emHoras(horas: number): Date {
    const data = new Date(Date.now() + horas * 60 * 60 * 1000);
    data.setSeconds(0, 0);
    return data;
  }

  beforeAll(async () => {
    profissionalId = (
      await pool.query(
        `INSERT INTO profissionais (nome, ativo) VALUES ('Manual Jest', true) RETURNING id`,
      )
    ).rows[0].id;

    outroProfissionalId = (
      await pool.query(
        `INSERT INTO profissionais (nome, ativo) VALUES ('Manual Jest sem vínculo', true) RETURNING id`,
      )
    ).rows[0].id;

    profissionalInativoId = (
      await pool.query(
        `INSERT INTO profissionais (nome, ativo) VALUES ('Manual Jest inativo', false) RETURNING id`,
      )
    ).rows[0].id;

    servicoId = (
      await pool.query(
        `INSERT INTO servicos (nome, duracao_minutos, preco, ativo)
         VALUES ('Serviço Manual Jest', 30, 70, true) RETURNING id`,
      )
    ).rows[0].id;

    servicoInativoId = (
      await pool.query(
        `INSERT INTO servicos (nome, duracao_minutos, ativo)
         VALUES ('Serviço Manual inativo Jest', 30, false) RETURNING id`,
      )
    ).rows[0].id;

    for (const sid of [servicoId, servicoInativoId]) {
      await pool.query(
        `INSERT INTO profissional_servicos (profissional_id, servico_id) VALUES ($1, $2)`,
        [profissionalId, sid],
      );
    }
    await pool.query(
      `INSERT INTO profissional_servicos (profissional_id, servico_id) VALUES ($1, $2)`,
      [profissionalInativoId, servicoId],
    );
    // sem regras de disponibilidade de propósito: o manual não depende delas
  });

  afterEach(async () => {
    await pool.query(`DELETE FROM agendamentos WHERE profissional_id = $1`, [profissionalId]);
  });

  afterAll(async () => {
    await pool.query(`DELETE FROM agendamentos WHERE profissional_id = ANY($1::int[])`, [
      [profissionalId, outroProfissionalId, profissionalInativoId],
    ]);
    await pool.query(`DELETE FROM clientes WHERE telefone = ANY($1::text[])`, [
      [...TELEFONES, '5511988887777', '551188887777'],
    ]);
    await pool.query(`DELETE FROM profissional_servicos WHERE profissional_id = ANY($1::int[])`, [
      [profissionalId, outroProfissionalId, profissionalInativoId],
    ]);
    await pool.query(`DELETE FROM servicos WHERE id = ANY($1::int[])`, [
      [servicoId, servicoInativoId],
    ]);
    await pool.query(`DELETE FROM profissionais WHERE id = ANY($1::int[])`, [
      [profissionalId, outroProfissionalId, profissionalInativoId],
    ]);
    await pool.end();
  });

  it('cria o agendamento com cliente no formato do WhatsApp, sem exigir expediente', async () => {
    const dataHora = emHoras(1);

    const agendamento = await criarAgendamentoManual({
      telefone: '(11) 90000-0071',
      nomeCliente: 'Maria Manual',
      profissionalId,
      servicoId,
      dataHora,
      observacoes: '  traz o filho  ',
    });

    expect(agendamento.status).toBe('agendado');
    expect(agendamento.duracao_minutos).toBe(30);
    expect(Number(agendamento.preco)).toBe(70);
    expect(agendamento.observacoes).toBe('traz o filho');

    const { rows } = await pool.query(`SELECT telefone, nome FROM clientes WHERE id = $1`, [
      agendamento.cliente_id,
    ]);
    expect(rows[0]).toEqual({ telefone: '5511900000071', nome: 'Maria Manual' });
  });

  it('reusa o cliente que já veio pelo bot e não sobrescreve o nome', async () => {
    const existente = await buscarOuCriarClientePorTelefone('5511900000073');
    await pool.query(`UPDATE clientes SET nome = 'Nome do bot' WHERE id = $1`, [existente.id]);

    const agendamento = await criarAgendamentoManual({
      telefone: '+55 (11) 90000-0073',
      nomeCliente: 'Outro nome',
      profissionalId,
      servicoId,
      dataHora: emHoras(2),
    });

    expect(agendamento.cliente_id).toBe(existente.id);

    const { rows } = await pool.query(`SELECT nome FROM clientes WHERE id = $1`, [existente.id]);
    expect(rows[0].nome).toBe('Nome do bot');
  });

  it('reconhece o mesmo celular com e sem o 9º dígito como um cliente só', async () => {
    // o bot recebeu o número sem o 9 (12 dígitos)
    const doBot = await buscarOuCriarClientePorTelefone('551190000072');

    const agendamento = await criarAgendamentoManual({
      telefone: '11 99000-0072',
      profissionalId,
      servicoId,
      dataHora: emHoras(3),
    });

    expect(agendamento.cliente_id).toBe(doBot.id);

    const { rows } = await pool.query(
      `SELECT count(*)::int AS total FROM clientes WHERE telefone IN ('551190000072', '5511990000072')`,
    );
    expect(rows[0].total).toBe(1);
  });

  it('recusa telefone inválido sem criar nada', async () => {
    await expect(
      criarAgendamentoManual({
        telefone: '123',
        profissionalId,
        servicoId,
        dataHora: emHoras(4),
      }),
    ).rejects.toMatchObject({ message: expect.stringContaining('Telefone inválido') });

    const { rows: agendamentos } = await pool.query(
      `SELECT 1 FROM agendamentos WHERE profissional_id = $1`,
      [profissionalId],
    );
    expect(agendamentos).toHaveLength(0);

    const { rows: clientes } = await pool.query(
      `SELECT 1 FROM clientes WHERE telefone IN ('123', '55123')`,
    );
    expect(clientes).toHaveLength(0);
  });

  it('recusa data inválida', async () => {
    await expect(
      criarAgendamentoManual({
        telefone: '11900000071',
        profissionalId,
        servicoId,
        dataHora: new Date('data-invalida'),
      }),
    ).rejects.toMatchObject({ message: expect.stringContaining('Data e hora inválidas') });
  });

  it('permite horário no passado salvando automaticamente como completo, no histórico e nos rendimentos', async () => {
    const dataHora = emHoras(-2);

    const agendamento = await criarAgendamentoManual({
      telefone: '11900000071',
      nomeCliente: 'Cliente Passado',
      profissionalId,
      servicoId,
      dataHora,
      observacoes: 'lançamento retroativo',
    });

    expect(agendamento.status).toBe('completo');
    expect(agendamento.duracao_minutos).toBe(30);
    expect(Number(agendamento.preco)).toBe(70);
    expect(agendamento.observacoes).toBe('lançamento retroativo');

    const historico = await listarAgendamentos({ historico: true, profissionalId });
    expect(historico.some((a) => a.id === agendamento.id && a.status === 'completo')).toBe(true);

    const futuros = await listarAgendamentos({
      apenasFuturos: true,
      incluirAtivosPassados: true,
      profissionalId,
    });
    expect(futuros.some((a) => a.id === agendamento.id)).toBe(false);

    const receita = await calcularReceita({
      dataInicio: new Date(dataHora.getTime() - 24 * 60 * 60 * 1000),
      dataFim: new Date(dataHora.getTime() + 24 * 60 * 60 * 1000),
    });
    const itemServico = receita.porServico.find((s) => s.servicoId === servicoId);
    expect(itemServico).toMatchObject({
      servicoId,
      quantidade: 1,
      total: 70,
    });
  });

  it('no passado rejeita conflito com agendamento ativo pendente, mas não conflita com outro já completo', async () => {
    const dataHora = emHoras(-3);

    const primeiro = await criarAgendamentoManual({
      telefone: '11900000071',
      profissionalId,
      servicoId,
      dataHora,
    });
    expect(primeiro.status).toBe('completo');

    // Como o primeiro já foi salvo como 'completo', outro lançamento no mesmo horário não conflita
    const segundo = await criarAgendamentoManual({
      telefone: '11900000073',
      profissionalId,
      servicoId,
      dataHora,
    });
    expect(segundo.status).toBe('completo');

    // Se houver um agendamento ativo (pendente) no passado, o conflito continua sendo rejeitado
    const dataHoraAtivo = emHoras(-4);
    const clienteAtivo = await buscarOuCriarClientePorTelefone('5511900000071');
    await pool.query(
      `INSERT INTO agendamentos
       (cliente_id, profissional_id, servico_id, data_hora, status, duracao_minutos, intervalo_minutos, preco)
       VALUES ($1, $2, $3, $4, 'agendado', 30, 0, 70)`,
      [clienteAtivo.id, profissionalId, servicoId, dataHoraAtivo],
    );

    await expect(
      criarAgendamentoManual({
        telefone: '11900000073',
        profissionalId,
        servicoId,
        dataHora: dataHoraAtivo,
      }),
    ).rejects.toMatchObject({ message: expect.stringContaining('conflito') });
  });

  it('recusa sobreposição com outro agendamento ativo do profissional', async () => {
    const dataHora = emHoras(5);

    await criarAgendamentoManual({ telefone: '11900000071', profissionalId, servicoId, dataHora });

    await expect(
      criarAgendamentoManual({
        telefone: '11900000073',
        profissionalId,
        servicoId,
        dataHora: new Date(dataHora.getTime() + 10 * 60_000),
      }),
    ).rejects.toMatchObject({ message: expect.stringContaining('conflito') });
  });

  it('libera o horário depois de cancelar o agendamento', async () => {
    const dataHora = emHoras(6);

    const primeiro = await criarAgendamentoManual({
      telefone: '11900000071',
      profissionalId,
      servicoId,
      dataHora,
    });
    await pool.query(`UPDATE agendamentos SET status = 'cancelado' WHERE id = $1`, [primeiro.id]);

    await expect(
      criarAgendamentoManual({ telefone: '11900000073', profissionalId, servicoId, dataHora }),
    ).resolves.toMatchObject({ status: 'agendado' });
  });

  it('recusa profissional inativo, que não atende o serviço e serviço desativado', async () => {
    await expect(
      criarAgendamentoManual({
        telefone: '11900000071',
        profissionalId: profissionalInativoId,
        servicoId,
        dataHora: emHoras(7),
      }),
    ).rejects.toMatchObject({ message: expect.stringContaining('profissional está desativado') });

    await expect(
      criarAgendamentoManual({
        telefone: '11900000071',
        profissionalId: outroProfissionalId,
        servicoId,
        dataHora: emHoras(7),
      }),
    ).rejects.toMatchObject({ message: expect.stringContaining('não atende') });

    await expect(
      criarAgendamentoManual({
        telefone: '11900000071',
        profissionalId,
        servicoId: servicoInativoId,
        dataHora: emHoras(7),
      }),
    ).rejects.toMatchObject({ message: expect.stringContaining('desativado') });
  });

  it('não permite dois agendamentos manuais concorrentes no mesmo horário', async () => {
    const dataHora = emHoras(9);

    const resultados = await Promise.allSettled([
      criarAgendamentoManual({ telefone: '11900000071', profissionalId, servicoId, dataHora }),
      criarAgendamentoManual({ telefone: '11900000073', profissionalId, servicoId, dataHora }),
    ]);

    const sucessos = resultados.filter((r) => r.status === 'fulfilled');
    const erros = resultados.filter((r) => r.status === 'rejected');

    expect(sucessos).toHaveLength(1);
    expect(erros).toHaveLength(1);
    expect(erros[0].reason).toMatchObject({
      name: 'AppError',
      message: expect.stringContaining('conflito'),
    });
  });

  it('não cria cliente quando a regra falha', async () => {
    await expect(
      criarAgendamentoManual({
        telefone: '11 98888-7777',
        profissionalId: outroProfissionalId,
        servicoId,
        dataHora: emHoras(8),
      }),
    ).rejects.toMatchObject({
      name: 'AppError',
      message: expect.stringContaining('não atende'),
    });

    const { rows } = await pool.query(
      `SELECT 1 FROM clientes WHERE telefone IN ('5511988887777', '551188887777')`,
    );
    expect(rows).toHaveLength(0);
  });

  describe('ignorarIntervalo no agendamento manual', () => {
    let servicoComIntervaloId: number;
    let servicoSemIntervaloId: number;

    beforeAll(async () => {
      servicoComIntervaloId = (
        await pool.query(
          `INSERT INTO servicos (nome, duracao_minutos, intervalo_minutos, preco, ativo)
           VALUES ('Serviço 60m + 30m Intervalo Jest', 60, 30, 100, true) RETURNING id`,
        )
      ).rows[0].id;

      servicoSemIntervaloId = (
        await pool.query(
          `INSERT INTO servicos (nome, duracao_minutos, intervalo_minutos, preco, ativo)
           VALUES ('Serviço 60m Sem Intervalo Jest', 60, 0, 100, true) RETURNING id`,
        )
      ).rows[0].id;

      await pool.query(
        `INSERT INTO profissional_servicos (profissional_id, servico_id) VALUES ($1, $2), ($1, $3)`,
        [profissionalId, servicoComIntervaloId, servicoSemIntervaloId],
      );
    });

    afterAll(async () => {
      await pool.query(`DELETE FROM agendamentos WHERE servico_id = ANY($1::int[])`, [
        [servicoComIntervaloId, servicoSemIntervaloId],
      ]);
      await pool.query(`DELETE FROM profissional_servicos WHERE servico_id = ANY($1::int[])`, [
        [servicoComIntervaloId, servicoSemIntervaloId],
      ]);
      await pool.query(`DELETE FROM servicos WHERE id = ANY($1::int[])`, [
        [servicoComIntervaloId, servicoSemIntervaloId],
      ]);
    });

    it('por padrão bloqueia horário colado na margem de intervalo e permite quando ignorarIntervalo=true', async () => {
      const base = emHoras(12);
      const logoApos = new Date(base.getTime() + 60 * 60_000);
      const logoAntes = new Date(base.getTime() - 60 * 60_000);

      await criarAgendamentoManual({
        telefone: '11900000071',
        profissionalId,
        servicoId: servicoComIntervaloId,
        dataHora: base,
      });

      // Sem ignorarIntervalo, nem mesmo um serviço com intervalo 0 pode colar logo após ou logo antes
      await expect(
        criarAgendamentoManual({
          telefone: '11900000073',
          profissionalId,
          servicoId: servicoSemIntervaloId,
          dataHora: logoApos,
        }),
      ).rejects.toMatchObject({ statusCode: 400, message: expect.stringContaining('conflito') });

      await expect(
        criarAgendamentoManual({
          telefone: '11900000073',
          profissionalId,
          servicoId: servicoSemIntervaloId,
          dataHora: logoAntes,
        }),
      ).rejects.toMatchObject({ statusCode: 400, message: expect.stringContaining('conflito') });

      // Com ignorarIntervalo=true, permite colar tanto após quanto antes e preserva intervalo_minutos no snapshot
      const criadoApos = await criarAgendamentoManual({
        telefone: '11900000073',
        profissionalId,
        servicoId: servicoComIntervaloId,
        dataHora: logoApos,
        ignorarIntervalo: true,
      });
      expect(criadoApos.status).toBe('agendado');
      expect(criadoApos.intervalo_minutos).toBe(30);

      const criadoAntes = await criarAgendamentoManual({
        telefone: '11900000072',
        profissionalId,
        servicoId: servicoSemIntervaloId,
        dataHora: logoAntes,
        ignorarIntervalo: true,
      });
      expect(criadoAntes.status).toBe('agendado');
    });

    it('permite colar quando apenas o serviço candidato tem intervalo e continua bloqueando sobreposição de duração', async () => {
      const base = emHoras(18);
      // Existente sem intervalo: [base, base+60m]
      await criarAgendamentoManual({
        telefone: '11900000071',
        profissionalId,
        servicoId: servicoSemIntervaloId,
        dataHora: base,
      });

      // Candidato com intervalo de 30 min colado logo após falharia sem ignorarIntervalo, mas passa com ignorarIntervalo=true
      const logoApos = new Date(base.getTime() + 60 * 60_000);
      await expect(
        criarAgendamentoManual({
          telefone: '11900000073',
          profissionalId,
          servicoId: servicoComIntervaloId,
          dataHora: logoApos,
        }),
      ).rejects.toMatchObject({ statusCode: 400 });

      const criadoApos = await criarAgendamentoManual({
        telefone: '11900000073',
        profissionalId,
        servicoId: servicoComIntervaloId,
        dataHora: logoApos,
        ignorarIntervalo: true,
      });
      expect(criadoApos.status).toBe('agendado');

      // Sobreposição real de duração deve continuar bloqueada mesmo com ignorarIntervalo=true
      await expect(
        criarAgendamentoManual({
          telefone: '11900000072',
          profissionalId,
          servicoId: servicoComIntervaloId,
          dataHora: new Date(base.getTime() + 30 * 60_000),
          ignorarIntervalo: true,
        }),
      ).rejects.toMatchObject({ statusCode: 400, message: expect.stringContaining('conflito') });

      await expect(
        criarAgendamentoManual({
          telefone: '11900000072',
          profissionalId,
          servicoId: servicoComIntervaloId,
          dataHora: new Date(base.getTime() - 30 * 60_000),
          ignorarIntervalo: true,
        }),
      ).rejects.toMatchObject({ statusCode: 400, message: expect.stringContaining('conflito') });
    });
  });
});
