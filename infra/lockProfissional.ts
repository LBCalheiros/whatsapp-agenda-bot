import { pool } from '@/infra/database';

const NAMESPACE_PROFISSIONAL = 3;

export async function comLockDeProfissional<T>(
  profissionalId: number,
  fn: () => Promise<T>,
): Promise<T> {
  const client = await pool.connect();

  try {
    await client.query('SELECT pg_advisory_lock($1, $2)', [NAMESPACE_PROFISSIONAL, profissionalId]);

    try {
      return await fn();
    } finally {
      await client.query('SELECT pg_advisory_unlock($1, $2)', [
        NAMESPACE_PROFISSIONAL,
        profissionalId,
      ]);
    }
  } finally {
    client.release();
  }
}
