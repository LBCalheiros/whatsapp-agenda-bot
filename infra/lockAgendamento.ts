import { pool } from '@/infra/database';

const NAMESPACE_AGENDAMENTO = 2;

export async function comLockDeAgendamento<T>(
  agendamentoId: number,
  fn: () => Promise<T>,
): Promise<T> {
  const client = await pool.connect();

  try {
    await client.query('SELECT pg_advisory_lock($1, $2)', [NAMESPACE_AGENDAMENTO, agendamentoId]);

    try {
      return await fn();
    } finally {
      await client.query('SELECT pg_advisory_unlock($1, $2)', [
        NAMESPACE_AGENDAMENTO,
        agendamentoId,
      ]);
    }
  } finally {
    client.release();
  }
}
