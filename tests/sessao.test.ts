import { criarTokenSessao, verificarTokenSessao } from '@/infra/sessao';

describe('sessao', () => {
  const secretOriginal = process.env.AUTH_SECRET;

  beforeEach(() => {
    process.env.AUTH_SECRET = 'segredo-de-teste';
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  afterAll(() => {
    if (secretOriginal === undefined) {
      delete process.env.AUTH_SECRET;
    } else {
      process.env.AUTH_SECRET = secretOriginal;
    }
  });

  it('cria e verifica um token válido', () => {
    const token = criarTokenSessao(1, 'gerente', 0);
    const payload = verificarTokenSessao(token);
    expect(payload).toEqual({
      usuarioId: 1,
      role: 'gerente',
      versaoToken: 0,
      exp: expect.any(Number),
    });
  });

  it('rejeita token com assinatura hex válida mas adulterada (timingSafeEqual)', () => {
    const token = criarTokenSessao(1, 'gerente', 0);
    const [payloadBase64, assinatura] = token.split('.');
    const ultimoChar = assinatura.slice(-1);
    const assinaturaAdulterada = `${assinatura.slice(0, -1)}${ultimoChar === '0' ? '1' : '0'}`;

    expect(assinaturaAdulterada).toMatch(/^[0-9a-f]{64}$/);
    expect(verificarTokenSessao(`${payloadBase64}.${assinaturaAdulterada}`)).toBeNull();
  });

  it('rejeita token com payload adulterado mantendo a assinatura original', () => {
    const token = criarTokenSessao(1, 'funcionario', 0);
    const [, assinatura] = token.split('.');
    const payloadFalso = Buffer.from(
      JSON.stringify({ usuarioId: 1, role: 'gerente', versaoToken: 0, exp: Date.now() + 60_000 }),
    ).toString('base64url');

    expect(verificarTokenSessao(`${payloadFalso}.${assinatura}`)).toBeNull();
  });

  it('rejeita assinatura com caracteres não-hexadecimais, sufixo extra ou partes extras', () => {
    const token = criarTokenSessao(1, 'gerente', 0);
    const [payloadBase64, assinatura] = token.split('.');

    expect(verificarTokenSessao(`${payloadBase64}.${assinatura.slice(0, -2)}zz`)).toBeNull();
    expect(verificarTokenSessao(`${payloadBase64}.abcd`)).toBeNull();
    expect(verificarTokenSessao(`${token}zzzz`)).toBeNull();
    expect(verificarTokenSessao(`${token}.extra`)).toBeNull();
  });

  it('rejeita token assinado com outro AUTH_SECRET', () => {
    const token = criarTokenSessao(1, 'gerente', 0);
    process.env.AUTH_SECRET = 'outro-segredo-diferente';

    expect(verificarTokenSessao(token)).toBeNull();
  });

  it('rejeita token expirado', () => {
    const agora = Date.now();
    jest.spyOn(Date, 'now').mockReturnValueOnce(agora - 8 * 24 * 60 * 60 * 1000);
    const tokenAntigo = criarTokenSessao(1, 'gerente', 0);

    expect(verificarTokenSessao(tokenAntigo)).toBeNull();
  });

  it('rejeita token vazio, nulo ou malformado', () => {
    expect(verificarTokenSessao(null)).toBeNull();
    expect(verificarTokenSessao(undefined)).toBeNull();
    expect(verificarTokenSessao('')).toBeNull();
    expect(verificarTokenSessao('sem-separador')).toBeNull();
    expect(verificarTokenSessao('.assinatura')).toBeNull();
    expect(verificarTokenSessao('payload.')).toBeNull();
  });

  it('lança erro quando AUTH_SECRET não está configurado', () => {
    delete process.env.AUTH_SECRET;

    expect(() => criarTokenSessao(1, 'gerente', 0)).toThrow('AUTH_SECRET não configurado');
  });
});
