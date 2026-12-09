import { pool } from '@/infra/database';

export const LIMITE_TENTATIVAS_LOGIN = 10;
export const JANELA_BLOQUEIO_SEGUNDOS = 15 * 60; // 15 minutos

// Prioriza headers definidos pela borda confiável (Vercel / proxy reverso) antes de
// x-forwarded-for, evitando spoofing do primeiro elemento pelo cliente.
export function extrairIpRequisicao(request: Request): string {
  const vercelForwarded = request.headers.get('x-vercel-forwarded-for');
  if (vercelForwarded) {
    const primeiro = vercelForwarded.split(',')[0]?.trim();
    if (primeiro) return primeiro;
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
       AND janela_inicio + make_interval(secs => $2) > now()`,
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

export async function registrarFalhaLogin(
  chaves: string[],
  janelaSegundos = JANELA_BLOQUEIO_SEGUNDOS,
): Promise<void> {
  // poda oportunista de janelas expiradas para impedir crescimento sem limite da tabela
  await pool.query(
    `DELETE FROM tentativas_login WHERE janela_inicio + make_interval(secs => $1) <= now()`,
    [janelaSegundos],
  );

  for (const chave of chaves) {
    await pool.query(
      `INSERT INTO tentativas_login (chave, tentativas, janela_inicio)
       VALUES ($1, 1, now())
       ON CONFLICT (chave) DO UPDATE SET
         tentativas = CASE
           WHEN tentativas_login.janela_inicio + make_interval(secs => $2) <= now() THEN 1
           ELSE tentativas_login.tentativas + 1
         END,
         janela_inicio = CASE
           WHEN tentativas_login.janela_inicio + make_interval(secs => $2) <= now() THEN now()
           ELSE tentativas_login.janela_inicio
         END`,
      [chave, janelaSegundos],
    );
  }
}

export async function limparTentativasLogin(chaves: string[]): Promise<void> {
  await pool.query(`DELETE FROM tentativas_login WHERE chave = ANY($1::text[])`, [chaves]);
}
