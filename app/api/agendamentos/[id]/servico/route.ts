import { z } from 'zod';
import { exigirSessao, tratarErroApi } from '@/infra/http';
import { ocultarPrecoParaNaoGerente } from '@/infra/visibilidade';
import { lerJsonRequisicao, validar, validarIdInteiro } from '@/infra/validacao';
import { alterarServicoDoAgendamento } from '@/models/agendamento';

const schemaAlterarServico = z.object({
  servicoId: z.number().int().positive(),
});

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await exigirSessao();
  if ('resposta' in auth) return auth.resposta;

  try {
    const { id } = await params;
    const body = await lerJsonRequisicao(request);
    const { servicoId } = validar(schemaAlterarServico, body);

    const agendamento = await alterarServicoDoAgendamento(validarIdInteiro(id), servicoId);
    return Response.json(ocultarPrecoParaNaoGerente(agendamento, auth.sessao.role === 'gerente'));
  } catch (error) {
    return tratarErroApi(error);
  }
}
