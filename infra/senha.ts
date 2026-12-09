import { randomBytes, scrypt, scryptSync, timingSafeEqual } from 'crypto';
import { promisify } from 'util';

const scryptAsync = promisify(scrypt);
const TAMANHO_CHAVE = 64;

export function gerarHashSenha(senha: string): string {
  const salt = randomBytes(16).toString('hex');
  const hash = scryptSync(senha, salt, TAMANHO_CHAVE).toString('hex');
  return `${salt}:${hash}`;
}

export async function gerarHashSenhaAsync(senha: string): Promise<string> {
  const salt = randomBytes(16).toString('hex');
  const hash = (await scryptAsync(senha, salt, TAMANHO_CHAVE)) as Buffer;
  return `${salt}:${hash.toString('hex')}`;
}

export function verificarSenha(senha: string, hashArmazenado: string): boolean {
  const [salt, hashHex] = hashArmazenado.split(':');
  if (!salt || !hashHex) return false;

  const hashCalculado = scryptSync(senha, salt, TAMANHO_CHAVE);
  const hashArmazenadoBuffer = Buffer.from(hashHex, 'hex');

  if (hashCalculado.length !== hashArmazenadoBuffer.length) return false;
  return timingSafeEqual(hashCalculado, hashArmazenadoBuffer);
}

export async function verificarSenhaAsync(senha: string, hashArmazenado: string): Promise<boolean> {
  const [salt, hashHex] = hashArmazenado.split(':');
  if (!salt || !hashHex) return false;

  const hashCalculado = (await scryptAsync(senha, salt, TAMANHO_CHAVE)) as Buffer;
  const hashArmazenadoBuffer = Buffer.from(hashHex, 'hex');

  if (hashCalculado.length !== hashArmazenadoBuffer.length) return false;
  return timingSafeEqual(hashCalculado, hashArmazenadoBuffer);
}
