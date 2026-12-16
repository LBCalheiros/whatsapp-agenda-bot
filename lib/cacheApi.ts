import {
  garantirEscopoPreferenciaDisponibilidade,
  limparProfissionalDisponibilidadeSalvo,
} from '@/lib/preferenciaDisponibilidade';

type EntradaCache<T = unknown> = {
  dados: T;
  atualizadoEm: number;
};

type OuvinteCache = (
  evento: { tipo: 'atualizado'; dados: unknown } | { tipo: 'invalidado' },
) => void;

const MAX_ENTRADAS_CACHE = 100;
const JANELA_FRESCOR_PREFETCH_MS = 12_000;
const JANELA_REUSO_IMEDIATO_MS = 2_000;

const entradas = new Map<string, EntradaCache>();
const requisicoesEmAndamento = new Map<string, Promise<unknown>>();
const ouvintesPorChave = new Map<string, Set<OuvinteCache>>();

let escopoSessaoAtual: string | null = null;
let geracaoCache = 0;

function caminhoSemQuery(caminho: string): string {
  const indiceQuery = caminho.indexOf('?');
  return indiceQuery >= 0 ? caminho.slice(0, indiceQuery) : caminho;
}

function prefixosRelacionados(caminhoMutado: string): string[] {
  const base = caminhoSemQuery(caminhoMutado);

  if (base.startsWith('/api/agendamentos')) {
    return [
      '/api/agendamentos',
      '/api/dashboard',
      '/api/disponibilidade/horarios',
      '/api/clientes',
    ];
  }
  if (base.startsWith('/api/atendimentos')) {
    return ['/api/atendimentos', '/api/dashboard'];
  }
  if (base.startsWith('/api/clientes')) {
    return ['/api/clientes', '/api/agendamentos', '/api/atendimentos', '/api/dashboard'];
  }
  if (base.startsWith('/api/disponibilidade')) {
    return ['/api/disponibilidade', '/api/dashboard'];
  }
  if (base.startsWith('/api/servicos')) {
    return [
      '/api/servicos',
      '/api/profissionais',
      '/api/agendamentos',
      '/api/disponibilidade/horarios',
      '/api/dashboard',
    ];
  }
  if (base.startsWith('/api/profissionais')) {
    return ['/api/profissionais', '/api/disponibilidade', '/api/funcionarios', '/api/dashboard'];
  }
  if (base.startsWith('/api/funcionarios')) {
    return ['/api/funcionarios', '/api/auth/me'];
  }
  if (base.startsWith('/api/configuracoes')) {
    return ['/api/configuracoes'];
  }

  return [base];
}

function notificarChave(
  chave: string,
  evento: { tipo: 'atualizado'; dados: unknown } | { tipo: 'invalidado' },
) {
  const conjunto = ouvintesPorChave.get(chave);
  if (!conjunto) return;
  for (const ouvinte of conjunto) {
    ouvinte(evento);
  }
}

export function definirEscopoCacheSessao(escopo: string | null) {
  if (escopoSessaoAtual !== null && escopoSessaoAtual !== escopo) {
    limparCacheApi();
  }
  escopoSessaoAtual = escopo;
  garantirEscopoPreferenciaDisponibilidade(escopo);
}

export function limparCacheApi() {
  geracaoCache += 1;
  entradas.clear();
  requisicoesEmAndamento.clear();
  escopoSessaoAtual = null;
  limparProfissionalDisponibilidadeSalvo();
}

export function obterGeracaoCache(): number {
  return geracaoCache;
}

export function obterDoCache<T>(chave: string): EntradaCache<T> | undefined {
  return entradas.get(chave) as EntradaCache<T> | undefined;
}

export function estaFresco(chave: string, janelaMs = JANELA_REUSO_IMEDIATO_MS): boolean {
  const entrada = entradas.get(chave);
  if (!entrada) return false;
  return Date.now() - entrada.atualizadoEm < janelaMs;
}

export function salvarNoCache<T>(chave: string, dados: T, geracaoEsperada?: number) {
  if (geracaoEsperada !== undefined && geracaoEsperada !== geracaoCache) {
    return;
  }

  if (entradas.has(chave)) {
    entradas.delete(chave);
  } else if (entradas.size >= MAX_ENTRADAS_CACHE) {
    const chaveMaisAntiga = entradas.keys().next().value;
    if (chaveMaisAntiga !== undefined) {
      entradas.delete(chaveMaisAntiga);
    }
  }

  entradas.set(chave, { dados, atualizadoEm: Date.now() });
  notificarChave(chave, { tipo: 'atualizado', dados });
}

export function invalidarCachePorMutacao(caminhoMutado: string) {
  const base = caminhoSemQuery(caminhoMutado);
  if (base === '/api/auth/login' || base === '/api/auth/logout') {
    limparCacheApi();
    return;
  }

  const prefixos = prefixosRelacionados(base);
  const chavesAfetadas = new Set<string>();

  // Avança a geração e descarta requisições em andamento dos prefixos afetados
  // para impedir que um GET iniciado antes da mutação sobrescreva o estado novo.
  geracaoCache += 1;

  for (const chave of requisicoesEmAndamento.keys()) {
    if (prefixos.some((prefixo) => chave.startsWith(prefixo))) {
      requisicoesEmAndamento.delete(chave);
    }
  }

  for (const chave of entradas.keys()) {
    if (prefixos.some((prefixo) => chave.startsWith(prefixo))) {
      entradas.delete(chave);
      chavesAfetadas.add(chave);
    }
  }

  for (const chave of ouvintesPorChave.keys()) {
    if (prefixos.some((prefixo) => chave.startsWith(prefixo))) {
      chavesAfetadas.add(chave);
    }
  }

  for (const chave of chavesAfetadas) {
    notificarChave(chave, { tipo: 'invalidado' });
  }
}

export function inscreverNoCache(chave: string, ouvinte: OuvinteCache): () => void {
  let conjunto = ouvintesPorChave.get(chave);
  if (!conjunto) {
    conjunto = new Set();
    ouvintesPorChave.set(chave, conjunto);
  }
  conjunto.add(ouvinte);

  return () => {
    const atual = ouvintesPorChave.get(chave);
    if (!atual) return;
    atual.delete(ouvinte);
    if (atual.size === 0) {
      ouvintesPorChave.delete(chave);
    }
  };
}

export function executarGetDeduplicado<T>(
  chave: string,
  buscador: () => Promise<T>,
  opcoes?: { forcar?: boolean },
): Promise<T> {
  if (!opcoes?.forcar) {
    const emAndamento = requisicoesEmAndamento.get(chave);
    if (emAndamento) {
      return emAndamento as Promise<T>;
    }
  }

  const geracaoInicial = geracaoCache;
  const promessa = buscador()
    .then((dados) => {
      salvarNoCache(chave, dados, geracaoInicial);
      return dados;
    })
    .finally(() => {
      if (requisicoesEmAndamento.get(chave) === promessa) {
        requisicoesEmAndamento.delete(chave);
      }
    });

  requisicoesEmAndamento.set(chave, promessa);
  return promessa;
}

export function precarregarEndpoints(
  caminhos: string[],
  buscador: (caminho: string) => Promise<unknown>,
) {
  for (const caminho of caminhos) {
    if (estaFresco(caminho, JANELA_FRESCOR_PREFETCH_MS)) continue;
    if (requisicoesEmAndamento.has(caminho)) continue;

    void executarGetDeduplicado(caminho, () => buscador(caminho)).catch(() => {
      // Prefetch em segundo plano não deve expor erros ao usuário
    });
  }
}
