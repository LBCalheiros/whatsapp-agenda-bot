import { NextResponse } from 'next/server';
import { obterSessaoAtual } from '@/infra/autenticacaoMiddleware';
import { pool } from '@/infra/database';
import { enviarMensagemTexto } from '@/infra/whatsapp';
import { comLockDeConversa } from '@/infra/lockConversa';
import { encerrarAtendimento } from '@/models/atendimento';
import { obterConfiguracaoEmpresaSegura } from '@/models/configuracaoEmpresa';
import { ENCERRAMENTO_PADRAO } from '@/lib/mensagensPadrao';
import { AppError } from '@/infra/errors';
import { logger } from '@/infra/logger';
import { validarIdInteiro } from '@/infra/validacao';

export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const sessao = await obterSessaoAtual();
  if (!sessao) {
    return NextResponse.json({ error: 'Não autenticado' }, { status: 401 });
  }

  try {
    const { id } = await params;
    const atendimento = await encerrarAtendimento(validarIdInteiro(id));

    const { rows } = await pool.query(`SELECT telefone FROM clientes WHERE id = $1`, [
      atendimento.cliente_id,
    ]);
    const telefone = rows[0]?.telefone;

    if (telefone) {
      await comLockDeConversa(telefone, async () => {
        await pool.query(
          `UPDATE conversas SET estado = 'menu', contexto = NULL, atualizado_em = now() WHERE telefone = $1`,
          [telefone],
        );
      });
      const { mensagem_encerramento } = await obterConfiguracaoEmpresaSegura();
      try {
        await enviarMensagemTexto(telefone, mensagem_encerramento ?? ENCERRAMENTO_PADRAO);
      } catch (error) {
        logger.error(
          { error, atendimentoId: atendimento.id, telefone },
          'Falha ao enviar mensagem de encerramento ao cliente',
        );
      }
    }

    return NextResponse.json(atendimento);
  } catch (error) {
    if (error instanceof AppError) {
      return NextResponse.json({ error: error.message }, { status: error.statusCode });
    }
    logger.error({ error }, 'Erro inesperado');
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 });
  }
}
