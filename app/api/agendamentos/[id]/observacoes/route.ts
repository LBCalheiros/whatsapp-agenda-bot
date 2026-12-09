import { AppError } from '@/infra/errors';
import { logger } from '@/infra/logger';
import { obterSessaoAtual } from '@/infra/autenticacaoMiddleware';
import { ocultarPrecoParaNaoGerente } from '@/infra/visibilidade';
import { lerJsonRequisicao, validar, validarIdInteiro } from '@/infra/validacao';
import { atualizarObservacoes } from '@/models/agendamento';
import { z } from 'zod';

const schemaObservacoes = z.object({
  observacoes: z.string().max(1000).nullable(),
});

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const sessao = await obterSessaoAtual();
  if (!sessao) {
    return Response.json({ error: 'Não autenticado' }, { status: 401 });
  }

  try {
    const { id } = await params;
    const body = await lerJsonRequisicao(request);
    const dados = validar(schemaObservacoes, body);
    const agendamento = await atualizarObservacoes(validarIdInteiro(id), dados.observacoes);
    return Response.json(ocultarPrecoParaNaoGerente(agendamento, sessao.role === 'gerente'));
  } catch (error) {
    if (error instanceof AppError) {
      return Response.json({ error: error.message }, { status: error.statusCode });
    }
    logger.error({ error }, 'Erro inesperado');
    return Response.json({ error: 'Erro interno' }, { status: 500 });
  }
}
