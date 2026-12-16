import { exigirSessao, tratarErroApi } from '@/infra/http';
import { resolverProfissionalAutorizado } from '@/infra/autorizacaoProfissional';
import { lerJsonRequisicao, validar, validarIdOpcional } from '@/infra/validacao';
import { criarBloqueio, listarBloqueios, obterProfissionalPadrao } from '@/models/disponibilidade';
import { z } from 'zod';

const schemaCriarBloqueio = z.object({
  inicio: z.coerce.date(),
  fim: z.coerce.date(),
  motivo: z.string().max(200).optional(),
  profissionalId: z.number().int().positive().optional(),
});

export async function GET(request: Request) {
  const auth = await exigirSessao();
  if ('resposta' in auth) return auth.resposta;

  try {
    const { searchParams } = new URL(request.url);
    const profissionalIdParam = searchParams.get('profissionalId');

    const profissionalId = resolverProfissionalAutorizado(
      auth.sessao,
      validarIdOpcional(profissionalIdParam, 'profissionalId'),
      await obterProfissionalPadrao(),
    );

    const bloqueios = await listarBloqueios(profissionalId);
    return Response.json(bloqueios);
  } catch (error) {
    return tratarErroApi(error);
  }
}

export async function POST(request: Request) {
  const auth = await exigirSessao();
  if ('resposta' in auth) return auth.resposta;

  try {
    const body = await lerJsonRequisicao(request);
    const dados = validar(schemaCriarBloqueio, body);

    const profissionalId = resolverProfissionalAutorizado(
      auth.sessao,
      dados.profissionalId,
      await obterProfissionalPadrao(),
    );

    const bloqueio = await criarBloqueio({
      profissionalId,
      inicio: dados.inicio,
      fim: dados.fim,
      motivo: dados.motivo,
    });

    return Response.json(bloqueio, { status: 201 });
  } catch (error) {
    return tratarErroApi(error);
  }
}
