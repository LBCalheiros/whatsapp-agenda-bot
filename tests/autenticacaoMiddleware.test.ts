const mockGetCookie = jest.fn();

jest.mock('next/headers', () => ({
  cookies: jest.fn(async () => ({
    get: mockGetCookie,
  })),
}));

import { pool } from '@/infra/database';
import { criarTokenSessao, NOME_COOKIE_SESSAO } from '@/infra/sessao';
import { obterSessaoAtual } from '@/infra/autenticacaoMiddleware';
import { criarUsuarioAdmin, invalidarSessoes } from '@/models/usuarioAdmin';

describe('infra/autenticacaoMiddleware (integração)', () => {
  const secretOriginal = process.env.AUTH_SECRET;
  let usuarioId: number;
  let profissionalId: number;

  beforeAll(async () => {
    process.env.AUTH_SECRET = 'segredo-middleware-jest';

    profissionalId = (
      await pool.query(
        `INSERT INTO profissionais (nome, ativo) VALUES ('Prof Mid Jest', true) RETURNING id`,
      )
    ).rows[0].id;

    const criado = await criarUsuarioAdmin(
      `jest-middleware-${Date.now()}@teste.local`,
      'senhaSegura123',
      null,
      'funcionario',
      profissionalId,
    );
    usuarioId = criado.id;
  });

  beforeEach(() => {
    mockGetCookie.mockReset();
  });

  afterAll(async () => {
    await pool.query(`DELETE FROM usuarios_admin WHERE id = $1`, [usuarioId]);
    await pool.query(`DELETE FROM profissionais WHERE id = $1`, [profissionalId]);

    if (secretOriginal === undefined) delete process.env.AUTH_SECRET;
    else process.env.AUTH_SECRET = secretOriginal;

    await pool.end();
  });

  it('retorna null quando não há cookie ou o token é inválido', async () => {
    mockGetCookie.mockReturnValue(undefined);
    expect(await obterSessaoAtual()).toBeNull();
    expect(mockGetCookie).toHaveBeenCalledWith(NOME_COOKIE_SESSAO);

    mockGetCookie.mockReturnValue({ value: 'token.invalido' });
    expect(await obterSessaoAtual()).toBeNull();
  });

  it('retorna sessão válida com role e profissionalId atualizados do banco e revoga quando versao_token muda', async () => {
    const token = criarTokenSessao(usuarioId, 'funcionario', 0);
    mockGetCookie.mockReturnValue({ value: token });

    const sessao = await obterSessaoAtual();
    expect(sessao).toMatchObject({
      usuarioId,
      role: 'funcionario',
      profissionalId,
      versaoToken: 0,
    });

    // revoga sessão (ex.: logout / troca de senha / desativação)
    await invalidarSessoes(usuarioId);
    expect(await obterSessaoAtual()).toBeNull();

    // novo token com versaoToken = 1 volta a ser aceito
    const novoToken = criarTokenSessao(usuarioId, 'funcionario', 1);
    mockGetCookie.mockReturnValue({ value: novoToken });
    const novaSessao = await obterSessaoAtual();
    expect(novaSessao?.usuarioId).toBe(usuarioId);
    expect(novaSessao?.versaoToken).toBe(1);

    // mesmo sem alterar versao_token, usuário desativado diretamente no banco tem sessão rejeitada
    await pool.query(`UPDATE usuarios_admin SET ativo = false WHERE id = $1`, [usuarioId]);
    expect(await obterSessaoAtual()).toBeNull();
  });
});
