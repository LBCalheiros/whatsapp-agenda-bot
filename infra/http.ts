import { NextResponse } from 'next/server';
import { AppError } from '@/infra/errors';
import { logger } from '@/infra/logger';
import { obterSessaoAtual } from '@/infra/autenticacaoMiddleware';

export type SessaoAtual = NonNullable<Awaited<ReturnType<typeof obterSessaoAtual>>>;
export const MAX_INT4 = 2_147_483_647;

export function tratarErroApi(error: unknown, mensagemLog = 'Erro inesperado'): NextResponse {
  if (error instanceof AppError) {
    return NextResponse.json({ error: error.message }, { status: error.statusCode });
  }
  logger.error({ error }, mensagemLog);
  return NextResponse.json({ error: 'Erro interno' }, { status: 500 });
}

export async function exigirSessao(opcoes?: {
  apenasGerente?: boolean;
  mensagemForbidden?: string;
}): Promise<{ sessao: SessaoAtual } | { resposta: NextResponse }> {
  const sessao = await obterSessaoAtual();
  if (!sessao) {
    return { resposta: NextResponse.json({ error: 'Não autenticado' }, { status: 401 }) };
  }

  if (opcoes?.apenasGerente && sessao.role !== 'gerente') {
    return {
      resposta: NextResponse.json(
        { error: opcoes.mensagemForbidden ?? 'Acesso restrito a gerentes' },
        { status: 403 },
      ),
    };
  }

  return { sessao };
}
