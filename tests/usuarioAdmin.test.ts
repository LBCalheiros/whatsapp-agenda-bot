import { pool } from '@/infra/database';
import {
  atualizarFuncionarioComoGerente,
  atualizarPerfilProprio,
  autenticar,
  buscarFuncionarioPorId,
  criarUsuarioAdmin,
  definirAtivo,
  excluirFuncionarioPorId,
  invalidarSessoes,
  listarFuncionarios,
  redefinirSenha,
} from '@/models/usuarioAdmin';

describe('models/usuarioAdmin (integração)', () => {
  const PREFIXO_EMAIL = 'jest-admin-review-';
  const emailsCriados: string[] = [];

  function emailUnico(sufixo: string) {
    const email = `${PREFIXO_EMAIL}${sufixo}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}@teste.local`;
    emailsCriados.push(email);
    return email;
  }

  afterEach(async () => {
    jest.restoreAllMocks();
    if (emailsCriados.length > 0) {
      await pool.query(`DELETE FROM usuarios_admin WHERE email = ANY($1::text[])`, [emailsCriados]);
      emailsCriados.length = 0;
    }
  });

  afterAll(async () => {
    await pool.query(`DELETE FROM usuarios_admin WHERE email LIKE $1`, [`${PREFIXO_EMAIL}%`]);
    await pool.end();
  });

  async function versaoToken(id: number): Promise<number> {
    const { rows } = await pool.query(`SELECT versao_token FROM usuarios_admin WHERE id = $1`, [
      id,
    ]);
    return rows[0].versao_token;
  }

  it('cria usuário sem expor senha_hash e rejeita e-mail duplicado', async () => {
    const email = emailUnico('dup');
    const criado = await criarUsuarioAdmin(email, 'senhaSegura123', null, 'gerente');

    expect(criado.email).toBe(email);
    expect(criado.role).toBe('gerente');
    expect('senha_hash' in criado).toBe(false);

    const buscado = await buscarFuncionarioPorId(criado.id);
    expect('senha_hash' in buscado).toBe(false);

    const todos = await listarFuncionarios();
    expect(todos.every((u) => !('senha_hash' in u))).toBe(true);

    await expect(criarUsuarioAdmin(email, 'outraSenha123')).rejects.toMatchObject({
      name: 'AppError',
      message: expect.stringContaining('Já existe um funcionário com esse e-mail'),
    });
  });

  it('autentica usuário ativo e rejeita senha errada, e-mail inexistente ou usuário inativo', async () => {
    const email = emailUnico('auth');
    const gerente = await criarUsuarioAdmin(email, 'senhaCorreta123', null, 'gerente');
    const outroGerente = await criarUsuarioAdmin(
      emailUnico('auth-g2'),
      'senhaCorreta123',
      null,
      'gerente',
    );

    const autenticado = await autenticar(email, 'senhaCorreta123');
    expect(autenticado?.id).toBe(gerente.id);

    expect(await autenticar(email, 'senhaErrada')).toBeNull();
    expect(await autenticar('nao-existe@teste.local', 'senhaCorreta123')).toBeNull();

    await definirAtivo(gerente.id, outroGerente.id, false);
    expect(await autenticar(email, 'senhaCorreta123')).toBeNull();
  });

  it('incrementa versao_token em invalidarSessoes, redefinirSenha, troca de senha própria, role e desativação', async () => {
    const email = emailUnico('versao');
    const gerente = await criarUsuarioAdmin(emailUnico('gerente'), 'senha1234', null, 'gerente');
    const func = await criarUsuarioAdmin(email, 'senha1234', null, 'funcionario');

    expect(await versaoToken(func.id)).toBe(0);

    await invalidarSessoes(func.id);
    expect(await versaoToken(func.id)).toBe(1);

    // atualizarPerfilProprio sem novaSenha não incrementa versao_token
    await atualizarPerfilProprio(func.id, { telefoneNotificacao: '5511999999999' });
    expect(await versaoToken(func.id)).toBe(1);

    // atualizarPerfilProprio com novaSenha incrementa versao_token e troca senha
    await atualizarPerfilProprio(func.id, { novaSenha: 'novaSenha1234' });
    expect(await versaoToken(func.id)).toBe(2);
    expect(await autenticar(email, 'senha1234')).toBeNull();
    expect(await autenticar(email, 'novaSenha1234')).not.toBeNull();

    // redefinirSenha incrementa versao_token e troca senha
    await redefinirSenha(email, 'terceiraSenha1234');
    expect(await versaoToken(func.id)).toBe(3);
    expect(await autenticar(email, 'terceiraSenha1234')).not.toBeNull();

    // gerente trocando role incrementa versao_token
    await atualizarFuncionarioComoGerente(func.id, gerente.id, { role: 'gerente' });
    expect(await versaoToken(func.id)).toBe(4);

    // desativar incrementa versao_token
    await definirAtivo(func.id, gerente.id, false);
    expect(await versaoToken(func.id)).toBe(5);
  });

  it('impede auto-rebaixamento, auto-desativação e auto-exclusão', async () => {
    const gerente = await criarUsuarioAdmin(emailUnico('self'), 'senha1234', null, 'gerente');

    await expect(
      atualizarFuncionarioComoGerente(gerente.id, gerente.id, { role: 'funcionario' }),
    ).rejects.toMatchObject({ message: expect.stringContaining('rebaixar a si mesmo') });

    await expect(definirAtivo(gerente.id, gerente.id, false)).rejects.toMatchObject({
      message: expect.stringContaining('desativar a si mesmo'),
    });

    await expect(excluirFuncionarioPorId(gerente.id, gerente.id)).rejects.toMatchObject({
      message: expect.stringContaining('excluir a si mesmo'),
    });
  });

  it('impede rebaixar, desativar ou excluir o último gerente ativo (em transação isolada)', async () => {
    const client = await pool.connect();

    try {
      await client.query('BEGIN');
      jest
        .spyOn(pool, 'query')
        .mockImplementation(((...args: unknown[]) =>
          (client.query as (...a: unknown[]) => unknown)(...args)) as typeof pool.query);
      jest.spyOn(pool, 'connect').mockImplementation((async () => ({
        query: async (sql: string, params?: unknown[]) => {
          const cmd = typeof sql === 'string' ? sql.trim().toUpperCase() : '';
          if (cmd === 'BEGIN' || cmd === 'COMMIT' || cmd === 'ROLLBACK') {
            return { rows: [], rowCount: 0 };
          }
          return client.query(sql, params);
        },
        release: () => undefined,
      })) as unknown as typeof pool.connect);

      // desativa outros gerentes apenas dentro desta transação (será revertida no ROLLBACK)
      await client.query(`UPDATE usuarios_admin SET ativo = false WHERE role = 'gerente'`);

      const ultimoGerente = await criarUsuarioAdmin(
        emailUnico('ultimo'),
        'senha1234',
        null,
        'gerente',
      );
      const idOutro = ultimoGerente.id + 9999;

      await expect(
        atualizarFuncionarioComoGerente(ultimoGerente.id, idOutro, { role: 'funcionario' }),
      ).rejects.toMatchObject({
        message: expect.stringContaining('pelo menos um gerente ativo'),
      });

      await expect(definirAtivo(ultimoGerente.id, idOutro, false)).rejects.toMatchObject({
        message: expect.stringContaining('pelo menos um gerente ativo'),
      });

      await expect(excluirFuncionarioPorId(ultimoGerente.id, idOutro)).rejects.toMatchObject({
        message: expect.stringContaining('pelo menos um gerente ativo'),
      });
    } finally {
      jest.restoreAllMocks();
      await client.query('ROLLBACK');
      client.release();
    }
  });

  it('exclui outro funcionário e retorna 404 para ID inexistente', async () => {
    const gerente = await criarUsuarioAdmin(emailUnico('del-g'), 'senha1234', null, 'gerente');
    const func = await criarUsuarioAdmin(emailUnico('del-f'), 'senha1234', null, 'funcionario');

    await excluirFuncionarioPorId(func.id, gerente.id);
    await expect(buscarFuncionarioPorId(func.id)).rejects.toMatchObject({ statusCode: 404 });
    await expect(excluirFuncionarioPorId(999999999, gerente.id)).rejects.toMatchObject({
      statusCode: 404,
    });
  });
});
