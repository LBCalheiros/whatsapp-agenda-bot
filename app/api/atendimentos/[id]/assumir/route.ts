import { NextResponse } from 'next/server';
import { obterSessaoAtual } from '@/infra/autenticacaoMiddleware';
import { assumirAtendimento } from '@/models/atendimento';
import { AppError } from '@/infra/errors';
import { logger } from '@/infra/logger';
import { validarIdInteiro } from '@/infra/validacao';

export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const sessao = await obterSessaoAtual();
  if (!sessao) {
    return NextResponse.json({ error: 'Não autenticado' }, { status: 401 });
  }

  try {
    const { id } = await params;
    const atendimento = await assumirAtendimento(validarIdInteiro(id), sessao.usuarioId);
    return NextResponse.json(atendimento);
  } catch (error) {
    if (error instanceof AppError) {
      return NextResponse.json({ error: error.message }, { status: error.statusCode });
    }
    logger.error({ error }, 'Erro inesperado');
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 });
  }
}
