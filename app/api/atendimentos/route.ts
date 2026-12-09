import { NextResponse } from 'next/server';
import { z } from 'zod';
import { exigirSessao, MAX_INT4, tratarErroApi } from '@/infra/http';
import { validar } from '@/infra/validacao';
import { listarAtendimentos } from '@/models/atendimento';

const schemaListarAtendimentos = z.object({
  status: z.enum(['bot_ativo', 'aguardando_humano', 'humano_ativo', 'encerrado']).optional(),
  limite: z.coerce.number().int().positive().max(200).optional(),
  offset: z.coerce.number().int().min(0).max(MAX_INT4).optional(),
});

export async function GET(request: Request) {
  const auth = await exigirSessao();
  if ('resposta' in auth) return auth.resposta;

  try {
    const { searchParams } = new URL(request.url);
    const dados = validar(schemaListarAtendimentos, Object.fromEntries(searchParams.entries()));
    const atendimentos = await listarAtendimentos(dados);
    return NextResponse.json(atendimentos);
  } catch (error) {
    return tratarErroApi(error);
  }
}
