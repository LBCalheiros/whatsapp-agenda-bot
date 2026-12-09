import { NextResponse } from 'next/server';
import { autenticar } from '@/models/usuarioAdmin';
import { criarTokenSessao, NOME_COOKIE_SESSAO, DURACAO_COOKIE_SEGUNDOS } from '@/infra/sessao';
import { logger } from '@/infra/logger';
import { AppError } from '@/infra/errors';
import { lerJsonRequisicao, validar } from '@/infra/validacao';
import {
  chaveEmailRateLimit,
  chavesRateLimitLogin,
  extrairIpRequisicao,
  limparTentativasLogin,
  registrarFalhaLogin,
  verificarRateLimitLogin,
} from '@/infra/rateLimitLogin';
import { z } from 'zod';

const schemaLogin = z.object({
  email: z.string().trim().email().max(254),
  senha: z.string().min(1).max(128),
});

export async function POST(request: Request) {
  try {
    const body = await lerJsonRequisicao(request);
    const { email, senha } = validar(schemaLogin, body);

    const ip = extrairIpRequisicao(request);
    const chaves = chavesRateLimitLogin(ip, email);

    const limite = await verificarRateLimitLogin(chaves);
    if (limite.bloqueado) {
      logger.warn({ ip }, 'Login bloqueado por excesso de tentativas');
      return NextResponse.json(
        { error: 'Muitas tentativas de login. Tente novamente em alguns minutos.' },
        {
          status: 429,
          headers: { 'Retry-After': String(limite.retryAfterSegundos) },
        },
      );
    }

    const usuario = await autenticar(email, senha);
    if (!usuario) {
      await registrarFalhaLogin(chaves);
      return NextResponse.json({ error: 'Credenciais inválidas' }, { status: 401 });
    }

    // limpa apenas o contador do e-mail autenticado (não do IP), evitando que uma conta
    // válida de funcionário resete o limite do próprio IP durante password spraying
    await limparTentativasLogin([chaveEmailRateLimit(email)]);

    const token = criarTokenSessao(usuario.id, usuario.role, usuario.versao_token);

    const response = NextResponse.json({ ok: true, email: usuario.email, role: usuario.role });
    response.cookies.set(NOME_COOKIE_SESSAO, token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: DURACAO_COOKIE_SEGUNDOS,
    });

    logger.info({ usuarioId: usuario.id }, 'Login realizado');

    return response;
  } catch (error) {
    if (error instanceof AppError) {
      return NextResponse.json({ error: error.message }, { status: error.statusCode });
    }
    logger.error({ error }, 'Erro inesperado no login');
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 });
  }
}
