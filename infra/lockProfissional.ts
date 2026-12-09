import { comAdvisoryLockTransacional } from '@/infra/database';

const NAMESPACE_PROFISSIONAL = 3;

export async function comLockDeProfissional<T>(
  profissionalId: number,
  fn: () => Promise<T>,
): Promise<T> {
  return comAdvisoryLockTransacional(
    'SELECT pg_advisory_xact_lock($1, $2)',
    [NAMESPACE_PROFISSIONAL, profissionalId],
    fn,
  );
}
