import { Resend } from 'resend';
import { AppError } from '@/infra/errors';
import { logger } from '@/infra/logger';

export const REMETENTE_PADRAO = 'Agenda Bot <onboarding@resend.dev>';
const TENTATIVAS_PADRAO = 3;
const TIMEOUT_EMAIL_MS = 10_000;

let clienteResendCache: { apiKey: string; instancia: Resend } | null = null;

function obterClienteResend(): Resend {
  const apiKey = obterApiKey();
  if (!clienteResendCache || clienteResendCache.apiKey !== apiKey) {
    clienteResendCache = { apiKey, instancia: new Resend(apiKey) };
  }
  return clienteResendCache.instancia;
}

function obterApiKey(): string {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  if (!apiKey) {
    throw new AppError('RESEND_API_KEY não configurado', 500);
  }
  return apiKey;
}

export function obterRemetenteEmail(): string {
  const configurado = process.env.EMAIL_FROM?.trim();
  if (configurado) return configurado;
  if (process.env.NODE_ENV === 'production') {
    throw new AppError('EMAIL_FROM não configurado em produção', 500);
  }
  return REMETENTE_PADRAO;
}

function ehErroTransitorioResend(error: { statusCode?: number | null; name?: string }): boolean {
  const status = error.statusCode ?? null;
  if (status !== null && (status >= 500 || status === 429)) {
    return true;
  }

  return (
    error.name === 'rate_limit_exceeded' ||
    error.name === 'internal_server_error' ||
    error.name === 'application_error'
  );
}

function calcularEsperaMs(tentativa: number, headers?: Record<string, string> | null): number {
  const retryAfterBruto = headers?.['retry-after'] ?? headers?.['Retry-After'];
  if (retryAfterBruto) {
    const segundos = Number(retryAfterBruto);
    if (Number.isFinite(segundos) && segundos > 0) {
      return Math.min(segundos * 1000, 10_000);
    }
  }

  return 500 * 2 ** (tentativa - 1);
}

export type InputEnviarEmail = {
  para: string | string[];
  assunto: string;
  html: string;
  texto?: string;
  idempotencyKey?: string;
  replyTo?: string | string[];
};

export async function enviarEmail(
  input: InputEnviarEmail,
  tentativas = TENTATIVAS_PADRAO,
): Promise<{ id: string }> {
  const resend = obterClienteResend();
  const from = obterRemetenteEmail();

  let ultimoErro: unknown;

  for (let tentativa = 1; tentativa <= tentativas; tentativa++) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const resposta = await Promise.race([
        resend.emails.send(
          {
            from,
            to: input.para,
            subject: input.assunto,
            html: input.html,
            ...(input.texto ? { text: input.texto } : {}),
            ...(input.replyTo ? { replyTo: input.replyTo } : {}),
          },
          input.idempotencyKey ? { idempotencyKey: input.idempotencyKey } : undefined,
        ),
        new Promise<never>((_, reject) => {
          timer = setTimeout(
            () => reject(new AppError('Tempo esgotado ao enviar e-mail via Resend', 504)),
            TIMEOUT_EMAIL_MS,
          );
        }),
      ]);
      const { data, error, headers } = resposta;

      if (!error && data?.id) {
        logger.info({ emailId: data.id }, 'E-mail enviado via Resend');
        return { id: data.id };
      }

      const erroResend = error ?? {
        name: 'application_error',
        message: 'Resposta vazia retornada pelo Resend',
        statusCode: 502,
      };

      if (!ehErroTransitorioResend(erroResend)) {
        logger.error(
          { erro: erroResend.name, statusCode: erroResend.statusCode },
          'Erro permanente retornado pelo Resend ao enviar e-mail',
        );
        throw new AppError(erroResend.message || 'Erro ao enviar e-mail', 502);
      }

      ultimoErro = erroResend;
      if (tentativa < tentativas) {
        const esperaMs = calcularEsperaMs(tentativa, headers);
        logger.warn(
          { tentativa, esperaMs, erro: erroResend.name, statusCode: erroResend.statusCode },
          'Falha temporária ao enviar e-mail via Resend, tentando novamente',
        );
        await new Promise((resolve) => setTimeout(resolve, esperaMs));
      }
    } catch (error) {
      if (error instanceof AppError) {
        throw error;
      }

      ultimoErro = error;
      if (tentativa < tentativas) {
        const esperaMs = calcularEsperaMs(tentativa);
        logger.warn(
          { tentativa, esperaMs, error },
          'Erro de rede ao chamar Resend, tentando novamente',
        );
        await new Promise((resolve) => setTimeout(resolve, esperaMs));
      }
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  logger.error({ error: ultimoErro }, 'Falha definitiva ao enviar e-mail via Resend');
  throw new AppError('Erro ao enviar e-mail', 502);
}

export async function enviarEmailRecuperacaoSenha(input: {
  para: string;
  codigo: string;
  validadeMinutos: number;
  idempotencyKey: string;
}): Promise<{ id: string }> {
  const { para, codigo, validadeMinutos, idempotencyKey } = input;

  return enviarEmail({
    para,
    assunto: 'Seu código de recuperação de senha — Agenda Bot',
    idempotencyKey,
    texto: [
      'Olá,',
      '',
      `Seu código de verificação para redefinir a senha do Agenda Bot é: ${codigo}`,
      '',
      `Este código expira em ${validadeMinutos} minutos. Se você não solicitou esta alteração, ignore este e-mail.`,
    ].join('\n'),
    html: `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 480px; margin: 0 auto; padding: 24px; color: #18181b;">
        <h1 style="font-size: 20px; margin: 0 0 12px;">Recuperação de senha</h1>
        <p style="font-size: 14px; line-height: 1.5; margin: 0 0 20px; color: #3f3f46;">
          Use o código abaixo para redefinir sua senha no painel do <strong>Agenda Bot</strong>:
        </p>
        <div style="background: #f4f4f5; border-radius: 12px; padding: 16px; text-align: center; letter-spacing: 0.3em; font-size: 28px; font-weight: 700; margin-bottom: 20px;">
          ${codigo}
        </div>
        <p style="font-size: 13px; line-height: 1.5; margin: 0; color: #71717a;">
          Este código expira em ${validadeMinutos} minutos. Se você não solicitou esta alteração, pode ignorar este e-mail com segurança.
        </p>
      </div>
    `.trim(),
  });
}
