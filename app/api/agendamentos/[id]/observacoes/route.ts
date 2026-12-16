import { exigirSessao, tratarErroApi } from '@/infra/http';
import { ocultarPrecoParaNaoGerente } from '@/infra/visibilidade';
import { lerJsonRequisicao, validar, validarIdInteiro } from '@/infra/validacao';
import { atualizarObservacoes } from '@/models/agendamento';
import { z } from 'zod';

const schemaObservacoes = z.object({
  observacoes: z.string().max(1000).nullable(),
});

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await exigirSessao();
  if ('resposta' in auth) return auth.resposta;

  try {
    const { id } = await params;
    const body = await lerJsonRequisicao(request);
    const dados = validar(schemaObservacoes, body);
    const agendamento = await atualizarObservacoes(validarIdInteiro(id), dados.observacoes);
    return Response.json(ocultarPrecoParaNaoGerente(agendamento, auth.sessao.role === 'gerente'));
  } catch (error) {
    return tratarErroApi(error);
  }
}
