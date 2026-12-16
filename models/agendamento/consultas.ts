import { pool } from '@/infra/database';
import { inicioDoDiaBRT, fimDoDiaBRT } from '@/infra/data';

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

    condicoes.push(`a.data_hora BETWEEN $${valores.length - 1} AND $${valores.length}`);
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

    condicoes.push(`a.data_hora BETWEEN $${valores.length - 1} AND $${valores.length}`);
  }

  const { rows } = await pool.query(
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
  );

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
  };
}
