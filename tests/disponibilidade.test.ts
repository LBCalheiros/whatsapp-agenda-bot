import { pool } from '@/infra/database';
import {
  criarDataBRT,
  formatarDataYYYYMMDD,
  paraHorarioLocal,
  paraInstanteReal,
} from '@/infra/data';
import { criarAgendamento, criarAgendamentoManual } from '@/models/agendamento';
import { atualizarServico, criarServico } from '@/models/servico';
import {
  consultarDatasDisponiveisParaProfissional,
  consultarDatasDisponiveisParaServico,
  consultarHorariosDisponiveis,
  consultarHorariosDisponiveisParaServico,
  consultarProximosHorariosParaServico,
  criarBloqueio,
  criarRegraDisponibilidade,
  listarBloqueios,
  listarRegras,
  obterProfissionalDisponivel,
  removerBloqueio,
  removerRegraDisponibilidade,
  upsertRegraDisponibilidade,
  validarHorarioDisponivel,
} from '@/models/disponibilidade';

function horarioBRT(diaBase: Date, hora: number, minuto: number): Date {
  const local = paraHorarioLocal(diaBase);
  local.setUTCHours(hora, minuto, 0, 0);
  return paraInstanteReal(local);
}

describe('models/disponibilidade (integração)', () => {
  let prof1Id: number;
  let prof2Id: number;
  let profInativoId: number;
  let servicoId: number;
  let clienteId: number;

  // 10 dias no futuro em BRT: longe da antecedência mínima padrão
  const diaFuturoStr = formatarDataYYYYMMDD(new Date(Date.now() + 10 * 24 * 60 * 60 * 1000));
  const diaFuturo = criarDataBRT(diaFuturoStr);
  const diaSemanaFuturo = paraHorarioLocal(diaFuturo).getUTCDay();

  beforeAll(async () => {
    prof1Id = (
      await pool.query(
        `INSERT INTO profissionais (nome, ativo, antecedencia_minima_horas)
         VALUES ('Disp Prof 1 Jest', true, 2) RETURNING id`,
      )
    ).rows[0].id;

    prof2Id = (
      await pool.query(
        `INSERT INTO profissionais (nome, ativo, antecedencia_minima_horas)
         VALUES ('Disp Prof 2 Jest', true, 2) RETURNING id`,
      )
    ).rows[0].id;

    profInativoId = (
      await pool.query(
        `INSERT INTO profissionais (nome, ativo, antecedencia_minima_horas)
         VALUES ('Disp Prof Inativo Jest', false, 2) RETURNING id`,
      )
    ).rows[0].id;

    servicoId = (
      await pool.query(
        `INSERT INTO servicos (nome, duracao_minutos, preco, ativo)
         VALUES ('Serviço Disp Jest', 30, 50, true) RETURNING id`,
      )
    ).rows[0].id;

    for (const pid of [prof1Id, prof2Id, profInativoId]) {
      await pool.query(
        `INSERT INTO profissional_servicos (profissional_id, servico_id) VALUES ($1, $2)`,
        [pid, servicoId],
      );
    }

    clienteId = (
      await pool.query(
        `INSERT INTO clientes (telefone, nome)
         VALUES ('5511900000101', 'Cliente Disp Jest') RETURNING id`,
      )
    ).rows[0].id;
  });

  afterEach(async () => {
    const ids = [prof1Id, prof2Id, profInativoId];
    await pool.query(`DELETE FROM agendamentos WHERE profissional_id = ANY($1::int[])`, [ids]);
    await pool.query(`DELETE FROM indisponibilidades WHERE profissional_id = ANY($1::int[])`, [
      ids,
    ]);
    await pool.query(`DELETE FROM regras_disponibilidade WHERE profissional_id = ANY($1::int[])`, [
      ids,
    ]);
    await pool.query(
      `UPDATE profissionais SET antecedencia_minima_horas = 2 WHERE id = ANY($1::int[])`,
      [ids],
    );
  });

  afterAll(async () => {
    const ids = [prof1Id, prof2Id, profInativoId];
    await pool.query(`DELETE FROM agendamentos WHERE profissional_id = ANY($1::int[])`, [ids]);
    await pool.query(`DELETE FROM indisponibilidades WHERE profissional_id = ANY($1::int[])`, [
      ids,
    ]);
    await pool.query(`DELETE FROM regras_disponibilidade WHERE profissional_id = ANY($1::int[])`, [
      ids,
    ]);
    await pool.query(`DELETE FROM profissional_servicos WHERE profissional_id = ANY($1::int[])`, [
      ids,
    ]);
    await pool.query(`DELETE FROM clientes WHERE id = $1`, [clienteId]);
    await pool.query(`DELETE FROM servicos WHERE id = $1`, [servicoId]);
    await pool.query(`DELETE FROM profissionais WHERE id = ANY($1::int[])`, [ids]);
    await pool.end();
  });

  it('valida regras de disponibilidade e faz upsert/remoção por dia da semana', async () => {
    await expect(
      criarRegraDisponibilidade({
        profissionalId: prof1Id,
        diaSemana: 7,
        horarioInicio: '09:00',
        horarioFim: '12:00',
      }),
    ).rejects.toMatchObject({ message: expect.stringContaining('Dia da semana inválido') });

    await expect(
      upsertRegraDisponibilidade({
        profissionalId: prof1Id,
        diaSemana: 1,
        horarioInicio: '12:00',
        horarioFim: '09:00',
      }),
    ).rejects.toMatchObject({ message: expect.stringContaining('antes do horário final') });

    await upsertRegraDisponibilidade({
      profissionalId: prof1Id,
      diaSemana: 1,
      horarioInicio: '09:00',
      horarioFim: '12:00',
    });
    await upsertRegraDisponibilidade({
      profissionalId: prof1Id,
      diaSemana: 1,
      horarioInicio: '10:00',
      horarioFim: '14:00',
    });

    const regras = await listarRegras(prof1Id);
    expect(regras).toHaveLength(1);
    expect(regras[0].horario_inicio).toContain('10:00');
    expect(regras[0].horario_fim).toContain('14:00');

    await removerRegraDisponibilidade(prof1Id, 1);
    expect(await listarRegras(prof1Id)).toHaveLength(0);
  });

  it('cria, lista apenas futuros e isola remoção de bloqueios por profissional', async () => {
    const agora = Date.now();
    await expect(
      criarBloqueio({
        profissionalId: prof1Id,
        inicio: new Date(agora + 60_000),
        fim: new Date(agora + 60_000),
      }),
    ).rejects.toMatchObject({ message: expect.stringContaining('antes do fim') });

    await criarBloqueio({
      profissionalId: prof1Id,
      inicio: new Date(agora - 120 * 60_000),
      fim: new Date(agora - 60 * 60_000),
      motivo: 'Bloqueio passado',
    });

    const futuro = await criarBloqueio({
      profissionalId: prof1Id,
      inicio: horarioBRT(diaFuturo, 10, 0),
      fim: horarioBRT(diaFuturo, 11, 0),
      motivo: 'Consulta médica',
    });

    const listados = await listarBloqueios(prof1Id);
    expect(listados).toHaveLength(1);
    expect(listados[0].id).toBe(futuro.id);

    // prof2 não pode remover bloqueio do prof1
    await expect(removerBloqueio(futuro.id, prof2Id)).rejects.toMatchObject({
      statusCode: 404,
      message: expect.stringContaining('não encontrado'),
    });

    await removerBloqueio(futuro.id, prof1Id);
    expect(await listarBloqueios(prof1Id)).toHaveLength(0);
  });

  it('gera slots respeitando expediente, duração do serviço e ausência de regra', async () => {
    expect(await consultarHorariosDisponiveis(prof1Id, diaFuturo, 30)).toEqual([]);

    await upsertRegraDisponibilidade({
      profissionalId: prof1Id,
      diaSemana: diaSemanaFuturo,
      horarioInicio: '09:00',
      horarioFim: '19:00',
    });

    // serviço de 60 min em 09:00-19:00 -> grade de 30 em 30 min de 09:00 até 18:00 (18:00 + 60 min = 19:00)
    const horarios60 = await consultarHorariosDisponiveis(prof1Id, diaFuturo, 60);
    expect(horarios60).toEqual([
      horarioBRT(diaFuturo, 9, 0),
      horarioBRT(diaFuturo, 9, 30),
      horarioBRT(diaFuturo, 10, 0),
      horarioBRT(diaFuturo, 10, 30),
      horarioBRT(diaFuturo, 11, 0),
      horarioBRT(diaFuturo, 11, 30),
      horarioBRT(diaFuturo, 12, 0),
      horarioBRT(diaFuturo, 12, 30),
      horarioBRT(diaFuturo, 13, 0),
      horarioBRT(diaFuturo, 13, 30),
      horarioBRT(diaFuturo, 14, 0),
      horarioBRT(diaFuturo, 14, 30),
      horarioBRT(diaFuturo, 15, 0),
      horarioBRT(diaFuturo, 15, 30),
      horarioBRT(diaFuturo, 16, 0),
      horarioBRT(diaFuturo, 16, 30),
      horarioBRT(diaFuturo, 17, 0),
      horarioBRT(diaFuturo, 17, 30),
      horarioBRT(diaFuturo, 18, 0),
    ]);

    // serviço de 45 min em 09:00-19:00 -> grade de 30 em 30 min, último slot válido é 18:00 (18:30 + 45 min estouraria 19:00)
    const horarios45 = await consultarHorariosDisponiveis(prof1Id, diaFuturo, 45);
    expect(horarios45[0]).toEqual(horarioBRT(diaFuturo, 9, 0));
    expect(horarios45[1]).toEqual(horarioBRT(diaFuturo, 9, 30));
    expect(horarios45[horarios45.length - 1]).toEqual(horarioBRT(diaFuturo, 18, 0));
  });

  it('percorre grade de 30 em 30 min para serviço de 180 min após agendamento de 90 min às 09:00', async () => {
    await upsertRegraDisponibilidade({
      profissionalId: prof1Id,
      diaSemana: diaSemanaFuturo,
      horarioInicio: '09:00',
      horarioFim: '19:00',
    });

    await pool.query(
      `INSERT INTO agendamentos
       (cliente_id, profissional_id, servico_id, data_hora, status, duracao_minutos, preco)
       VALUES ($1, $2, $3, $4, 'confirmado', 90, 90)`,
      [clienteId, prof1Id, servicoId, horarioBRT(diaFuturo, 9, 0)],
    );

    const esperados = [
      horarioBRT(diaFuturo, 10, 30),
      horarioBRT(diaFuturo, 11, 0),
      horarioBRT(diaFuturo, 11, 30),
      horarioBRT(diaFuturo, 12, 0),
      horarioBRT(diaFuturo, 12, 30),
      horarioBRT(diaFuturo, 13, 0),
      horarioBRT(diaFuturo, 13, 30),
      horarioBRT(diaFuturo, 14, 0),
      horarioBRT(diaFuturo, 14, 30),
      horarioBRT(diaFuturo, 15, 0),
      horarioBRT(diaFuturo, 15, 30),
      horarioBRT(diaFuturo, 16, 0),
    ];

    const horarios180 = await consultarHorariosDisponiveis(prof1Id, diaFuturo, 180);
    expect(horarios180).toEqual(esperados);

    const horariosServico180 = await consultarHorariosDisponiveisParaServico(
      servicoId,
      diaFuturo,
      180,
    );
    expect(horariosServico180).toEqual(esperados);
  });

  it('intervalo_minutos do serviço cria pausa pós-atendimento sem alterar a grade de 30 min', async () => {
    await upsertRegraDisponibilidade({
      profissionalId: prof1Id,
      diaSemana: diaSemanaFuturo,
      horarioInicio: '09:00',
      horarioFim: '19:00',
    });

    await pool.query(`UPDATE servicos SET intervalo_minutos = 15 WHERE id = $1`, [servicoId]);

    for (const hora of [9, 12]) {
      await pool.query(
        `INSERT INTO agendamentos
         (cliente_id, profissional_id, servico_id, data_hora, status, duracao_minutos, intervalo_minutos, preco)
         VALUES ($1, $2, $3, $4, 'agendado', 60, 15, 60)`,
        [clienteId, prof1Id, servicoId, horarioBRT(diaFuturo, hora, 0)],
      );
    }

    const entreAgendamentos = (horarios: Date[]) =>
      horarios.filter((h) => h >= horarioBRT(diaFuturo, 9, 0) && h < horarioBRT(diaFuturo, 13, 30));

    // 09:00-10:00 (+15 min pausa = 10:15) e 12:00-13:00 (+15 min pausa = 13:15):
    // com pausa de 15 min do serviço consultado (30 min + 15 min), só sobram 10:30 e 11:00
    // (10:00 colide com a pausa do 09:00; 11:30 termina 12:00 mas precisa de 15 min até 12:00)
    const comFolga = await consultarHorariosDisponiveis(prof1Id, diaFuturo, 30, undefined, {
      intervaloMinutos: 15,
    });
    expect(entreAgendamentos(comFolga)).toEqual([
      horarioBRT(diaFuturo, 10, 30),
      horarioBRT(diaFuturo, 11, 0),
    ]);
    expect(comFolga).toContainEqual(horarioBRT(diaFuturo, 13, 30));
    expect(comFolga).not.toContainEqual(horarioBRT(diaFuturo, 13, 0));

    // mesma regra na consulta em lote usada pelo bot (lendo servicos.intervalo_minutos)
    const porServico = await consultarHorariosDisponiveisParaServico(servicoId, diaFuturo, 30);
    expect(entreAgendamentos(porServico)).toEqual(entreAgendamentos(comFolga));
    const datas = await consultarDatasDisponiveisParaServico(
      servicoId,
      30,
      diaFuturoStr,
      diaFuturoStr,
    );
    expect(datas).toEqual([diaFuturoStr]);

    // sem pausa (padrão 0) nos agendamentos existentes e no serviço consultado, os horários colados voltam
    await pool.query(`UPDATE servicos SET intervalo_minutos = 0 WHERE id = $1`, [servicoId]);
    await pool.query(`UPDATE agendamentos SET intervalo_minutos = 0 WHERE servico_id = $1`, [
      servicoId,
    ]);
    const semFolga = await consultarHorariosDisponiveis(prof1Id, diaFuturo, 30);
    expect(entreAgendamentos(semFolga)).toEqual([
      horarioBRT(diaFuturo, 10, 0),
      horarioBRT(diaFuturo, 10, 30),
      horarioBRT(diaFuturo, 11, 0),
      horarioBRT(diaFuturo, 11, 30),
      horarioBRT(diaFuturo, 13, 0),
    ]);
  });

  it('filtra agendamentos ativos e bloqueios, libera cancelados/concluídos e suporta agendamentoIdIgnorado', async () => {
    await upsertRegraDisponibilidade({
      profissionalId: prof1Id,
      diaSemana: diaSemanaFuturo,
      horarioInicio: '09:00',
      horarioFim: '12:00',
    });

    // agendamento ativo de 60 min às 09:30 -> bloqueia 09:30 e 10:00 (para serviço de 30 min)
    const {
      rows: [ativo],
    } = await pool.query(
      `INSERT INTO agendamentos
       (cliente_id, profissional_id, servico_id, data_hora, status, duracao_minutos, preco)
       VALUES ($1, $2, $3, $4, 'confirmado', 60, 50) RETURNING id`,
      [clienteId, prof1Id, servicoId, horarioBRT(diaFuturo, 9, 30)],
    );

    // agendamento cancelado às 10:30 -> NÃO deve bloquear
    await pool.query(
      `INSERT INTO agendamentos
       (cliente_id, profissional_id, servico_id, data_hora, status, duracao_minutos, preco)
       VALUES ($1, $2, $3, $4, 'cancelado', 30, 50)`,
      [clienteId, prof1Id, servicoId, horarioBRT(diaFuturo, 10, 30)],
    );

    // bloqueio parcial 11:15–11:45 -> bloqueia 11:00 (termina 11:30) e 11:30 (começa 11:30)
    await criarBloqueio({
      profissionalId: prof1Id,
      inicio: horarioBRT(diaFuturo, 11, 15),
      fim: horarioBRT(diaFuturo, 11, 45),
    });

    const disponiveis = await consultarHorariosDisponiveis(prof1Id, diaFuturo, 30);
    expect(disponiveis).toEqual([horarioBRT(diaFuturo, 9, 0), horarioBRT(diaFuturo, 10, 30)]);

    // ignorando o agendamento ativo (caso de reagendamento), 09:30 e 10:00 voltam a ficar livres
    const comIgnorado = await consultarHorariosDisponiveis(prof1Id, diaFuturo, 30, ativo.id);
    expect(comIgnorado).toEqual([
      horarioBRT(diaFuturo, 9, 0),
      horarioBRT(diaFuturo, 9, 30),
      horarioBRT(diaFuturo, 10, 0),
      horarioBRT(diaFuturo, 10, 30),
    ]);

    await expect(
      validarHorarioDisponivel(prof1Id, horarioBRT(diaFuturo, 9, 30), 30),
    ).rejects.toMatchObject({ message: expect.stringContaining('indisponível') });
    await expect(
      validarHorarioDisponivel(prof1Id, horarioBRT(diaFuturo, 9, 30), 30, ativo.id),
    ).resolves.toBeUndefined();
  });

  it('respeita antecedência mínima do profissional na geração de slots', async () => {
    const hojeLocal = paraHorarioLocal(new Date());
    const diaHoje = hojeLocal.getUTCDay();

    await pool.query(`UPDATE profissionais SET antecedencia_minima_horas = 24 WHERE id = $1`, [
      prof1Id,
    ]);
    await upsertRegraDisponibilidade({
      profissionalId: prof1Id,
      diaSemana: diaHoje,
      horarioInicio: '00:00',
      horarioFim: '23:59',
    });

    // qualquer horário de hoje tem menos de 24h de antecedência
    const slotsHoje = await consultarHorariosDisponiveis(prof1Id, new Date(), 30);
    expect(slotsHoje).toEqual([]);
  });

  it('agrega e deduplica horários entre profissionais ativos, ignorando inativos, e escolhe quem está livre', async () => {
    await upsertRegraDisponibilidade({
      profissionalId: prof1Id,
      diaSemana: diaSemanaFuturo,
      horarioInicio: '09:00',
      horarioFim: '10:00',
    });
    await upsertRegraDisponibilidade({
      profissionalId: prof2Id,
      diaSemana: diaSemanaFuturo,
      horarioInicio: '09:30',
      horarioFim: '10:30',
    });
    await upsertRegraDisponibilidade({
      profissionalId: profInativoId,
      diaSemana: diaSemanaFuturo,
      horarioInicio: '14:00',
      horarioFim: '15:00',
    });

    const combinados = await consultarHorariosDisponiveisParaServico(servicoId, diaFuturo, 30);
    expect(combinados).toEqual([
      horarioBRT(diaFuturo, 9, 0),
      horarioBRT(diaFuturo, 9, 30),
      horarioBRT(diaFuturo, 10, 0),
    ]);

    // ocupa prof1 às 09:30 -> obterProfissionalDisponivel deve retornar prof2
    await pool.query(
      `INSERT INTO agendamentos
       (cliente_id, profissional_id, servico_id, data_hora, status, duracao_minutos, preco)
       VALUES ($1, $2, $3, $4, 'agendado', 30, 50)`,
      [clienteId, prof1Id, servicoId, horarioBRT(diaFuturo, 9, 30)],
    );

    const escolhido = await obterProfissionalDisponivel(
      servicoId,
      horarioBRT(diaFuturo, 9, 30),
      30,
    );
    expect(escolhido).toBe(prof2Id);

    // ocupa prof2 também (com outro cliente) -> erro de horário ocupado
    const outroClienteId = (
      await pool.query(
        `INSERT INTO clientes (telefone, nome)
         VALUES ($1, 'Outro Cliente Disp Jest') RETURNING id`,
        [`5511900099${Date.now().toString().slice(-3)}`],
      )
    ).rows[0].id as number;

    try {
      await pool.query(
        `INSERT INTO agendamentos
         (cliente_id, profissional_id, servico_id, data_hora, status, duracao_minutos, preco)
         VALUES ($1, $2, $3, $4, 'agendado', 30, 50)`,
        [outroClienteId, prof2Id, servicoId, horarioBRT(diaFuturo, 9, 30)],
      );

      await expect(
        obterProfissionalDisponivel(servicoId, horarioBRT(diaFuturo, 9, 30), 30),
      ).rejects.toMatchObject({
        name: 'AppError',
        message: expect.stringContaining('acabou de ser ocupado'),
      });
    } finally {
      await pool.query(`DELETE FROM agendamentos WHERE cliente_id = $1`, [outroClienteId]);
      await pool.query(`DELETE FROM clientes WHERE id = $1`, [outroClienteId]);
    }
  });

  it('consultarProximosHorariosParaServico busca em lote (<= 4 queries para 7 dias e múltiplos profissionais)', async () => {
    for (let dia = 0; dia <= 6; dia++) {
      await upsertRegraDisponibilidade({
        profissionalId: prof1Id,
        diaSemana: dia,
        horarioInicio: '09:00',
        horarioFim: '12:00',
      });
      await upsertRegraDisponibilidade({
        profissionalId: prof2Id,
        diaSemana: dia,
        horarioInicio: '09:00',
        horarioFim: '12:00',
      });
    }

    const spy = jest.spyOn(pool, 'query');
    try {
      const horarios = await consultarProximosHorariosParaServico(servicoId, 30, 7, 3);
      expect(horarios).toHaveLength(3);
      expect(horarios[0].getTime()).toBeLessThan(horarios[1].getTime());
      expect(horarios[1].getTime()).toBeLessThan(horarios[2].getTime());
      expect(spy.mock.calls.length).toBeLessThanOrEqual(4);
    } finally {
      spy.mockRestore();
    }
  });

  it('obterProfissionalDisponivel prioriza profissionalPreferencialId e balanceia por menor carga', async () => {
    const diaFuturo = criarDataBRT(
      formatarDataYYYYMMDD(new Date(Date.now() + 4 * 24 * 60 * 60 * 1000)),
    );
    const diaSemana = paraHorarioLocal(diaFuturo).getUTCDay();

    await upsertRegraDisponibilidade({
      profissionalId: prof1Id,
      diaSemana,
      horarioInicio: '09:00',
      horarioFim: '12:00',
    });
    await upsertRegraDisponibilidade({
      profissionalId: prof2Id,
      diaSemana,
      horarioInicio: '09:00',
      horarioFim: '12:00',
    });

    // prof1 recebe 1 agendamento às 09:00; às 10:00 ambos estão livres -> deve escolher prof2 (menor carga)
    await pool.query(
      `INSERT INTO agendamentos
       (cliente_id, profissional_id, servico_id, data_hora, status, duracao_minutos, preco)
       VALUES ($1, $2, $3, $4, 'agendado', 30, 50)`,
      [clienteId, prof1Id, servicoId, horarioBRT(diaFuturo, 9, 0)],
    );

    const balanceado = await obterProfissionalDisponivel(
      servicoId,
      horarioBRT(diaFuturo, 10, 0),
      30,
    );
    expect(balanceado).toBe(prof2Id);

    // Mas se prof1 for informado como preferencial (ex.: remarcação), mantém prof1
    const preferencial = await obterProfissionalDisponivel(
      servicoId,
      horarioBRT(diaFuturo, 10, 0),
      30,
      undefined,
      prof1Id,
    );
    expect(preferencial).toBe(prof1Id);
  });

  it('consultarDatasDisponiveisParaServico usa <= 4 queries em lote e mantém paridade com consulta dia a dia', async () => {
    const baseMs = Date.now() + 2 * 24 * 60 * 60 * 1000;
    const diasJanela = Array.from({ length: 7 }, (_, i) =>
      formatarDataYYYYMMDD(new Date(baseMs + i * 24 * 60 * 60 * 1000)),
    );

    for (let dia = 0; dia <= 6; dia++) {
      await upsertRegraDisponibilidade({
        profissionalId: prof1Id,
        diaSemana: dia,
        horarioInicio: '09:00',
        horarioFim: '11:00',
      });
    }

    // Bloqueia o 2º dia inteiro nos dois profissionais para testar filtro em lote
    const diaBloqueado = criarDataBRT(diasJanela[1]);
    await criarBloqueio({
      profissionalId: prof1Id,
      inicio: horarioBRT(diaBloqueado, 0, 0),
      fim: horarioBRT(diaBloqueado, 23, 59),
      motivo: 'Bloqueio lote Jest',
    });
    await criarBloqueio({
      profissionalId: prof2Id,
      inicio: horarioBRT(diaBloqueado, 0, 0),
      fim: horarioBRT(diaBloqueado, 23, 59),
      motivo: 'Bloqueio lote Jest 2',
    });

    // Compara contra a consulta individual dia a dia para serviço de 90 min
    const esperado: string[] = [];
    for (const d of diasJanela) {
      const slots = await consultarHorariosDisponiveisParaServico(servicoId, criarDataBRT(d), 90);
      if (slots.length > 0) esperado.push(d);
    }

    const spy = jest.spyOn(pool, 'query');
    try {
      const emLote = await consultarDatasDisponiveisParaServico(
        servicoId,
        90,
        diasJanela[0],
        diasJanela[diasJanela.length - 1],
      );
      expect(emLote).toEqual(esperado);
      expect(emLote).not.toContain(diasJanela[1]);
      expect(spy.mock.calls.length).toBeLessThanOrEqual(4);
    } finally {
      spy.mockRestore();
    }
  });

  it('consultarDatasDisponiveisParaProfissional e ignorarAntecedencia suportam o calendário de reagendamento', async () => {
    const baseMs = Date.now() + 2 * 24 * 60 * 60 * 1000;
    const diasJanela = Array.from({ length: 5 }, (_, i) =>
      formatarDataYYYYMMDD(new Date(baseMs + i * 24 * 60 * 60 * 1000)),
    );

    for (let dia = 0; dia <= 6; dia++) {
      await upsertRegraDisponibilidade({
        profissionalId: prof1Id,
        diaSemana: dia,
        horarioInicio: '09:00',
        horarioFim: '12:00',
      });
    }

    const diaBloqueado = criarDataBRT(diasJanela[2]);
    await criarBloqueio({
      profissionalId: prof1Id,
      inicio: horarioBRT(diaBloqueado, 0, 0),
      fim: horarioBRT(diaBloqueado, 23, 59),
      motivo: 'Folga Jest',
    });

    const datas = await consultarDatasDisponiveisParaProfissional(
      prof1Id,
      60,
      diasJanela[0],
      diasJanela[diasJanela.length - 1],
      undefined,
      { ignorarAntecedencia: true },
    );
    expect(datas).toEqual([diasJanela[0], diasJanela[1], diasJanela[3], diasJanela[4]]);

    // Com antecedência de 24h, ignorarAntecedencia ainda retorna horários futuros dentro do expediente
    await pool.query(`UPDATE profissionais SET antecedencia_minima_horas = 24 WHERE id = $1`, [
      prof1Id,
    ]);
    const horariosSemAntecedencia = await consultarHorariosDisponiveis(
      prof1Id,
      criarDataBRT(diasJanela[0]),
      60,
      undefined,
      { ignorarAntecedencia: true },
    );
    expect(horariosSemAntecedencia).toEqual([
      horarioBRT(criarDataBRT(diasJanela[0]), 9, 0),
      horarioBRT(criarDataBRT(diasJanela[0]), 9, 30),
      horarioBRT(criarDataBRT(diasJanela[0]), 10, 0),
      horarioBRT(criarDataBRT(diasJanela[0]), 10, 30),
      horarioBRT(criarDataBRT(diasJanela[0]), 11, 0),
    ]);
  });

  it('atualizacao de intervalo_minutos aplica imediatamente na grade e novos agendamentos preservando os existentes', async () => {
    const servicoTeste = await criarServico({
      nome: 'Servico Intervalo Dinamico Jest',
      duracaoMinutos: 60,
      intervaloMinutos: 0,
      preco: 100,
    });

    await pool.query(
      `INSERT INTO profissional_servicos (profissional_id, servico_id) VALUES ($1, $2)`,
      [prof1Id, servicoTeste.id],
    );

    await upsertRegraDisponibilidade({
      profissionalId: prof1Id,
      diaSemana: diaSemanaFuturo,
      horarioInicio: '09:00',
      horarioFim: '14:00',
    });

    const {
      rows: [cliente2],
    } = await pool.query<{ id: number; telefone: string }>(
      `INSERT INTO clientes (telefone) VALUES ('5511900009988') RETURNING id, telefone`,
    );

    try {
      // Com intervalo 0, cria agendamento as 09:00 (09:00-10:00)
      const existente = await criarAgendamento({
        clienteId,
        profissionalId: prof1Id,
        servicoId: servicoTeste.id,
        dataHora: horarioBRT(diaFuturo, 9, 0),
      });
      expect(existente.intervalo_minutos).toBe(0);

      // Atualiza intervalo do servico para 30 min
      await atualizarServico(servicoTeste.id, { intervaloMinutos: 30 });

      // Agendamento ja existente permanece intacto (status e snapshot preservados)
      const {
        rows: [aposAtualizacao],
      } = await pool.query<{
        status: string;
        intervalo_minutos: number;
      }>(`SELECT status, intervalo_minutos FROM agendamentos WHERE id = $1`, [existente.id]);
      expect(aposAtualizacao.status).toBe('agendado');
      expect(aposAtualizacao.intervalo_minutos).toBe(0);

      // Grade para o servico e para o profissional ja considera a nova margem de 30 min (10:00 bloqueado, 10:30 livre)
      const gradeServico = await consultarHorariosDisponiveisParaServico(
        servicoTeste.id,
        diaFuturo,
        60,
      );
      expect(gradeServico).not.toContainEqual(horarioBRT(diaFuturo, 10, 0));
      expect(gradeServico).toContainEqual(horarioBRT(diaFuturo, 10, 30));

      // Novo agendamento via fluxo normal e manual as 10:00 deve ser bloqueado pela nova margem
      await expect(
        criarAgendamento({
          clienteId: cliente2.id,
          profissionalId: prof1Id,
          servicoId: servicoTeste.id,
          dataHora: horarioBRT(diaFuturo, 10, 0),
        }),
      ).rejects.toMatchObject({ statusCode: 400 });

      await expect(
        criarAgendamentoManual({
          telefone: cliente2.telefone,
          profissionalId: prof1Id,
          servicoId: servicoTeste.id,
          dataHora: horarioBRT(diaFuturo, 10, 0),
        }),
      ).rejects.toMatchObject({ statusCode: 400 });

      // Reduzindo o intervalo de volta para 0, o horario das 10:00 volta a ficar disponivel imediatamente
      await atualizarServico(servicoTeste.id, { intervaloMinutos: 0 });
      const gradeReduzida = await consultarHorariosDisponiveisParaServico(
        servicoTeste.id,
        diaFuturo,
        60,
      );
      expect(gradeReduzida).toContainEqual(horarioBRT(diaFuturo, 10, 0));
    } finally {
      await pool.query(`DELETE FROM agendamentos WHERE servico_id = $1`, [servicoTeste.id]);
      await pool.query(`DELETE FROM clientes WHERE id = $1`, [cliente2.id]);
      await pool.query(`DELETE FROM servicos WHERE id = $1`, [servicoTeste.id]);
    }
  });

  it('modoManual e criarAgendamentoManual bloqueiam 21:00 ate 23:30 apos agendamento das 18:00 (180 min) com pausa de 180 min', async () => {
    const servico180 = await criarServico({
      nome: 'Servico 180min Manual Jest',
      duracaoMinutos: 180,
      intervaloMinutos: 0,
      preco: 250,
    });
    const servicoCandidato = await criarServico({
      nome: 'Servico Candidato 180min Pausa Jest',
      duracaoMinutos: 60,
      intervaloMinutos: 180,
      preco: 100,
    });

    await pool.query(
      `INSERT INTO profissional_servicos (profissional_id, servico_id) VALUES ($1, $2), ($1, $3)`,
      [prof1Id, servico180.id, servicoCandidato.id],
    );

    const {
      rows: [cliente2],
    } = await pool.query<{ id: number; telefone: string }>(
      `INSERT INTO clientes (telefone) VALUES ('5511900009977') RETURNING id, telefone`,
    );

    try {
      // Agendamento das 18:00 as 21:00 com servico180 (pausa 0)
      await criarAgendamentoManual({
        telefone: '5511900009966',
        profissionalId: prof1Id,
        servicoId: servico180.id,
        dataHora: horarioBRT(diaFuturo, 18, 0),
      });

      // Atualiza intervalo do servico180 para 180 min
      await atualizarServico(servico180.id, { intervaloMinutos: 180 });

      const horariosMesmoServico = await consultarHorariosDisponiveis(
        prof1Id,
        diaFuturo,
        180,
        undefined,
        { intervaloMinutos: 180, modoManual: true },
      );
      expect(horariosMesmoServico).not.toContainEqual(horarioBRT(diaFuturo, 22, 0));
      expect(horariosMesmoServico).not.toContainEqual(horarioBRT(diaFuturo, 23, 30));

      // Tentativa manual as 22:00 deve falhar tanto com servico180 quanto com outro servico de pausa 180 min
      await expect(
        criarAgendamentoManual({
          telefone: cliente2.telefone,
          profissionalId: prof1Id,
          servicoId: servico180.id,
          dataHora: horarioBRT(diaFuturo, 22, 0),
        }),
      ).rejects.toMatchObject({ statusCode: 400 });

      await atualizarServico(servico180.id, { intervaloMinutos: 0 });
      await expect(
        criarAgendamentoManual({
          telefone: cliente2.telefone,
          profissionalId: prof1Id,
          servicoId: servicoCandidato.id,
          dataHora: horarioBRT(diaFuturo, 22, 0),
        }),
      ).rejects.toMatchObject({ statusCode: 400 });
    } finally {
      await pool.query(`DELETE FROM agendamentos WHERE servico_id = ANY($1::int[])`, [
        [servico180.id, servicoCandidato.id],
      ]);
      await pool.query(`DELETE FROM clientes WHERE telefone IN ('5511900009977', '5511900009966')`);
      await pool.query(`DELETE FROM servicos WHERE id = ANY($1::int[])`, [
        [servico180.id, servicoCandidato.id],
      ]);
    }
  });
});
