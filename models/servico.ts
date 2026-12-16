import { pool, withTransaction } from '@/infra/database';
import { AppError } from '@/infra/errors';

export type Servico = {
  id: number;
  nome: string;
  duracao_minutos: number;
  intervalo_minutos: number;
  preco: string | null; // numeric vem como string do pg, formatação fica pro frontend
  ativo: boolean;
};

export async function listarServicosAtivos() {
  const { rows } = await pool.query(
    `SELECT id, nome, duracao_minutos, intervalo_minutos, preco FROM servicos WHERE ativo = true ORDER BY nome`,
  );
  return rows;
}

// Usada pela tela de gestão — mostra inativos também, pra dar pra reativar.
export async function listarTodosServicos() {
  const { rows } = await pool.query(
    `SELECT id, nome, duracao_minutos, intervalo_minutos, preco, ativo FROM servicos ORDER BY ativo DESC, nome`,
  );
  return rows as Servico[];
}

export async function buscarServicoPorId(id: number) {
  const { rows } = await pool.query(
    `SELECT id, nome, duracao_minutos, intervalo_minutos, preco, ativo FROM servicos WHERE id = $1`,
    [id],
  );
  if (rows.length === 0) {
    throw new AppError('Serviço não encontrado', 404);
  }
  return rows[0] as Servico;
}

function validarServico(nome: string, duracaoMinutos: number, intervaloMinutos: number) {
  if (!nome.trim()) {
    throw new AppError('Nome do serviço não pode ser vazio');
  }
  if (duracaoMinutos <= 0) {
    throw new AppError('Duração precisa ser maior que zero');
  }
  if (!Number.isInteger(intervaloMinutos) || intervaloMinutos < 0) {
    throw new AppError('Pausa entre atendimentos não pode ser negativa');
  }
}

export async function criarServico(input: {
  nome: string;
  duracaoMinutos: number;
  intervaloMinutos?: number;
  preco?: number | null;
}) {
  const intervaloMinutos = input.intervaloMinutos ?? 0;
  validarServico(input.nome, input.duracaoMinutos, intervaloMinutos);

  const { rows } = await pool.query(
    `INSERT INTO servicos (nome, duracao_minutos, intervalo_minutos, preco)
     VALUES ($1, $2, $3, $4)
     RETURNING id, nome, duracao_minutos, intervalo_minutos, preco, ativo`,
    [input.nome.trim(), input.duracaoMinutos, intervaloMinutos, input.preco ?? null],
  );
  return rows[0] as Servico;
}

// Edita nome/duração/pausa/preço. Mudar a duração ou pausa de um serviço que já tem
// agendamentos futuros NÃO recalcula nem invalida os existentes — eles
// mantêm a duração e a pausa que tinham no momento em que foram criados.
export async function atualizarServico(
  id: number,
  dados: {
    nome?: string;
    duracaoMinutos?: number;
    intervaloMinutos?: number;
    preco?: number | null;
    ativo?: boolean;
  },
) {
  return withTransaction(async (client) => {
    const { rows: atuais } = await client.query(
      `SELECT id, nome, duracao_minutos, intervalo_minutos, preco, ativo
       FROM servicos
       WHERE id = $1
       FOR UPDATE`,
      [id],
    );
    if (atuais.length === 0) {
      throw new AppError('Serviço não encontrado', 404);
    }

    const atual = atuais[0] as Servico;
    const nome = (dados.nome ?? atual.nome).trim();
    const duracaoMinutos = dados.duracaoMinutos ?? atual.duracao_minutos;
    const intervaloMinutos = dados.intervaloMinutos ?? atual.intervalo_minutos;
    validarServico(nome, duracaoMinutos, intervaloMinutos);

    const campos: string[] = [];
    const valores: unknown[] = [];

    valores.push(nome);
    campos.push(`nome = $${valores.length}`);
    valores.push(duracaoMinutos);
    campos.push(`duracao_minutos = $${valores.length}`);
    valores.push(intervaloMinutos);
    campos.push(`intervalo_minutos = $${valores.length}`);
    if (dados.preco !== undefined) {
      valores.push(dados.preco);
      campos.push(`preco = $${valores.length}`);
    }
    if (dados.ativo !== undefined) {
      valores.push(dados.ativo);
      campos.push(`ativo = $${valores.length}`);
    }

    valores.push(id);
    const { rows } = await client.query(
      `UPDATE servicos SET ${campos.join(', ')} WHERE id = $${valores.length}
       RETURNING id, nome, duracao_minutos, intervalo_minutos, preco, ativo`,
      valores,
    );
    return rows[0] as Servico;
  });
}

export async function definirAtivoServico(id: number, ativo: boolean) {
  const { rows } = await pool.query(
    `UPDATE servicos SET ativo = $1 WHERE id = $2
     RETURNING id, nome, duracao_minutos, intervalo_minutos, preco, ativo`,
    [ativo, id],
  );
  if (rows.length === 0) {
    throw new AppError('Serviço não encontrado', 404);
  }
  return rows[0] as Servico;
}

const MENSAGEM_SERVICO_COM_AGENDAMENTOS =
  'Não é possível excluir um serviço que possui agendamentos. Desative-o para preservar o histórico.';

// Só exclui serviço que nunca foi agendado; os vínculos com profissionais saem junto
// (cascade). Com agendamentos, a saída é desativar, que preserva o histórico e a receita.
export async function excluirServico(id: number): Promise<void> {
  await buscarServicoPorId(id);

  const { rows } = await pool.query(`SELECT 1 FROM agendamentos WHERE servico_id = $1 LIMIT 1`, [
    id,
  ]);
  if (rows.length > 0) {
    throw new AppError(MENSAGEM_SERVICO_COM_AGENDAMENTOS, 409);
  }

  try {
    await pool.query(`DELETE FROM servicos WHERE id = $1`, [id]);
  } catch (error) {
    // um agendamento pode ter sido criado entre a checagem e o delete
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === '23503') {
      throw new AppError(MENSAGEM_SERVICO_COM_AGENDAMENTOS, 409);
    }
    throw error;
  }
}
