import { pool } from '@/infra/database';
import { AppError } from '@/infra/errors';
import { comLockDeAgendamento } from '@/infra/lockAgendamento';
import { DIAS_HISTORICO } from './consultas';

// Agendamentos que já saíram da janela do Histórico (últimos DIAS_HISTORICO dias), com a
// mesma regra da listagem: concluído e não compareceu contam pela data do atendimento;
// cancelado conta pela data do cancelamento. Agendado e confirmado nunca entram, mesmo
// antigos, porque ainda precisam ser concluídos ou marcados como não compareceu.
const CONDICAO_AGENDAMENTO_ANTIGO = `(
  (a.status IN ('completo', 'nao_compareceu') AND a.data_hora < $1)
  OR (a.status = 'cancelado' AND NOT EXISTS (
    SELECT 1
    FROM historico_agendamentos h
    WHERE h.agendamento_id = a.id
      AND h.status_novo = 'cancelado'
      AND h.alterado_em >= $1
  ))
)`;

function limiteDoHistorico(): Date {
  return new Date(Date.now() - DIAS_HISTORICO * 24 * 60 * 60 * 1000);
}

export async function contarAgendamentosAntigos(): Promise<{ total: number; limite: Date }> {
  const limite = limiteDoHistorico();

  const { rows } = await pool.query(
    `SELECT COUNT(*)::int AS total FROM agendamentos a WHERE ${CONDICAO_AGENDAMENTO_ANTIGO}`,
    [limite],
  );

  return { total: rows[0].total, limite };
}

// Apaga de vez, e o histórico de status de cada um sai junto (cascade). A receita desses
// períodos deixa de existir, porque ela é calculada em cima dos agendamentos concluídos.
export async function limparAgendamentosAntigos(): Promise<{ removidos: number; limite: Date }> {
  const limite = limiteDoHistorico();

  const { rowCount } = await pool.query(
    `DELETE FROM agendamentos a WHERE ${CONDICAO_AGENDAMENTO_ANTIGO}`,
    [limite],
  );

  return { removidos: rowCount ?? 0, limite };
}

// Exclui manualmente agendamentos finalizados, independentemente da idade.
// O histórico de status sai junto (ON DELETE CASCADE) e conversas associadas têm
// agendamento_id definido como NULL (ON DELETE SET NULL). Agendamentos ativos precisam
// ser concluídos, cancelados ou marcados como não compareceu antes da exclusão.
export async function excluirAgendamento(id: number): Promise<{ id: number }> {
  return comLockDeAgendamento(id, async () => {
    const { rows: existentes } = await pool.query<{ status: string }>(
      `SELECT status FROM agendamentos WHERE id = $1`,
      [id],
    );
    if (existentes.length === 0) {
      throw new AppError('Agendamento não encontrado', 404);
    }

    if (!['completo', 'cancelado', 'nao_compareceu'].includes(existentes[0].status)) {
      throw new AppError(
        'Finalize o agendamento como concluído, cancelado ou não compareceu antes de excluí-lo',
        409,
      );
    }

    const { rows } = await pool.query(`DELETE FROM agendamentos WHERE id = $1 RETURNING id`, [id]);
    if (rows.length === 0) {
      throw new AppError('Agendamento não encontrado', 404);
    }
    return { id: rows[0].id as number };
  });
}
