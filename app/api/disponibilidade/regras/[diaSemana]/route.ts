import { exigirSessao, tratarErroApi } from '@/infra/http';
import { obterProfissionalPadrao, removerRegraDisponibilidade } from '@/models/disponibilidade';
import { resolverProfissionalAutorizado } from '@/infra/autorizacaoProfissional';
import { validarDiaSemanaParam, validarIdOpcional } from '@/infra/validacao';

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ diaSemana: string }> },
) {
  const auth = await exigirSessao();
  if ('resposta' in auth) return auth.resposta;

  try {
    const { diaSemana } = await params;
    const { searchParams } = new URL(request.url);
    const profissionalIdParam = searchParams.get('profissionalId');

    const profissionalId = resolverProfissionalAutorizado(
      auth.sessao,
      validarIdOpcional(profissionalIdParam, 'profissionalId'),
      await obterProfissionalPadrao(),
    );

    await removerRegraDisponibilidade(profissionalId, validarDiaSemanaParam(diaSemana));
    return Response.json({ ok: true });
  } catch (error) {
    return tratarErroApi(error);
  }
}
