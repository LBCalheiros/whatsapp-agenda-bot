import { pool } from '@/infra/database';
import { inicioDoDiaBRT, fimDoDiaBRT, formatarDataYYYYMMDD, paraHorarioLocal } from '@/infra/data';
import type { MeioPagamento } from '@/lib/pagamento';

export const DIAS_HISTORICO = 30;

export async function listarAgendamentos(filtros: {
  clienteId?: number;
  clienteIds?: number[];
  profissionalId?: number;
  servicoId?: number;
  buscaCliente?: string;
  dataInicio?: Date;
  dataFim?: Date;
  status?: string;
  apenasFuturos?: boolean;
  incluirAtivosPassados?: boolean;
  historico?: boolean;
  limite?: number;
  offset?: number;
}) {
  const condicoes: string[] = [];
  const valores: unknown[] = [];

  if (filtros.clienteId) {
    valores.push(filtros.clienteId);
    condicoes.push(`a.cliente_id = $${valores.length}`);
  }

  if (filtros.clienteIds && filtros.clienteIds.length > 0) {
    valores.push(filtros.clienteIds);
    condicoes.push(`a.cliente_id = ANY($${valores.length}::int[])`);
  }

  if (filtros.profissionalId) {
    valores.push(filtros.profissionalId);
    condicoes.push(`a.profissional_id = $${valores.length}`);
  }

  if (filtros.servicoId) {
    valores.push(filtros.servicoId);
    condicoes.push(`a.servico_id = $${valores.length}`);
  }

  if (filtros.buscaCliente) {
    const buscaEscapada = filtros.buscaCliente.replace(/[%_\\]/g, '\\$&');
    valores.push(`%${buscaEscapada}%`);
    condicoes.push(
      `(c.nome ILIKE $${valores.length} ESCAPE '\\' OR c.telefone ILIKE $${valores.length} ESCAPE '\\')`,
    );
  }

  if (filtros.status) {
    valores.push(filtros.status);
    condicoes.push(`a.status = $${valores.length}`);
  }

  if (filtros.apenasFuturos) {
    valores.push(new Date());
    const futuro = `(a.data_hora >= $${valores.length} AND a.status != 'cancelado')`;

    // agendamentos ativos cujo horário já passou continuam listados até alguém
    // marcá-los como concluído ou não compareceu
    condicoes.push(
      filtros.incluirAtivosPassados
        ? `(${futuro} OR a.status IN ('agendado', 'confirmado'))`
        : futuro,
    );
  }

  if (filtros.historico) {
    const agora = new Date();
    const limite = new Date(agora.getTime() - DIAS_HISTORICO * 24 * 60 * 60 * 1000);

    valores.push(limite, agora);

    const iLimite = valores.length - 1;
    const iAgora = valores.length;

    condicoes.push(`(
      (a.status IN ('completo', 'nao_compareceu') AND a.data_hora BETWEEN $${iLimite} AND $${iAgora})
      OR (a.status = 'cancelado' AND EXISTS (
        SELECT 1
        FROM historico_agendamentos h
        WHERE h.agendamento_id = a.id
          AND h.status_novo = 'cancelado'
          AND h.alterado_em BETWEEN $${iLimite} AND $${iAgora}
      ))
    )`);
  }

  if (filtros.dataInicio && filtros.dataFim) {
    const inicioDia = inicioDoDiaBRT(filtros.dataInicio);
    const fimDia = fimDoDiaBRT(filtros.dataFim);

    valores.push(inicioDia, fimDia);
    const iInicio = valores.length - 1;
    const iFim = valores.length;

    condicoes.push(`(
      a.data_hora BETWEEN $${iInicio} AND $${iFim}
      OR (
        a.status IN ('agendado', 'confirmado')
        AND a.data_hora < $${iInicio}
        AND a.data_hora + make_interval(mins => a.duracao_minutos) > $${iInicio}
      )
    )`);
  }

  const where = condicoes.length > 0 ? `WHERE ${condicoes.join(' AND ')}` : '';
  const ordem = filtros.historico ? 'a.data_hora DESC' : 'a.data_hora ASC';

  let clausulaPaginacao = '';
  if (filtros.limite && Number.isInteger(filtros.limite) && filtros.limite > 0) {
    valores.push(filtros.limite);
    clausulaPaginacao += ` LIMIT $${valores.length}`;
  }
  if (filtros.offset !== undefined && Number.isInteger(filtros.offset) && filtros.offset > 0) {
    valores.push(filtros.offset);
    clausulaPaginacao += ` OFFSET $${valores.length}`;
  }

  const { rows } = await pool.query(
    `SELECT
       a.*,
       c.nome AS cliente_nome,
       c.telefone AS cliente_telefone,
       p.nome AS profissional_nome,
       s.nome AS servico_nome
     FROM agendamentos a
     JOIN clientes c ON c.id = a.cliente_id
     JOIN profissionais p ON p.id = a.profissional_id
     JOIN servicos s ON s.id = a.servico_id
     ${where}
     ORDER BY ${ordem}
     ${clausulaPaginacao}`,
    valores,
  );

  return rows;
}

export type AgendamentoEmBloqueio = {
  id: number;
  data_hora: string;
  duracao_minutos: number;
  status: 'agendado' | 'confirmado';
  cliente_id: number;
  cliente_nome: string | null;
  cliente_telefone: string;
  profissional_id: number;
  profissional_nome: string;
  servico_nome: string;
  bloqueio_id: number;
  bloqueio_inicio: string;
  bloqueio_fim: string;
  bloqueio_motivo: string | null;
};

export async function listarAgendamentosEmDiasBloqueados(
  agora: Date = new Date(),
): Promise<AgendamentoEmBloqueio[]> {
  const inicioHoje = inicioDoDiaBRT(agora);

  const { rows } = await pool.query<AgendamentoEmBloqueio>(
    `SELECT *
     FROM (
       SELECT DISTINCT ON (a.id)
         a.id,
         a.data_hora,
         a.duracao_minutos,
         a.status,
         a.cliente_id,
         c.nome AS cliente_nome,
         c.telefone AS cliente_telefone,
         a.profissional_id,
         p.nome AS profissional_nome,
         s.nome AS servico_nome,
         b.id AS bloqueio_id,
         b.inicio AS bloqueio_inicio,
         b.fim AS bloqueio_fim,
         b.motivo AS bloqueio_motivo
       FROM agendamentos a
       JOIN clientes c ON c.id = a.cliente_id
       JOIN profissionais p ON p.id = a.profissional_id
       JOIN servicos s ON s.id = a.servico_id
       JOIN indisponibilidades b
         ON b.profissional_id = a.profissional_id
        AND b.fim > $1
        AND a.data_hora < b.fim
        AND a.data_hora + make_interval(mins => a.duracao_minutos) > b.inicio
       WHERE a.status IN ('agendado', 'confirmado')
         AND a.data_hora >= $1
       ORDER BY a.id, b.inicio ASC
     ) conflitos
     ORDER BY conflitos.data_hora ASC, conflitos.id ASC`,
    [inicioHoje],
  );

  return rows;
}

export async function contarResumoAgendamentosFuturos(
  agora: Date,
  fimDeHoje: Date,
  fimDaSemana: Date,
): Promise<{ agendamentosHoje: number; agendamentosSemana: number }> {
  const { rows } = await pool.query<{
    agendamentos_hoje: number;
    agendamentos_semana: number;
  }>(
    `SELECT
       COUNT(*) FILTER (WHERE data_hora <= $2)::int AS agendamentos_hoje,
       COUNT(*) FILTER (WHERE data_hora <= $3)::int AS agendamentos_semana
     FROM agendamentos
     WHERE data_hora >= $1
       AND status != 'cancelado'`,
    [agora, fimDeHoje, fimDaSemana],
  );

  return {
    agendamentosHoje: rows[0]?.agendamentos_hoje ?? 0,
    agendamentosSemana: rows[0]?.agendamentos_semana ?? 0,
  };
}

export async function calcularReceita(filtros: { dataInicio?: Date; dataFim?: Date }) {
  const condicoes = [`a.status = 'completo'`];
  const valores: unknown[] = [];

  if (filtros.dataInicio && filtros.dataFim) {
    const inicioDia = inicioDoDiaBRT(filtros.dataInicio);
    const fimDia = fimDoDiaBRT(filtros.dataFim);

    valores.push(inicioDia, fimDia);
    const iInicio = valores.length - 1;
    const iFim = valores.length;

    condicoes.push(`(
      a.data_hora BETWEEN $${iInicio} AND $${iFim}
      OR (
        a.status IN ('agendado', 'confirmado')
        AND a.data_hora < $${iInicio}
        AND a.data_hora + make_interval(mins => a.duracao_minutos) > $${iInicio}
      )
    )`);
  }

  const [{ rows }, { rows: linhasPagamento }] = await Promise.all([
    pool.query(
      `SELECT
         s.id AS servico_id,
         s.nome AS servico_nome,
         COUNT(*)::int AS quantidade,
         COALESCE(SUM(a.preco), 0) AS total,
         COUNT(*) FILTER (WHERE a.preco IS NULL)::int AS sem_preco
       FROM agendamentos a
       JOIN servicos s ON s.id = a.servico_id
       WHERE ${condicoes.join(' AND ')}
       GROUP BY s.id, s.nome
       ORDER BY total DESC`,
      valores,
    ),
    pool.query<{
      meio_pagamento: MeioPagamento | null;
      quantidade: number;
      total: string;
      sem_preco: number;
    }>(
      `SELECT
         a.meio_pagamento,
         COUNT(*)::int AS quantidade,
         COALESCE(SUM(a.preco), 0) AS total,
         COUNT(*) FILTER (WHERE a.preco IS NULL)::int AS sem_preco
       FROM agendamentos a
       WHERE ${condicoes.join(' AND ')}
       GROUP BY a.meio_pagamento
       ORDER BY total DESC, quantidade DESC`,
      valores,
    ),
  ]);

  const totalGeral = rows.reduce((soma, r) => soma + Number(r.total), 0);
  const quantidadeSemPreco = rows.reduce((soma, r) => soma + r.sem_preco, 0);

  return {
    totalGeral,
    quantidadeSemPreco,
    porServico: rows.map((r) => ({
      servicoId: r.servico_id,
      servicoNome: r.servico_nome,
      quantidade: r.quantidade,
      total: Number(r.total),
      quantidadeSemPreco: r.sem_preco,
    })),
    porMeioPagamento: linhasPagamento.map((r) => ({
      meioPagamento: (r.meio_pagamento as MeioPagamento | null) ?? null,
      quantidade: r.quantidade,
      total: Number(r.total),
      quantidadeSemPreco: r.sem_preco,
    })),
  };
}

export type AgendamentoParaPlanilha = {
  id: number;
  data_hora: string | Date;
  status: 'agendado' | 'confirmado' | 'cancelado' | 'completo' | 'nao_compareceu';
  duracao_minutos: number;
  intervalo_minutos: number;
  preco: string | null;
  meio_pagamento: MeioPagamento | null;
  lembrete_enviado: boolean;
  observacoes: string | null;
  criado_em: string | Date;
  cliente_nome: string | null;
  cliente_telefone: string;
  profissional_id: number;
  profissional_nome: string;
  servico_id: number;
  servico_nome: string;
};

export async function listarAgendamentosParaPlanilha(filtros: {
  dataInicio?: Date;
  dataFim?: Date;
}): Promise<AgendamentoParaPlanilha[]> {
  const condicoes: string[] = [];
  const valores: unknown[] = [];

  if (filtros.dataInicio && filtros.dataFim) {
    valores.push(inicioDoDiaBRT(filtros.dataInicio), fimDoDiaBRT(filtros.dataFim));
    condicoes.push(`a.data_hora BETWEEN $1 AND $2`);
  }

  const where = condicoes.length > 0 ? `WHERE ${condicoes.join(' AND ')}` : '';

  const { rows } = await pool.query<AgendamentoParaPlanilha>(
    `SELECT
       a.id,
       a.data_hora,
       a.status,
       a.duracao_minutos,
       a.intervalo_minutos,
       a.preco,
       a.meio_pagamento,
       a.lembrete_enviado,
       a.observacoes,
       a.criado_em,
       c.nome AS cliente_nome,
       c.telefone AS cliente_telefone,
       p.id AS profissional_id,
       p.nome AS profissional_nome,
       s.id AS servico_id,
       s.nome AS servico_nome
     FROM agendamentos a
     JOIN clientes c ON c.id = a.cliente_id
     JOIN profissionais p ON p.id = a.profissional_id
     JOIN servicos s ON s.id = a.servico_id
     ${where}
     ORDER BY a.data_hora ASC, a.id ASC`,
    valores,
  );

  return rows;
}

const DIAS_SEMANA_ROTULO = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

export async function obterEstatisticasDashboard(agora: Date = new Date()) {
  const inicioHistorico = inicioDoDiaBRT(new Date(agora.getTime() - 6 * 24 * 60 * 60 * 1000));
  const fimFuturo = fimDoDiaBRT(new Date(agora.getTime() + 6 * 24 * 60 * 60 * 1000));
  const inicio30Dias = inicioDoDiaBRT(new Date(agora.getTime() - 29 * 24 * 60 * 60 * 1000));

  const [
    { rows: porDiaRows },
    { rows: resumo30Rows },
    { rows: topServicoRows },
    { rows: picoRows },
  ] = await Promise.all([
    pool.query<{
      dia: string;
      agendado: number;
      confirmado: number;
      completo: number;
      cancelado: number;
      nao_compareceu: number;
    }>(
      `SELECT
           to_char(a.data_hora AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM-DD') AS dia,
           COUNT(*) FILTER (WHERE a.status = 'agendado')::int AS agendado,
           COUNT(*) FILTER (WHERE a.status = 'confirmado')::int AS confirmado,
           COUNT(*) FILTER (WHERE a.status = 'completo')::int AS completo,
           COUNT(*) FILTER (WHERE a.status = 'cancelado')::int AS cancelado,
           COUNT(*) FILTER (WHERE a.status = 'nao_compareceu')::int AS nao_compareceu
         FROM agendamentos a
         WHERE a.data_hora BETWEEN $1 AND $2
         GROUP BY 1
         ORDER BY 1`,
      [inicioHistorico, fimFuturo],
    ),
    pool.query<{ concluidos: number; faltas: number }>(
      `SELECT
           COUNT(*) FILTER (WHERE status = 'completo')::int AS concluidos,
           COUNT(*) FILTER (WHERE status = 'nao_compareceu')::int AS faltas
         FROM agendamentos
         WHERE data_hora BETWEEN $1 AND $2`,
      [inicio30Dias, fimDoDiaBRT(agora)],
    ),
    pool.query<{ nome: string; total: number }>(
      `SELECT s.nome, COUNT(*)::int AS total
         FROM agendamentos a
         JOIN servicos s ON s.id = a.servico_id
         WHERE a.data_hora >= $1 AND a.status != 'cancelado'
         GROUP BY s.id, s.nome
         ORDER BY total DESC, s.nome ASC
         LIMIT 1`,
      [inicio30Dias],
    ),
    pool.query<{ hora: number; total: number }>(
      `SELECT
           EXTRACT(HOUR FROM a.data_hora AT TIME ZONE 'America/Sao_Paulo')::int AS hora,
           COUNT(*)::int AS total
         FROM agendamentos a
         WHERE a.data_hora >= $1 AND a.status != 'cancelado'
         GROUP BY 1
         ORDER BY total DESC, hora ASC
         LIMIT 1`,
      [inicio30Dias],
    ),
  ]);

  const mapaDias = new Map(porDiaRows.map((r) => [r.dia, r]));

  const criarSerie = (offsetInicial: number) =>
    Array.from({ length: 7 }, (_, i) => {
      const dataObj = new Date(agora.getTime() + (offsetInicial + i) * 24 * 60 * 60 * 1000);
      const data = formatarDataYYYYMMDD(dataObj);
      const diaSemana = paraHorarioLocal(dataObj).getUTCDay();
      const row = mapaDias.get(data);
      const agendado = row?.agendado ?? 0;
      const confirmado = row?.confirmado ?? 0;
      const completo = row?.completo ?? 0;
      const cancelado = row?.cancelado ?? 0;
      const naoCompareceu = row?.nao_compareceu ?? 0;

      return {
        data,
        rotulo: DIAS_SEMANA_ROTULO[diaSemana],
        ativos: agendado + confirmado,
        confirmados: confirmado,
        pendentes: agendado,
        concluidos: completo,
        faltasCancelados: cancelado + naoCompareceu,
      };
    });

  const concluidos30 = resumo30Rows[0]?.concluidos ?? 0;
  const faltas30 = resumo30Rows[0]?.faltas ?? 0;
  const baseComparecimento = concluidos30 + faltas30;
  const taxaComparecimento =
    baseComparecimento > 0 ? Math.round((concluidos30 / baseComparecimento) * 100) : null;

  return {
    ultimos7Dias: criarSerie(-6),
    proximos7Dias: criarSerie(0),
    resumoPeriodo: {
      taxaComparecimento,
      servicoMaisProcurado: topServicoRows[0] ?? null,
      horarioPico:
        picoRows[0] !== undefined ? `${String(picoRows[0].hora).padStart(2, '0')}h` : null,
    },
  };
}
