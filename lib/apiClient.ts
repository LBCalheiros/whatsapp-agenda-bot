import { invalidarCachePorMutacao, limparCacheApi, precarregarEndpoints } from '@/lib/cacheApi';

export class ApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

export async function apiFetch<T>(input: string, init?: RequestInit): Promise<T> {
  const metodo = (init?.method ?? 'GET').toUpperCase();

  const response = await fetch(input, {
    ...init,
    cache: 'no-store',
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
    credentials: 'include',
  });

  const dados = await response.json().catch(() => null);

  if (!response.ok) {
    if (response.status === 401) {
      limparCacheApi();
    }
    const mensagem = dados?.error ?? 'Erro inesperado';
    throw new ApiError(mensagem, response.status);
  }

  if (metodo !== 'GET' && metodo !== 'HEAD') {
    invalidarCachePorMutacao(input);
  }

  return dados as T;
}

export function precarregarApi(caminhos: string[]) {
  precarregarEndpoints(caminhos, (caminho) => apiFetch(caminho));
}
