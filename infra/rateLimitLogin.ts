import { pool } from '@/infra/database';

export const LIMITE_TENTATIVAS_LOGIN = 10;
export const JANELA_BLOQUEIO_SEGUNDOS = 15 * 60; // 15 minutos

// Prioriza headers definidos pela borda confiável (Vercel apenas quando VERCEL=1,
// depois x-real-ip e por último x-forwarded-for), evitando spoofing em ambientes fora da Vercel.
export function extrairIpRequisicao(request: Request): string {
  if (process.env.VERCEL === '1') {
    const vercelForwarded = request.headers.get('x-vercel-forwarded-for');
    if (vercelForwarded) {
      const primeiro = vercelForwarded.split(',')[0]?.trim();
      if (primeiro) return primeiro;
    }
  }

  const realIp = request.headers.get('x-real-ip')?.trim();
  if (realIp) return realIp;

  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) {
    const primeiro = forwarded.split(',')[0]?.trim();
    if (primeiro) return primeiro;
  }

  return 'desconhecido';
}

export function chaveEmailRateLimit(email: string): string {
  return `email:${email.trim().toLowerCase()}`;
}

export function chavesRateLimitLogin(ip: string, email: string): string[] {
  return [`ip:${ip}`, chaveEmailRateLimit(email)];
}

export async function verificarRateLimitLogin(
  chaves: string[],
  limite = LIMITE_TENTATIVAS_LOGIN,
  janelaSegundos = JANELA_BLOQUEIO_SEGUNDOS,
): Promise<{ bloqueado: boolean; retryAfterSegundos: number }> {
  const { rows } = await pool.query(
    `SELECT
       tentativas,
       CEIL(
         EXTRACT(EPOCH FROM (janela_inicio + make_interval(secs => $2) - now()))
       )::int AS segundos_restantes
     FROM tentativas_login
     WHERE chave = ANY($1::text[])
       AND janela_inicio > now() - make_interval(secs => $2)`,
    [chaves, janelaSegundos],
  );

  let maiorEspera = 0;
  for (const row of rows) {
    if (row.tentativas >= limite) {
      maiorEspera = Math.max(maiorEspera, Math.max(1, row.segundos_restantes ?? 1));
    }
  }

  return {
    bloqueado: maiorEspera > 0,
    retryAfterSegundos: maiorEspera,
  };
}

// Consome uma tentativa de forma atômica (sem TOCTOU): se alguma chave já atingiu
// o limite na janela ativa, retorna bloqueado=true sem exceder a cota em rajadas paralelas.
export async function consumirRateLimit(
  chaves: string[],
  limite = LIMITE_TENTATIVAS_LOGIN,
  janelaSegundos = JANELA_BLOQUEIO_SEGUNDOS,
): Promise<{ bloqueado: boolean; retryAfterSegundos: number }> {
  const chavesOrdenadas = [...new Set(chaves)].sort();
  if (chavesOrdenadas.length === 0) {
    return { bloqueado: false, retryAfterSegundos: 0 };
  }

  const { rows } = await pool.query<{
    tentativas: number;
    segundos_restantes: number | null;
  }>(
    `INSERT INTO tentativas_login (chave, tentativas, janela_inicio)
     SELECT c, 1, now()
     FROM unnest($1::text[]) AS c
     ON CONFLICT (chave) DO UPDATE SET
       tentativas = CASE
         WHEN tentativas_login.janela_inicio <= now() - make_interval(secs => $2) THEN 1
         ELSE tentativas_login.tentativas + 1
       END,
       janela_inicio = CASE
         WHEN tentativas_login.janela_inicio <= now() - make_interval(secs => $2) THEN now()
         ELSE tentativas_login.janela_inicio
       END
     RETURNING
       tentativas,
       CEIL(
         EXTRACT(EPOCH FROM (janela_inicio + make_interval(secs => $2) - now()))
       )::int AS segundos_restantes`,
    [chavesOrdenadas, janelaSegundos],
  );

  let maiorEspera = 0;
  for (const row of rows) {
    if (row.tentativas > limite) {
      maiorEspera = Math.max(maiorEspera, Math.max(1, row.segundos_restantes ?? 1));
    }
  }

  return {
    bloqueado: maiorEspera > 0,
    retryAfterSegundos: maiorEspera,
  };
}

export async function registrarFalhaLogin(
  chaves: string[],
  janelaSegundos = JANELA_BLOQUEIO_SEGUNDOS,
): Promise<void> {
  const chavesOrdenadas = [...new Set(chaves)].sort();
  if (chavesOrdenadas.length === 0) return;

  await pool.query(
    `INSERT INTO tentativas_login (chave, tentativas, janela_inicio)
     SELECT c, 1, now()
     FROM unnest($1::text[]) AS c
     ON CONFLICT (chave) DO UPDATE SET
       tentativas = CASE
         WHEN tentativas_login.janela_inicio <= now() - make_interval(secs => $2) THEN 1
         ELSE tentativas_login.tentativas + 1
       END,
       janela_inicio = CASE
         WHEN tentativas_login.janela_inicio <= now() - make_interval(secs => $2) THEN now()
         ELSE tentativas_login.janela_inicio
       END`,
    [chavesOrdenadas, janelaSegundos],
  );
}

export async function limparTentativasLoginExpiradas(
  janelaSegundos = JANELA_BLOQUEIO_SEGUNDOS,
): Promise<number> {
  const { rowCount } = await pool.query(
    `DELETE FROM tentativas_login WHERE janela_inicio <= now() - make_interval(secs => $1)`,
    [janelaSegundos],
  );
  return rowCount ?? 0;
}

export async function devolverTentativaRateLimit(chaves: string[]): Promise<void> {
  if (chaves.length === 0) return;
  await pool.query(
    `UPDATE tentativas_login
     SET tentativas = GREATEST(tentativas - 1, 0)
     WHERE chave = ANY($1::text[])`,
    [chaves],
  );
}

export async function limparTentativasLogin(chaves: string[]): Promise<void> {
  await pool.query(`DELETE FROM tentativas_login WHERE chave = ANY($1::text[])`, [chaves]);
}
