import { comAdvisoryLockTransacional } from '@/infra/database';
import { variantesDoTelefone } from '@/infra/telefone';

/**
 * Serializa a execução de `fn` por telefone usando um advisory lock transacional
 * do Postgres (`pg_advisory_xact_lock`), compatível com transaction pooling
 * (Neon/PgBouncer) e normalizado para variantes com/sem 9º dígito.
 */
const NAMESPACE_CONVERSA = 1;

function chaveCanonicaTelefone(telefone: string): string {
  const variantes = variantesDoTelefone(telefone);
  return [...variantes].sort()[0] ?? telefone;
}

export async function comLockDeConversa<T>(telefone: string, fn: () => Promise<T>): Promise<T> {
  return comAdvisoryLockTransacional(
    'SELECT pg_advisory_xact_lock($1, hashtext($2))',
    [NAMESPACE_CONVERSA, chaveCanonicaTelefone(telefone)],
    fn,
  );
}
