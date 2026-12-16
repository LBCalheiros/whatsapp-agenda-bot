import { exigirSessao, MAX_INT4, tratarErroApi } from '@/infra/http';
import { resolverProfissionalAutorizado } from '@/infra/autorizacaoProfissional';
import { lerJsonRequisicao, validar, validarIdOpcional } from '@/infra/validacao';
import {
  listarRegras,
  obterProfissionalPadrao,
  upsertRegraDisponibilidade,
} from '@/models/disponibilidade';
import { z } from 'zod';

const REGEX_HORA = /^([01]\d|2[0-3]):[0-5]\d$/;

const schemaUpsertRegra = z.object({
  diaSemana: z.number().int().min(0).max(6),
  horarioInicio: z.string().regex(REGEX_HORA, 'Use o formato HH:mm (00:00 a 23:59)'),
  horarioFim: z.string().regex(REGEX_HORA, 'Use o formato HH:mm (00:00 a 23:59)'),
  intervaloMinutos: z.number().int().min(0).max(720).optional(),
  profissionalId: z.number().int().positive().max(MAX_INT4).optional(),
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

    const regras = await listarRegras(profissionalId);
    return Response.json(regras);
  } catch (error) {
    return tratarErroApi(error);
  }
}

export async function PUT(request: Request) {
  const auth = await exigirSessao();
  if ('resposta' in auth) return auth.resposta;

  try {
    const body = await lerJsonRequisicao(request);
    const dados = validar(schemaUpsertRegra, body);

    const profissionalId = resolverProfissionalAutorizado(
      auth.sessao,
      dados.profissionalId,
      await obterProfissionalPadrao(),
    );

    const regra = await upsertRegraDisponibilidade({
      profissionalId,
      diaSemana: dados.diaSemana,
      horarioInicio: dados.horarioInicio,
      horarioFim: dados.horarioFim,
      intervaloMinutos: dados.intervaloMinutos,
    });

    return Response.json(regra);
  } catch (error) {
    return tratarErroApi(error);
  }
}
