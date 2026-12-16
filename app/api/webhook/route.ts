import { logger } from '@/infra/logger';
import { AppError } from '@/infra/errors';
import { processarMensagem } from '@/models/conversa';
import {
  reivindicarMensagem,
  concluirMensagem,
  liberarMensagem,
} from '@/infra/idempotenciaWebhook';
import { verificarAssinaturaWebhook } from '@/infra/assinaturaWebhook';
import { compararSegredoSeguro } from '@/infra/seguranca';
import { mascararTelefone, variantesDoTelefone } from '@/infra/telefone';

export const maxDuration = 60;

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
  interactive?: {
    type: string;
    button_reply?: { id: string; title?: string };
    list_reply?: { id: string; title?: string; description?: string };
  };
  button?: { payload: string; text?: string };
};

type ContatoWhatsapp = {
  wa_id?: string;
  profile?: { name?: string };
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
    resumo.botao = message.interactive?.button_reply?.id ?? message.interactive?.list_reply?.id;
  } else if (message.type === 'button') {
    resumo.botao = message.button?.payload;
  }
  return resumo;
}

async function processarConteudo(
  numeroCliente: string,
  message: MensagemWhatsapp,
  nomePerfil?: string,
) {
  const opcoes = nomePerfil ? { nomePerfil } : undefined;
  const tipoMensagem = message.type;

  if (tipoMensagem === 'text' && message.text) {
    await processarMensagem(
      numeroCliente,
      { tipo: 'texto', valor: message.text.body },
      ...(opcoes ? [opcoes] : []),
    );
  } else if (
    tipoMensagem === 'interactive' &&
    message.interactive?.type === 'button_reply' &&
    message.interactive.button_reply?.id
  ) {
    const titulo = message.interactive.button_reply.title;
    await processarMensagem(
      numeroCliente,
      {
        tipo: 'botao',
        id: message.interactive.button_reply.id,
        ...(titulo ? { titulo } : {}),
      },
      ...(opcoes ? [opcoes] : []),
    );
  } else if (
    tipoMensagem === 'interactive' &&
    message.interactive?.type === 'list_reply' &&
    message.interactive.list_reply?.id
  ) {
    const titulo = message.interactive.list_reply.title;
    await processarMensagem(
      numeroCliente,
      {
        tipo: 'botao',
        id: message.interactive.list_reply.id,
        ...(titulo ? { titulo } : {}),
      },
      ...(opcoes ? [opcoes] : []),
    );
  } else if (tipoMensagem === 'button' && message.button?.payload) {
    const titulo = message.button.text;
    await processarMensagem(
      numeroCliente,
      {
        tipo: 'botao',
        id: message.button.payload,
        ...(titulo ? { titulo } : {}),
      },
      ...(opcoes ? [opcoes] : []),
    );
  }
}

function extrairNomePerfilContato(
  contacts: ContatoWhatsapp[] | undefined,
  numeroCliente: string,
): string | undefined {
  if (!Array.isArray(contacts) || contacts.length === 0) return undefined;
  const variantes = variantesDoTelefone(numeroCliente);
  const contato =
    contacts.find((c) => typeof c.wa_id === 'string' && c.wa_id === numeroCliente) ??
    contacts.find((c) => typeof c.wa_id === 'string' && variantes.includes(c.wa_id));
  const nome = contato?.profile?.name;
  if (typeof nome !== 'string') return undefined;
  const limpo = nome.trim();
  return limpo.length > 0 ? limpo : undefined;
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
          contacts?: ContatoWhatsapp[];
          messages?: MensagemWhatsapp[];
          statuses?: StatusEntrega[];
        };
      }>;
    }>;
  };

  try {
    const parsed = JSON.parse(payload);
    if (!parsed || typeof parsed !== 'object') {
      logger.warn('Webhook recebeu JSON não-objeto');
      return Response.json({ ok: false }, { status: 400 });
    }
    body = parsed;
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
        logger.error(
          {
            falhas: falhas.map((f) => ({
              ...f,
              recipient_id: f.recipient_id ? mascararTelefone(f.recipient_id) : undefined,
            })),
          },
          'Falha de entrega reportada pela Meta',
        );
      }

      for (const message of value.messages ?? []) {
        if (typeof message.from !== 'string' || !message.from.trim()) {
          logger.warn({ id: message.id }, 'Mensagem do webhook sem remetente válido; ignorando');
          continue;
        }

        quantidadeMensagens++;

        const numeroCliente = message.from.trim();
        const numeroMascarado = mascararTelefone(numeroCliente);
        const messageId = message.id;
        const nomePerfil = extrairNomePerfilContato(value.contacts, numeroCliente);

        logger.info(
          {
            numeroCliente: numeroMascarado,
            ...resumirMensagem(message),
          },
          'Mensagem recebida do WhatsApp',
        );

        if (!messageId) {
          logger.warn(
            { numeroCliente: numeroMascarado },
            'Mensagem sem message.id - processando sem checagem de duplicidade',
          );

          try {
            await processarConteudo(numeroCliente, message, nomePerfil);
          } catch (error) {
            logger.error(
              { error, numeroCliente: numeroMascarado },
              'Erro ao processar webhook do WhatsApp (sem message.id)',
            );

            return Response.json({ ok: false }, { status: 500 });
          }

          continue;
        }

        let podeProcessar: boolean;
        try {
          podeProcessar = await reivindicarMensagem(messageId);
        } catch (error) {
          logger.error({ error, messageId }, 'Erro ao reivindicar mensagem do webhook');
          return Response.json({ ok: false }, { status: 500 });
        }

        if (!podeProcessar) {
          logger.info({ messageId }, 'Mensagem duplicada da Meta, ignorando');

          continue;
        }

        try {
          await processarConteudo(numeroCliente, message, nomePerfil);
        } catch (error) {
          const ehErroPermanente =
            error instanceof AppError && error.statusCode >= 400 && error.statusCode < 500;

          if (ehErroPermanente) {
            logger.error(
              { error, messageId, statusCode: error.statusCode },
              'Erro permanente ao processar mensagem do webhook; concluindo para não bloquear o lote',
            );
            try {
              await concluirMensagem(messageId);
            } catch (erroConcluir) {
              logger.error(
                { error: erroConcluir, messageId },
                'Falha ao concluir mensagem após erro permanente',
              );
            }
            continue;
          }

          try {
            await liberarMensagem(messageId);
          } catch (erroLiberar) {
            logger.error(
              { error: erroLiberar, messageId },
              'Falha ao liberar mensagem após erro de processamento',
            );
          }

          logger.error({ error, messageId }, 'Erro ao processar webhook do WhatsApp');

          return Response.json({ ok: false }, { status: 500 });
        }

        try {
          await concluirMensagem(messageId);
        } catch (error) {
          logger.error({ error, messageId }, 'Falha ao marcar mensagem do webhook como concluída');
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
