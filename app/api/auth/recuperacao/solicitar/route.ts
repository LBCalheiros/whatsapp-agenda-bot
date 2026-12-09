import { NextResponse } from 'next/server';
import { z } from 'zod';
import { AppError } from '@/infra/errors';
import { logger } from '@/infra/logger';
import { lerJsonRequisicao, validar } from '@/infra/validacao';
import {
  extrairIpRequisicao,
  registrarFalhaLogin,
  verificarRateLimitLogin,
} from '@/infra/rateLimitLogin';
import { solicitarRecuperacaoSenha } from '@/models/recuperacaoSenha';

const LIMITE_SOLICITACOES_RECUPERACAO = 5;

const schemaSolicitar = z.object({
  email: z.string().trim().email('Informe um e-mail válido').max(254),
  canal: z.enum(['email', 'whatsapp']).default('email'),
});

export async function POST(request: Request) {
  try {
    const body = await lerJsonRequisicao(request);
    const { email, canal } = validar(schemaSolicitar, body);

    const ip = extrairIpRequisicao(request);
    const chaves = [
      `recuperacao-solicitar:ip:${ip}`,
      `recuperacao-solicitar:email:${email.toLowerCase()}`,
    ];

    const limite = await verificarRateLimitLogin(chaves, LIMITE_SOLICITACOES_RECUPERACAO);
    if (limite.bloqueado) {
      logger.warn({ ip }, 'Solicitação de recuperação bloqueada por excesso de tentativas');
      return NextResponse.json(
        { error: 'Muitas solicitações de recuperação. Tente novamente em alguns minutos.' },
        {
          status: 429,
          headers: { 'Retry-After': String(limite.retryAfterSegundos) },
        },
      );
    }

    await registrarFalhaLogin(chaves);
    await solicitarRecuperacaoSenha(email, canal);

    const mensagem =
      canal === 'email'
        ? 'Se o e-mail estiver cadastrado, você receberá um código de verificação.'
        : 'Se o e-mail estiver cadastrado com um WhatsApp ativo, você receberá um código de verificação.';

    return NextResponse.json({
      ok: true,
      mensagem,
    });
  } catch (error) {
    if (error instanceof AppError) {
      return NextResponse.json({ error: error.message }, { status: error.statusCode });
    }
    logger.error({ error }, 'Erro inesperado ao solicitar recuperação de senha');
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 });
  }
}
