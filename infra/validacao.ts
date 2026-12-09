import { ZodType } from 'zod';
import { AppError } from '@/infra/errors';

export function validar<T>(schema: ZodType<T>, dado: unknown): T {
  const resultado = schema.safeParse(dado);
  if (!resultado.success) {
    const mensagem = resultado.error.issues
      .map((problema) => `${problema.path.join('.') || 'corpo'}: ${problema.message}`)
      .join('; ');
    throw new AppError(mensagem || 'Dados inválidos', 400);
  }
  return resultado.data;
}

export const MAX_INT4 = 2_147_483_647;

export function validarIdInteiro(valor: string | number | null | undefined, nome = 'id'): number {
  if (typeof valor === 'number') {
    if (Number.isSafeInteger(valor) && valor > 0 && valor <= MAX_INT4) return valor;
    throw new AppError(`${nome} inválido`, 400);
  }

  if (typeof valor !== 'string' || !/^\d+$/.test(valor.trim())) {
    throw new AppError(`${nome} inválido`, 400);
  }

  const numero = Number(valor.trim());
  if (!Number.isSafeInteger(numero) || numero <= 0 || numero > MAX_INT4) {
    throw new AppError(`${nome} inválido`, 400);
  }

  return numero;
}

export function validarIdOpcional(valor: string | null, nome = 'id'): number | undefined {
  if (valor === null || valor === '') {
    return undefined;
  }

  return validarIdInteiro(valor, nome);
}

export function validarDiaSemanaParam(valor: string): number {
  if (!/^[0-6]$/.test(valor.trim())) {
    throw new AppError('Dia da semana inválido, use um número de 0 (domingo) a 6 (sábado)', 400);
  }

  return Number(valor.trim());
}

export async function lerJsonRequisicao(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    throw new AppError('Corpo da requisição precisa ser um JSON válido', 400);
  }
}
