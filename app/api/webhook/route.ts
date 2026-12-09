import { logger } from '@/infra/logger';
import { processarMensagem } from '@/models/conversa';
import { reivindicarMensagem, liberarMensagem } from '@/infra/idempotenciaWebhook';
import { verificarAssinaturaWebhook } from '@/infra/assinaturaWebhook';
import { compararSegredoSeguro } from '@/infra/seguranca';

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const mode = searchParams.get('hub.mode');
  const token = searchParams.get('hub.verify_token');
  const challenge = searchParams.get('hub.challenge');

  if (mode === 'subscribe' && compararSegredoSeguro(token, process.env.WHATSAPP_VERIFY_TOKEN)) {
    return new Response(challenge, { status: 200 });
  }

  return new Response('Forbidden', { status: 403 });
}

type MensagemWhatsapp = {
  id?: string;
  from: string;
  type: string;
  text?: { body: string };
  interactive?: { type: string; button_reply?: { id: string } };
  button?: { payload: string };
};

type StatusEntrega = {
  status: string;
  recipient_id: string;
  errors?: Array<{ code: number; title: string }>;
};

// Log enxuto e sem dado sensível: nunca inclui o corpo da mensagem do cliente
// (message.text.body), só o suficiente pra depurar o roteamento.
function resumirMensagem(message: MensagemWhatsapp) {
  const resumo: Record<string, unknown> = { id: message.id, tipo: message.type };
  if (message.type === 'interactive') {
    resumo.botao = message.interactive?.button_reply?.id;
  } else if (message.type === 'button') {
    resumo.botao = message.button?.payload;
  }
  return resumo;
}

async function processarConteudo(numeroCliente: string, message: MensagemWhatsapp) {
  const tipoMensagem = message.type;

  if (tipoMensagem === 'text' && message.text) {
    await processarMensagem(numeroCliente, { tipo: 'texto', valor: message.text.body });
  } else if (
    tipoMensagem === 'interactive' &&
    message.interactive?.type === 'button_reply' &&
    message.interactive.button_reply?.id
  ) {
    await processarMensagem(numeroCliente, {
      tipo: 'botao',
      id: message.interactive.button_reply.id,
    });
  } else if (tipoMensagem === 'button' && message.button?.payload) {
    await processarMensagem(numeroCliente, {
      tipo: 'botao',
      id: message.button.payload,
    });
  }
}

export async function POST(request: Request) {
  const payload = await request.text();

  if (!process.env.WHATSAPP_APP_SECRET) {
    logger.error('WHATSAPP_APP_SECRET não configurado; webhook recusado');
    return Response.json({ ok: false }, { status: 500 });
  }

  const assinatura = request.headers.get('x-hub-signature-256');

  if (!verificarAssinaturaWebhook(payload, assinatura)) {
    logger.warn('Webhook recusado: assinatura inválida');
    return new Response('Forbidden', { status: 403 });
  }

  let body: {
    entry?: Array<{
      changes?: Array<{
        value?: {
          messages?: MensagemWhatsapp[];
          statuses?: StatusEntrega[];
        };
      }>;
    }>;
  };

  try {
    body = JSON.parse(payload);
  } catch (error) {
    logger.warn({ error }, 'Webhook recebeu JSON inválido');
    return Response.json({ ok: false }, { status: 400 });
  }

  let quantidadeMensagens = 0;
  let quantidadeStatus = 0;

  for (const entry of body.entry ?? []) {
    for (const change of entry.changes ?? []) {
      const value = change.value;

      if (!value) {
        continue;
      }

      const statuses = value.statuses ?? [];
      quantidadeStatus += statuses.length;

      const falhas = statuses.filter((status) => status.status === 'failed');

      if (falhas.length > 0) {
        logger.error({ falhas }, 'Falha de entrega reportada pela Meta');
      }

      for (const message of value.messages ?? []) {
        quantidadeMensagens++;

        const numeroCliente = message.from;
        const messageId = message.id;

        logger.info(
          {
            numeroCliente,
            ...resumirMensagem(message),
          },
          'Mensagem recebida do WhatsApp',
        );

        if (!messageId) {
          logger.warn(
            { numeroCliente },
            'Mensagem sem message.id — processando sem checagem de duplicidade',
          );

          try {
            await processarConteudo(numeroCliente, message);
          } catch (error) {
            logger.error(
              { error, numeroCliente },
              'Erro ao processar webhook do WhatsApp (sem message.id)',
            );

            return Response.json({ ok: false }, { status: 500 });
          }

          continue;
        }

        const podeProcessar = await reivindicarMensagem(messageId);

        if (!podeProcessar) {
          logger.info({ messageId }, 'Mensagem duplicada da Meta, ignorando');

          continue;
        }

        try {
          await processarConteudo(numeroCliente, message);
        } catch (error) {
          await liberarMensagem(messageId);

          logger.error({ error, messageId }, 'Erro ao processar webhook do WhatsApp');

          return Response.json({ ok: false }, { status: 500 });
        }
      }
    }
  }

  if (quantidadeMensagens === 0 && quantidadeStatus === 0) {
    logger.info('Webhook recebido sem mensagens ou status');
  } else {
    logger.info(
      {
        quantidadeMensagens,
        quantidadeStatus,
      },
      'Webhook processado',
    );
  }

  return Response.json({ ok: true });
}
