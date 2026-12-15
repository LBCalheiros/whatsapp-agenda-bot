import { AppError } from '@/infra/errors';
import { logger } from '@/infra/logger';

const TIMEOUT_REQUISICAO_MS = 5_000;

function obterVersaoApi(): string {
  return process.env.WHATSAPP_API_VERSION?.trim() || 'v21.0';
}

function montarUrl(): string {
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim();
  if (!phoneNumberId || !/^[a-zA-Z0-9_-]+$/.test(phoneNumberId)) {
    throw new AppError('WHATSAPP_PHONE_NUMBER_ID não configurado ou inválido', 500);
  }
  return `https://graph.facebook.com/${obterVersaoApi()}/${phoneNumberId}/messages`;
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

function calcularEsperaRetryMs(tentativa: number, response?: Response): number {
  const retryAfter = response?.headers?.get?.('retry-after');
  if (retryAfter) {
    const segundos = Number(retryAfter);
    if (Number.isFinite(segundos) && segundos > 0) {
      return Math.min(segundos * 1000, 10_000);
    }
  }
  const base = 500 * 2 ** (tentativa - 1);
  const jitter = Math.floor(Math.random() * 100);
  return base + jitter;
}

type RespostaWhatsapp = {
  messages?: Array<{ id?: string }>;
  error?: { code?: number; message?: string };
};

type ResultadoBruto = {
  ok: boolean;
  status: number;
  data: RespostaWhatsapp | null;
  jsonValido: boolean;
};

async function chamarApiComRetry(
  body: Record<string, unknown>,
  tentativas = 3,
): Promise<ResultadoBruto> {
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
        await response.body?.cancel?.().catch(() => {});
        const esperaHeader = calcularEsperaRetryMs(tentativa, response);
        const err = new Error(`Erro temporário da API (status ${response.status})`) as Error & {
          esperaMs?: number;
        };
        err.esperaMs = esperaHeader;
        throw err;
      }

      let data: RespostaWhatsapp | null = null;
      let jsonValido = true;
      try {
        data = await response.json();
      } catch {
        jsonValido = false;
      }

      return { ok: response.ok, status: response.status, data, jsonValido };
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
        const esperaMs =
          (error as { esperaMs?: number })?.esperaMs ?? calcularEsperaRetryMs(tentativa);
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

function processarResposta(resultado: ResultadoBruto): RespostaWhatsapp | null {
  if (!resultado.jsonValido) {
    if (!resultado.ok) {
      logger.error(
        { status: resultado.status },
        'Resposta não-JSON retornada pela API do WhatsApp',
      );
      throw new AppError('Erro ao enviar mensagem pelo WhatsApp', 502);
    }
    return null;
  }

  if (!resultado.ok) {
    const erro = resultado.data?.error;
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
      logger.error({ codigo }, 'Token de acesso do WhatsApp expirado ou inválido');
      throw new AppError('Token de acesso do WhatsApp expirado ou inválido', 502);
    }

    logger.error({ erro }, 'Erro retornado pela API do WhatsApp');
    throw new AppError(erro?.message ?? 'Erro ao enviar mensagem pelo WhatsApp', 502);
  }

  return resultado.data;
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

export async function enviarMensagemLista(input: {
  telefone: string;
  corpo: string;
  tituloBotao: string;
  secoes: { titulo: string; linhas: { id: string; titulo: string; descricao?: string }[] }[];
}) {
  const { telefone, corpo, tituloBotao, secoes } = input;
  const response = await chamarApiComRetry({
    messaging_product: 'whatsapp',
    to: telefone,
    type: 'interactive',
    interactive: {
      type: 'list',
      body: { text: corpo },
      action: {
        button: tituloBotao,
        sections: secoes.map((secao) => ({
          title: secao.titulo,
          rows: secao.linhas.map((linha) => ({
            id: linha.id,
            title: linha.titulo,
            ...(linha.descricao ? { description: linha.descricao } : {}),
          })),
        })),
      },
    },
  });
  return processarResposta(response);
}
