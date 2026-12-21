jest.mock('@/infra/autenticacaoMiddleware', () => ({
  obterSessaoAtual: jest.fn(),
}));

import { pool } from '@/infra/database';
import { obterSessaoAtual } from '@/infra/autenticacaoMiddleware';
import {
  criarDataBRT,
  formatarDataYYYYMMDD,
  paraHorarioLocal,
  paraInstanteReal,
} from '@/infra/data';
import { GET as getHorarios } from '@/app/api/disponibilidade/horarios/route';
import { PUT as putRegra } from '@/app/api/disponibilidade/regras/route';

const mockSessao = obterSessaoAtual as jest.Mock;

function horarioBRT(diaBase: Date, hora: number, minuto: number): Date {
  const local = paraHorarioLocal(diaBase);
  local.setUTCHours(hora, minuto, 0, 0);
  return paraInstanteReal(local);
}

describe('app/api/disponibilidade/horarios e regras com intervalo como margem (integração)', () => {
  let profissionalId: number;
  let servicoId: number;
  let clienteId: number;

  const sessaoGerente = { usuarioId: 1, role: 'gerente', profissionalId: null, versaoToken: 0 };

  const diaFuturoStr = formatarDataYYYYMMDD(new Date(Date.now() + 9 * 24 * 60 * 60 * 1000));
  const diaFuturo = criarDataBRT(diaFuturoStr);
  const diaSemanaFuturo = paraHorarioLocal(diaFuturo).getUTCDay();

  beforeAll(async () => {
    profissionalId = (
      await pool.query(
        `INSERT INTO profissionais (nome, ativo, antecedencia_minima_horas)
         VALUES ('Prof Horarios API Jest', true, 24) RETURNING id`,
      )
    ).rows[0].id;

    servicoId = (
      await pool.query(
        `INSERT INTO servicos (nome, duracao_minutos, preco, ativo)
         VALUES ('Combo API Jest', 60, 120, true) RETURNING id`,
      )
    ).rows[0].id;

    await pool.query(
      `INSERT INTO profissional_servicos (profissional_id, servico_id) VALUES ($1, $2)`,
      [profissionalId, servicoId],
    );

    clienteId = (
      await pool.query(
        `INSERT INTO clientes (telefone, nome)
         VALUES ('5511900000599', 'Cliente Horarios API Jest') RETURNING id`,
      )
    ).rows[0].id;
  });

  afterEach(async () => {
    mockSessao.mockReset();
    await pool.query(`DELETE FROM agendamentos WHERE profissional_id = $1`, [profissionalId]);
    await pool.query(`DELETE FROM indisponibilidades WHERE profissional_id = $1`, [profissionalId]);
    await pool.query(`DELETE FROM regras_disponibilidade WHERE profissional_id = $1`, [
      profissionalId,
    ]);
  });

  afterAll(async () => {
    await pool.query(`DELETE FROM agendamentos WHERE profissional_id = $1`, [profissionalId]);
    await pool.query(`DELETE FROM indisponibilidades WHERE profissional_id = $1`, [profissionalId]);
    await pool.query(`DELETE FROM regras_disponibilidade WHERE profissional_id = $1`, [
      profissionalId,
    ]);
    await pool.query(`DELETE FROM profissional_servicos WHERE profissional_id = $1`, [
      profissionalId,
    ]);
    await pool.query(`DELETE FROM clientes WHERE id = $1`, [clienteId]);
    await pool.query(`DELETE FROM servicos WHERE id = $1`, [servicoId]);
    await pool.query(`DELETE FROM profissionais WHERE id = $1`, [profissionalId]);
    await pool.end();
  });

  it('exige autenticação e valida parâmetros obrigatórios', async () => {
    mockSessao.mockResolvedValueOnce(null);
    const semAuth = await getHorarios(
      new Request(
        `http://localhost/api/disponibilidade/horarios?profissionalId=${profissionalId}&duracaoMinutos=60&data=${diaFuturoStr}`,
      ),
    );
    expect(semAuth.status).toBe(401);

    mockSessao.mockResolvedValue(sessaoGerente);
    const semData = await getHorarios(
      new Request(
        `http://localhost/api/disponibilidade/horarios?profissionalId=${profissionalId}&duracaoMinutos=60`,
      ),
    );
    expect(semData.status).toBe(400);
  });

  it('salva regra com intervalo padrão 0 e consulta datas e horários disponíveis para reagendamento', async () => {
    mockSessao.mockResolvedValue(sessaoGerente);

    const respRegra = await putRegra(
      new Request('http://localhost/api/disponibilidade/regras', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          profissionalId,
          diaSemana: diaSemanaFuturo,
          horarioInicio: '09:00',
          horarioFim: '19:00',
        }),
      }),
    );
    expect(respRegra.status).toBe(200);
    const regraSalva = await respRegra.json();
    expect(regraSalva.horario_inicio).toContain('09:00');
    expect(regraSalva.horario_fim).toContain('19:00');

    // Ocupa 10:00 com o próprio agendamento que será reagendado
    const {
      rows: [agendamento],
    } = await pool.query(
      `INSERT INTO agendamentos
       (cliente_id, profissional_id, servico_id, data_hora, status, duracao_minutos, preco)
       VALUES ($1, $2, $3, $4, 'agendado', 60, 120) RETURNING id`,
      [clienteId, profissionalId, servicoId, horarioBRT(diaFuturo, 10, 0)],
    );

    const respDatas = await getHorarios(
      new Request(
        `http://localhost/api/disponibilidade/horarios?profissionalId=${profissionalId}&duracaoMinutos=60&agendamentoIdIgnorado=${agendamento.id}&dataInicio=${diaFuturoStr}&dataFim=${diaFuturoStr}&ignorarAntecedencia=true`,
      ),
    );
    expect(respDatas.status).toBe(200);
    expect(await respDatas.json()).toEqual({ datasDisponiveis: [diaFuturoStr] });

    const respHorarios = await getHorarios(
      new Request(
        `http://localhost/api/disponibilidade/horarios?profissionalId=${profissionalId}&duracaoMinutos=60&agendamentoIdIgnorado=${agendamento.id}&data=${diaFuturoStr}&ignorarAntecedencia=true`,
      ),
    );
    expect(respHorarios.status).toBe(200);
    const body = (await respHorarios.json()) as { data: string; horarios: string[] };
    expect(body.data).toBe(diaFuturoStr);
    expect(body.horarios).toHaveLength(19);
    expect(body.horarios[0]).toBe(horarioBRT(diaFuturo, 9, 0).toISOString());
    expect(body.horarios[1]).toBe(horarioBRT(diaFuturo, 9, 30).toISOString());
    expect(body.horarios[body.horarios.length - 1]).toBe(
      horarioBRT(diaFuturo, 18, 0).toISOString(),
    );
  });

  it('retorna grade de 30 em 30 minutos para serviço de 180 min após agendamento de 90 min às 09:00', async () => {
    mockSessao.mockResolvedValue(sessaoGerente);

    await putRegra(
      new Request('http://localhost/api/disponibilidade/regras', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          profissionalId,
          diaSemana: diaSemanaFuturo,
          horarioInicio: '09:00',
          horarioFim: '19:00',
        }),
      }),
    );

    await pool.query(
      `INSERT INTO agendamentos
       (cliente_id, profissional_id, servico_id, data_hora, status, duracao_minutos, preco)
       VALUES ($1, $2, $3, $4, 'confirmado', 90, 90)`,
      [clienteId, profissionalId, servicoId, horarioBRT(diaFuturo, 9, 0)],
    );

    const respHorarios = await getHorarios(
      new Request(
        `http://localhost/api/disponibilidade/horarios?profissionalId=${profissionalId}&duracaoMinutos=180&data=${diaFuturoStr}&ignorarAntecedencia=true`,
      ),
    );
    expect(respHorarios.status).toBe(200);
    const body = (await respHorarios.json()) as { data: string; horarios: string[] };
    expect(body.horarios).toEqual([
      horarioBRT(diaFuturo, 10, 30).toISOString(),
      horarioBRT(diaFuturo, 11, 0).toISOString(),
      horarioBRT(diaFuturo, 11, 30).toISOString(),
      horarioBRT(diaFuturo, 12, 0).toISOString(),
      horarioBRT(diaFuturo, 12, 30).toISOString(),
      horarioBRT(diaFuturo, 13, 0).toISOString(),
      horarioBRT(diaFuturo, 13, 30).toISOString(),
      horarioBRT(diaFuturo, 14, 0).toISOString(),
      horarioBRT(diaFuturo, 14, 30).toISOString(),
      horarioBRT(diaFuturo, 15, 0).toISOString(),
      horarioBRT(diaFuturo, 15, 30).toISOString(),
      horarioBRT(diaFuturo, 16, 0).toISOString(),
    ]);
  });

  it('aplica intervaloMinutos como pausa do serviço mantendo a grade de 30 min', async () => {
    mockSessao.mockResolvedValue(sessaoGerente);

    const respRegra = await putRegra(
      new Request('http://localhost/api/disponibilidade/regras', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          profissionalId,
          diaSemana: diaSemanaFuturo,
          horarioInicio: '09:00',
          horarioFim: '19:00',
        }),
      }),
    );
    expect(respRegra.status).toBe(200);

    await pool.query(`UPDATE servicos SET intervalo_minutos = 15 WHERE id = $1`, [servicoId]);
    try {
      await pool.query(
        `INSERT INTO agendamentos
         (cliente_id, profissional_id, servico_id, data_hora, status, duracao_minutos, intervalo_minutos, preco)
         VALUES ($1, $2, $3, $4, 'agendado', 60, 15, 120)`,
        [clienteId, profissionalId, servicoId, horarioBRT(diaFuturo, 9, 0)],
      );

      const respInvalido = await getHorarios(
        new Request(
          `http://localhost/api/disponibilidade/horarios?profissionalId=${profissionalId}&duracaoMinutos=30&intervaloMinutos=-1&data=${diaFuturoStr}&ignorarAntecedencia=true`,
        ),
      );
      expect(respInvalido.status).toBe(400);

      const resp = await getHorarios(
        new Request(
          `http://localhost/api/disponibilidade/horarios?profissionalId=${profissionalId}&duracaoMinutos=30&intervaloMinutos=15&data=${diaFuturoStr}&ignorarAntecedencia=true`,
        ),
      );
      expect(resp.status).toBe(200);
      const { horarios } = (await resp.json()) as { horarios: string[] };
      expect(horarios[0]).toBe(horarioBRT(diaFuturo, 10, 30).toISOString());
      expect(horarios[1]).toBe(horarioBRT(diaFuturo, 11, 0).toISOString());
      expect(horarios).not.toContain(horarioBRT(diaFuturo, 10, 0).toISOString());
      expect(horarios).not.toContain(horarioBRT(diaFuturo, 10, 15).toISOString());
    } finally {
      await pool.query(`UPDATE servicos SET intervalo_minutos = 0 WHERE id = $1`, [servicoId]);
    }
  });

  it('no modoManual=true percorre de 00:00 a 23:30 ignorando expediente, bloqueios e antecedência, bloqueando apenas conflitos', async () => {
    // Sem regra de disponibilidade cadastrada para diaSemanaFuturo e com bloqueio o dia inteiro
    await pool.query(
      `INSERT INTO indisponibilidades (profissional_id, inicio, fim, motivo)
       VALUES ($1, $2, $3, 'Bloqueio dia inteiro')`,
      [profissionalId, horarioBRT(diaFuturo, 0, 0), horarioBRT(diaFuturo, 23, 59)],
    );

    await pool.query(`UPDATE servicos SET intervalo_minutos = 15 WHERE id = $1`, [servicoId]);
    try {
      // Agendamento ativo às 10:00 (60 min + 15 min de margem = ocupa 10:00 até 11:15)
      await pool.query(
        `INSERT INTO agendamentos
         (cliente_id, profissional_id, servico_id, data_hora, status, duracao_minutos, intervalo_minutos, preco)
         VALUES ($1, $2, $3, $4, 'agendado', 60, 15, 120)`,
        [clienteId, profissionalId, servicoId, horarioBRT(diaFuturo, 10, 0)],
      );

      // Funcionário vinculado ao profissional também pode consultar modoManual
      mockSessao.mockResolvedValue({
        usuarioId: 2,
        role: 'funcionario',
        profissionalId,
        versaoToken: 0,
      });

      const respDatas = await getHorarios(
        new Request(
          `http://localhost/api/disponibilidade/horarios?profissionalId=${profissionalId}&duracaoMinutos=30&intervaloMinutos=15&dataInicio=${diaFuturoStr}&dataFim=${diaFuturoStr}&modoManual=true`,
        ),
      );
      expect(respDatas.status).toBe(200);
      expect(await respDatas.json()).toEqual({ datasDisponiveis: [diaFuturoStr] });

      const respHorarios = await getHorarios(
        new Request(
          `http://localhost/api/disponibilidade/horarios?profissionalId=${profissionalId}&duracaoMinutos=30&intervaloMinutos=15&data=${diaFuturoStr}&modoManual=true`,
        ),
      );
      expect(respHorarios.status).toBe(200);
      const { horarios } = (await respHorarios.json()) as { data: string; horarios: string[] };

      // Grade total de 00:00 a 23:30 tem 48 slots; 09:30, 10:00, 10:30 e 11:00 conflitam (restam 44)
      expect(horarios[0]).toBe(horarioBRT(diaFuturo, 0, 0).toISOString());
      expect(horarios[horarios.length - 1]).toBe(horarioBRT(diaFuturo, 23, 30).toISOString());
      expect(horarios).not.toContain(horarioBRT(diaFuturo, 9, 30).toISOString());
      expect(horarios).not.toContain(horarioBRT(diaFuturo, 10, 0).toISOString());
      expect(horarios).not.toContain(horarioBRT(diaFuturo, 10, 30).toISOString());
      expect(horarios).not.toContain(horarioBRT(diaFuturo, 11, 0).toISOString());
      expect(horarios).toContain(horarioBRT(diaFuturo, 9, 0).toISOString());
      expect(horarios).toContain(horarioBRT(diaFuturo, 11, 30).toISOString());
      expect(horarios).toHaveLength(44);
    } finally {
      await pool.query(`UPDATE servicos SET intervalo_minutos = 0 WHERE id = $1`, [servicoId]);
    }
  });

  it('no modoManual=true permite serviço de 180 min às 23:00 (até 02:00 do dia seguinte) e bloqueia conflito na madrugada', async () => {
    mockSessao.mockResolvedValue(sessaoGerente);

    const respSemConflito = await getHorarios(
      new Request(
        `http://localhost/api/disponibilidade/horarios?profissionalId=${profissionalId}&duracaoMinutos=180&data=${diaFuturoStr}&modoManual=true`,
      ),
    );
    expect(respSemConflito.status).toBe(200);
    const bodyLivre = (await respSemConflito.json()) as { horarios: string[] };
    expect(bodyLivre.horarios).toContain(horarioBRT(diaFuturo, 23, 0).toISOString());
    expect(bodyLivre.horarios).toContain(horarioBRT(diaFuturo, 23, 30).toISOString());

    // Agendamento na madrugada do dia seguinte (01:00 com 60 min) deve bloquear 23:00 e 23:30 para serviço de 180 min
    const diaSeguinte = new Date(diaFuturo.getTime() + 24 * 60 * 60 * 1000);
    await pool.query(
      `INSERT INTO agendamentos
       (cliente_id, profissional_id, servico_id, data_hora, status, duracao_minutos, preco)
       VALUES ($1, $2, $3, $4, 'confirmado', 60, 120)`,
      [clienteId, profissionalId, servicoId, horarioBRT(diaSeguinte, 1, 0)],
    );

    const respComConflito = await getHorarios(
      new Request(
        `http://localhost/api/disponibilidade/horarios?profissionalId=${profissionalId}&duracaoMinutos=180&data=${diaFuturoStr}&modoManual=true`,
      ),
    );
    expect(respComConflito.status).toBe(200);
    const bodyBloqueado = (await respComConflito.json()) as { horarios: string[] };
    expect(bodyBloqueado.horarios).not.toContain(horarioBRT(diaFuturo, 23, 0).toISOString());
    expect(bodyBloqueado.horarios).not.toContain(horarioBRT(diaFuturo, 23, 30).toISOString());
    expect(bodyBloqueado.horarios).toContain(horarioBRT(diaFuturo, 22, 0).toISOString());
  });

  it('no modoManual=true bloqueia de 21:00 ate 23:30 apos agendamento das 18:00 (180 min) com pausa atualizada para 180 min', async () => {
    mockSessao.mockResolvedValue(sessaoGerente);

    // Sem regra de disponibilidade e com bloqueio o dia inteiro: modoManual deve continuar ignorando ambos
    await pool.query(
      `INSERT INTO indisponibilidades (profissional_id, inicio, fim, motivo)
       VALUES ($1, $2, $3, 'Bloqueio dia inteiro')`,
      [profissionalId, horarioBRT(diaFuturo, 0, 0), horarioBRT(diaFuturo, 23, 59)],
    );

    // Agendamento ativo das 18:00 as 21:00 (180 min) criado antes da atualizacao da pausa
    await pool.query(
      `INSERT INTO agendamentos
       (cliente_id, profissional_id, servico_id, data_hora, status, duracao_minutos, intervalo_minutos, preco)
       VALUES ($1, $2, $3, $4, 'agendado', 180, 0, 200)`,
      [clienteId, profissionalId, servicoId, horarioBRT(diaFuturo, 18, 0)],
    );

    // Caso 1: servico atualizado para 180 min de pausa
    await pool.query(`UPDATE servicos SET intervalo_minutos = 180 WHERE id = $1`, [servicoId]);
    try {
      const respMesmoServico = await getHorarios(
        new Request(
          `http://localhost/api/disponibilidade/horarios?profissionalId=${profissionalId}&duracaoMinutos=180&intervaloMinutos=180&data=${diaFuturoStr}&modoManual=true`,
        ),
      );
      expect(respMesmoServico.status).toBe(200);
      const { horarios } = (await respMesmoServico.json()) as { horarios: string[] };

      for (const [h, m] of [
        [21, 0],
        [21, 30],
        [22, 0],
        [22, 30],
        [23, 0],
        [23, 30],
      ]) {
        expect(horarios).not.toContain(horarioBRT(diaFuturo, h, m).toISOString());
      }
      expect(horarios).toContain(horarioBRT(diaFuturo, 12, 0).toISOString());
      expect(horarios).not.toContain(horarioBRT(diaFuturo, 12, 30).toISOString());

      // Caso 2: mesmo se o agendamento existente pertencer a outro servico com pausa 0,
      // o servico candidato com intervaloMinutos=180 tambem bloqueia de 21:00 ate 23:30
      await pool.query(`UPDATE servicos SET intervalo_minutos = 0 WHERE id = $1`, [servicoId]);
      const respOutroServico = await getHorarios(
        new Request(
          `http://localhost/api/disponibilidade/horarios?profissionalId=${profissionalId}&duracaoMinutos=60&intervaloMinutos=180&data=${diaFuturoStr}&modoManual=true`,
        ),
      );
      expect(respOutroServico.status).toBe(200);
      const { horarios: horariosCandidato } = (await respOutroServico.json()) as {
        horarios: string[];
      };

      for (const [h, m] of [
        [21, 0],
        [21, 30],
        [22, 0],
        [22, 30],
        [23, 0],
        [23, 30],
      ]) {
        expect(horariosCandidato).not.toContain(horarioBRT(diaFuturo, h, m).toISOString());
      }
      expect(horariosCandidato).toContain(horarioBRT(diaFuturo, 14, 0).toISOString());
      expect(horariosCandidato).not.toContain(horarioBRT(diaFuturo, 14, 30).toISOString());
    } finally {
      await pool.query(`UPDATE servicos SET intervalo_minutos = 0 WHERE id = $1`, [servicoId]);
    }
  });

  it('no modoManual=true com ignorarIntervalo=true libera horários colados em data e dataInicio/dataFim mantendo bloqueio de duração', async () => {
    mockSessao.mockResolvedValue(sessaoGerente);

    // Existente das 18:00 as 21:00 (180 min) com intervalo de 180 min
    await pool.query(
      `INSERT INTO agendamentos
       (cliente_id, profissional_id, servico_id, data_hora, status, duracao_minutos, intervalo_minutos, preco)
       VALUES ($1, $2, $3, $4, 'agendado', 180, 180, 200)`,
      [clienteId, profissionalId, servicoId, horarioBRT(diaFuturo, 18, 0)],
    );
    // Segundo agendamento ocupando a madrugada/manha: 00:00 as 12:00 (720 min) com intervalo 360 min
    await pool.query(
      `INSERT INTO agendamentos
       (cliente_id, profissional_id, servico_id, data_hora, status, duracao_minutos, intervalo_minutos, preco)
       VALUES ($1, $2, $3, $4, 'agendado', 720, 360, 200)`,
      [clienteId, profissionalId, servicoId, horarioBRT(diaFuturo, 0, 0)],
    );

    await pool.query(`UPDATE servicos SET intervalo_minutos = 180 WHERE id = $1`, [servicoId]);
    try {
      // Sem ignorarIntervalo: 12:00-18:00 fica totalmente bloqueado pela margem de 360m do bloco 00:00-12:00
      // e pela margem de 180m do bloco 18:00-21:00; 21:00-23:30 fica bloqueado pelos 180m pós 18:00-21:00.
      const respDatasBloqueadas = await getHorarios(
        new Request(
          `http://localhost/api/disponibilidade/horarios?profissionalId=${profissionalId}&duracaoMinutos=180&intervaloMinutos=180&dataInicio=${diaFuturoStr}&dataFim=${diaFuturoStr}&modoManual=true`,
        ),
      );
      expect(respDatasBloqueadas.status).toBe(200);
      expect(await respDatasBloqueadas.json()).toEqual({ datasDisponiveis: [] });

      // Com ignorarIntervalo=true: datasDisponiveis encontra a janela [12:00, 18:00) e pós 21:00
      const respDatasLiberadas = await getHorarios(
        new Request(
          `http://localhost/api/disponibilidade/horarios?profissionalId=${profissionalId}&duracaoMinutos=180&intervaloMinutos=180&dataInicio=${diaFuturoStr}&dataFim=${diaFuturoStr}&modoManual=true&ignorarIntervalo=true`,
        ),
      );
      expect(respDatasLiberadas.status).toBe(200);
      expect(await respDatasLiberadas.json()).toEqual({ datasDisponiveis: [diaFuturoStr] });

      // Consulta de horários do dia com duracaoMinutos=60 e intervaloMinutos=180
      const respHorarios = await getHorarios(
        new Request(
          `http://localhost/api/disponibilidade/horarios?profissionalId=${profissionalId}&duracaoMinutos=60&intervaloMinutos=180&data=${diaFuturoStr}&modoManual=true&ignorarIntervalo=true`,
        ),
      );
      expect(respHorarios.status).toBe(200);
      const { horarios } = (await respHorarios.json()) as { horarios: string[] };

      // Colados permitidos: 12:00, 17:00 e 21:00
      expect(horarios).toContain(horarioBRT(diaFuturo, 12, 0).toISOString());
      expect(horarios).toContain(horarioBRT(diaFuturo, 17, 0).toISOString());
      expect(horarios).toContain(horarioBRT(diaFuturo, 21, 0).toISOString());

      // Sobreposições reais de duração continuam bloqueadas
      expect(horarios).not.toContain(horarioBRT(diaFuturo, 11, 30).toISOString());
      expect(horarios).not.toContain(horarioBRT(diaFuturo, 17, 30).toISOString());
      expect(horarios).not.toContain(horarioBRT(diaFuturo, 18, 0).toISOString());
      expect(horarios).not.toContain(horarioBRT(diaFuturo, 20, 30).toISOString());
    } finally {
      await pool.query(`UPDATE servicos SET intervalo_minutos = 0 WHERE id = $1`, [servicoId]);
    }
  });

  it('ignorarIntervalo=true sem modoManual=true NÃO ignora a proteção de intervalo', async () => {
    mockSessao.mockResolvedValue(sessaoGerente);

    await putRegra(
      new Request('http://localhost/api/disponibilidade/regras', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          profissionalId,
          diaSemana: diaSemanaFuturo,
          horarioInicio: '09:00',
          horarioFim: '14:00',
        }),
      }),
    );

    await pool.query(`UPDATE servicos SET intervalo_minutos = 30 WHERE id = $1`, [servicoId]);
    try {
      await pool.query(
        `INSERT INTO agendamentos
         (cliente_id, profissional_id, servico_id, data_hora, status, duracao_minutos, intervalo_minutos, preco)
         VALUES ($1, $2, $3, $4, 'agendado', 60, 30, 120)`,
        [clienteId, profissionalId, servicoId, horarioBRT(diaFuturo, 10, 0)],
      );

      // Mesmo passando ignorarIntervalo=true, sem modoManual=true a margem de 30 min continua valendo
      const resp = await getHorarios(
        new Request(
          `http://localhost/api/disponibilidade/horarios?profissionalId=${profissionalId}&duracaoMinutos=30&intervaloMinutos=30&data=${diaFuturoStr}&ignorarAntecedencia=true&ignorarIntervalo=true`,
        ),
      );
      expect(resp.status).toBe(200);
      const { horarios } = (await resp.json()) as { horarios: string[] };

      expect(horarios).not.toContain(horarioBRT(diaFuturo, 9, 30).toISOString());
      expect(horarios).not.toContain(horarioBRT(diaFuturo, 11, 0).toISOString());
      expect(horarios).toContain(horarioBRT(diaFuturo, 11, 30).toISOString());
    } finally {
      await pool.query(`UPDATE servicos SET intervalo_minutos = 0 WHERE id = $1`, [servicoId]);
    }
  });

  it('no modoManual=true libera data e 48 slots para data passada, enquanto sem modoManual continua ocultando o passado', async () => {
    mockSessao.mockResolvedValue(sessaoGerente);

    const ontemStr = formatarDataYYYYMMDD(new Date(Date.now() - 24 * 60 * 60 * 1000));
    const ontem = criarDataBRT(ontemStr);
    const diaSemanaOntem = paraHorarioLocal(ontem).getUTCDay();

    await putRegra(
      new Request('http://localhost/api/disponibilidade/regras', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          profissionalId,
          diaSemana: diaSemanaOntem,
          horarioInicio: '09:00',
          horarioFim: '18:00',
        }),
      }),
    );

    const respDatasManual = await getHorarios(
      new Request(
        `http://localhost/api/disponibilidade/horarios?profissionalId=${profissionalId}&duracaoMinutos=30&dataInicio=${ontemStr}&dataFim=${ontemStr}&modoManual=true`,
      ),
    );
    expect(respDatasManual.status).toBe(200);
    expect(await respDatasManual.json()).toEqual({ datasDisponiveis: [ontemStr] });

    const respHorariosManual = await getHorarios(
      new Request(
        `http://localhost/api/disponibilidade/horarios?profissionalId=${profissionalId}&duracaoMinutos=30&data=${ontemStr}&modoManual=true`,
      ),
    );
    expect(respHorariosManual.status).toBe(200);
    const { horarios: horariosManual } = (await respHorariosManual.json()) as {
      data: string;
      horarios: string[];
    };
    expect(horariosManual).toHaveLength(48);
    expect(horariosManual[0]).toBe(horarioBRT(ontem, 0, 0).toISOString());
    expect(horariosManual[horariosManual.length - 1]).toBe(horarioBRT(ontem, 23, 30).toISOString());

    const respDatasNaoManual = await getHorarios(
      new Request(
        `http://localhost/api/disponibilidade/horarios?profissionalId=${profissionalId}&duracaoMinutos=30&dataInicio=${ontemStr}&dataFim=${ontemStr}&ignorarAntecedencia=true`,
      ),
    );
    expect(respDatasNaoManual.status).toBe(200);
    expect(await respDatasNaoManual.json()).toEqual({ datasDisponiveis: [] });

    const respHorariosNaoManual = await getHorarios(
      new Request(
        `http://localhost/api/disponibilidade/horarios?profissionalId=${profissionalId}&duracaoMinutos=30&data=${ontemStr}&ignorarAntecedencia=true`,
      ),
    );
    expect(respHorariosNaoManual.status).toBe(200);
    expect(await respHorariosNaoManual.json()).toEqual({ data: ontemStr, horarios: [] });
  });
});
