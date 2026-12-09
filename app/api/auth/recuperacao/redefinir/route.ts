import { NextResponse } from 'next/server';
import { z } from 'zod';
import { AppError } from '@/infra/errors';
import { logger } from '@/infra/logger';
import { lerJsonRequisicao, validar } from '@/infra/validacao';
import {
  extrairIpRequisicao,
  limparTentativasLogin,
  registrarFalhaLogin,
  verificarRateLimitLogin,
} from '@/infra/rateLimitLogin';
import { redefinirSenhaComCodigo } from '@/models/recuperacaoSenha';

const schemaRedefinir = z.object({
  email: z.string().trim().email('Informe um e-mail válido').max(254),
  codigo: z
    .string()
    .trim()
    .regex(/^\d{6}$/, 'Informe o código de 6 dígitos'),
  novaSenha: z
    .string()
    .min(8, 'A senha precisa ter pelo menos 8 caracteres')
    .max(128, 'A senha pode ter no máximo 128 caracteres'),
});

export async function POST(request: Request) {
  try {
    const body = await lerJsonRequisicao(request);
    const { email, codigo, novaSenha } = validar(schemaRedefinir, body);

    const ip = extrairIpRequisicao(request);
    const chaveEmail = `recuperacao-redefinir:email:${email.toLowerCase()}`;
    const chaves = [`recuperacao-redefinir:ip:${ip}`, chaveEmail];

    const limite = await verificarRateLimitLogin(chaves);
    if (limite.bloqueado) {
      logger.warn({ ip }, 'Redefinição de senha bloqueada por excesso de tentativas');
      return NextResponse.json(
        { error: 'Muitas tentativas. Tente novamente em alguns minutos.' },
        {
          status: 429,
          headers: { 'Retry-After': String(limite.retryAfterSegundos) },
        },
      );
    }

    try {
      await redefinirSenhaComCodigo({ email, codigo, novaSenha });
    } catch (error) {
      if (error instanceof AppError && error.statusCode === 400) {
        await registrarFalhaLogin(chaves);
      }
      throw error;
    }

    await limparTentativasLogin([chaveEmail]);
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof AppError) {
      return NextResponse.json({ error: error.message }, { status: error.statusCode });
    }
    logger.error({ error }, 'Erro inesperado ao redefinir senha');
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 });
  }
}
