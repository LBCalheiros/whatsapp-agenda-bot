import {
  definirEscopoCacheSessao,
  executarGetDeduplicado,
  inscreverNoCache,
  invalidarCachePorMutacao,
  limparCacheApi,
  obterDoCache,
  salvarNoCache,
} from '@/lib/cacheApi';

describe('cacheApi em memória (segurança e SWR)', () => {
  beforeEach(() => {
    limparCacheApi();
  });

  test('isola o cache por escopo de sessão e limpa ao trocar usuário/papel/versão', () => {
    definirEscopoCacheSessao('1:gerente:1');
    salvarNoCache('/api/agendamentos/receita', { totalGeral: 500 });
    expect(obterDoCache('/api/agendamentos/receita')?.dados).toEqual({ totalGeral: 500 });

    // Troca de papel (ex.: gerente -> funcionario) ou troca de conta deve limpar todo o cache
    definirEscopoCacheSessao('1:funcionario:2');
    expect(obterDoCache('/api/agendamentos/receita')).toBeUndefined();
  });

  test('descarta resposta em andamento se o cache for limpo (ex.: logout) antes da resolução', async () => {
    definirEscopoCacheSessao('1:gerente:1');

    let resolver!: (valor: { segredo: string }) => void;
    const promessa = executarGetDeduplicado('/api/dashboard', () => {
      return new Promise<{ segredo: string }>((resolve) => {
        resolver = resolve;
      });
    });

    // Logout ocorre enquanto o GET ainda estava em voo
    limparCacheApi();

    resolver({ segredo: 'dados-antigos' });
    await promessa;

    expect(obterDoCache('/api/dashboard')).toBeUndefined();
  });

  test('deduplica requisições GET simultâneas para a mesma chave', async () => {
    let chamadas = 0;
    const buscador = async () => {
      chamadas += 1;
      await new Promise((r) => setTimeout(r, 15));
      return { ok: true };
    };

    const [a, b] = await Promise.all([
      executarGetDeduplicado('/api/servicos', buscador),
      executarGetDeduplicado('/api/servicos', buscador),
    ]);

    expect(chamadas).toBe(1);
    expect(a).toEqual({ ok: true });
    expect(b).toEqual({ ok: true });
  });

  test('invalida chaves relacionadas e notifica ouvintes ao ocorrer mutação', () => {
    salvarNoCache('/api/agendamentos?escopo=proximos', [{ id: 1 }]);
    salvarNoCache('/api/dashboard', { resumo: { agendamentosHoje: 1 } });
    salvarNoCache('/api/clientes', { clientes: [] });
    salvarNoCache('/api/configuracoes', { nomeEmpresa: 'Teste' });

    const eventosDashboard: string[] = [];
    const cancelar = inscreverNoCache('/api/dashboard', (ev) => eventosDashboard.push(ev.tipo));

    invalidarCachePorMutacao('/api/agendamentos/1/confirmar');

    expect(obterDoCache('/api/agendamentos?escopo=proximos')).toBeUndefined();
    expect(obterDoCache('/api/dashboard')).toBeUndefined();
    expect(obterDoCache('/api/clientes')).toBeUndefined();
    // Recurso não relacionado permanece em cache
    expect(obterDoCache('/api/configuracoes')?.dados).toEqual({ nomeEmpresa: 'Teste' });
    expect(eventosDashboard).toEqual(['invalidado']);

    cancelar();
  });

  test('mutacao em servicos invalida disponibilidade de horarios e dashboard', () => {
    salvarNoCache('/api/servicos', []);
    salvarNoCache('/api/disponibilidade/horarios?profissionalId=1&duracaoMinutos=30', {
      horarios: [],
    });
    salvarNoCache('/api/dashboard', { resumo: { agendamentosHoje: 0 } });

    invalidarCachePorMutacao('/api/servicos/5');

    expect(obterDoCache('/api/servicos')).toBeUndefined();
    expect(
      obterDoCache('/api/disponibilidade/horarios?profissionalId=1&duracaoMinutos=30'),
    ).toBeUndefined();
    expect(obterDoCache('/api/dashboard')).toBeUndefined();
  });

  test('limpa todo o cache em mutação de login ou logout', () => {
    salvarNoCache('/api/dashboard', { ok: true });
    salvarNoCache('/api/servicos', []);

    invalidarCachePorMutacao('/api/auth/logout');

    expect(obterDoCache('/api/dashboard')).toBeUndefined();
    expect(obterDoCache('/api/servicos')).toBeUndefined();
  });

  test('impede que GET iniciado antes de uma mutação sobrescreva o cache ao resolver depois', async () => {
    let resolverGetAntigo!: (v: unknown) => void;
    const getAntigo = executarGetDeduplicado(
      '/api/agendamentos',
      () =>
        new Promise((resolve) => {
          resolverGetAntigo = resolve;
        }),
    );

    invalidarCachePorMutacao('/api/agendamentos/1/confirmar');
    resolverGetAntigo([{ id: 1, status: 'agendado' }]);
    await getAntigo;

    expect(obterDoCache('/api/agendamentos')).toBeUndefined();
  });
});
