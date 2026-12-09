import { comAdvisoryLockTransacional } from '@/infra/database';

const NAMESPACE_AGENDAMENTO = 2;

export async function comLockDeAgendamento<T>(
  agendamentoId: number,
  fn: () => Promise<T>,
): Promise<T> {
  return comAdvisoryLockTransacional(
    'SELECT pg_advisory_xact_lock($1, $2)',
    [NAMESPACE_AGENDAMENTO, agendamentoId],
    fn,
  );
}
