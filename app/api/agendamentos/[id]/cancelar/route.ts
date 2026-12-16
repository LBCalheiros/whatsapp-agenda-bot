import { exigirSessao, tratarErroApi } from '@/infra/http';
import { validarIdInteiro } from '@/infra/validacao';
import { cancelarAgendamento } from '@/models/agendamento';

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await exigirSessao();
  if ('resposta' in auth) return auth.resposta;

  try {
    const { id } = await params;
    await cancelarAgendamento(validarIdInteiro(id));
    return Response.json({ ok: true });
  } catch (error) {
    return tratarErroApi(error);
  }
}
