import { NextResponse } from 'next/server';
import { obterSessaoAtual } from '@/infra/autenticacaoMiddleware';
import { atualizarNomeCliente } from '@/models/cliente';
import { AppError } from '@/infra/errors';
import { logger } from '@/infra/logger';
import { lerJsonRequisicao, validar, validarIdInteiro } from '@/infra/validacao';
import { z } from 'zod';

const schemaAtualizarNome = z.object({
  nome: z.string().trim().min(1).max(100),
});

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const sessao = await obterSessaoAtual();
  if (!sessao) {
    return NextResponse.json({ error: 'Não autenticado' }, { status: 401 });
  }

  try {
    const { id } = await params;
    const body = await lerJsonRequisicao(request);
    const { nome } = validar(schemaAtualizarNome, body);
    const cliente = await atualizarNomeCliente(validarIdInteiro(id), nome);
    return NextResponse.json(cliente);
  } catch (error) {
    if (error instanceof AppError) {
      return NextResponse.json({ error: error.message }, { status: error.statusCode });
    }
    logger.error({ error }, 'Erro inesperado');
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 });
  }
}
