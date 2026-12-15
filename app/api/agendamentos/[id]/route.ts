import { NextResponse } from 'next/server';
import { exigirSessao, tratarErroApi } from '@/infra/http';
import { logger } from '@/infra/logger';
import { validarIdInteiro } from '@/infra/validacao';
import { excluirAgendamento } from '@/models/agendamento';

// Exclusão manual de agendamento (qualquer status ou idade), disponível para
// gerente e funcionário no modelo recepção.
export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const resultado = await exigirSessao();
  if ('resposta' in resultado) return resultado.resposta;

  try {
    const { id } = await params;
    const excluido = await excluirAgendamento(validarIdInteiro(id));
    logger.info(
      { agendamentoId: excluido.id, usuarioId: resultado.sessao.usuarioId },
      'Agendamento excluído manualmente',
    );
    return NextResponse.json(excluido);
  } catch (error) {
    return tratarErroApi(error);
  }
}
