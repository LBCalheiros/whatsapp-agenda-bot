import { NextResponse } from 'next/server';
import { exigirSessao, tratarErroApi } from '@/infra/http';
import { validarIdInteiro } from '@/infra/validacao';
import { excluirAtendimentoEncerrado } from '@/models/atendimento';

// Exclusão manual do histórico: disponível para gerente e funcionário (atendimentos são
// compartilhados no modelo recepção) e só para atendimentos já encerrados, de qualquer idade.
export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const resultado = await exigirSessao();
  if ('resposta' in resultado) return resultado.resposta;

  try {
    const { id } = await params;
    const excluido = await excluirAtendimentoEncerrado(validarIdInteiro(id));
    return NextResponse.json(excluido);
  } catch (error) {
    return tratarErroApi(error);
  }
}
