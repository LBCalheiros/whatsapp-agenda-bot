import { NextResponse } from 'next/server';
import { exigirSessao, tratarErroApi } from '@/infra/http';
import { enviarMensagemTexto } from '@/infra/whatsapp';
import { comLockDeConversa } from '@/infra/lockConversa';
import {
  buscarTelefoneClientePorId,
  encerrarAtendimento,
  marcarConversaEncerrada,
} from '@/models/atendimento';
import { obterConfiguracaoEmpresaSegura } from '@/models/configuracaoEmpresa';
import { ENCERRAMENTO_PADRAO } from '@/lib/mensagensPadrao';
import { logger } from '@/infra/logger';
import { validarIdInteiro } from '@/infra/validacao';

export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await exigirSessao();
  if ('resposta' in auth) return auth.resposta;

  try {
    const { id } = await params;
    const atendimento = await encerrarAtendimento(validarIdInteiro(id));
    const telefone = await buscarTelefoneClientePorId(atendimento.cliente_id);

    if (telefone) {
      await comLockDeConversa(telefone, async () => {
        await marcarConversaEncerrada(telefone);
      });
      const { mensagem_encerramento } = await obterConfiguracaoEmpresaSegura();
      try {
        await enviarMensagemTexto(telefone, mensagem_encerramento ?? ENCERRAMENTO_PADRAO);
      } catch (error) {
        logger.error(
          { error, atendimentoId: atendimento.id },
          'Falha ao enviar mensagem de encerramento ao cliente',
        );
      }
    }

    return NextResponse.json(atendimento);
  } catch (error) {
    return tratarErroApi(error);
  }
}
