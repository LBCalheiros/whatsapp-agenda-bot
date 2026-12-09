import { pool } from '@/infra/database';
import {
  reivindicarMensagem,
  concluirMensagem,
  liberarMensagem,
} from '@/infra/idempotenciaWebhook';

function novoId(sufixo: string) {
  return `wamid.teste-idempotencia-${Date.now()}-${sufixo}`;
}

describe('infra/idempotenciaWebhook', () => {
  afterAll(async () => {
    await pool.query(
      `DELETE FROM mensagens_whatsapp_processadas WHERE id LIKE 'wamid.teste-idempotencia-%'`,
    );
    await pool.end();
  });

  it('reivindica uma mensagem nova com sucesso', async () => {
    const podeProcessar = await reivindicarMensagem(novoId('a'));
    expect(podeProcessar).toBe(true);
  });

  it('rejeita reivindicar a mesma mensagem duas vezes', async () => {
    const messageId = novoId('b');
    const primeira = await reivindicarMensagem(messageId);
    const segunda = await reivindicarMensagem(messageId);

    expect(primeira).toBe(true);
    expect(segunda).toBe(false);
  });

  it('permite reivindicar de novo depois de liberar', async () => {
    const messageId = novoId('c');
    await reivindicarMensagem(messageId);
    await liberarMensagem(messageId);

    const podeProcessar = await reivindicarMensagem(messageId);
    expect(podeProcessar).toBe(true);
  });

  it('reivindicações concorrentes da mesma mensagem: só uma ganha', async () => {
    const messageId = novoId('concorrente');

    const resultados = await Promise.all([
      reivindicarMensagem(messageId),
      reivindicarMensagem(messageId),
      reivindicarMensagem(messageId),
    ]);

    const vitorias = resultados.filter(Boolean).length;
    expect(vitorias).toBe(1);
  });

  it('permite re-reivindicar mensagem presa em processando após expirar o lease', async () => {
    const messageId = novoId('lease-expirado');
    expect(await reivindicarMensagem(messageId)).toBe(true);
    expect(await reivindicarMensagem(messageId)).toBe(false);

    // Simula processo que morreu há 10 minutos sem concluir nem liberar
    await pool.query(
      `UPDATE mensagens_whatsapp_processadas
       SET reivindicado_em = now() - interval '10 minutes'
       WHERE id = $1`,
      [messageId],
    );

    expect(await reivindicarMensagem(messageId)).toBe(true);
  });

  it('não permite re-reivindicar nem liberar mensagem já concluída', async () => {
    const messageId = novoId('concluida');
    expect(await reivindicarMensagem(messageId)).toBe(true);
    await concluirMensagem(messageId);

    // Mesmo que o tempo passe, mensagem concluída nunca volta a ser reivindicada
    await pool.query(
      `UPDATE mensagens_whatsapp_processadas
       SET reivindicado_em = now() - interval '10 minutes'
       WHERE id = $1`,
      [messageId],
    );

    expect(await reivindicarMensagem(messageId)).toBe(false);

    await liberarMensagem(messageId);
    expect(await reivindicarMensagem(messageId)).toBe(false);
  });
});
