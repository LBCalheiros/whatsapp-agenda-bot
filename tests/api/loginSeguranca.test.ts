jest.mock('@/infra/autenticacaoMiddleware', () => ({
  obterSessaoAtual: jest.fn(),
}));

import { pool } from '@/infra/database';
import { obterSessaoAtual } from '@/infra/autenticacaoMiddleware';
import {
  LIMITE_TENTATIVAS_LOGIN,
  chaveEmailRateLimit,
  chavesRateLimitLogin,
  extrairIpRequisicao,
} from '@/infra/rateLimitLogin';
import { criarUsuarioAdmin } from '@/models/usuarioAdmin';
import { POST as postLogin } from '@/app/api/auth/login/route';
import { PATCH as patchCliente } from '@/app/api/clientes/[id]/route';
import { POST as postAssumir } from '@/app/api/atendimentos/[id]/assumir/route';
import { POST as postMensagem } from '@/app/api/atendimentos/[id]/mensagens/route';
import { GET as getFuncionario } from '@/app/api/funcionarios/[id]/route';
import { DELETE as deleteRegra } from '@/app/api/disponibilidade/regras/[diaSemana]/route';

const mockSessao = obterSessaoAtual as jest.Mock;

describe('app/api: endurecimento de login, validação de IDs e limites de payload (integração)', () => {
  const secretOriginal = process.env.AUTH_SECRET;
  const IP_TESTE = '198.51.100.77';
  const EMAIL = `jest-login-sec-${Date.now()}@teste.local`;
  const SENHA = 'SenhaSegura!123';
  let usuarioId: number;

  function reqLogin(body: string, ip = IP_TESTE) {
    return new Request('http://localhost/api/auth/login', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-forwarded-for': ip,
      },
      body,
    });
  }

  beforeAll(async () => {
    process.env.AUTH_SECRET = 'segredo-login-sec-jest';
    const criado = await criarUsuarioAdmin(EMAIL, SENHA, null, 'gerente');
    usuarioId = criado.id;
  });

  beforeEach(async () => {
    mockSessao.mockReset();
    await pool.query(`DELETE FROM tentativas_login WHERE chave = ANY($1::text[])`, [
      chavesRateLimitLogin(IP_TESTE, EMAIL),
    ]);
  });

  afterAll(async () => {
    await pool.query(`DELETE FROM tentativas_login WHERE chave = ANY($1::text[])`, [
      chavesRateLimitLogin(IP_TESTE, EMAIL),
    ]);
    await pool.query(`DELETE FROM usuarios_admin WHERE id = $1`, [usuarioId]);

    if (secretOriginal === undefined) delete process.env.AUTH_SECRET;
    else process.env.AUTH_SECRET = secretOriginal;

    await pool.end();
  });

  it('rejeita JSON malformado e senha acima de 128 caracteres com 400', async () => {
    const jsonInvalido = await postLogin(reqLogin('{quebrado'));
    expect(jsonInvalido.status).toBe(400);

    const senhaGigante = await postLogin(
      reqLogin(JSON.stringify({ email: EMAIL, senha: 'a'.repeat(129) })),
    );
    expect(senhaGigante.status).toBe(400);
  });

  it('bloqueia login com 429 + Retry-After após excesso de falhas e limpa contador ao autenticar', async () => {
    for (let i = 0; i < LIMITE_TENTATIVAS_LOGIN; i++) {
      const res = await postLogin(
        reqLogin(JSON.stringify({ email: EMAIL, senha: 'senha-errada' })),
      );
      expect(res.status).toBe(401);
    }

    // próxima tentativa (mesmo com a senha correta!) é bloqueada com 429
    const bloqueada = await postLogin(reqLogin(JSON.stringify({ email: EMAIL, senha: SENHA })));
    expect(bloqueada.status).toBe(429);
    expect(Number(bloqueada.headers.get('retry-after'))).toBeGreaterThan(0);

    // simulando janela expirada, login válido passa e limpa apenas o contador do e-mail (mantém o IP)
    await pool.query(`DELETE FROM tentativas_login WHERE chave = ANY($1::text[])`, [
      chavesRateLimitLogin(IP_TESTE, EMAIL),
    ]);
    await postLogin(reqLogin(JSON.stringify({ email: EMAIL, senha: 'senha-errada' })));

    const sucesso = await postLogin(reqLogin(JSON.stringify({ email: EMAIL, senha: SENHA })));
    expect(sucesso.status).toBe(200);
    expect(sucesso.headers.get('set-cookie')).toContain('sessao_admin=');
    expect(sucesso.headers.get('set-cookie')).toContain('HttpOnly');

    const { rows: restantes } = await pool.query(
      `SELECT chave FROM tentativas_login WHERE chave = ANY($1::text[])`,
      [chavesRateLimitLogin(IP_TESTE, EMAIL)],
    );
    expect(restantes.map((r) => r.chave)).toEqual([`ip:${IP_TESTE}`]);
    expect(restantes.map((r) => r.chave)).not.toContain(chaveEmailRateLimit(EMAIL));
  });

  it('prioriza x-vercel-forwarded-for apenas na Vercel e x-real-ip sobre x-forwarded-for spoofado', () => {
    const vercelOriginal = process.env.VERCEL;
    try {
      process.env.VERCEL = '1';
      const comVercel = new Request('http://localhost/api/auth/login', {
        headers: {
          'x-forwarded-for': '1.2.3.4, 203.0.113.50',
          'x-real-ip': '203.0.113.50',
          'x-vercel-forwarded-for': '203.0.113.99',
        },
      });
      expect(extrairIpRequisicao(comVercel)).toBe('203.0.113.99');

      delete process.env.VERCEL;
      expect(extrairIpRequisicao(comVercel)).toBe('203.0.113.50');

      const comRealIp = new Request('http://localhost/api/auth/login', {
        headers: {
          'x-forwarded-for': '1.2.3.4',
          'x-real-ip': '203.0.113.50',
        },
      });
      expect(extrairIpRequisicao(comRealIp)).toBe('203.0.113.50');
    } finally {
      if (vercelOriginal === undefined) {
        delete process.env.VERCEL;
      } else {
        process.env.VERCEL = vercelOriginal;
      }
    }
  });

  it('consumirRateLimit bloqueia exatamente no limite mesmo em rajada paralela (sem TOCTOU)', async () => {
    const { consumirRateLimit, limparTentativasLogin } = await import('@/infra/rateLimitLogin');
    const chave = `teste-concorrencia:${Date.now()}`;
    try {
      const resultados = await Promise.all(
        Array.from({ length: 15 }, () => consumirRateLimit([chave], 5, 60)),
      );
      const permitidas = resultados.filter((r) => !r.bloqueado).length;
      const bloqueadas = resultados.filter((r) => r.bloqueado).length;
      expect(permitidas).toBe(5);
      expect(bloqueadas).toBe(10);
    } finally {
      await limparTentativasLogin([chave]);
    }
  });

  it('rejeita ID acima de INT4_MAX do Postgres com 400 (sem erro 500)', async () => {
    mockSessao.mockResolvedValue({
      usuarioId,
      role: 'gerente',
      profissionalId: null,
      versaoToken: 0,
    });

    const res = await getFuncionario(new Request('http://localhost/api/funcionarios/9999999999'), {
      params: Promise.resolve({ id: '9999999999' }),
    });
    expect(res.status).toBe(400);
  });

  it('retorna 400 (e não 500) para IDs/parâmetros inválidos e textos acima do limite máximo', async () => {
    mockSessao.mockResolvedValue({
      usuarioId,
      role: 'gerente',
      profissionalId: null,
      versaoToken: 0,
    });

    const clienteIdInvalido = await patchCliente(
      new Request('http://localhost/api/clientes/abc', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ nome: 'Maria' }),
      }),
      { params: Promise.resolve({ id: 'abc' }) },
    );
    expect(clienteIdInvalido.status).toBe(400);

    const clienteNomeLongo = await patchCliente(
      new Request('http://localhost/api/clientes/1', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ nome: 'x'.repeat(101) }),
      }),
      { params: Promise.resolve({ id: '1' }) },
    );
    expect(clienteNomeLongo.status).toBe(400);

    const assumirIdInvalido = await postAssumir(
      new Request('http://localhost/api/atendimentos/nao-numero/assumir', { method: 'POST' }),
      { params: Promise.resolve({ id: 'nao-numero' }) },
    );
    expect(assumirIdInvalido.status).toBe(400);

    const mensagemGigante = await postMensagem(
      new Request('http://localhost/api/atendimentos/1/mensagens', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ texto: 'z'.repeat(4097) }),
      }),
      { params: Promise.resolve({ id: '1' }) },
    );
    expect(mensagemGigante.status).toBe(400);

    const funcIdInvalido = await getFuncionario(
      new Request('http://localhost/api/funcionarios/abc'),
      { params: Promise.resolve({ id: 'abc' }) },
    );
    expect(funcIdInvalido.status).toBe(400);

    const diaInvalido = await deleteRegra(
      new Request('http://localhost/api/disponibilidade/regras/9', { method: 'DELETE' }),
      { params: Promise.resolve({ diaSemana: '9' }) },
    );
    expect(diaInvalido.status).toBe(400);
  });
});
