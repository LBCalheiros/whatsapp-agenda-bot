import { AsyncLocalStorage } from 'node:async_hooks';
import { Pool, PoolClient } from 'pg';
import { logger } from '@/infra/logger';
import { normalizarUrlBanco } from '@/infra/scripts/normalizar-url-banco';

function lerInteiroPositivo(valor: string | undefined, padrao: number): number {
  const parsed = Number(valor);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : padrao;
}

const globalParaPool = globalThis as typeof globalThis & {
  __whatsappAgendaPool?: Pool;
};

function criarPool(): Pool {
  const instancia = new Pool({
    connectionString: normalizarUrlBanco(process.env.DATABASE_URL),
    max: lerInteiroPositivo(process.env.PG_POOL_MAX, 20),
    connectionTimeoutMillis: lerInteiroPositivo(process.env.PG_CONNECTION_TIMEOUT_MS, 10_000),
    idleTimeoutMillis: lerInteiroPositivo(process.env.PG_IDLE_TIMEOUT_MS, 30_000),
  });

  instancia.on('error', (error) => {
    logger.error({ error }, 'Erro inesperado em conexão ociosa do pool PostgreSQL');
  });

  return instancia;
}

export const pool: Pool =
  process.env.NODE_ENV === 'development'
    ? (globalParaPool.__whatsappAgendaPool ??= criarPool())
    : criarPool();

const contextoLock = new AsyncLocalStorage<PoolClient>();

// Executa `fn` segurando um `pg_advisory_xact_lock` compatível com transaction pooling
// (Neon/PgBouncer). Chamadas aninhadas reutilizam a mesma conexão/transação de lock,
// evitando esgotamento do pool de conexões.
export async function comAdvisoryLockTransacional<T>(
  sqlLock: string,
  params: unknown[],
  fn: () => Promise<T>,
): Promise<T> {
  const clientExistente = contextoLock.getStore();
  if (clientExistente) {
    await clientExistente.query(sqlLock, params);
    return fn();
  }

  const client = await pool.connect();
  let destruirConexao = false;
  try {
    await client.query('BEGIN');
    await client.query("SET LOCAL lock_timeout = '10s'");
    await client.query(sqlLock, params);

    const resultado = await contextoLock.run(client, fn);
    await client.query('COMMIT');
    return resultado;
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch (rollbackError) {
      destruirConexao = true;
      logger.error({ rollbackError }, 'Falha ao executar ROLLBACK em transação de advisory lock');
    }
    throw error;
  } finally {
    client.release(destruirConexao);
  }
}

// Roda várias queries como uma unidade atômica: se `fn` lançar em qualquer
// ponto, tudo é desfeito (ROLLBACK); se terminar sem erro, tudo é confirmado
// de uma vez (COMMIT). Usa um client dedicado da pool pra garantir que todas
// as queries de `fn` rodem na mesma conexão/transação.
export async function withTransaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  let destruirConexao = false;
  try {
    await client.query('BEGIN');
    const resultado = await fn(client);
    await client.query('COMMIT');
    return resultado;
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch (rollbackError) {
      destruirConexao = true;
      logger.error({ rollbackError }, 'Falha ao executar ROLLBACK na transação');
    }
    throw error;
  } finally {
    client.release(destruirConexao);
  }
}
