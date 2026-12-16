import { exigirSessao, tratarErroApi } from '@/infra/http';
import { resolverProfissionalAutorizado } from '@/infra/autorizacaoProfissional';
import { lerJsonRequisicao, validar, validarIdOpcional } from '@/infra/validacao';
import { criarDataBRT, fimDoDiaBRT, inicioDoDiaBRT } from '@/infra/data';
import {
  criarBloqueio,
  listarBloqueios,
  listarBloqueiosNoPeriodo,
  obterProfissionalPadrao,
} from '@/models/disponibilidade';
import { z } from 'zod';

function schemaDataBRT() {
  return z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use o formato YYYY-MM-DD')
    .transform((valor, contexto) => {
      try {
        return criarDataBRT(valor);
      } catch {
        contexto.addIssue({ code: 'custom', message: 'Data inválida' });
        return z.NEVER;
      }
    });
}

const schemaListarBloqueiosAgenda = z
  .object({
    dataInicio: schemaDataBRT(),
    dataFim: schemaDataBRT(),
  })
  .refine((dados) => dados.dataInicio.getTime() <= dados.dataFim.getTime(), {
    message: 'dataInicio deve ser anterior ou igual a dataFim',
  });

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

    if (searchParams.get('escopo') === 'agenda') {
      const dados = validar(schemaListarBloqueiosAgenda, {
        dataInicio: searchParams.get('dataInicio'),
        dataFim: searchParams.get('dataFim'),
      });
      const bloqueios = await listarBloqueiosNoPeriodo(
        inicioDoDiaBRT(dados.dataInicio),
        fimDoDiaBRT(dados.dataFim),
      );
      return Response.json(bloqueios);
    }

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
