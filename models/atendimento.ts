import { pool } from '@/infra/database';
import { AppError } from '@/infra/errors';
import { enviarMensagemTexto } from '@/infra/whatsapp';
import { logger } from '@/infra/logger';
import { mascararTelefone, variantesDoTelefone } from '@/infra/telefone';

export type StatusAtendimento = 'bot_ativo' | 'aguardando_humano' | 'humano_ativo' | 'encerrado';
export type RemetenteMensagem = 'cliente' | 'funcionario' | 'bot';
type ConversaAtendimentoBot = { id: number; cliente_id: number; status: StatusAtendimento };

export const TIMEOUT_CONVERSA_BOT_MINUTOS = 10;
export const TIMEOUT_ATENDIMENTO_MINUTOS = 10;

const STATUS_VALIDOS: StatusAtendimento[] = [
  'bot_ativo',
  'aguardando_humano',
  'humano_ativo',
  'encerrado',
];

export async function encerrarConversasBotExpiradas(
  timeoutMinutos = TIMEOUT_CONVERSA_BOT_MINUTOS,
): Promise<number> {
  const { rowCount } = await pool.query(
    `UPDATE conversas_atendimento
     SET status = 'encerrado', atualizado_em = now()
     WHERE status = 'bot_ativo'
       AND atualizado_em < now() - ($1::int * interval '1 minute')`,
    [timeoutMinutos],
  );
  return rowCount ?? 0;
}

// Encerra atendimentos humanos (aguardando_humano / humano_ativo) sem nenhuma mensagem
// de cliente ou atendente por `timeoutMinutos` (atualizado_em é renovado a cada mensagem).
export async function encerrarAtendimentosExpirados(
  timeoutMinutos = TIMEOUT_ATENDIMENTO_MINUTOS,
  clienteId?: number,
): Promise<number> {
  const { rows: encerrados } = await pool.query<{ id: number; cliente_id: number }>(
    `UPDATE conversas_atendimento
     SET status = 'encerrado', atualizado_em = now()
     WHERE status IN ('aguardando_humano', 'humano_ativo')
       AND atualizado_em < now() - ($1::int * interval '1 minute')
       AND ($2::integer IS NULL OR cliente_id = $2)
     RETURNING id, cliente_id`,
    [timeoutMinutos, clienteId ?? null],
  );

  if (encerrados.length > 0) {
    const clienteIds = [...new Set(encerrados.map((r) => r.cliente_id))];
    const { rows: clientes } = await pool.query<{ telefone: string }>(
      `SELECT telefone FROM clientes WHERE id = ANY($1::int[])`,
      [clienteIds],
    );
    const variantes = [...new Set(clientes.flatMap((c) => variantesDoTelefone(c.telefone)))];
    if (variantes.length > 0) {
      await pool.query(
        `UPDATE conversas
         SET estado = 'encerrada', contexto = NULL, atualizado_em = now()
         WHERE telefone = ANY($1::text[]) AND estado = 'aguardando_atendente'`,
        [variantes],
      );
    }
  }

  return encerrados.length;
}

export function buscarOuCriarConversaBot(clienteId: number): Promise<ConversaAtendimentoBot>;
export function buscarOuCriarConversaBot(
  clienteId: number,
  criarSeNecessario: boolean,
): Promise<ConversaAtendimentoBot | null>;
export async function buscarOuCriarConversaBot(clienteId: number, criarSeNecessario = true) {
  await pool.query(
    `UPDATE conversas_atendimento
     SET status = 'encerrado', atualizado_em = now()
     WHERE cliente_id = $1
       AND status = 'bot_ativo'
       AND atualizado_em < now() - ($2::int * interval '1 minute')`,
    [clienteId, TIMEOUT_CONVERSA_BOT_MINUTOS],
  );

  const { rows: existentes } = await pool.query(
    `SELECT * FROM conversas_atendimento
     WHERE cliente_id = $1 AND status = 'bot_ativo'
     ORDER BY criado_em DESC LIMIT 1`,
    [clienteId],
  );
  if (existentes.length > 0) return existentes[0];
  if (!criarSeNecessario) return null;

  try {
    const { rows } = await pool.query(
      `INSERT INTO conversas_atendimento (cliente_id, status)
       VALUES ($1, 'bot_ativo') RETURNING *`,
      [clienteId],
    );
    return rows[0];
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === '23505') {
      const { rows } = await pool.query(
        `SELECT * FROM conversas_atendimento
         WHERE cliente_id = $1 AND status IN ('bot_ativo', 'aguardando_humano', 'humano_ativo')
         ORDER BY criado_em DESC LIMIT 1`,
        [clienteId],
      );
      if (rows.length > 0) return rows[0];
    }
    throw error;
  }
}

export async function encerrarConversaBot(id: number, agendamentoId: number | null = null) {
  const { rows } = await pool.query(
    `UPDATE conversas_atendimento
     SET status = 'encerrado',
         agendamento_id = COALESCE($2, agendamento_id),
         atualizado_em = now()
     WHERE id = $1 AND status = 'bot_ativo'
     RETURNING *`,
    [id, agendamentoId],
  );
  return rows[0] ?? null;
}

export async function iniciarAtendimento(clienteId: number, agendamentoId: number | null = null) {
  const existente = await buscarAtendimentoAbertoPorCliente(clienteId);
  if (existente) return existente;

  let atendimento;
  const { rows: promovidos } = await pool.query(
    `UPDATE conversas_atendimento
     SET status = 'aguardando_humano',
         escalado_humano = true,
         agendamento_id = COALESCE($2, agendamento_id),
         atualizado_em = now()
     WHERE cliente_id = $1 AND status = 'bot_ativo'
     RETURNING *`,
    [clienteId, agendamentoId],
  );

  if (promovidos.length > 0) {
    atendimento = promovidos[0];
  } else {
    try {
      const { rows } = await pool.query(
        `INSERT INTO conversas_atendimento (cliente_id, agendamento_id, status, escalado_humano)
         VALUES ($1, $2, 'aguardando_humano', true) RETURNING *`,
        [clienteId, agendamentoId],
      );
      atendimento = rows[0];
    } catch (error) {
      if (
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        error.code === '23505'
      ) {
        const concorrente = await buscarAtendimentoAbertoPorCliente(clienteId);
        if (concorrente) return concorrente;
      }
      throw error;
    }
  }

  await notificarFuncionariosNovoAtendimento(clienteId);

  return atendimento;
}

async function notificarFuncionariosNovoAtendimento(clienteId: number) {
  const { rows: funcionarios } = await pool.query(
    `SELECT telefone_notificacao
     FROM usuarios_admin
     WHERE ativo = true AND telefone_notificacao IS NOT NULL`,
  );
  if (funcionarios.length === 0) return;

  const { rows: clientesEncontrados } = await pool.query(
    `SELECT nome, telefone FROM clientes WHERE id = $1`,
    [clienteId],
  );
  const cliente = clientesEncontrados[0];
  const identificacao = cliente?.nome || cliente?.telefone || 'um cliente';
  const texto = `Novo atendimento aguardando: ${identificacao} pediu pra falar com um atendente.`;

  for (const funcionario of funcionarios) {
    try {
      await enviarMensagemTexto(funcionario.telefone_notificacao, texto);
    } catch (error) {
      // não deixa a falha de notificação quebrar a criação do atendimento
      logger.error(
        { error, telefone: mascararTelefone(funcionario.telefone_notificacao) },
        'Falha ao notificar funcionário sobre novo atendimento',
      );
    }
  }
}

export async function buscarAtendimentoAbertoPorCliente(clienteId: number) {
  await encerrarAtendimentosExpirados(TIMEOUT_ATENDIMENTO_MINUTOS, clienteId);
  const { rows } = await pool.query(
    `SELECT * FROM conversas_atendimento
     WHERE cliente_id = $1 AND status IN ('aguardando_humano', 'humano_ativo')
     ORDER BY criado_em DESC LIMIT 1`,
    [clienteId],
  );
  return rows[0] ?? null;
}

export async function buscarAtendimentoAbertoPorTelefone(telefone: string) {
  const variantes = variantesDoTelefone(telefone);
  const { rows: clientes } = await pool.query<{ id: number }>(
    `SELECT id FROM clientes WHERE telefone = ANY($1::text[])`,
    [variantes],
  );
  for (const cliente of clientes) {
    await encerrarAtendimentosExpirados(TIMEOUT_ATENDIMENTO_MINUTOS, cliente.id);
  }

  const { rows } = await pool.query(
    `SELECT ca.* FROM conversas_atendimento ca
     JOIN clientes c ON c.id = ca.cliente_id
     WHERE c.telefone = ANY($1::text[]) AND ca.status IN ('aguardando_humano', 'humano_ativo')
     ORDER BY ca.criado_em DESC LIMIT 1`,
    [variantes],
  );
  return rows[0] ?? null;
}

export async function listarAtendimentos(
  filtros: {
    status?: string;
    limite?: number;
    offset?: number;
    incluirApenasBot?: boolean;
  } = {},
) {
  await encerrarConversasBotExpiradas();
  await encerrarAtendimentosExpirados();

  const condicoes: string[] = [];
  const valores: unknown[] = [];

  if (filtros.status) {
    if (!STATUS_VALIDOS.includes(filtros.status as StatusAtendimento)) {
      throw new AppError('Status inválido');
    }
    valores.push(filtros.status);
    condicoes.push(`ca.status = $${valores.length}`);
  }

  if (filtros.incluirApenasBot !== true && filtros.status !== 'bot_ativo') {
    condicoes.push(`(ca.status = 'bot_ativo' OR ca.escalado_humano = true)`);
  }

  const where = condicoes.length ? `WHERE ${condicoes.join(' AND ')}` : '';
  let clausulaPaginacao = '';
  if (filtros.limite && Number.isInteger(filtros.limite) && filtros.limite > 0) {
    valores.push(filtros.limite);
    clausulaPaginacao += ` LIMIT $${valores.length}`;
  }
  if (filtros.offset !== undefined && Number.isInteger(filtros.offset) && filtros.offset > 0) {
    valores.push(filtros.offset);
    clausulaPaginacao += ` OFFSET $${valores.length}`;
  }

  const { rows } = await pool.query(
    `SELECT ca.*, c.nome AS cliente_nome, c.telefone AS cliente_telefone,
            u.email AS funcionario_email,
            a.data_hora AS agendamento_data_hora, s.nome AS agendamento_servico_nome
     FROM conversas_atendimento ca
     JOIN clientes c ON c.id = ca.cliente_id
     LEFT JOIN usuarios_admin u ON u.id = ca.funcionario_id
     LEFT JOIN agendamentos a ON a.id = ca.agendamento_id
     LEFT JOIN servicos s ON s.id = a.servico_id
     ${where}
     ORDER BY ca.atualizado_em DESC, ca.id DESC
     ${clausulaPaginacao}`,
    valores,
  );
  return rows;
}

export async function buscarAtendimentoPorId(id: number) {
  const { rows } = await pool.query(`SELECT * FROM conversas_atendimento WHERE id = $1`, [id]);
  if (rows.length === 0) {
    throw new AppError('Atendimento não encontrado', 404);
  }
  return rows[0];
}

export async function assumirAtendimento(id: number, funcionarioId: number) {
  const { rows } = await pool.query(
    `UPDATE conversas_atendimento
     SET funcionario_id = $1, status = 'humano_ativo', escalado_humano = true, atualizado_em = now()
     WHERE id = $2
       AND status <> 'encerrado'
       AND (status <> 'humano_ativo' OR funcionario_id IS NULL OR funcionario_id = $1)
     RETURNING *`,
    [funcionarioId, id],
  );

  if (rows.length === 0) {
    const atendimento = await buscarAtendimentoPorId(id);
    if (atendimento.status === 'encerrado') {
      throw new AppError('Esse atendimento já foi encerrado');
    }
    if (atendimento.status === 'humano_ativo' && atendimento.funcionario_id !== funcionarioId) {
      throw new AppError('Esse atendimento já está sendo atendido por outro funcionário', 409);
    }
    throw new AppError('Não foi possível assumir o atendimento', 409);
  }

  return rows[0];
}

export async function encerrarAtendimento(id: number) {
  const { rows } = await pool.query(
    `UPDATE conversas_atendimento
     SET status = 'encerrado', atualizado_em = now()
     WHERE id = $1 AND status <> 'encerrado' RETURNING *`,
    [id],
  );

  if (rows.length === 0) {
    const atendimento = await buscarAtendimentoPorId(id);
    if (atendimento.status === 'encerrado') {
      throw new AppError('Esse atendimento já está encerrado');
    }
    throw new AppError('Não foi possível encerrar o atendimento', 409);
  }

  return rows[0];
}

// Exclui manualmente um atendimento do histórico (qualquer idade). Só atendimentos já
// encerrados podem ser excluídos: conversas abertas (bot/aguardando/humano) são operacionais.
// As mensagens são removidas junto (ON DELETE CASCADE).
export async function excluirAtendimentoEncerrado(id: number) {
  const { rows } = await pool.query(
    `DELETE FROM conversas_atendimento
     WHERE id = $1 AND status = 'encerrado'
     RETURNING id`,
    [id],
  );

  if (rows.length === 0) {
    const atendimento = await buscarAtendimentoPorId(id);
    throw new AppError(
      `Só é possível excluir atendimentos encerrados (status atual: ${atendimento.status})`,
      409,
    );
  }

  return { id: rows[0].id as number };
}

export async function listarMensagens(atendimentoId: number) {
  const { rows } = await pool.query(
    `SELECT * FROM mensagens_atendimento
     WHERE conversa_atendimento_id = $1 ORDER BY criado_em ASC`,
    [atendimentoId],
  );
  return rows;
}

export async function registrarMensagem(
  atendimentoId: number,
  remetente: RemetenteMensagem,
  texto: string,
) {
  const { rows } = await pool.query(
    `INSERT INTO mensagens_atendimento (conversa_atendimento_id, remetente, texto)
     VALUES ($1, $2, $3) RETURNING *`,
    [atendimentoId, remetente, texto],
  );
  await pool.query(`UPDATE conversas_atendimento SET atualizado_em = now() WHERE id = $1`, [
    atendimentoId,
  ]);
  return rows[0];
}

export async function buscarTelefoneClientePorId(clienteId: number): Promise<string | null> {
  const { rows } = await pool.query<{ telefone: string }>(
    `SELECT telefone FROM clientes WHERE id = $1`,
    [clienteId],
  );
  return rows[0]?.telefone ?? null;
}

export async function marcarConversaEncerrada(telefone: string): Promise<void> {
  const variantes = variantesDoTelefone(telefone);
  await pool.query(
    `UPDATE conversas
     SET estado = 'encerrada', contexto = NULL, atualizado_em = now()
     WHERE telefone = ANY($1::text[])`,
    [variantes],
  );
}
