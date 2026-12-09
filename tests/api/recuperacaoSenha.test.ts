jest.mock('@/infra/whatsapp', () => ({
  enviarMensagemTemplateAutenticacao: jest.fn(),
}));

jest.mock('@/infra/email', () => ({
  enviarEmailRecuperacaoSenha: jest.fn(),
}));

import { pool } from '@/infra/database';
import { enviarMensagemTemplateAutenticacao } from '@/infra/whatsapp';
import { enviarEmailRecuperacaoSenha } from '@/infra/email';
import {
  autenticar,
  criarUsuarioAdmin,
  definirAtivo,
  atualizarPerfilProprio,
} from '@/models/usuarioAdmin';
import { MAX_TENTATIVAS_CODIGO } from '@/models/recuperacaoSenha';
import { POST as postSolicitar } from '@/app/api/auth/recuperacao/solicitar/route';
import { POST as postRedefinir } from '@/app/api/auth/recuperacao/redefinir/route';

const mockEnviarTemplateOtp = enviarMensagemTemplateAutenticacao as jest.Mock;
const mockEnviarEmailOtp = enviarEmailRecuperacaoSenha as jest.Mock;

describe('app/api/auth/recuperacao (integração)', () => {
  const secretOriginal = process.env.AUTH_SECRET;
  const PREFIXO_EMAIL = 'jest-rec-senha-';
  const IP_TESTE = '198.51.100.88';
  const emailsCriados: string[] = [];

  function emailUnico(sufixo: string): string {
    const email = `${PREFIXO_EMAIL}${sufixo}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}@teste.local`;
    emailsCriados.push(email);
    return email;
  }

  function reqJson(url: string, body: unknown, ip = IP_TESTE) {
    return new Request(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-forwarded-for': ip,
      },
      body: JSON.stringify(body),
    });
  }

  beforeAll(() => {
    process.env.AUTH_SECRET = 'segredo-recuperacao-jest';
  });

  beforeEach(async () => {
    mockEnviarTemplateOtp.mockReset().mockResolvedValue({ messages: [{ id: 'wamid-otp' }] });
    mockEnviarEmailOtp.mockReset().mockResolvedValue({ id: 'email-otp-1' });
    await pool.query(`DELETE FROM tentativas_login WHERE chave LIKE 'recuperacao-%'`);
  });

  afterEach(async () => {
    if (emailsCriados.length > 0) {
      await pool.query(`DELETE FROM usuarios_admin WHERE email = ANY($1::text[])`, [emailsCriados]);
      emailsCriados.length = 0;
    }
    await pool.query(`DELETE FROM tentativas_login WHERE chave LIKE 'recuperacao-%'`);
  });

  afterAll(async () => {
    await pool.query(`DELETE FROM usuarios_admin WHERE email LIKE $1`, [`${PREFIXO_EMAIL}%`]);
    await pool.query(`DELETE FROM tentativas_login WHERE chave LIKE 'recuperacao-%'`);

    if (secretOriginal === undefined) delete process.env.AUTH_SECRET;
    else process.env.AUTH_SECRET = secretOriginal;

    await pool.end();
  });

  it('envia OTP por e-mail (padrão) mesmo sem telefone cadastrado, redefine senha e bloqueia reuso', async () => {
    const email = emailUnico('fluxo-email');
    const usuario = await criarUsuarioAdmin(email, 'SenhaAntiga123', null, 'funcionario');

    const resSolicitar = await postSolicitar(
      reqJson('http://localhost/api/auth/recuperacao/solicitar', { email }),
    );
    expect(resSolicitar.status).toBe(200);
    expect(mockEnviarEmailOtp).toHaveBeenCalledTimes(1);
    expect(mockEnviarTemplateOtp).not.toHaveBeenCalled();

    const chamada = mockEnviarEmailOtp.mock.calls[0][0];
    expect(chamada.para).toBe(email);
    expect(chamada.codigo).toMatch(/^\d{6}$/);
    expect(chamada.idempotencyKey).toMatch(/^recuperacao-senha\/\d+$/);

    const { rows: tokensSalvos } = await pool.query(
      `SELECT token_hash, canal FROM tokens_recuperacao_senha WHERE usuario_id = $1`,
      [usuario.id],
    );
    expect(tokensSalvos).toHaveLength(1);
    expect(tokensSalvos[0].canal).toBe('email');
    expect(tokensSalvos[0].token_hash).not.toBe(chamada.codigo);

    const resRedefinir = await postRedefinir(
      reqJson('http://localhost/api/auth/recuperacao/redefinir', {
        email,
        codigo: chamada.codigo,
        novaSenha: 'NovaSenhaEmail!2026',
      }),
    );
    expect(resRedefinir.status).toBe(200);

    expect(await autenticar(email, 'SenhaAntiga123')).toBeNull();
    const autenticado = await autenticar(email, 'NovaSenhaEmail!2026');
    expect(autenticado?.versao_token).toBe(1);

    const reuso = await postRedefinir(
      reqJson('http://localhost/api/auth/recuperacao/redefinir', {
        email,
        codigo: chamada.codigo,
        novaSenha: 'OutraSenha!2026',
      }),
    );
    expect(reuso.status).toBe(400);
  });

  it('envia OTP no WhatsApp, redefine senha, invalida sessões antigas e bloqueia reuso do código', async () => {
    const email = emailUnico('fluxo');
    const usuario = await criarUsuarioAdmin(
      email,
      'SenhaAntiga123',
      '(11) 98765-4321',
      'funcionario',
    );
    expect(usuario.telefone_notificacao).toBe('5511987654321');

    const resSolicitar = await postSolicitar(
      reqJson('http://localhost/api/auth/recuperacao/solicitar', { email, canal: 'whatsapp' }),
    );
    expect(resSolicitar.status).toBe(200);
    expect(mockEnviarTemplateOtp).toHaveBeenCalledTimes(1);

    const chamada = mockEnviarTemplateOtp.mock.calls[0][0];
    expect(chamada.telefone).toBe('5511987654321');
    expect(chamada.codigo).toMatch(/^\d{6}$/);

    // token salvo no banco nunca é o código em texto puro
    const { rows: tokensSalvos } = await pool.query(
      `SELECT token_hash, canal FROM tokens_recuperacao_senha WHERE usuario_id = $1`,
      [usuario.id],
    );
    expect(tokensSalvos).toHaveLength(1);
    expect(tokensSalvos[0].canal).toBe('whatsapp');
    expect(tokensSalvos[0].token_hash).not.toBe(chamada.codigo);

    const resRedefinir = await postRedefinir(
      reqJson('http://localhost/api/auth/recuperacao/redefinir', {
        email,
        codigo: chamada.codigo,
        novaSenha: 'NovaSenhaForte!2026',
      }),
    );
    expect(resRedefinir.status).toBe(200);

    // senha trocada e versao_token incrementada
    expect(await autenticar(email, 'SenhaAntiga123')).toBeNull();
    const autenticado = await autenticar(email, 'NovaSenhaForte!2026');
    expect(autenticado?.versao_token).toBe(1);

    // reuso do mesmo código falha
    const reuso = await postRedefinir(
      reqJson('http://localhost/api/auth/recuperacao/redefinir', {
        email,
        codigo: chamada.codigo,
        novaSenha: 'OutraSenha!2026',
      }),
    );
    expect(reuso.status).toBe(400);
  });

  it('mantém compatibilidade com funcionários legados (sem telefone ou com telefone não normalizado)', async () => {
    const emailSemNumero = emailUnico('sem-num');
    await criarUsuarioAdmin(emailSemNumero, 'SenhaSegura123', null, 'funcionario');

    const resSemNum = await postSolicitar(
      reqJson('http://localhost/api/auth/recuperacao/solicitar', {
        email: emailSemNumero,
        canal: 'whatsapp',
      }),
    );
    expect(resSemNum.status).toBe(200);
    expect(mockEnviarTemplateOtp).not.toHaveBeenCalled();

    // simula registro legado já existente no banco com formatação antiga
    const emailLegado = emailUnico('legado');
    const legado = await criarUsuarioAdmin(emailLegado, 'SenhaSegura123', null, 'funcionario');
    await pool.query(
      `UPDATE usuarios_admin SET telefone_notificacao = '(21) 99988-7766' WHERE id = $1`,
      [legado.id],
    );

    const resLegado = await postSolicitar(
      reqJson('http://localhost/api/auth/recuperacao/solicitar', {
        email: emailLegado,
        canal: 'whatsapp',
      }),
    );
    expect(resLegado.status).toBe(200);
    expect(mockEnviarTemplateOtp).toHaveBeenCalledWith(
      expect.objectContaining({ telefone: '5521999887766' }),
    );
  });

  it('não envia código para conta inexistente ou inativa, mas responde 200 genérico', async () => {
    const resInexistente = await postSolicitar(
      reqJson('http://localhost/api/auth/recuperacao/solicitar', {
        email: 'nao-existe-rec@teste.local',
      }),
    );
    expect(resInexistente.status).toBe(200);
    expect(mockEnviarTemplateOtp).not.toHaveBeenCalled();
    expect(mockEnviarEmailOtp).not.toHaveBeenCalled();

    const gerente = await criarUsuarioAdmin(emailUnico('ger'), 'SenhaSegura123', null, 'gerente');
    const emailInativo = emailUnico('inativo');
    const func = await criarUsuarioAdmin(
      emailInativo,
      'SenhaSegura123',
      '5511991112222',
      'funcionario',
    );
    await definirAtivo(func.id, gerente.id, false);

    const resInativo = await postSolicitar(
      reqJson('http://localhost/api/auth/recuperacao/solicitar', { email: emailInativo }),
    );
    expect(resInativo.status).toBe(200);
    expect(mockEnviarTemplateOtp).not.toHaveBeenCalled();
    expect(mockEnviarEmailOtp).not.toHaveBeenCalled();
  });

  it('queima o código após excesso de tentativas incorretas e rejeita código expirado', async () => {
    const email = emailUnico('tentativas');
    const usuario = await criarUsuarioAdmin(
      email,
      'SenhaSegura123',
      '5511988887777',
      'funcionario',
    );

    await postSolicitar(
      reqJson('http://localhost/api/auth/recuperacao/solicitar', { email, canal: 'whatsapp' }),
    );
    const codigoCorreto = mockEnviarTemplateOtp.mock.calls[0][0].codigo as string;
    const codigoErrado = codigoCorreto === '000000' ? '999999' : '000000';

    for (let i = 0; i < MAX_TENTATIVAS_CODIGO; i++) {
      const res = await postRedefinir(
        reqJson('http://localhost/api/auth/recuperacao/redefinir', {
          email,
          codigo: codigoErrado,
          novaSenha: 'NovaSenhaForte!1',
        }),
      );
      expect(res.status).toBe(400);
    }

    // mesmo com o código certo agora, ele já foi queimado
    const depoisDeQueimado = await postRedefinir(
      reqJson('http://localhost/api/auth/recuperacao/redefinir', {
        email,
        codigo: codigoCorreto,
        novaSenha: 'NovaSenhaForte!1',
      }),
    );
    expect(depoisDeQueimado.status).toBe(400);

    // solicita novo código e força expiração no banco
    mockEnviarTemplateOtp.mockClear();
    await postSolicitar(
      reqJson('http://localhost/api/auth/recuperacao/solicitar', { email, canal: 'whatsapp' }),
    );
    const codigoExpirado = mockEnviarTemplateOtp.mock.calls[0][0].codigo as string;

    await pool.query(
      `UPDATE tokens_recuperacao_senha
       SET expira_em = now() - interval '1 minute'
       WHERE usuario_id = $1 AND usado_em IS NULL`,
      [usuario.id],
    );

    const resExpirado = await postRedefinir(
      reqJson('http://localhost/api/auth/recuperacao/redefinir', {
        email,
        codigo: codigoExpirado,
        novaSenha: 'NovaSenhaForte!2',
      }),
    );
    expect(resExpirado.status).toBe(400);
  });

  it('aplica rate limit (429 + Retry-After) ao solicitar recuperação repetidamente', async () => {
    const email = emailUnico('ratelimit');
    await criarUsuarioAdmin(email, 'SenhaSegura123', '5511977776666', 'funcionario');

    for (let i = 0; i < 5; i++) {
      const res = await postSolicitar(
        reqJson('http://localhost/api/auth/recuperacao/solicitar', { email }),
      );
      expect(res.status).toBe(200);
    }

    const bloqueada = await postSolicitar(
      reqJson('http://localhost/api/auth/recuperacao/solicitar', { email }),
    );
    expect(bloqueada.status).toBe(429);
    expect(Number(bloqueada.headers.get('retry-after'))).toBeGreaterThan(0);
  });

  it('normaliza telefone_notificacao ao atualizar perfil e rejeita formato inválido', async () => {
    const email = emailUnico('norm');
    const func = await criarUsuarioAdmin(email, 'SenhaSegura123', null, 'funcionario');

    const atualizado = await atualizarPerfilProprio(func.id, {
      telefoneNotificacao: '(11) 91234-5678',
    });
    expect(atualizado.telefone_notificacao).toBe('5511912345678');

    await expect(
      atualizarPerfilProprio(func.id, { telefoneNotificacao: '123' }),
    ).rejects.toMatchObject({
      name: 'AppError',
      statusCode: 400,
    });
  });
});
