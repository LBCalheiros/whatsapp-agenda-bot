import { createHash, timingSafeEqual } from 'crypto';

// Compara dois segredos em tempo constante usando digest SHA-256 para também evitar
// vazamento do tamanho do segredo esperado.
export function compararSegredoSeguro(
  recebido: string | null | undefined,
  esperado: string | undefined,
): boolean {
  if (!recebido || !esperado) {
    return false;
  }

  const hashRecebido = createHash('sha256').update(recebido).digest();
  const hashEsperado = createHash('sha256').update(esperado).digest();
  return timingSafeEqual(hashRecebido, hashEsperado);
}
