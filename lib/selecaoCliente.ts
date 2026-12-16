import { normalizarTelefone } from '@/infra/telefone';

export type ModoClienteAgendamento = 'cadastrado' | 'novo';

export type ClienteSelecionavel = {
  id: number;
  nome: string | null;
  telefone: string;
};

function normalizarTextoBusca(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

export function filtrarClientesParaSelecao<T extends ClienteSelecionavel>(
  clientes: T[],
  busca: string,
): T[] {
  const termo = busca.trim();
  if (!termo) return clientes;

  const termoNormalizado = normalizarTextoBusca(termo);
  const termoMinusculo = termo.toLowerCase();
  const termoDigitos = termo.replace(/\D/g, '');

  return clientes.filter((cliente) => {
    const nomeNormalizado = cliente.nome ? normalizarTextoBusca(cliente.nome) : '';
    if (nomeNormalizado.includes(termoNormalizado)) {
      return true;
    }

    if (cliente.telefone.toLowerCase().includes(termoMinusculo)) {
      return true;
    }

    if (termoDigitos.length > 0 && cliente.telefone.replace(/\D/g, '').includes(termoDigitos)) {
      return true;
    }

    return false;
  });
}

export function resolverDadosClienteAgendamento(input: {
  modo: ModoClienteAgendamento;
  clienteSelecionado: ClienteSelecionavel | null;
  telefoneNovo: string;
  nomeNovo: string;
}): { telefone: string; nomeCliente: string | null } | null {
  if (input.modo === 'cadastrado') {
    if (!input.clienteSelecionado) return null;
    return {
      telefone: input.clienteSelecionado.telefone,
      nomeCliente: input.clienteSelecionado.nome?.trim() || null,
    };
  }

  const telefoneNormalizado = input.telefoneNovo.trim()
    ? normalizarTelefone(input.telefoneNovo)
    : null;
  if (!telefoneNormalizado) return null;

  return {
    telefone: input.telefoneNovo,
    nomeCliente: input.nomeNovo.trim() || null,
  };
}
