import { pool } from '@/infra/database';
import { AppError } from '@/infra/errors';
import {
  criarDataBRT,
  formatarDataYYYYMMDD,
  paraHorarioLocal,
  paraInstanteReal,
} from '@/infra/data';

const PASSO_GRADE_MINUTOS = 30;
const PASSO_GRADE_MS = PASSO_GRADE_MINUTOS * 60_000;
// Teto de intervalo_minutos aceito pela API: a busca de agendamentos vizinhos é ampliada por ele,
// para que a margem de folga também valha para agendamentos que cruzam a meia-noite.
const MARGEM_MAXIMA_BUSCA_MS = 720 * 60_000;

type RegraDisponibilidade = {
  id: number;
  profissional_id: number;
  dia_semana: number;
  horario_inicio: string;
  horario_fim: string;
  antecedencia_minima_horas: number;
};

export type FaixaAgendamentoOcupado = {
  inicioMs: number;
  fimSemPausaMs: number;
  intervaloMs: number;
};

export function slotConflitaComAgendamentos(
  slotMs: number,
  duracaoMs: number,
  pausaNovaMs: number,
  faixasOcupadas: readonly FaixaAgendamentoOcupado[],
  ignorarIntervalo = false,
): boolean {
  const slotFimMs = slotMs + duracaoMs;
  const pausaCandidatoMs = Math.max(0, pausaNovaMs);

  return faixasOcupadas.some((f) => {
    const margemMs = ignorarIntervalo ? 0 : Math.max(Math.max(0, f.intervaloMs), pausaCandidatoMs);
    return slotMs < f.fimSemPausaMs + margemMs && slotFimMs + margemMs > f.inicioMs;
  });
}

function validarRegra(horarioInicio: string, horarioFim: string) {
  if (horarioInicio >= horarioFim) {
    throw new AppError('Horário inicial precisa ser antes do horário final');
  }
}

export async function criarRegraDisponibilidade(input: {
  profissionalId: number;
  diaSemana: number;
  horarioInicio: string;
  horarioFim: string;
}) {
  const { profissionalId, diaSemana, horarioInicio, horarioFim } = input;

  if (diaSemana < 0 || diaSemana > 6) {
    throw new AppError('Dia da semana inválido, use um número de 0 (domingo) a 6 (sábado)');
  }
  validarRegra(horarioInicio, horarioFim);

  const { rows } = await pool.query(
    `INSERT INTO regras_disponibilidade
       (profissional_id, dia_semana, horario_inicio, horario_fim)
     VALUES ($1, $2, $3, $4)
     RETURNING *`,
    [profissionalId, diaSemana, horarioInicio, horarioFim],
  );

  return rows[0] as RegraDisponibilidade;
}

export async function upsertRegraDisponibilidade(input: {
  profissionalId: number;
  diaSemana: number;
  horarioInicio: string;
  horarioFim: string;
}) {
  const { profissionalId, diaSemana, horarioInicio, horarioFim } = input;

  if (diaSemana < 0 || diaSemana > 6) {
    throw new AppError('Dia da semana inválido, use um número de 0 (domingo) a 6 (sábado)');
  }
  validarRegra(horarioInicio, horarioFim);

  const { rows } = await pool.query(
    `INSERT INTO regras_disponibilidade
       (profissional_id, dia_semana, horario_inicio, horario_fim)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (profissional_id, dia_semana)
     DO UPDATE SET
       horario_inicio = EXCLUDED.horario_inicio,
       horario_fim = EXCLUDED.horario_fim
     RETURNING *`,
    [profissionalId, diaSemana, horarioInicio, horarioFim],
  );

  return rows[0] as RegraDisponibilidade;
}

export async function removerRegraDisponibilidade(profissionalId: number, diaSemana: number) {
  await pool.query(
    `DELETE FROM regras_disponibilidade WHERE profissional_id = $1 AND dia_semana = $2`,
    [profissionalId, diaSemana],
  );
}

export async function listarRegras(profissionalId: number) {
  const { rows } = await pool.query(
    `SELECT * FROM regras_disponibilidade WHERE profissional_id = $1 ORDER BY dia_semana`,
    [profissionalId],
  );
  return rows as RegraDisponibilidade[];
}

export async function criarBloqueio(input: {
  profissionalId: number;
  inicio: Date;
  fim: Date;
  motivo?: string;
}) {
  const { profissionalId, inicio, fim, motivo } = input;

  if (inicio >= fim) {
    throw new AppError('Início do bloqueio precisa ser antes do fim');
  }

  const { rows } = await pool.query(
    `INSERT INTO indisponibilidades (profissional_id, inicio, fim, motivo)
     VALUES ($1, $2, $3, $4)
     RETURNING *`,
    [profissionalId, inicio, fim, motivo ?? null],
  );

  return rows[0];
}

export type BloqueioNoPeriodo = {
  id: number;
  profissional_id: number;
  profissional_nome: string;
  inicio: string;
  fim: string;
  motivo: string | null;
};

export async function listarBloqueios(profissionalId: number) {
  const { rows } = await pool.query(
    `SELECT * FROM indisponibilidades
     WHERE profissional_id = $1 AND fim >= now()
     ORDER BY inicio`,
    [profissionalId],
  );
  return rows;
}

export async function listarBloqueiosNoPeriodo(
  inicioPeriodo: Date,
  fimPeriodo: Date,
): Promise<BloqueioNoPeriodo[]> {
  const { rows } = await pool.query<BloqueioNoPeriodo>(
    `SELECT
       i.id,
       i.profissional_id,
       p.nome AS profissional_nome,
       i.inicio,
       i.fim,
       i.motivo
     FROM indisponibilidades i
     JOIN profissionais p ON p.id = i.profissional_id
     WHERE i.inicio < $2
       AND i.fim > $1
     ORDER BY i.inicio ASC, i.id ASC`,
    [inicioPeriodo, fimPeriodo],
  );
  return rows;
}

export async function removerBloqueio(bloqueioId: number, profissionalId: number) {
  const { rowCount } = await pool.query(
    `DELETE FROM indisponibilidades
     WHERE id = $1 AND profissional_id = $2`,
    [bloqueioId, profissionalId],
  );

  if (rowCount === 0) {
    throw new AppError('Bloqueio não encontrado', 404);
  }
}

export async function obterProfissionalPadrao(): Promise<number> {
  const { rows } = await pool.query(
    `SELECT id FROM profissionais WHERE ativo = true ORDER BY padrao DESC, id LIMIT 1`,
  );
  if (rows.length === 0) {
    throw new AppError('Nenhum profissional ativo cadastrado', 404);
  }
  return rows[0].id;
}

export async function consultarHorariosDisponiveis(
  profissionalId: number,
  data: Date,
  duracaoMinutos: number,
  agendamentoIdIgnorado?: number,
  opcoes?: {
    ignorarAntecedencia?: boolean;
    intervaloMinutos?: number;
    modoManual?: boolean;
    ignorarIntervalo?: boolean;
  },
): Promise<Date[]> {
  if (duracaoMinutos <= 0) return [];

  const dataLocal = paraHorarioLocal(data);
  const diaSemana = dataLocal.getUTCDay();
  const modoManual = Boolean(opcoes?.modoManual);
  const ignorarAntecedencia = modoManual || Boolean(opcoes?.ignorarAntecedencia);
  const ignorarIntervalo = modoManual && Boolean(opcoes?.ignorarIntervalo);

  const duracaoMs = duracaoMinutos * 60_000;
  const candidatos: Date[] = [];
  let antecedenciaMinimaMs = 0;

  if (modoManual) {
    const inicioGradeLocal = new Date(dataLocal);
    inicioGradeLocal.setUTCHours(0, 0, 0, 0);
    const ultimoSlotLocal = new Date(dataLocal);
    ultimoSlotLocal.setUTCHours(23, 30, 0, 0);

    let cursorMs = paraInstanteReal(inicioGradeLocal).getTime();
    const ultimoSlotMs = paraInstanteReal(ultimoSlotLocal).getTime();
    while (cursorMs <= ultimoSlotMs) {
      candidatos.push(new Date(cursorMs));
      cursorMs += PASSO_GRADE_MS;
    }
  } else {
    const { rows: regras } = await pool.query(
      `SELECT r.*, p.antecedencia_minima_horas
     FROM regras_disponibilidade r
     JOIN profissionais p ON p.id = r.profissional_id
     WHERE r.profissional_id = $1 AND r.dia_semana = $2`,
      [profissionalId, diaSemana],
    );

    if (regras.length === 0) return [];
    const regra = regras[0] as RegraDisponibilidade;

    const [horaIni, minIni] = regra.horario_inicio.split(':').map(Number);
    const [horaFim, minFim] = regra.horario_fim.split(':').map(Number);

    const inicioExpedienteLocal = new Date(dataLocal);
    inicioExpedienteLocal.setUTCHours(horaIni, minIni, 0, 0);
    const fimExpedienteLocal = new Date(dataLocal);
    fimExpedienteLocal.setUTCHours(horaFim, minFim, 0, 0);

    const inicioExpediente = paraInstanteReal(inicioExpedienteLocal);
    const fimExpediente = paraInstanteReal(fimExpedienteLocal);

    let cursorMs = inicioExpediente.getTime();
    const fimExpedienteMs = fimExpediente.getTime();
    while (cursorMs + duracaoMs <= fimExpedienteMs) {
      candidatos.push(new Date(cursorMs));
      cursorMs += PASSO_GRADE_MS;
    }

    antecedenciaMinimaMs = ignorarAntecedencia
      ? 0
      : regra.antecedencia_minima_horas * 60 * 60 * 1000;
  }

  const agora = Date.now();

  const inicioDiaLocal = new Date(dataLocal);
  inicioDiaLocal.setUTCHours(0, 0, 0, 0);
  const fimDiaLocal = new Date(dataLocal);
  fimDiaLocal.setUTCHours(23, 59, 59, 999);

  const inicioDia = paraInstanteReal(inicioDiaLocal);
  const fimDia = paraInstanteReal(fimDiaLocal);
  const pausaNovaMs = ignorarIntervalo ? 0 : Math.max(0, opcoes?.intervaloMinutos ?? 0) * 60_000;
  const margemBuscaAnteriorMs = Math.max(MARGEM_MAXIMA_BUSCA_MS, pausaNovaMs);
  const margemBuscaPosteriorMs = Math.max(MARGEM_MAXIMA_BUSCA_MS, duracaoMs + pausaNovaMs);

  const [{ rows: ocupados }, { rows: bloqueios }] = await Promise.all([
    pool.query<{ data_hora: string; duracao_minutos: number; intervalo_minutos: number }>(
      `SELECT a.data_hora, a.duracao_minutos, COALESCE(s.intervalo_minutos, a.intervalo_minutos, 0) AS intervalo_minutos
       FROM agendamentos a
       JOIN servicos s ON s.id = a.servico_id
       WHERE a.profissional_id = $1
         AND a.data_hora < $3
         AND a.data_hora + make_interval(mins => a.duracao_minutos + COALESCE(s.intervalo_minutos, a.intervalo_minutos, 0)) > $2
         AND a.status IN ('agendado', 'confirmado')
         AND ($4::integer IS NULL OR a.id <> $4)`,
      [
        profissionalId,
        new Date(inicioDia.getTime() - margemBuscaAnteriorMs),
        new Date(fimDia.getTime() + margemBuscaPosteriorMs),
        agendamentoIdIgnorado ?? null,
      ],
    ),
    modoManual
      ? Promise.resolve({ rows: [] as Array<{ inicio: string; fim: string }> })
      : pool.query<{ inicio: string; fim: string }>(
          `SELECT inicio, fim FROM indisponibilidades
           WHERE profissional_id = $1 AND inicio < $3 AND fim > $2`,
          [profissionalId, inicioDia, fimDia],
        ),
  ]);

  const faixasOcupadas: FaixaAgendamentoOcupado[] = ocupados.map((r) => {
    const inicioMs = new Date(r.data_hora).getTime();
    return {
      inicioMs,
      fimSemPausaMs: inicioMs + r.duracao_minutos * 60_000,
      intervaloMs: Math.max(0, r.intervalo_minutos ?? 0) * 60_000,
    };
  });

  const faixasBloqueadas = bloqueios.map((b) => ({
    inicio: new Date(b.inicio),
    fim: new Date(b.fim),
  }));

  return candidatos.filter((slot) => {
    if (!modoManual) {
      if (ignorarAntecedencia) {
        if (slot.getTime() <= agora) return false;
      } else if (slot.getTime() - agora < antecedenciaMinimaMs) {
        return false;
      }
    }

    if (
      slotConflitaComAgendamentos(
        slot.getTime(),
        duracaoMs,
        pausaNovaMs,
        faixasOcupadas,
        ignorarIntervalo,
      )
    ) {
      return false;
    }

    if (modoManual) return true;

    const slotFim = new Date(slot.getTime() + duracaoMs);
    const conflitaBloqueio = faixasBloqueadas.some((b) => slot < b.fim && slotFim > b.inicio);
    return !conflitaBloqueio;
  });
}

type DadosGradeLote = {
  profissionais: Array<{ id: number; antecedencia_minima_horas: number }>;
  regrasPorProfDia: Map<
    string,
    {
      profissional_id: number;
      dia_semana: number;
      horario_inicio: string;
      horario_fim: string;
    }
  >;
  ocupadosPorProf: Map<number, FaixaAgendamentoOcupado[]>;
  bloqueiosPorProf: Map<number, Array<{ inicio: number; fim: number }>>;
};

async function carregarDadosGradeParaProfissionais(
  profissionais: Array<{ id: number; antecedencia_minima_horas: number }>,
  inicioJanela: Date,
  fimJanela: Date,
  agendamentoIdIgnorado?: number,
  modoManual = false,
): Promise<DadosGradeLote | null> {
  if (profissionais.length === 0) return null;

  const ids = profissionais.map((p) => p.id);

  const [{ rows: regras }, { rows: ocupados }, { rows: bloqueios }] = await Promise.all([
    modoManual
      ? Promise.resolve({
          rows: [] as Array<{
            profissional_id: number;
            dia_semana: number;
            horario_inicio: string;
            horario_fim: string;
          }>,
        })
      : pool.query<{
          profissional_id: number;
          dia_semana: number;
          horario_inicio: string;
          horario_fim: string;
        }>(
          `SELECT profissional_id, dia_semana, horario_inicio, horario_fim
           FROM regras_disponibilidade
           WHERE profissional_id = ANY($1::int[])`,
          [ids],
        ),
    pool.query<{
      profissional_id: number;
      data_hora: string;
      duracao_minutos: number;
      intervalo_minutos: number;
    }>(
      `SELECT a.profissional_id, a.data_hora, a.duracao_minutos, COALESCE(s.intervalo_minutos, a.intervalo_minutos, 0) AS intervalo_minutos
       FROM agendamentos a
       JOIN servicos s ON s.id = a.servico_id
       WHERE a.profissional_id = ANY($1::int[])
         AND a.data_hora < $3
         AND a.data_hora + make_interval(mins => a.duracao_minutos + COALESCE(s.intervalo_minutos, a.intervalo_minutos, 0)) > $2
         AND a.status IN ('agendado', 'confirmado')
         AND ($4::integer IS NULL OR a.id <> $4)`,
      [
        ids,
        new Date(inicioJanela.getTime() - MARGEM_MAXIMA_BUSCA_MS * 2),
        new Date(fimJanela.getTime() + MARGEM_MAXIMA_BUSCA_MS * 2),
        agendamentoIdIgnorado ?? null,
      ],
    ),
    modoManual
      ? Promise.resolve({
          rows: [] as Array<{ profissional_id: number; inicio: string; fim: string }>,
        })
      : pool.query<{ profissional_id: number; inicio: string; fim: string }>(
          `SELECT profissional_id, inicio, fim
           FROM indisponibilidades
           WHERE profissional_id = ANY($1::int[])
             AND inicio < $3 AND fim > $2`,
          [ids, inicioJanela, fimJanela],
        ),
  ]);

  const regrasPorProfDia = new Map<string, (typeof regras)[number]>();
  for (const r of regras) {
    regrasPorProfDia.set(`${r.profissional_id}:${r.dia_semana}`, r);
  }

  const ocupadosPorProf = new Map<number, FaixaAgendamentoOcupado[]>();
  for (const o of ocupados) {
    const ini = new Date(o.data_hora).getTime();
    const lista = ocupadosPorProf.get(o.profissional_id) ?? [];
    lista.push({
      inicioMs: ini,
      fimSemPausaMs: ini + o.duracao_minutos * 60_000,
      intervaloMs: Math.max(0, o.intervalo_minutos ?? 0) * 60_000,
    });
    ocupadosPorProf.set(o.profissional_id, lista);
  }

  const bloqueiosPorProf = new Map<number, Array<{ inicio: number; fim: number }>>();
  for (const b of bloqueios) {
    const lista = bloqueiosPorProf.get(b.profissional_id) ?? [];
    lista.push({ inicio: new Date(b.inicio).getTime(), fim: new Date(b.fim).getTime() });
    bloqueiosPorProf.set(b.profissional_id, lista);
  }

  return { profissionais, regrasPorProfDia, ocupadosPorProf, bloqueiosPorProf };
}

async function carregarDadosGradeEmLote(
  servicoId: number,
  inicioJanela: Date,
  fimJanela: Date,
  agendamentoIdIgnorado?: number,
): Promise<(DadosGradeLote & { intervaloMinutos: number }) | null> {
  const { rows } = await pool.query<{
    id: number | null;
    antecedencia_minima_horas: number | null;
    intervalo_minutos: number;
  }>(
    `SELECT p.id, p.antecedencia_minima_horas, s.intervalo_minutos
     FROM servicos s
     LEFT JOIN profissional_servicos ps ON ps.servico_id = s.id
     LEFT JOIN profissionais p ON p.id = ps.profissional_id AND p.ativo = true
     WHERE s.id = $1`,
    [servicoId],
  );

  const intervaloMinutos = rows[0]?.intervalo_minutos ?? 0;
  const profissionais = rows
    .filter(
      (r): r is { id: number; antecedencia_minima_horas: number; intervalo_minutos: number } =>
        r.id !== null,
    )
    .map((r) => ({
      id: r.id,
      antecedencia_minima_horas: r.antecedencia_minima_horas ?? 0,
    }));

  const dados = await carregarDadosGradeParaProfissionais(
    profissionais,
    inicioJanela,
    fimJanela,
    agendamentoIdIgnorado,
  );
  if (!dados) return null;
  return { ...dados, intervaloMinutos };
}

function coletarSlotsDoDiaEmLote(
  dados: DadosGradeLote,
  dataLocal: Date,
  duracaoMinutos: number,
  agoraMs: number,
  pararNoPrimeiro = false,
  ignorarAntecedencia = false,
  intervaloMinutos = 0,
  modoManual = false,
  ignorarIntervalo = false,
): Date[] {
  if (duracaoMinutos <= 0) return [];

  const diaSemana = dataLocal.getUTCDay();
  const conjuntoDia = new Map<number, Date>();
  const duracaoMs = duracaoMinutos * 60_000;
  const aplicarIgnorarIntervalo = modoManual && ignorarIntervalo;
  const pausaNovaMs = aplicarIgnorarIntervalo ? 0 : Math.max(0, intervaloMinutos) * 60_000;

  for (const prof of dados.profissionais) {
    let inicioExpMs: number;
    let limiteLoopMs: number;
    let incluirLimite = false;

    if (modoManual) {
      const iniLocal = new Date(dataLocal);
      iniLocal.setUTCHours(0, 0, 0, 0);
      const fimLocal = new Date(dataLocal);
      fimLocal.setUTCHours(23, 30, 0, 0);
      inicioExpMs = paraInstanteReal(iniLocal).getTime();
      limiteLoopMs = paraInstanteReal(fimLocal).getTime();
      incluirLimite = true;
    } else {
      const regra = dados.regrasPorProfDia.get(`${prof.id}:${diaSemana}`);
      if (!regra) continue;

      const [horaIni, minIni] = regra.horario_inicio.split(':').map(Number);
      const [horaFim, minFim] = regra.horario_fim.split(':').map(Number);

      const iniLocal = new Date(dataLocal);
      iniLocal.setUTCHours(horaIni, minIni, 0, 0);
      const fimLocal = new Date(dataLocal);
      fimLocal.setUTCHours(horaFim, minFim, 0, 0);

      inicioExpMs = paraInstanteReal(iniLocal).getTime();
      limiteLoopMs = paraInstanteReal(fimLocal).getTime();
    }

    const antecedenciaMinimaMs =
      modoManual || ignorarAntecedencia ? 0 : prof.antecedencia_minima_horas * 60 * 60 * 1000;
    const faixasOc = dados.ocupadosPorProf.get(prof.id) ?? [];
    const faixasBl = modoManual ? [] : (dados.bloqueiosPorProf.get(prof.id) ?? []);

    for (
      let slotMs = inicioExpMs;
      incluirLimite ? slotMs <= limiteLoopMs : slotMs + duracaoMs <= limiteLoopMs;
      slotMs += PASSO_GRADE_MS
    ) {
      if (!modoManual) {
        if (ignorarAntecedencia) {
          if (slotMs <= agoraMs) continue;
        } else if (slotMs - agoraMs < antecedenciaMinimaMs) {
          continue;
        }
      }
      if (conjuntoDia.has(slotMs)) continue;

      const slotFimMs = slotMs + duracaoMs;
      if (
        slotConflitaComAgendamentos(
          slotMs,
          duracaoMs,
          pausaNovaMs,
          faixasOc,
          aplicarIgnorarIntervalo,
        )
      ) {
        continue;
      }
      if (!modoManual && faixasBl.some((b) => slotMs < b.fim && slotFimMs > b.inicio)) continue;

      const instante = new Date(slotMs);
      if (pararNoPrimeiro) return [instante];
      conjuntoDia.set(slotMs, instante);
    }
  }

  return [...conjuntoDia.values()].sort((a, b) => a.getTime() - b.getTime());
}

// Retorna as datas (YYYY-MM-DD em BRT) que possuem ao menos um horário disponível
// na janela [dataInicioYYYYMMDD, dataFimYYYYMMDD] com no máximo 4 queries em lote.
export async function consultarDatasDisponiveisParaServico(
  servicoId: number,
  duracaoMinutos: number,
  dataInicioYYYYMMDD: string,
  dataFimYYYYMMDD: string,
  agendamentoIdIgnorado?: number,
): Promise<string[]> {
  if (duracaoMinutos <= 0) return [];

  const inicioBase = criarDataBRT(dataInicioYYYYMMDD);
  const fimBase = criarDataBRT(dataFimYYYYMMDD);
  if (dataInicioYYYYMMDD > dataFimYYYYMMDD) return [];

  const primeiroLocal = paraHorarioLocal(inicioBase);
  primeiroLocal.setUTCHours(0, 0, 0, 0);
  const ultimoLocal = paraHorarioLocal(fimBase);
  ultimoLocal.setUTCHours(23, 59, 59, 999);

  const dados = await carregarDadosGradeEmLote(
    servicoId,
    paraInstanteReal(primeiroLocal),
    paraInstanteReal(ultimoLocal),
    agendamentoIdIgnorado,
  );
  if (!dados) return [];

  const agoraMs = Date.now();
  const datasDisponiveis: string[] = [];
  const totalDias = Math.round((fimBase.getTime() - inicioBase.getTime()) / (24 * 60 * 60 * 1000));

  for (let i = 0; i <= totalDias; i += 1) {
    const dia = new Date(inicioBase.getTime() + i * 24 * 60 * 60 * 1000);
    const dataLocal = paraHorarioLocal(dia);
    const slots = coletarSlotsDoDiaEmLote(
      dados,
      dataLocal,
      duracaoMinutos,
      agoraMs,
      true,
      false,
      dados.intervaloMinutos,
    );
    if (slots.length > 0) {
      datasDisponiveis.push(formatarDataYYYYMMDD(dia));
    }
  }

  return datasDisponiveis;
}

export async function consultarDatasDisponiveisParaProfissional(
  profissionalId: number,
  duracaoMinutos: number,
  dataInicioYYYYMMDD: string,
  dataFimYYYYMMDD: string,
  agendamentoIdIgnorado?: number,
  opcoes?: {
    ignorarAntecedencia?: boolean;
    intervaloMinutos?: number;
    modoManual?: boolean;
    ignorarIntervalo?: boolean;
  },
): Promise<string[]> {
  if (duracaoMinutos <= 0) return [];

  const inicioBase = criarDataBRT(dataInicioYYYYMMDD);
  const fimBase = criarDataBRT(dataFimYYYYMMDD);
  if (dataInicioYYYYMMDD > dataFimYYYYMMDD) return [];

  const { rows: profissionais } = await pool.query<{
    id: number;
    antecedencia_minima_horas: number;
  }>(`SELECT id, antecedencia_minima_horas FROM profissionais WHERE id = $1`, [profissionalId]);

  const primeiroLocal = paraHorarioLocal(inicioBase);
  primeiroLocal.setUTCHours(0, 0, 0, 0);
  const ultimoLocal = paraHorarioLocal(fimBase);
  ultimoLocal.setUTCHours(23, 59, 59, 999);

  const modoManual = Boolean(opcoes?.modoManual);
  const dados = await carregarDadosGradeParaProfissionais(
    profissionais,
    paraInstanteReal(primeiroLocal),
    paraInstanteReal(ultimoLocal),
    agendamentoIdIgnorado,
    modoManual,
  );
  if (!dados) return [];

  const agoraMs = Date.now();
  const ignorarAntecedencia = modoManual || Boolean(opcoes?.ignorarAntecedencia);
  const ignorarIntervalo = modoManual && Boolean(opcoes?.ignorarIntervalo);
  const datasDisponiveis: string[] = [];
  const totalDias = Math.round((fimBase.getTime() - inicioBase.getTime()) / (24 * 60 * 60 * 1000));

  for (let i = 0; i <= totalDias; i += 1) {
    const dia = new Date(inicioBase.getTime() + i * 24 * 60 * 60 * 1000);
    const dataLocal = paraHorarioLocal(dia);
    const slots = coletarSlotsDoDiaEmLote(
      dados,
      dataLocal,
      duracaoMinutos,
      agoraMs,
      true,
      ignorarAntecedencia,
      opcoes?.intervaloMinutos ?? 0,
      modoManual,
      ignorarIntervalo,
    );
    if (slots.length > 0) {
      datasDisponiveis.push(formatarDataYYYYMMDD(dia));
    }
  }

  return datasDisponiveis;
}

// Busca os próximos horários disponíveis para um serviço em uma janela de `dias`
// executando no máximo 4 queries em lote (em vez de N+1 por dia e por profissional).
export async function consultarProximosHorariosParaServico(
  servicoId: number,
  duracaoMinutos: number,
  dias: number,
  maxHorarios: number,
  agendamentoIdIgnorado?: number,
): Promise<Date[]> {
  if (dias <= 0 || maxHorarios <= 0 || duracaoMinutos <= 0) return [];

  const agoraMs = Date.now();
  const diasDatas = Array.from(
    { length: dias },
    (_, i) => new Date(agoraMs + i * 24 * 60 * 60 * 1000),
  );
  const primeiroLocal = paraHorarioLocal(diasDatas[0]);
  primeiroLocal.setUTCHours(0, 0, 0, 0);
  const ultimoLocal = paraHorarioLocal(diasDatas[diasDatas.length - 1]);
  ultimoLocal.setUTCHours(23, 59, 59, 999);

  const dados = await carregarDadosGradeEmLote(
    servicoId,
    paraInstanteReal(primeiroLocal),
    paraInstanteReal(ultimoLocal),
    agendamentoIdIgnorado,
  );
  if (!dados) return [];

  const encontrados: Date[] = [];

  for (const dia of diasDatas) {
    if (encontrados.length >= maxHorarios) break;
    const ordenadosDia = coletarSlotsDoDiaEmLote(
      dados,
      paraHorarioLocal(dia),
      duracaoMinutos,
      agoraMs,
      false,
      false,
      dados.intervaloMinutos,
    );
    for (const horario of ordenadosDia) {
      if (encontrados.length >= maxHorarios) break;
      encontrados.push(horario);
    }
  }

  return encontrados;
}

export async function consultarHorariosDisponiveisParaServico(
  servicoId: number,
  data: Date,
  duracaoMinutos: number,
  agendamentoIdIgnorado?: number,
): Promise<Date[]> {
  const [{ rows: profissionais }, { rows: servicos }] = await Promise.all([
    pool.query(
      `SELECT p.id FROM profissionais p
       JOIN profissional_servicos ps ON ps.profissional_id = p.id
       WHERE ps.servico_id = $1 AND p.ativo = true`,
      [servicoId],
    ),
    pool.query<{ intervalo_minutos: number }>(
      `SELECT intervalo_minutos FROM servicos WHERE id = $1`,
      [servicoId],
    ),
  ]);
  const intervaloMinutos = servicos[0]?.intervalo_minutos ?? 0;

  const conjunto = new Map<number, Date>();
  for (const { id: profissionalId } of profissionais) {
    const horarios = await consultarHorariosDisponiveis(
      profissionalId,
      data,
      duracaoMinutos,
      agendamentoIdIgnorado,
      { intervaloMinutos },
    );
    for (const horario of horarios) {
      conjunto.set(horario.getTime(), horario);
    }
  }

  return [...conjunto.values()].sort((a, b) => a.getTime() - b.getTime());
}

export async function obterProfissionalDisponivel(
  servicoId: number,
  dataHora: Date,
  duracaoMinutos: number,
  agendamentoIdIgnorado?: number,
  profissionalPreferencialId?: number,
): Promise<number> {
  const dataLocal = paraHorarioLocal(dataHora);
  const inicioDiaLocal = new Date(dataLocal);
  inicioDiaLocal.setUTCHours(0, 0, 0, 0);
  const fimDiaLocal = new Date(dataLocal);
  fimDiaLocal.setUTCHours(23, 59, 59, 999);
  const inicioDia = paraInstanteReal(inicioDiaLocal);
  const fimDia = paraInstanteReal(fimDiaLocal);

  // Prioriza o profissional preferencial (ex.: na remarcação) e distribui os demais
  // pela menor carga de agendamentos ativos no dia, evitando lotar sempre o menor id.
  const [{ rows: profissionais }, { rows: servicos }] = await Promise.all([
    pool.query<{ id: number }>(
      `SELECT p.id
       FROM profissionais p
       JOIN profissional_servicos ps ON ps.profissional_id = p.id
       LEFT JOIN agendamentos a
         ON a.profissional_id = p.id
        AND a.status IN ('agendado', 'confirmado')
        AND a.data_hora BETWEEN $2 AND $3
        AND ($4::integer IS NULL OR a.id <> $4)
       WHERE ps.servico_id = $1 AND p.ativo = true
       GROUP BY p.id
       ORDER BY
         CASE WHEN $5::integer IS NOT NULL AND p.id = $5 THEN 0 ELSE 1 END ASC,
         COUNT(a.id) ASC,
         p.id ASC`,
      [
        servicoId,
        inicioDia,
        fimDia,
        agendamentoIdIgnorado ?? null,
        profissionalPreferencialId ?? null,
      ],
    ),
    pool.query<{ intervalo_minutos: number }>(
      `SELECT intervalo_minutos FROM servicos WHERE id = $1`,
      [servicoId],
    ),
  ]);
  const intervaloMinutos = servicos[0]?.intervalo_minutos ?? 0;

  for (const { id: profissionalId } of profissionais) {
    const horarios = await consultarHorariosDisponiveis(
      profissionalId,
      dataHora,
      duracaoMinutos,
      agendamentoIdIgnorado,
      { intervaloMinutos },
    );
    if (horarios.some((h) => h.getTime() === dataHora.getTime())) {
      return profissionalId;
    }
  }

  throw new AppError('Esse horário acabou de ser ocupado, escolha outro');
}

export async function validarHorarioDisponivel(
  profissionalId: number,
  dataHora: Date,
  duracaoMinutos: number,
  agendamentoIdIgnorado?: number,
  intervaloMinutos = 0,
) {
  const disponiveis = await consultarHorariosDisponiveis(
    profissionalId,
    dataHora,
    duracaoMinutos,
    agendamentoIdIgnorado,
    { intervaloMinutos },
  );

  const valido = disponiveis.some((d) => d.getTime() === dataHora.getTime());

  if (!valido) {
    throw new AppError('Horário fora do expediente ou indisponível para agendamento');
  }
}
