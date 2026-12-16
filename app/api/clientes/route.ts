import { NextResponse } from 'next/server';
import { exigirSessao, tratarErroApi } from '@/infra/http';
import { validar } from '@/infra/validacao';
import { listarClientesComEstatisticas } from '@/models/cliente';
import { z } from 'zod';

const schemaListarClientes = z.object({
  busca: z.string().trim().min(1).max(100).optional(),
  aceitaLembretes: z
    .enum(['true', 'false'])
    .transform((valor) => valor === 'true')
    .optional(),
  ordenar: z.enum(['recentes', 'nome', 'agendamentos', 'comparecimento']).optional(),
});

export async function GET(request: Request) {
  const auth = await exigirSessao();
  if ('resposta' in auth) return auth.resposta;

  try {
    const { searchParams } = new URL(request.url);
    const dados = validar(schemaListarClientes, Object.fromEntries(searchParams.entries()));
    const resultado = await listarClientesComEstatisticas({
      busca: dados.busca,
      aceitaLembretes: dados.aceitaLembretes,
      ordenar: dados.ordenar,
      incluirReceita: auth.sessao.role === 'gerente',
    });
    return NextResponse.json(resultado);
  } catch (error) {
    return tratarErroApi(error);
  }
}
