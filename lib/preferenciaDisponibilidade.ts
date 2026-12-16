export const CHAVE_PROFISSIONAL_DISPONIBILIDADE = 'painel:disponibilidade:profissional';
const MAX_INT4 = 2_147_483_647;

type PreferenciaSalva = {
  escopo: string;
  profissionalId: number;
};

const ouvintes = new Set<() => void>();

function notificarOuvintes() {
  for (const ouvinte of ouvintes) {
    ouvinte();
  }
}

function escopoEhGerente(escopo: string): boolean {
  return escopo.split(':')[1] === 'gerente';
}

function ehIdProfissionalValido(valor: unknown): valor is number {
  return typeof valor === 'number' && Number.isInteger(valor) && valor > 0 && valor <= MAX_INT4;
}

function obterStorage(): Storage | null {
  try {
    return globalThis.window?.localStorage ?? null;
  } catch {
    return null;
  }
}

function removerSilencioso(storage: Storage) {
  try {
    storage.removeItem(CHAVE_PROFISSIONAL_DISPONIBILIDADE);
  } catch {
    // storage indisponível (ex.: aba privada restrita)
  }
}

function parsearPreferencia(bruto: string): PreferenciaSalva | null {
  try {
    const dado = JSON.parse(bruto) as unknown;
    if (
      typeof dado !== 'object' ||
      dado === null ||
      typeof (dado as Partial<PreferenciaSalva>).escopo !== 'string' ||
      !(dado as Partial<PreferenciaSalva>).escopo ||
      !ehIdProfissionalValido((dado as Partial<PreferenciaSalva>).profissionalId)
    ) {
      return null;
    }
    return {
      escopo: (dado as PreferenciaSalva).escopo,
      profissionalId: (dado as PreferenciaSalva).profissionalId,
    };
  } catch {
    return null;
  }
}

export function limparProfissionalDisponibilidadeSalvo(): void {
  const storage = obterStorage();
  if (storage) {
    removerSilencioso(storage);
  }
  notificarOuvintes();
}

export function lerProfissionalDisponibilidadeSalvo(escopoSessao: string): number | null {
  const storage = obterStorage();
  if (!storage) return null;

  if (!escopoEhGerente(escopoSessao)) {
    removerSilencioso(storage);
    return null;
  }

  let bruto: string | null = null;
  try {
    bruto = storage.getItem(CHAVE_PROFISSIONAL_DISPONIBILIDADE);
  } catch {
    return null;
  }

  if (bruto === null) return null;

  const preferencia = parsearPreferencia(bruto);
  if (!preferencia || preferencia.escopo !== escopoSessao) {
    removerSilencioso(storage);
    return null;
  }

  return preferencia.profissionalId;
}

export function salvarProfissionalDisponibilidade(
  escopoSessao: string,
  profissionalId: number,
): void {
  if (!escopoEhGerente(escopoSessao)) {
    limparProfissionalDisponibilidadeSalvo();
    return;
  }

  if (!ehIdProfissionalValido(profissionalId)) {
    return;
  }

  const storage = obterStorage();
  if (!storage) return;

  try {
    const payload: PreferenciaSalva = { escopo: escopoSessao, profissionalId };
    storage.setItem(CHAVE_PROFISSIONAL_DISPONIBILIDADE, JSON.stringify(payload));
  } catch {
    // storage indisponível ou sem cota
    return;
  }

  notificarOuvintes();
}

export function garantirEscopoPreferenciaDisponibilidade(escopoSessao: string | null): void {
  const storage = obterStorage();
  if (!storage) return;

  let bruto: string | null = null;
  try {
    bruto = storage.getItem(CHAVE_PROFISSIONAL_DISPONIBILIDADE);
  } catch {
    return;
  }

  if (bruto === null) return;

  if (escopoSessao === null || !escopoEhGerente(escopoSessao)) {
    removerSilencioso(storage);
    notificarOuvintes();
    return;
  }

  const preferencia = parsearPreferencia(bruto);
  if (!preferencia || preferencia.escopo !== escopoSessao) {
    removerSilencioso(storage);
    notificarOuvintes();
  }
}

export function inscreverPreferenciaDisponibilidade(ouvinte: () => void): () => void {
  ouvintes.add(ouvinte);

  const janela = typeof window !== 'undefined' ? window : null;
  const aoAlterarStorage = (evento: StorageEvent) => {
    if (evento.key === CHAVE_PROFISSIONAL_DISPONIBILIDADE || evento.key === null) {
      ouvinte();
    }
  };

  if (janela && typeof janela.addEventListener === 'function') {
    janela.addEventListener('storage', aoAlterarStorage);
  }

  return () => {
    ouvintes.delete(ouvinte);
    if (janela && typeof janela.removeEventListener === 'function') {
      janela.removeEventListener('storage', aoAlterarStorage);
    }
  };
}

export function resolverProfissionalIdEfetivo(
  salvo: number | null | undefined,
  profissionais: readonly { id: number; padrao?: boolean }[],
): number | null {
  if (profissionais.length === 0) return null;

  if (typeof salvo === 'number' && profissionais.some((p) => p.id === salvo)) {
    return salvo;
  }

  return profissionais.find((p) => p.padrao)?.id ?? Math.min(...profissionais.map((p) => p.id));
}
