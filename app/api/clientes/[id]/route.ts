import { NextResponse } from 'next/server';
import { exigirSessao, tratarErroApi } from '@/infra/http';
import { atualizarNomeCliente } from '@/models/cliente';
import { lerJsonRequisicao, validar, validarIdInteiro } from '@/infra/validacao';
import { z } from 'zod';

const schemaAtualizarNome = z.object({
  nome: z.string().trim().min(1).max(100),
});

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await exigirSessao();
  if ('resposta' in auth) return auth.resposta;

  try {
    const { id } = await params;
    const body = await lerJsonRequisicao(request);
    const { nome } = validar(schemaAtualizarNome, body);
    const cliente = await atualizarNomeCliente(validarIdInteiro(id), nome);
    return NextResponse.json(cliente);
  } catch (error) {
    return tratarErroApi(error);
  }
}
