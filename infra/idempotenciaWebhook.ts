import { pool } from '@/infra/database';

const LEASE_MINUTOS_PADRAO = 5;

/**
 * Tenta "reivindicar" um message.id da Meta pra processar. Retorna true se
 * ninguém tinha reivindicado ainda (ou se o lease anterior expirou porque o
 * processo morreu sem concluir/liberar), e false se já foi concluída ou ainda
 * está dentro do lease de processamento.
 */
export async function reivindicarMensagem(
  messageId: string,
  leaseMinutos = LEASE_MINUTOS_PADRAO,
): Promise<boolean> {
  const { rowCount } = await pool.query(
    `INSERT INTO mensagens_whatsapp_processadas (id, status, reivindicado_em)
     VALUES ($1, 'processando', now())
     ON CONFLICT (id) DO UPDATE
       SET reivindicado_em = now()
       WHERE mensagens_whatsapp_processadas.status = 'processando'
         AND mensagens_whatsapp_processadas.reivindicado_em < now() - ($2 * interval '1 minute')`,
    [messageId, leaseMinutos],
  );
  return (rowCount ?? 0) > 0;
}

/**
 * Marca uma mensagem reivindicada como concluída para que nunca mais seja
 * reprocessada em reentregas futuras da Meta.
 */
export async function concluirMensagem(messageId: string): Promise<void> {
  await pool.query(`UPDATE mensagens_whatsapp_processadas SET status = 'concluida' WHERE id = $1`, [
    messageId,
  ]);
}

/**
 * Libera uma mensagem em processamento quando ocorre falha, permitindo que uma
 * reentrega da Meta tente de novo em vez de ser descartada como duplicata.
 */
export async function liberarMensagem(messageId: string): Promise<void> {
  await pool.query(
    `DELETE FROM mensagens_whatsapp_processadas WHERE id = $1 AND status = 'processando'`,
    [messageId],
  );
}

/**
 * Remove registros antigos da tabela de idempotência (a Meta reentrega por no
 * máximo ~7 dias).
 */
export async function limparMensagensAntigas(dias = 30): Promise<number> {
  const { rowCount } = await pool.query(
    `DELETE FROM mensagens_whatsapp_processadas
     WHERE criado_em < now() - ($1 * interval '1 day')`,
    [dias],
  );
  return rowCount ?? 0;
}
