import { NextResponse } from 'next/server';
import { obterSessaoAtual } from '@/infra/autenticacaoMiddleware';
import { enviarMensagemTexto } from '@/infra/whatsapp';
import {
  buscarAtendimentoPorId,
  buscarTelefoneClientePorId,
  listarMensagens,
  registrarMensagem,
} from '@/models/atendimento';
import { AppError } from '@/infra/errors';
import { logger } from '@/infra/logger';
import { lerJsonRequisicao, validar, validarIdInteiro } from '@/infra/validacao';
import { z } from 'zod';

const schemaEnviarMensagem = z.object({
  texto: z.string().trim().min(1).max(4096),
});

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const sessao = await obterSessaoAtual();
  if (!sessao) {
    return NextResponse.json({ error: 'Não autenticado' }, { status: 401 });
  }

  try {
    const { id } = await params;
    const mensagens = await listarMensagens(validarIdInteiro(id));
    return NextResponse.json(mensagens);
  } catch (error) {
    if (error instanceof AppError) {
      return NextResponse.json({ error: error.message }, { status: error.statusCode });
    }
    logger.error({ error }, 'Erro inesperado');
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 });
  }
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const sessao = await obterSessaoAtual();
  if (!sessao) {
    return NextResponse.json({ error: 'Não autenticado' }, { status: 401 });
  }

  try {
    const { id } = await params;
    const atendimentoId = validarIdInteiro(id);
    const body = await lerJsonRequisicao(request);
    const { texto } = validar(schemaEnviarMensagem, body);
    const atendimento = await buscarAtendimentoPorId(atendimentoId);

    if (atendimento.status === 'encerrado') {
      throw new AppError('Esse atendimento já foi encerrado');
    }
    if (atendimento.status === 'bot_ativo') {
      throw new AppError('Assuma o atendimento antes de enviar mensagens');
    }

    const telefoneCliente = await buscarTelefoneClientePorId(atendimento.cliente_id);

    if (!telefoneCliente) {
      throw new AppError('Cliente do atendimento não encontrado', 404);
    }

    await enviarMensagemTexto(telefoneCliente, texto);
    const mensagem = await registrarMensagem(atendimentoId, 'funcionario', texto);

    return NextResponse.json(mensagem);
  } catch (error) {
    if (error instanceof AppError) {
      return NextResponse.json({ error: error.message }, { status: error.statusCode });
    }
    logger.error({ error }, 'Erro inesperado');
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 });
  }
}
