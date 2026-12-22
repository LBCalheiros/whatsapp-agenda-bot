import { z } from 'zod';
import { exigirSessao, tratarErroApi } from '@/infra/http';
import { lerJsonRequisicao, validar, validarIdInteiro } from '@/infra/validacao';
import { MEIOS_PAGAMENTO } from '@/lib/pagamento';
import { marcarComoCompleto } from '@/models/agendamento';

const schemaConcluir = z.object({
  meioPagamento: z.enum(MEIOS_PAGAMENTO, {
    error: 'Selecione o meio de pagamento: Pix, Dinheiro ou Cartão',
  }),
});

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await exigirSessao();
  if ('resposta' in auth) return auth.resposta;

  try {
    const { id } = await params;
    const body = await lerJsonRequisicao(request);
    const dados = validar(schemaConcluir, body);
    await marcarComoCompleto(validarIdInteiro(id), dados.meioPagamento);
    return Response.json({ ok: true });
  } catch (error) {
    return tratarErroApi(error);
  }
}
