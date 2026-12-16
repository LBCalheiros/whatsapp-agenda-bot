import { exigirSessao, tratarErroApi } from '@/infra/http';
import { lerJsonRequisicao, validar, validarIdInteiro } from '@/infra/validacao';
import { reagendarComoAdmin } from '@/models/agendamento';
import { z } from 'zod';

const schemaReagendar = z.object({
  novaDataHora: z.coerce.date(),
});

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await exigirSessao({
    apenasGerente: true,
    mensagemForbidden: 'Só gerentes podem reagendar agendamentos pelo painel',
  });
  if ('resposta' in auth) return auth.resposta;

  try {
    const { id } = await params;
    const body = await lerJsonRequisicao(request);
    const dados = validar(schemaReagendar, body);
    await reagendarComoAdmin(validarIdInteiro(id), dados.novaDataHora);
    return Response.json({ ok: true });
  } catch (error) {
    return tratarErroApi(error);
  }
}
