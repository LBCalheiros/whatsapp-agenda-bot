export const MEIOS_PAGAMENTO = ['pix', 'dinheiro', 'cartao'] as const;

export type MeioPagamento = (typeof MEIOS_PAGAMENTO)[number];

export const ROTULOS_MEIO_PAGAMENTO: Record<MeioPagamento, string> = {
  pix: 'Pix',
  dinheiro: 'Dinheiro',
  cartao: 'Cartão',
};

export const OPCOES_MEIO_PAGAMENTO: readonly { valor: MeioPagamento; rotulo: string }[] = [
  { valor: 'pix', rotulo: 'Pix' },
  { valor: 'dinheiro', rotulo: 'Dinheiro' },
  { valor: 'cartao', rotulo: 'Cartão' },
];

export function formatarMeioPagamento(
  meio: MeioPagamento | null | undefined,
  fallback = 'Não informado',
): string {
  if (!meio) return fallback;
  return ROTULOS_MEIO_PAGAMENTO[meio] ?? fallback;
}
