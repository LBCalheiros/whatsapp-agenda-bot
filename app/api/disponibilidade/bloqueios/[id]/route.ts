import { exigirSessao, tratarErroApi } from '@/infra/http';
import { resolverProfissionalAutorizado } from '@/infra/autorizacaoProfissional';
import { obterProfissionalPadrao, removerBloqueio } from '@/models/disponibilidade';
import { validarIdInteiro, validarIdOpcional } from '@/infra/validacao';

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await exigirSessao();
  if ('resposta' in auth) return auth.resposta;

  try {
    const { id } = await params;
    const { searchParams } = new URL(request.url);
    const profissionalIdParam = searchParams.get('profissionalId');

    const profissionalId = resolverProfissionalAutorizado(
      auth.sessao,
      validarIdOpcional(profissionalIdParam, 'profissionalId'),
      await obterProfissionalPadrao(),
    );

    await removerBloqueio(validarIdInteiro(id), profissionalId);

    return Response.json({ ok: true });
  } catch (error) {
    return tratarErroApi(error);
  }
}
