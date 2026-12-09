import { PoolClient } from 'pg';
import { pool, withTransaction } from '@/infra/database';
import { gerarHashSenha, gerarHashSenhaAsync, verificarSenhaAsync } from '@/infra/senha';
import { AppError } from '@/infra/errors';
import { normalizarTelefone } from '@/infra/telefone';

const NAMESPACE_LOCK_GERENTES = 4;

function normalizarEmail(email: string): string {
  return email.trim().toLowerCase();
}

function obterCodigoErroPg(error: unknown): string | null {
  if (typeof error === 'object' && error !== null && 'code' in error) {
    return String((error as { code: unknown }).code);
  }
  return null;
}

function normalizarTelefoneNotificacaoOpcional(telefone: string | null): string | null {
  if (telefone === null) return null;
  const limpo = telefone.trim();
  if (!limpo) return null;

  const normalizado = normalizarTelefone(limpo);
  if (!normalizado) {
    throw new AppError(
      'Telefone de notificação inválido. Informe com DDD (ex.: 11999999999 ou 5511999999999)',
      400,
    );
  }
  return normalizado;
}

export type UsuarioAdmin = {
  id: number;
  email: string;
  senha_hash: string;
  role: 'gerente' | 'funcionario';
  versao_token: number;
  telefone_notificacao: string | null;
  profissional_id: number | null;
  ativo: boolean;
  criado_em: string;
};

// Colunas seguras pra devolver em qualquer resposta de API — nunca senha_hash.
const COLUNAS_SEGURAS = `id, email, role, telefone_notificacao, profissional_id, ativo, criado_em`;

// Hash usado apenas para equalizar o tempo de resposta quando o e-mail não existe
// ou o usuário está inativo, dificultando enumeração de contas via timing.
const HASH_DUMMY_TIMING = gerarHashSenha('equalizacao-de-tempo-autenticacao');

export async function criarUsuarioAdmin(
  email: string,
  senhaPlana: string,
  telefoneNotificacao: string | null = null,
  role: 'gerente' | 'funcionario' = 'gerente',
  profissionalId: number | null = null,
) {
  const emailNormalizado = normalizarEmail(email);
  const senhaHash = await gerarHashSenhaAsync(senhaPlana);
  const telefoneNormalizado = normalizarTelefoneNotificacaoOpcional(telefoneNotificacao);

  try {
    const { rows } = await pool.query(
      `INSERT INTO usuarios_admin (email, senha_hash, role, telefone_notificacao, profissional_id)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING ${COLUNAS_SEGURAS}`,
      [emailNormalizado, senhaHash, role, telefoneNormalizado, profissionalId],
    );
    return rows[0];
  } catch (error) {
    const codigo = obterCodigoErroPg(error);
    if (codigo === '23505') {
      throw new AppError('Já existe um funcionário com esse e-mail');
    }
    if (codigo === '23503') {
      throw new AppError('Profissional não encontrado', 404);
    }
    throw error;
  }
}

export async function autenticar(email: string, senhaPlana: string): Promise<UsuarioAdmin | null> {
  const emailNormalizado = normalizarEmail(email);
  const { rows } = await pool.query(`SELECT * FROM usuarios_admin WHERE LOWER(email) = $1`, [
    emailNormalizado,
  ]);
  const usuario = rows[0];
  if (!usuario || !usuario.ativo) {
    await verificarSenhaAsync(senhaPlana, HASH_DUMMY_TIMING);
    return null;
  }

  if (!(await verificarSenhaAsync(senhaPlana, usuario.senha_hash))) return null;

  return usuario;
}

// invalida todo token de sessão emitido antes desse ponto (usado no logout)
export async function invalidarSessoes(usuarioId: number): Promise<number> {
  const { rows } = await pool.query(
    `UPDATE usuarios_admin SET versao_token = versao_token + 1 WHERE id = $1 RETURNING versao_token`,
    [usuarioId],
  );
  return rows[0]?.versao_token;
}

// troca a senha e invalida qualquer sessão existente na mesma operação (se alguém
// tinha acesso com a senha antiga, a troca não deveria deixar a sessão dele valendo)
export async function redefinirSenha(email: string, novaSenha: string): Promise<UsuarioAdmin> {
  const emailNormalizado = normalizarEmail(email);
  const senhaHash = await gerarHashSenhaAsync(novaSenha);
  const { rows } = await pool.query(
    `UPDATE usuarios_admin
     SET senha_hash = $1, versao_token = versao_token + 1
     WHERE LOWER(email) = $2
     RETURNING ${COLUNAS_SEGURAS}`,
    [senhaHash, emailNormalizado],
  );
  if (rows.length === 0) {
    throw new AppError('Usuário não encontrado', 404);
  }
  return rows[0];
}

async function contarGerentesAtivos(client: PoolClient, excluindoId?: number): Promise<number> {
  const { rows } = await client.query(
    `SELECT COUNT(*)::int AS total FROM usuarios_admin
     WHERE role = 'gerente' AND ativo = true AND id != COALESCE($1, -1)`,
    [excluindoId ?? null],
  );
  return rows[0].total;
}

export async function excluirUsuarioAdmin(email: string): Promise<void> {
  const emailNormalizado = normalizarEmail(email);
  await withTransaction(async (client) => {
    await client.query('SELECT pg_advisory_xact_lock($1, 1)', [NAMESPACE_LOCK_GERENTES]);
    const { rows: alvo } = await client.query(
      `SELECT id, role, ativo FROM usuarios_admin WHERE LOWER(email) = $1`,
      [emailNormalizado],
    );
    if (alvo.length === 0) {
      throw new AppError('Usuário não encontrado', 404);
    }
    if (alvo[0].role === 'gerente' && alvo[0].ativo) {
      const restantes = await contarGerentesAtivos(client, alvo[0].id);
      if (restantes === 0) {
        throw new AppError('Precisa existir pelo menos um gerente ativo');
      }
    }
    await client.query(`DELETE FROM usuarios_admin WHERE id = $1`, [alvo[0].id]);
  });
}

// --- A partir daqui: funções novas pro CRUD de funcionários pelo painel (#24/#25) ---

export async function listarFuncionarios() {
  const { rows } = await pool.query(`SELECT ${COLUNAS_SEGURAS} FROM usuarios_admin ORDER BY email`);
  return rows;
}

export async function buscarResumoSessaoPorId(
  id: number,
): Promise<{ id: number; email: string; role: 'gerente' | 'funcionario' } | null> {
  const { rows } = await pool.query<{ id: number; email: string; role: 'gerente' | 'funcionario' }>(
    `SELECT id, email, role FROM usuarios_admin WHERE id = $1 AND ativo = true`,
    [id],
  );
  return rows[0] ?? null;
}

export async function buscarFuncionarioPorId(id: number) {
  const { rows } = await pool.query(`SELECT ${COLUNAS_SEGURAS} FROM usuarios_admin WHERE id = $1`, [
    id,
  ]);
  if (rows.length === 0) {
    throw new AppError('Funcionário não encontrado', 404);
  }
  return rows[0];
}

// Edição dos próprios dados — email, telefone de notificação e senha.
// Nunca mexe em role, profissional_id ou ativo: isso é privilégio de gerente,
// e nem um gerente editando a si mesmo passa por aqui (ver updateProprioRole).
export async function atualizarPerfilProprio(
  id: number,
  dados: { email?: string; telefoneNotificacao?: string | null; novaSenha?: string },
) {
  const campos: string[] = [];
  const valores: unknown[] = [];

  if (dados.email !== undefined) {
    valores.push(normalizarEmail(dados.email));
    campos.push(`email = $${valores.length}`);
  }
  if (dados.telefoneNotificacao !== undefined) {
    valores.push(normalizarTelefoneNotificacaoOpcional(dados.telefoneNotificacao));
    campos.push(`telefone_notificacao = $${valores.length}`);
  }
  if (dados.novaSenha !== undefined) {
    valores.push(await gerarHashSenhaAsync(dados.novaSenha));
    campos.push(`senha_hash = $${valores.length}`);
    campos.push(`versao_token = versao_token + 1`);
  }

  if (campos.length === 0) {
    return buscarFuncionarioPorId(id);
  }

  valores.push(id);
  try {
    const { rows } = await pool.query(
      `UPDATE usuarios_admin SET ${campos.join(', ')} WHERE id = $${valores.length}
       RETURNING ${COLUNAS_SEGURAS}`,
      valores,
    );
    if (rows.length === 0) {
      throw new AppError('Funcionário não encontrado', 404);
    }
    return rows[0];
  } catch (error) {
    if (error instanceof AppError) throw error;
    if (obterCodigoErroPg(error) === '23505') {
      throw new AppError('Já existe um funcionário com esse e-mail');
    }
    throw error;
  }
}

export async function atualizarFuncionarioComoGerente(
  id: number,
  idDoGerenteLogado: number,
  dados: {
    email?: string;
    telefoneNotificacao?: string | null;
    novaSenha?: string;
    role?: 'gerente' | 'funcionario';
    profissionalId?: number | null;
    ativo?: boolean;
  },
) {
  if (dados.role === 'funcionario' && id === idDoGerenteLogado) {
    throw new AppError('Você não pode rebaixar a si mesmo');
  }
  if (dados.ativo === false && id === idDoGerenteLogado) {
    throw new AppError('Você não pode desativar a si mesmo');
  }

  const campos: string[] = [];
  const valores: unknown[] = [];
  let precisaInvalidarToken = false;

  if (dados.email !== undefined) {
    valores.push(normalizarEmail(dados.email));
    campos.push(`email = $${valores.length}`);
  }
  if (dados.telefoneNotificacao !== undefined) {
    valores.push(normalizarTelefoneNotificacaoOpcional(dados.telefoneNotificacao));
    campos.push(`telefone_notificacao = $${valores.length}`);
  }
  if (dados.novaSenha !== undefined) {
    valores.push(await gerarHashSenhaAsync(dados.novaSenha));
    campos.push(`senha_hash = $${valores.length}`);
    precisaInvalidarToken = true;
  }
  if (dados.role !== undefined) {
    valores.push(dados.role);
    campos.push(`role = $${valores.length}`);
    precisaInvalidarToken = true;
  }
  if (dados.profissionalId !== undefined) {
    valores.push(dados.profissionalId);
    campos.push(`profissional_id = $${valores.length}`);
  }
  if (dados.ativo !== undefined) {
    valores.push(dados.ativo);
    campos.push(`ativo = $${valores.length}`);
    precisaInvalidarToken = true;
  }

  if (precisaInvalidarToken) {
    campos.push(`versao_token = versao_token + 1`);
  }

  if (campos.length === 0) {
    return buscarFuncionarioPorId(id);
  }

  const precisaValidarUltimoGerente = dados.role === 'funcionario' || dados.ativo === false;

  return withTransaction(async (client) => {
    if (precisaValidarUltimoGerente) {
      await client.query('SELECT pg_advisory_xact_lock($1, 1)', [NAMESPACE_LOCK_GERENTES]);
      const { rows: alvo } = await client.query(
        `SELECT role, ativo FROM usuarios_admin WHERE id = $1`,
        [id],
      );
      if (alvo.length === 0) {
        throw new AppError('Funcionário não encontrado', 404);
      }
      if (alvo[0].role === 'gerente' && alvo[0].ativo) {
        const restantes = await contarGerentesAtivos(client, id);
        if (restantes === 0) {
          throw new AppError('Precisa existir pelo menos um gerente ativo');
        }
      }
    }

    const params = [...valores, id];
    try {
      const { rows } = await client.query(
        `UPDATE usuarios_admin SET ${campos.join(', ')} WHERE id = $${params.length}
         RETURNING ${COLUNAS_SEGURAS}`,
        params,
      );
      if (rows.length === 0) {
        throw new AppError('Funcionário não encontrado', 404);
      }
      return rows[0];
    } catch (error) {
      if (error instanceof AppError) throw error;
      const codigo = obterCodigoErroPg(error);
      if (codigo === '23505') {
        throw new AppError('Já existe um funcionário com esse e-mail');
      }
      if (codigo === '23503') {
        throw new AppError('Profissional não encontrado', 404);
      }
      throw error;
    }
  });
}

export async function definirAtivo(id: number, idDoGerenteLogado: number, ativo: boolean) {
  return atualizarFuncionarioComoGerente(id, idDoGerenteLogado, { ativo });
}

export async function excluirFuncionarioPorId(id: number, idDoGerenteLogado: number) {
  if (id === idDoGerenteLogado) {
    throw new AppError('Você não pode excluir a si mesmo');
  }

  await withTransaction(async (client) => {
    await client.query('SELECT pg_advisory_xact_lock($1, 1)', [NAMESPACE_LOCK_GERENTES]);
    const { rows: alvo } = await client.query(
      `SELECT role, ativo FROM usuarios_admin WHERE id = $1`,
      [id],
    );
    if (alvo.length === 0) {
      throw new AppError('Funcionário não encontrado', 404);
    }

    if (alvo[0].role === 'gerente' && alvo[0].ativo) {
      const restantes = await contarGerentesAtivos(client, id);
      if (restantes === 0) {
        throw new AppError('Precisa existir pelo menos um gerente ativo');
      }
    }

    await client.query(`DELETE FROM usuarios_admin WHERE id = $1`, [id]);
  });
}

export async function atualizarTelefoneNotificacao(
  email: string,
  telefoneNotificacao: string | null,
): Promise<UsuarioAdmin> {
  const emailNormalizado = normalizarEmail(email);
  const telefoneNormalizado = normalizarTelefoneNotificacaoOpcional(telefoneNotificacao);
  const { rows } = await pool.query(
    `UPDATE usuarios_admin
     SET telefone_notificacao = $1
     WHERE LOWER(email) = $2
     RETURNING id, email, role, telefone_notificacao, criado_em`,
    [telefoneNormalizado, emailNormalizado],
  );

  if (rows.length === 0) {
    throw new AppError('Usuário não encontrado', 404);
  }

  return rows[0];
}
