import { NextResponse } from 'next/server';
import { obterSessaoAtual } from '@/infra/autenticacaoMiddleware';
import { invalidarSessoes } from '@/models/usuarioAdmin';
import { NOME_COOKIE_SESSAO } from '@/infra/sessao';
import { tratarErroApi } from '@/infra/http';

export async function POST() {
  try {
    const sessao = await obterSessaoAtual();

    if (sessao) {
      await invalidarSessoes(sessao.usuarioId);
    }

    const response = NextResponse.json({ ok: true });
    response.cookies.set(NOME_COOKIE_SESSAO, '', {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: 0,
    });
    return response;
  } catch (error) {
    return tratarErroApi(error, 'Erro inesperado ao encerrar sessão');
  }
}
