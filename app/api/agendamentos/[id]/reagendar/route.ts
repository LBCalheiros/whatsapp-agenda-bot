import { AppError } from '@/infra/errors';
import { logger } from '@/infra/logger';
import { obterSessaoAtual } from '@/infra/autenticacaoMiddleware';
import { lerJsonRequisicao, validar, validarIdInteiro } from '@/infra/validacao';
import { reagendarComoAdmin } from '@/models/agendamento';
import { z } from 'zod';

const schemaReagendar = z.object({
  novaDataHora: z.coerce.date(),
});

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const sessao = await obterSessaoAtual();
  if (!sessao) {
    return Response.json({ error: 'Não autenticado' }, { status: 401 });
  }

  if (sessao.role !== 'gerente') {
    return Response.json(
      { error: 'Só gerentes podem reagendar agendamentos pelo painel' },
      { status: 403 },
    );
  }

  try {
    const { id } = await params;
    const body = await lerJsonRequisicao(request);
    const dados = validar(schemaReagendar, body);
    await reagendarComoAdmin(validarIdInteiro(id), dados.novaDataHora);
    return Response.json({ ok: true });
  } catch (error) {
    if (error instanceof AppError) {
      return Response.json({ error: error.message }, { status: error.statusCode });
    }
    logger.error({ error }, 'Erro inesperado');
    return Response.json({ error: 'Erro interno' }, { status: 500 });
  }
}
