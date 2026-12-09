import { AppError } from '@/infra/errors';
import {
  enviarMensagemBotoes,
  enviarMensagemTemplate,
  enviarMensagemTemplateComBotoes,
  enviarMensagemTexto,
} from '@/infra/whatsapp';

function mockResponse(status: number, body: Record<string, unknown> = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as Response;
}

describe('infra/whatsapp', () => {
  const phoneNumberIdOriginal = process.env.WHATSAPP_PHONE_NUMBER_ID;
  const tokenOriginal = process.env.WHATSAPP_TOKEN;
  const fetchOriginal = global.fetch;

  beforeEach(() => {
    process.env.WHATSAPP_PHONE_NUMBER_ID = 'id-teste';
    process.env.WHATSAPP_TOKEN = 'token-teste';
    jest.useFakeTimers();
  });

  afterEach(() => {
    global.fetch = fetchOriginal;
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  afterAll(() => {
    if (phoneNumberIdOriginal === undefined) {
      delete process.env.WHATSAPP_PHONE_NUMBER_ID;
    } else {
      process.env.WHATSAPP_PHONE_NUMBER_ID = phoneNumberIdOriginal;
    }

    if (tokenOriginal === undefined) {
      delete process.env.WHATSAPP_TOKEN;
    } else {
      process.env.WHATSAPP_TOKEN = tokenOriginal;
    }
  });

  it('não tenta de novo quando dá certo na primeira e envia URL, headers e corpo corretos', async () => {
    const fetchMock = jest.fn().mockResolvedValue(mockResponse(200, { messages: [{ id: '1' }] }));
    global.fetch = fetchMock as unknown as typeof fetch;

    const resposta = await enviarMensagemTexto('5511999999999', 'oi');

    expect(resposta).toEqual({ messages: [{ id: '1' }] });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(
      'https://graph.facebook.com/v21.0/id-teste/messages',
      expect.objectContaining({
        method: 'POST',
        headers: {
          Authorization: 'Bearer token-teste',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          to: '5511999999999',
          type: 'text',
          text: { body: 'oi' },
        }),
      }),
    );
  });

  it('monta corretamente o payload de mensagem interativa com botões', async () => {
    const fetchMock = jest.fn().mockResolvedValue(mockResponse(200, { messages: [{ id: '2' }] }));
    global.fetch = fetchMock as unknown as typeof fetch;

    await enviarMensagemBotoes({
      telefone: '5511999999999',
      corpo: 'Escolha uma opção:',
      botoes: [
        { id: 'op_1', titulo: 'Opção 1' },
        { id: 'op_2', titulo: 'Opção 2' },
      ],
    });

    const bodyEnviado = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(bodyEnviado).toEqual({
      messaging_product: 'whatsapp',
      to: '5511999999999',
      type: 'interactive',
      interactive: {
        type: 'button',
        body: { text: 'Escolha uma opção:' },
        action: {
          buttons: [
            { type: 'reply', reply: { id: 'op_1', title: 'Opção 1' } },
            { type: 'reply', reply: { id: 'op_2', title: 'Opção 2' } },
          ],
        },
      },
    });
  });

  it('monta corretamente o payload de template sem botões', async () => {
    const fetchMock = jest.fn().mockResolvedValue(mockResponse(200, { messages: [{ id: '2' }] }));
    global.fetch = fetchMock as unknown as typeof fetch;

    await enviarMensagemTemplate({
      telefone: '5511999999999',
      nomeTemplate: 'resumo_agendamentos_dia',
      idiomaCodigo: 'pt_BR',
      parametrosCorpo: ['Maria', '09/12/2026', '5'],
    });

    const bodyEnviado = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(bodyEnviado).toEqual({
      messaging_product: 'whatsapp',
      to: '5511999999999',
      type: 'template',
      template: {
        name: 'resumo_agendamentos_dia',
        language: { code: 'pt_BR' },
        components: [
          {
            type: 'body',
            parameters: [
              { type: 'text', text: 'Maria' },
              { type: 'text', text: '09/12/2026' },
              { type: 'text', text: '5' },
            ],
          },
        ],
      },
    });
  });

  it('monta corretamente o payload de template com botões quick_reply', async () => {
    const fetchMock = jest.fn().mockResolvedValue(mockResponse(200, { messages: [{ id: '3' }] }));
    global.fetch = fetchMock as unknown as typeof fetch;

    await enviarMensagemTemplateComBotoes({
      telefone: '5511999999999',
      nomeTemplate: 'lembrete_agendamento_24h',
      idiomaCodigo: 'pt_BR',
      parametrosCorpo: ['10/12 14:00', 'Corte'],
      payloadsBotoes: ['lembrete_remarcar_1', 'lembrete_cancelar_1'],
    });

    const bodyEnviado = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(bodyEnviado).toEqual({
      messaging_product: 'whatsapp',
      to: '5511999999999',
      type: 'template',
      template: {
        name: 'lembrete_agendamento_24h',
        language: { code: 'pt_BR' },
        components: [
          {
            type: 'body',
            parameters: [
              { type: 'text', text: '10/12 14:00' },
              { type: 'text', text: 'Corte' },
            ],
          },
          {
            type: 'button',
            sub_type: 'quick_reply',
            index: 0,
            parameters: [{ type: 'payload', payload: 'lembrete_remarcar_1' }],
          },
          {
            type: 'button',
            sub_type: 'quick_reply',
            index: 1,
            parameters: [{ type: 'payload', payload: 'lembrete_cancelar_1' }],
          },
        ],
      },
    });
  });

  it('tenta de novo em erro 500 e funciona na segunda tentativa', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce(mockResponse(500))
      .mockResolvedValueOnce(mockResponse(200, { messages: [{ id: '1' }] }));
    global.fetch = fetchMock as unknown as typeof fetch;

    const promise = enviarMensagemTexto('5511999999999', 'oi');
    await jest.runAllTimersAsync();
    await promise;

    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('tenta de novo em erro 429 (rate limit)', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce(mockResponse(429))
      .mockResolvedValueOnce(mockResponse(200, { messages: [{ id: '1' }] }));
    global.fetch = fetchMock as unknown as typeof fetch;

    const promise = enviarMensagemTexto('5511999999999', 'oi');
    await jest.runAllTimersAsync();
    await promise;

    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('tenta de novo em falha de rede (fetch rejeitando) e recupera', async () => {
    const fetchMock = jest
      .fn()
      .mockRejectedValueOnce(new TypeError('fetch failed'))
      .mockResolvedValueOnce(mockResponse(200, { messages: [{ id: '1' }] }));
    global.fetch = fetchMock as unknown as typeof fetch;

    const promise = enviarMensagemTexto('5511999999999', 'oi');
    await jest.runAllTimersAsync();
    await promise;

    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('esgota as 3 tentativas e lança erro se sempre der 500', async () => {
    const fetchMock = jest.fn().mockResolvedValue(mockResponse(500));
    global.fetch = fetchMock as unknown as typeof fetch;

    const promise = enviarMensagemTexto('5511999999999', 'oi');
    const expectativa = expect(promise).rejects.toThrow(/status 500/);
    await jest.runAllTimersAsync();
    await expectativa;

    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('NÃO tenta de novo em erro 4xx (não é temporário)', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValue(mockResponse(400, { error: { message: 'Requisição inválida' } }));
    global.fetch = fetchMock as unknown as typeof fetch;

    await expect(enviarMensagemTexto('5511999999999', 'oi')).rejects.toMatchObject({
      name: 'AppError',
      statusCode: 502,
      message: 'Requisição inválida',
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('mapeia erro 130497 (restrição de país) pra AppError 502 com mensagem clara', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValue(mockResponse(400, { error: { code: 130497, message: 'restricted' } }));
    global.fetch = fetchMock as unknown as typeof fetch;

    await expect(enviarMensagemTexto('5511999999999', 'oi')).rejects.toBeInstanceOf(AppError);
    await expect(enviarMensagemTexto('5511999999999', 'oi')).rejects.toMatchObject({
      statusCode: 502,
      message: expect.stringMatching(/restrita/i),
    });
  });

  it('mapeia erro 190 (token expirado) pra AppError 502 (erro upstream, não sessão local)', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValue(mockResponse(401, { error: { code: 190, message: 'Invalid OAuth' } }));
    global.fetch = fetchMock as unknown as typeof fetch;

    await expect(enviarMensagemTexto('5511999999999', 'oi')).rejects.toMatchObject({
      name: 'AppError',
      statusCode: 502,
      message: expect.stringMatching(/expirado ou inválido/i),
    });
  });

  it('mapeia erro 131047 (janela de 24h expirada) pra AppError 502 com mensagem clara', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValue(mockResponse(400, { error: { code: 131047, message: 'Re-engagement' } }));
    global.fetch = fetchMock as unknown as typeof fetch;

    await expect(enviarMensagemTexto('5511999999999', 'oi')).rejects.toMatchObject({
      name: 'AppError',
      statusCode: 502,
      message: expect.stringMatching(/24 horas/i),
    });
  });

  it('envia AbortSignal de timeout e trata resposta 4xx não-JSON sem lançar SyntaxError', async () => {
    const fetchMock = jest.fn().mockResolvedValue({
      ok: false,
      status: 400,
      json: async () => {
        throw new SyntaxError('Unexpected token <');
      },
    } as unknown as Response);
    global.fetch = fetchMock as unknown as typeof fetch;

    await expect(enviarMensagemTexto('5511999999999', 'oi')).rejects.toMatchObject({
      name: 'AppError',
      statusCode: 502,
    });
    expect(fetchMock.mock.calls[0][1].signal).toBeInstanceOf(AbortSignal);
  });

  it('aborta requisição travada via timeout de 5s sem retentar para evitar duplicidade', async () => {
    const fetchMock = jest.fn().mockImplementation(
      (_url: string, init?: RequestInit) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            const err = new Error('The operation was aborted');
            err.name = 'AbortError';
            reject(err);
          });
        }),
    );
    global.fetch = fetchMock as unknown as typeof fetch;

    const promise = enviarMensagemTexto('5511999999999', 'oi');
    const expectativa = expect(promise).rejects.toMatchObject({
      name: 'AppError',
      statusCode: 504,
      message: expect.stringMatching(/tempo esgotado/i),
    });
    await jest.runAllTimersAsync();
    await expectativa;

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('falha rápido sem chamar fetch quando WHATSAPP_PHONE_NUMBER_ID ou WHATSAPP_TOKEN está ausente', async () => {
    const fetchMock = jest.fn();
    global.fetch = fetchMock as unknown as typeof fetch;

    delete process.env.WHATSAPP_PHONE_NUMBER_ID;
    await expect(enviarMensagemTexto('5511999999999', 'oi')).rejects.toMatchObject({
      name: 'AppError',
      statusCode: 500,
      message: expect.stringMatching(/WHATSAPP_PHONE_NUMBER_ID/),
    });

    process.env.WHATSAPP_PHONE_NUMBER_ID = 'id-teste';
    delete process.env.WHATSAPP_TOKEN;
    await expect(enviarMensagemTexto('5511999999999', 'oi')).rejects.toMatchObject({
      name: 'AppError',
      statusCode: 500,
      message: expect.stringMatching(/WHATSAPP_TOKEN/),
    });

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('retorna null em resposta 200 com corpo não-JSON sem lançar SyntaxError', async () => {
    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => {
        throw new SyntaxError('Unexpected end of JSON input');
      },
    } as unknown as Response);
    global.fetch = fetchMock as unknown as typeof fetch;

    const resultado = await enviarMensagemTexto('5511999999999', 'oi');
    expect(resultado).toBeNull();
  });
});
