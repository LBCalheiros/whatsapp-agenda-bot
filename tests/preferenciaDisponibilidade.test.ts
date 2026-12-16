import {
  CHAVE_PROFISSIONAL_DISPONIBILIDADE,
  garantirEscopoPreferenciaDisponibilidade,
  inscreverPreferenciaDisponibilidade,
  lerProfissionalDisponibilidadeSalvo,
  limparProfissionalDisponibilidadeSalvo,
  resolverProfissionalIdEfetivo,
  salvarProfissionalDisponibilidade,
} from '@/lib/preferenciaDisponibilidade';
import { definirEscopoCacheSessao, invalidarCachePorMutacao, limparCacheApi } from '@/lib/cacheApi';

function criarStorageEmMemoria(): Storage {
  const mapa = new Map<string, string>();
  return {
    get length() {
      return mapa.size;
    },
    clear() {
      mapa.clear();
    },
    getItem(chave: string) {
      return mapa.get(chave) ?? null;
    },
    key(indice: number) {
      return Array.from(mapa.keys())[indice] ?? null;
    },
    removeItem(chave: string) {
      mapa.delete(chave);
    },
    setItem(chave: string, valor: string) {
      mapa.set(chave, valor);
    },
  };
}

describe('preferenciaDisponibilidade (persistência isolada por sessão)', () => {
  const windowOriginal = (globalThis as { window?: unknown }).window;
  let storageMock: Storage;

  beforeEach(() => {
    storageMock = criarStorageEmMemoria();
    (globalThis as { window?: unknown }).window = {
      localStorage: storageMock,
    };
    limparCacheApi();
  });

  afterEach(() => {
    limparCacheApi();
    if (windowOriginal === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = windowOriginal;
    }
  });

  test('persiste e recupera profissionalId para gerente no mesmo escopo de sessão', () => {
    const escopo = '10:gerente:1';
    salvarProfissionalDisponibilidade(escopo, 42);

    expect(lerProfissionalDisponibilidadeSalvo(escopo)).toBe(42);
    expect(storageMock.getItem(CHAVE_PROFISSIONAL_DISPONIBILIDADE)).toBe(
      JSON.stringify({ escopo, profissionalId: 42 }),
    );
  });

  test('não vaza preferência ao trocar usuarioId, papel ou versaoToken e apaga registro antigo', () => {
    const escopoOriginal = '10:gerente:1';
    salvarProfissionalDisponibilidade(escopoOriginal, 7);

    expect(lerProfissionalDisponibilidadeSalvo('11:gerente:1')).toBeNull();
    expect(storageMock.getItem(CHAVE_PROFISSIONAL_DISPONIBILIDADE)).toBeNull();

    salvarProfissionalDisponibilidade(escopoOriginal, 7);
    expect(lerProfissionalDisponibilidadeSalvo('10:funcionario:1')).toBeNull();
    expect(storageMock.getItem(CHAVE_PROFISSIONAL_DISPONIBILIDADE)).toBeNull();

    salvarProfissionalDisponibilidade(escopoOriginal, 7);
    expect(lerProfissionalDisponibilidadeSalvo('10:gerente:2')).toBeNull();
    expect(storageMock.getItem(CHAVE_PROFISSIONAL_DISPONIBILIDADE)).toBeNull();
  });

  test('funcionário nunca grava nem lê preferência e remove registro residual', () => {
    salvarProfissionalDisponibilidade('5:funcionario:1', 3);
    expect(storageMock.getItem(CHAVE_PROFISSIONAL_DISPONIBILIDADE)).toBeNull();

    storageMock.setItem(
      CHAVE_PROFISSIONAL_DISPONIBILIDADE,
      JSON.stringify({ escopo: '5:funcionario:1', profissionalId: 3 }),
    );
    expect(lerProfissionalDisponibilidadeSalvo('5:funcionario:1')).toBeNull();
    expect(storageMock.getItem(CHAVE_PROFISSIONAL_DISPONIBILIDADE)).toBeNull();
  });

  test.each([
    'não-é-json',
    'null',
    '123',
    JSON.stringify({ escopo: '1:gerente:1', profissionalId: 0 }),
    JSON.stringify({ escopo: '1:gerente:1', profissionalId: -5 }),
    JSON.stringify({ escopo: '1:gerente:1', profissionalId: 1.5 }),
    JSON.stringify({ escopo: '1:gerente:1', profissionalId: '2' }),
    JSON.stringify({ escopo: '1:gerente:1', profissionalId: 2_147_483_648 }),
    JSON.stringify({ escopo: '', profissionalId: 2 }),
    JSON.stringify({ profissionalId: 2 }),
  ])('rejeita e remove entrada adulterada ou malformada: %s', (bruto) => {
    storageMock.setItem(CHAVE_PROFISSIONAL_DISPONIBILIDADE, bruto);
    expect(lerProfissionalDisponibilidadeSalvo('1:gerente:1')).toBeNull();
    expect(storageMock.getItem(CHAVE_PROFISSIONAL_DISPONIBILIDADE)).toBeNull();
  });

  test('não grava ID inválido mesmo quando sessão é gerente', () => {
    salvarProfissionalDisponibilidade('1:gerente:1', 0);
    salvarProfissionalDisponibilidade('1:gerente:1', -1);
    salvarProfissionalDisponibilidade('1:gerente:1', 2.2);
    salvarProfissionalDisponibilidade('1:gerente:1', 2_147_483_648);

    expect(storageMock.getItem(CHAVE_PROFISSIONAL_DISPONIBILIDADE)).toBeNull();
  });

  test('lida silenciosamente com localStorage indisponível ou lançando erro', () => {
    delete (globalThis as { window?: unknown }).window;
    expect(() => salvarProfissionalDisponibilidade('1:gerente:1', 5)).not.toThrow();
    expect(lerProfissionalDisponibilidadeSalvo('1:gerente:1')).toBeNull();
    expect(() => limparProfissionalDisponibilidadeSalvo()).not.toThrow();

    (globalThis as { window?: unknown }).window = {
      localStorage: {
        getItem() {
          throw new Error('SecurityError');
        },
        setItem() {
          throw new Error('QuotaExceededError');
        },
        removeItem() {
          throw new Error('SecurityError');
        },
      },
    };

    expect(() => salvarProfissionalDisponibilidade('1:gerente:1', 5)).not.toThrow();
    expect(lerProfissionalDisponibilidadeSalvo('1:gerente:1')).toBeNull();
    expect(() => garantirEscopoPreferenciaDisponibilidade('1:gerente:1')).not.toThrow();
  });

  test('integração com cacheApi limpa o localStorage em logout, login e troca de escopo', () => {
    definirEscopoCacheSessao('1:gerente:1');
    salvarProfissionalDisponibilidade('1:gerente:1', 9);
    expect(lerProfissionalDisponibilidadeSalvo('1:gerente:1')).toBe(9);

    invalidarCachePorMutacao('/api/auth/logout');
    expect(storageMock.getItem(CHAVE_PROFISSIONAL_DISPONIBILIDADE)).toBeNull();

    definirEscopoCacheSessao('1:gerente:1');
    salvarProfissionalDisponibilidade('1:gerente:1', 9);
    invalidarCachePorMutacao('/api/auth/login');
    expect(storageMock.getItem(CHAVE_PROFISSIONAL_DISPONIBILIDADE)).toBeNull();

    definirEscopoCacheSessao('1:gerente:1');
    salvarProfissionalDisponibilidade('1:gerente:1', 9);
    // Troca direta de sessão (ex.: outro usuário logou com cookie diferente)
    definirEscopoCacheSessao('2:gerente:1');
    expect(storageMock.getItem(CHAVE_PROFISSIONAL_DISPONIBILIDADE)).toBeNull();
  });

  test('definirEscopoCacheSessao preserva preferência quando o escopo continua igual e limpa quando vira funcionário', () => {
    definirEscopoCacheSessao('1:gerente:1');
    salvarProfissionalDisponibilidade('1:gerente:1', 12);

    definirEscopoCacheSessao('1:gerente:1');
    expect(lerProfissionalDisponibilidadeSalvo('1:gerente:1')).toBe(12);

    definirEscopoCacheSessao('1:funcionario:1');
    expect(storageMock.getItem(CHAVE_PROFISSIONAL_DISPONIBILIDADE)).toBeNull();
  });

  test('notifica ouvintes ao salvar e limpar preferência', () => {
    let chamadas = 0;
    const cancelar = inscreverPreferenciaDisponibilidade(() => {
      chamadas += 1;
    });

    salvarProfissionalDisponibilidade('1:gerente:1', 4);
    limparProfissionalDisponibilidadeSalvo();
    expect(chamadas).toBe(2);

    cancelar();
    salvarProfissionalDisponibilidade('1:gerente:1', 5);
    expect(chamadas).toBe(2);
  });

  test('resolverProfissionalIdEfetivo respeita salvo válido e faz fallback seguro', () => {
    const profissionais = [
      { id: 10, padrao: false },
      { id: 3, padrao: true },
      { id: 2, padrao: false },
    ];

    expect(resolverProfissionalIdEfetivo(10, profissionais)).toBe(10);
    // Salvo foi desativado/removido -> cai no padrão (3)
    expect(resolverProfissionalIdEfetivo(99, profissionais)).toBe(3);
    expect(resolverProfissionalIdEfetivo(null, profissionais)).toBe(3);

    // Sem profissional padrão explícito -> menor ID (2)
    expect(
      resolverProfissionalIdEfetivo(99, [
        { id: 10, padrao: false },
        { id: 2, padrao: false },
      ]),
    ).toBe(2);

    expect(resolverProfissionalIdEfetivo(10, [])).toBeNull();
  });
});
