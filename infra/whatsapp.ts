import { AppError } from '@/infra/errors';
import { logger } from '@/infra/logger';

const WHATSAPP_API_VERSION = 'v21.0';
const TIMEOUT_REQUISICAO_MS = 5_000;

function montarUrl(): string {
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim();
  if (!phoneNumberId) {
    throw new AppError('WHATSAPP_PHONE_NUMBER_ID não configurado', 500);
  }
  return `https://graph.facebook.com/${WHATSAPP_API_VERSION}/${phoneNumberId}/messages`;
}

function obterToken(): string {
  const token = process.env.WHATSAPP_TOKEN?.trim();
  if (!token) {
    throw new AppError('WHATSAPP_TOKEN não configurado', 500);
  }
  return token;
}

function ehAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError';
}

async function chamarApiComRetry(body: Record<string, unknown>, tentativas = 3): Promise<Response> {
  const url = montarUrl();
  const token = obterToken();
  let ultimoErro: unknown;

  for (let tentativa = 1; tentativa <= tentativas; tentativa++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_REQUISICAO_MS);

    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });

      if (response.status >= 500 || response.status === 429) {
        throw new Error(`Erro temporário da API (status ${response.status})`);
      }

      return response;
    } catch (error) {
      if (ehAbortError(error)) {
        logger.error(
          { tentativa, timeoutMs: TIMEOUT_REQUISICAO_MS },
          'Timeout ao chamar API do WhatsApp; não retentando para evitar duplicidade',
        );
        throw new AppError('Tempo esgotado ao chamar a API do WhatsApp', 504);
      }

      ultimoErro = error;
      if (tentativa < tentativas) {
        const esperaMs = 500 * 2 ** (tentativa - 1);
        logger.warn(
          { tentativa, esperaMs, error },
          'Falha temporária ao chamar API do WhatsApp, tentando de novo',
        );
        await new Promise((resolve) => setTimeout(resolve, esperaMs));
      }
    } finally {
      clearTimeout(timer);
    }
  }

  throw ultimoErro;
}

type RespostaWhatsapp = {
  messages?: Array<{ id?: string }>;
  error?: { code?: number; message?: string };
};

async function processarResposta(response: Response): Promise<RespostaWhatsapp | null> {
  let data: RespostaWhatsapp | null = null;
  try {
    data = await response.json();
  } catch {
    if (!response.ok) {
      logger.error({ status: response.status }, 'Resposta não-JSON retornada pela API do WhatsApp');
      throw new AppError('Erro ao enviar mensagem pelo WhatsApp', 502);
    }
    return null;
  }

  if (!response.ok) {
    const erro = data?.error;
    const codigo = erro?.code;

    if (codigo === 130497) {
      throw new AppError(
        'Conta restrita para enviar mensagem a esse país (limitação da Meta, não do código)',
        502,
      );
    }
    if (codigo === 131047) {
      throw new AppError(
        'Janela de 24 horas expirada para enviar mensagem livre a este cliente',
        502,
      );
    }
    if (codigo === 190) {
      throw new AppError('Token de acesso do WhatsApp expirado ou inválido', 401);
    }

    logger.error({ erro }, 'Erro retornado pela API do WhatsApp');
    throw new AppError(erro?.message ?? 'Erro ao enviar mensagem pelo WhatsApp', 502);
  }

  return data;
}

export async function enviarMensagemTexto(telefone: string, texto: string) {
  const response = await chamarApiComRetry({
    messaging_product: 'whatsapp',
    to: telefone,
    type: 'text',
    text: { body: texto },
  });

  return processarResposta(response);
}

export async function enviarMensagemTemplate(input: {
  telefone: string;
  nomeTemplate: string;
  idiomaCodigo: string;
  parametrosCorpo: string[];
}) {
  const { telefone, nomeTemplate, idiomaCodigo, parametrosCorpo } = input;

  const response = await chamarApiComRetry({
    messaging_product: 'whatsapp',
    to: telefone,
    type: 'template',
    template: {
      name: nomeTemplate,
      language: { code: idiomaCodigo },
      components: [
        {
          type: 'body',
          parameters: parametrosCorpo.map((texto) => ({ type: 'text', text: texto })),
        },
      ],
    },
  });

  return processarResposta(response);
}

export async function enviarMensagemTemplateComBotoes(input: {
  telefone: string;
  nomeTemplate: string;
  idiomaCodigo: string;
  parametrosCorpo: string[];
  payloadsBotoes: string[];
}) {
  const { telefone, nomeTemplate, idiomaCodigo, parametrosCorpo, payloadsBotoes } = input;

  const response = await chamarApiComRetry({
    messaging_product: 'whatsapp',
    to: telefone,
    type: 'template',
    template: {
      name: nomeTemplate,
      language: { code: idiomaCodigo },
      components: [
        {
          type: 'body',
          parameters: parametrosCorpo.map((texto) => ({ type: 'text', text: texto })),
        },
        ...payloadsBotoes.map((payload, index) => ({
          type: 'button',
          sub_type: 'quick_reply',
          index,
          parameters: [{ type: 'payload', payload }],
        })),
      ],
    },
  });

  return processarResposta(response);
}

export async function enviarMensagemTemplateAutenticacao(input: {
  telefone: string;
  nomeTemplate: string;
  idiomaCodigo: string;
  codigo: string;
}) {
  const { telefone, nomeTemplate, idiomaCodigo, codigo } = input;

  const response = await chamarApiComRetry({
    messaging_product: 'whatsapp',
    to: telefone,
    type: 'template',
    template: {
      name: nomeTemplate,
      language: { code: idiomaCodigo },
      components: [
        {
          type: 'body',
          parameters: [{ type: 'text', text: codigo }],
        },
        {
          type: 'button',
          sub_type: 'url',
          index: 0,
          parameters: [{ type: 'text', text: codigo }],
        },
      ],
    },
  });

  return processarResposta(response);
}

export async function enviarMensagemBotoes(input: {
  telefone: string;
  corpo: string;
  botoes: { id: string; titulo: string }[];
}) {
  const { telefone, corpo, botoes } = input;

  const response = await chamarApiComRetry({
    messaging_product: 'whatsapp',
    to: telefone,
    type: 'interactive',
    interactive: {
      type: 'button',
      body: { text: corpo },
      action: {
        buttons: botoes.map((botao) => ({
          type: 'reply',
          reply: { id: botao.id, title: botao.titulo },
        })),
      },
    },
  });

  return processarResposta(response);
}
