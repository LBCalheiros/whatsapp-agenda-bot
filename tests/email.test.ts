const mockSend = jest.fn();

jest.mock('resend', () => ({
  Resend: jest.fn().mockImplementation(() => ({
    emails: {
      send: mockSend,
    },
  })),
}));

import { Resend } from 'resend';
import { REMETENTE_PADRAO, enviarEmail, enviarEmailRecuperacaoSenha } from '@/infra/email';

describe('infra/email (unitário)', () => {
  const apiKeyOriginal = process.env.RESEND_API_KEY;
  const emailFromOriginal = process.env.EMAIL_FROM;

  beforeEach(() => {
    mockSend.mockReset();
    (Resend as jest.Mock).mockClear();
    process.env.RESEND_API_KEY = 're_test_mock_key';
    delete process.env.EMAIL_FROM;
  });

  afterAll(() => {
    if (apiKeyOriginal === undefined) delete process.env.RESEND_API_KEY;
    else process.env.RESEND_API_KEY = apiKeyOriginal;

    if (emailFromOriginal === undefined) delete process.env.EMAIL_FROM;
    else process.env.EMAIL_FROM = emailFromOriginal;
  });

  it('lança AppError 500 quando RESEND_API_KEY não está configurada', async () => {
    delete process.env.RESEND_API_KEY;

    await expect(
      enviarEmail({
        para: 'delivered@resend.dev',
        assunto: 'Teste',
        html: '<p>Oi</p>',
      }),
    ).rejects.toMatchObject({
      name: 'AppError',
      statusCode: 500,
    });
  });

  it('envia e-mail com remetente padrão e idempotencyKey e retorna o ID', async () => {
    mockSend.mockResolvedValueOnce({
      data: { id: 'email_123' },
      error: null,
      headers: null,
    });

    const resultado = await enviarEmail({
      para: 'delivered@resend.dev',
      assunto: 'Boas-vindas',
      html: '<p>Olá!</p>',
      texto: 'Olá!',
      idempotencyKey: 'welcome/user-1',
    });

    expect(resultado).toEqual({ id: 'email_123' });
    expect(mockSend).toHaveBeenCalledTimes(1);
    expect(mockSend).toHaveBeenCalledWith(
      {
        from: REMETENTE_PADRAO,
        to: 'delivered@resend.dev',
        subject: 'Boas-vindas',
        html: '<p>Olá!</p>',
        text: 'Olá!',
      },
      { idempotencyKey: 'welcome/user-1' },
    );
  });

  it('usa EMAIL_FROM quando configurado', async () => {
    process.env.EMAIL_FROM = 'Agenda Bot <noreply@mail.empresa.com>';
    mockSend.mockResolvedValueOnce({
      data: { id: 'email_custom' },
      error: null,
      headers: null,
    });

    await enviarEmail({
      para: 'cliente@exemplo.com',
      assunto: 'Teste',
      html: '<p>ok</p>',
    });

    expect(mockSend).toHaveBeenCalledWith(
      expect.objectContaining({
        from: 'Agenda Bot <noreply@mail.empresa.com>',
      }),
      undefined,
    );
  });

  it('não faz retry em erro permanente 4xx (ex.: 422 ou 401)', async () => {
    mockSend.mockResolvedValueOnce({
      data: null,
      error: {
        name: 'validation_error',
        message: 'Destinatário inválido',
        statusCode: 422,
      },
      headers: null,
    });

    await expect(
      enviarEmail({
        para: 'invalido',
        assunto: 'Teste',
        html: '<p>ok</p>',
      }),
    ).rejects.toMatchObject({
      name: 'AppError',
      statusCode: 502,
    });

    expect(mockSend).toHaveBeenCalledTimes(1);
  });

  it('faz retry em erro temporário (5xx / 429) e retorna sucesso na segunda tentativa', async () => {
    mockSend
      .mockResolvedValueOnce({
        data: null,
        error: {
          name: 'rate_limit_exceeded',
          message: 'Too many requests',
          statusCode: 429,
        },
        headers: { 'retry-after': '0.01' },
      })
      .mockResolvedValueOnce({
        data: { id: 'email_retry_ok' },
        error: null,
        headers: null,
      });

    const resultado = await enviarEmail(
      {
        para: 'delivered@resend.dev',
        assunto: 'Retry',
        html: '<p>ok</p>',
        idempotencyKey: 'retry/1',
      },
      2,
    );

    expect(resultado).toEqual({ id: 'email_retry_ok' });
    expect(mockSend).toHaveBeenCalledTimes(2);
  });

  it('monta e envia e-mail de recuperação de senha com HTML, texto e idempotencyKey', async () => {
    mockSend.mockResolvedValueOnce({
      data: { id: 'email_otp_1' },
      error: null,
      headers: null,
    });

    const resultado = await enviarEmailRecuperacaoSenha({
      para: 'delivered@resend.dev',
      codigo: '482910',
      validadeMinutos: 10,
      idempotencyKey: 'password-reset/42',
    });

    expect(resultado).toEqual({ id: 'email_otp_1' });
    expect(mockSend).toHaveBeenCalledWith(
      expect.objectContaining({
        to: 'delivered@resend.dev',
        subject: expect.stringContaining('recuperação de senha'),
        html: expect.stringContaining('482910'),
        text: expect.stringContaining('482910'),
      }),
      { idempotencyKey: 'password-reset/42' },
    );
  });
});
