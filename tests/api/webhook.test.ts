jest.mock('@/models/conversa', () => ({
  processarMensagem: jest.fn().mockResolvedValue(undefined),
}));

import { createHmac } from 'crypto';
import { pool } from '@/infra/database';
import { processarMensagem } from '@/models/conversa';
import { GET, POST } from '@/app/api/webhook/route';

const mockProcessarMensagem = processarMensagem as jest.Mock;

describe('app/api/webhook (integração)', () => {
  const SECRET = 'segredo-webhook-jest';
  const VERIFY_TOKEN = 'verify-token-jest';
  const secretOriginal = process.env.WHATSAPP_APP_SECRET;
  const verifyOriginal = process.env.WHATSAPP_VERIFY_TOKEN;

  function assinar(payload: string, secret = SECRET): string {
    const hash = createHmac('sha256', secret).update(payload).digest('hex');
    return `sha256=${hash}`;
  }

  function criarPost(payload: string, assinatura?: string | null): Request {
    const headers: Record<string, string> = { 'content-type': 'application/json' };
    if (assinatura !== undefined && assinatura !== null) {
      headers['x-hub-signature-256'] = assinatura;
    }
    return new Request('http://localhost/api/webhook', {
      method: 'POST',
      headers,
      body: payload,
    });
  }

  function payloadComMensagem(message: Record<string, unknown>): string {
    return JSON.stringify({
      entry: [{ changes: [{ value: { messages: [message] } }] }],
    });
  }

  beforeEach(() => {
    process.env.WHATSAPP_APP_SECRET = SECRET;
    process.env.WHATSAPP_VERIFY_TOKEN = VERIFY_TOKEN;
    mockProcessarMensagem.mockReset().mockResolvedValue(undefined);
  });

  afterAll(async () => {
    await pool.query(
      `DELETE FROM mensagens_whatsapp_processadas WHERE id LIKE 'wamid.webhook-jest-%'`,
    );

    if (secretOriginal === undefined) delete process.env.WHATSAPP_APP_SECRET;
    else process.env.WHATSAPP_APP_SECRET = secretOriginal;

    if (verifyOriginal === undefined) delete process.env.WHATSAPP_VERIFY_TOKEN;
    else process.env.WHATSAPP_VERIFY_TOKEN = verifyOriginal;

    await pool.end();
  });

  it('GET aceita handshake válido da Meta e recusa token/modo inválido', async () => {
    const ok = await GET(
      new Request(
        `http://localhost/api/webhook?hub.mode=subscribe&hub.verify_token=${VERIFY_TOKEN}&hub.challenge=abc123`,
      ),
    );
    expect(ok.status).toBe(200);
    expect(await ok.text()).toBe('abc123');

    const recusado = await GET(
      new Request(
        'http://localhost/api/webhook?hub.mode=subscribe&hub.verify_token=errado&hub.challenge=abc123',
      ),
    );
    expect(recusado.status).toBe(403);

    delete process.env.WHATSAPP_VERIFY_TOKEN;
    const semTokenEnv = await GET(
      new Request(
        'http://localhost/api/webhook?hub.mode=subscribe&hub.verify_token=undefined&hub.challenge=abc123',
      ),
    );
    expect(semTokenEnv.status).toBe(403);
  });

  it('POST retorna 500 se WHATSAPP_APP_SECRET estiver ausente, 403 para assinatura inválida e 400 para JSON inválido', async () => {
    delete process.env.WHATSAPP_APP_SECRET;
    const semSegredo = await POST(criarPost('{}', assinar('{}')));
    expect(semSegredo.status).toBe(500);

    process.env.WHATSAPP_APP_SECRET = SECRET;
    const assinaturaInvalida = await POST(criarPost('{}', 'sha256=' + '0'.repeat(64)));
    expect(assinaturaInvalida.status).toBe(403);

    const jsonInvalidoPayload = '{invalido';
    const jsonInvalido = await POST(criarPost(jsonInvalidoPayload, assinar(jsonInvalidoPayload)));
    expect(jsonInvalido.status).toBe(400);
  });

  it('roteia mensagens de texto, botão interativo e botão de template corretamente', async () => {
    const sufixo = Date.now();
    const payload = JSON.stringify({
      entry: [
        {
          changes: [
            {
              value: {
                messages: [
                  {
                    id: `wamid.webhook-jest-txt-${sufixo}`,
                    from: '5511900000301',
                    type: 'text',
                    text: { body: 'Olá' },
                  },
                  {
                    id: `wamid.webhook-jest-int-${sufixo}`,
                    from: '5511900000302',
                    type: 'interactive',
                    interactive: { type: 'button_reply', button_reply: { id: 'menu_agendar' } },
                  },
                  {
                    id: `wamid.webhook-jest-tpl-${sufixo}`,
                    from: '5511900000303',
                    type: 'button',
                    button: { payload: 'lembrete_cancelar_99' },
                  },
                ],
              },
            },
          ],
        },
      ],
    });

    const res = await POST(criarPost(payload, assinar(payload)));
    expect(res.status).toBe(200);
    expect(mockProcessarMensagem).toHaveBeenCalledTimes(3);
    expect(mockProcessarMensagem).toHaveBeenNthCalledWith(1, '5511900000301', {
      tipo: 'texto',
      valor: 'Olá',
    });
    expect(mockProcessarMensagem).toHaveBeenNthCalledWith(2, '5511900000302', {
      tipo: 'botao',
      id: 'menu_agendar',
    });
    expect(mockProcessarMensagem).toHaveBeenNthCalledWith(3, '5511900000303', {
      tipo: 'botao',
      id: 'lembrete_cancelar_99',
    });
  });

  it('ignora mensagem duplicada com o mesmo message.id (idempotência)', async () => {
    const id = `wamid.webhook-jest-dup-${Date.now()}`;
    const payload = payloadComMensagem({
      id,
      from: '5511900000304',
      type: 'text',
      text: { body: 'oi' },
    });

    const primeira = await POST(criarPost(payload, assinar(payload)));
    const segunda = await POST(criarPost(payload, assinar(payload)));

    expect(primeira.status).toBe(200);
    expect(segunda.status).toBe(200);
    expect(mockProcessarMensagem).toHaveBeenCalledTimes(1);
  });

  it('libera message.id quando o processamento falha, permitindo reentrega da Meta', async () => {
    const id = `wamid.webhook-jest-retry-${Date.now()}`;
    const payload = payloadComMensagem({
      id,
      from: '5511900000305',
      type: 'text',
      text: { body: 'tentar de novo' },
    });

    mockProcessarMensagem.mockRejectedValueOnce(new Error('falha temporária'));

    const primeira = await POST(criarPost(payload, assinar(payload)));
    expect(primeira.status).toBe(500);

    const segunda = await POST(criarPost(payload, assinar(payload)));
    expect(segunda.status).toBe(200);
    expect(mockProcessarMensagem).toHaveBeenCalledTimes(2);
  });

  it('ignora mensagem interactive button_reply sem payload button_reply sem retornar 500', async () => {
    const payload = payloadComMensagem({
      id: `wamid.webhook-jest-malformed-${Date.now()}`,
      from: '5511900000306',
      type: 'interactive',
      interactive: { type: 'button_reply' },
    });

    const res = await POST(criarPost(payload, assinar(payload)));
    expect(res.status).toBe(200);
    expect(mockProcessarMensagem).not.toHaveBeenCalled();
  });

  it('repassa titulo amigável de button_reply.title e button.text quando presente', async () => {
    const sufixo = Date.now();
    const payload = JSON.stringify({
      entry: [
        {
          changes: [
            {
              value: {
                messages: [
                  {
                    id: `wamid.webhook-jest-title-int-${sufixo}`,
                    from: '5511900000307',
                    type: 'interactive',
                    interactive: {
                      type: 'button_reply',
                      button_reply: { id: 'menu_agendar', title: 'Agendar horário' },
                    },
                  },
                  {
                    id: `wamid.webhook-jest-title-tpl-${sufixo}`,
                    from: '5511900000308',
                    type: 'button',
                    button: { payload: 'lembrete_confirmar_10', text: 'Confirmar presença' },
                  },
                ],
              },
            },
          ],
        },
      ],
    });

    const res = await POST(criarPost(payload, assinar(payload)));
    expect(res.status).toBe(200);
    expect(mockProcessarMensagem).toHaveBeenNthCalledWith(1, '5511900000307', {
      tipo: 'botao',
      id: 'menu_agendar',
      titulo: 'Agendar horário',
    });
    expect(mockProcessarMensagem).toHaveBeenNthCalledWith(2, '5511900000308', {
      tipo: 'botao',
      id: 'lembrete_confirmar_10',
      titulo: 'Confirmar presença',
    });
  });

  it('roteia list_reply como escolha interativa com id e título', async () => {
    const payload = payloadComMensagem({
      id: `wamid.webhook-jest-list-${Date.now()}`,
      from: '5511900000308',
      type: 'interactive',
      interactive: {
        type: 'list_reply',
        list_reply: { id: 'slot_2026-12-16T12:00:00.000Z', title: '09:00' },
      },
    });
    const res = await POST(criarPost(payload, assinar(payload)));
    expect(res.status).toBe(200);
    expect(mockProcessarMensagem).toHaveBeenCalledWith('5511900000308', {
      tipo: 'botao',
      id: 'slot_2026-12-16T12:00:00.000Z',
      titulo: '09:00',
    });
  });

  it('extrai contacts[].profile.name cruzando wa_id com message.from (inclusive variante 9o dígito) e ignora vazio', async () => {
    const sufixo = Date.now();
    const payload = JSON.stringify({
      entry: [
        {
          changes: [
            {
              value: {
                contacts: [
                  { wa_id: '5511990000309', profile: { name: '  Ana Beatriz  ' } },
                  { wa_id: '5511900000310', profile: { name: '   ' } },
                ],
                messages: [
                  {
                    id: `wamid.webhook-jest-nome-1-${sufixo}`,
                    from: '551190000309',
                    type: 'text',
                    text: { body: 'oi' },
                  },
                  {
                    id: `wamid.webhook-jest-nome-2-${sufixo}`,
                    from: '5511900000310',
                    type: 'text',
                    text: { body: 'ola' },
                  },
                ],
              },
            },
          ],
        },
      ],
    });

    const res = await POST(criarPost(payload, assinar(payload)));
    expect(res.status).toBe(200);
    expect(mockProcessarMensagem).toHaveBeenNthCalledWith(
      1,
      '551190000309',
      { tipo: 'texto', valor: 'oi' },
      { nomePerfil: 'Ana Beatriz' },
    );
    expect(mockProcessarMensagem).toHaveBeenNthCalledWith(2, '5511900000310', {
      tipo: 'texto',
      valor: 'ola',
    });
  });
});
