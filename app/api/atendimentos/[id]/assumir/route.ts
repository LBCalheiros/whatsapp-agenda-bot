import { NextResponse } from 'next/server';
import { exigirSessao, tratarErroApi } from '@/infra/http';
import { assumirAtendimento } from '@/models/atendimento';
import { validarIdInteiro } from '@/infra/validacao';

export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await exigirSessao();
  if ('resposta' in auth) return auth.resposta;

  try {
    const { id } = await params;
    const atendimento = await assumirAtendimento(validarIdInteiro(id), auth.sessao.usuarioId);
    return NextResponse.json(atendimento);
  } catch (error) {
    return tratarErroApi(error);
  }
}
