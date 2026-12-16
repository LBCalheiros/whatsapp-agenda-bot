import { pool, withTransaction } from '@/infra/database';
import { AppError } from '@/infra/errors';
import { comLockDeConversa } from '@/infra/lockConversa';
import { normalizarTelefone, variantesDoTelefone } from '@/infra/telefone';

export type Cliente = {
  id: number;
  telefone: string;
  nome: string | null;
  nome_editado_manualmente: boolean;
  aceita_lembretes: boolean;
  criado_em: string;
};

const TAMANHO_MAXIMO_NOME_CLIENTE = 100;

export function sanitizarNomePerfilWhatsapp(nomePerfil?: string | null): string | null {
  if (typeof nomePerfil !== 'string') return null;
  const limpo = nomePerfil.trim();
  if (!limpo) return null;
  return limpo.slice(0, TAMANHO_MAXIMO_NOME_CLIENTE);
}

export async function sincronizarNomePerfilWhatsapp(
  clienteId: number,
  nomePerfil?: string | null,
): Promise<Cliente | null> {
  const nomeLimpo = sanitizarNomePerfilWhatsapp(nomePerfil);
  if (!nomeLimpo) return null;

  const { rows } = await pool.query(
    `UPDATE clientes
     SET nome = $1
     WHERE id = $2
       AND nome_editado_manualmente = false
       AND nome IS DISTINCT FROM $1
     RETURNING *`,
    [nomeLimpo, clienteId],
  );
  return (rows[0] as Cliente) ?? null;
}

// Procura pelo número exato primeiro e, se não achar, pela outra grafia do celular
// brasileiro (com/sem o 9º dígito); só cria se nenhuma existir.
export async function buscarOuCriarClientePorTelefone(
  telefone: string,
  nomePerfil?: string | null,
): Promise<Cliente> {
  const variantes = variantesDoTelefone(telefone);

  const { rows } = await pool.query(
    `SELECT * FROM clientes
     WHERE telefone = ANY($1::text[])
     ORDER BY (telefone = $2) DESC, id
     LIMIT 1`,
    [variantes, telefone],
  );

  let cliente: Cliente;
  if (rows.length > 0) {
    cliente = rows[0] as Cliente;
  } else {
    const { rows: criados } = await pool.query(
      `INSERT INTO clientes (telefone) VALUES ($1)
       ON CONFLICT (telefone) DO NOTHING
       RETURNING *`,
      [telefone],
    );

    if (criados.length > 0) {
      cliente = criados[0] as Cliente;
    } else {
      // outra requisição criou o mesmo telefone entre o SELECT e o INSERT
      const { rows: existentes } = await pool.query(`SELECT * FROM clientes WHERE telefone = $1`, [
        telefone,
      ]);
      cliente = existentes[0] as Cliente;
    }
  }

  const atualizado = await sincronizarNomePerfilWhatsapp(cliente.id, nomePerfil);
  return atualizado ?? cliente;
}

// Cliente informado no painel: o telefone é normalizado para o formato do WhatsApp e o
// nome só é gravado se o cliente ainda não tiver um (nunca sobrescreve).
export async function buscarOuCriarClienteManual(
  telefoneDigitado: string,
  nome?: string | null,
): Promise<Cliente> {
  const telefone = normalizarTelefone(telefoneDigitado);

  if (!telefone) {
    throw new AppError('Telefone inválido. Use DDD + número, por exemplo (11) 99999-9999');
  }

  const cliente = await buscarOuCriarClientePorTelefone(telefone);
  const nomeLimpo = nome?.trim();

  if (nomeLimpo && !cliente.nome) {
    return atualizarNomeCliente(cliente.id, nomeLimpo.slice(0, TAMANHO_MAXIMO_NOME_CLIENTE));
  }

  return cliente;
}

export async function atualizarNomeCliente(id: number, nome: string): Promise<Cliente> {
  const { rows } = await pool.query(
    `UPDATE clientes
     SET nome = $1, nome_editado_manualmente = true
     WHERE id = $2
     RETURNING *`,
    [nome, id],
  );
  if (rows.length === 0) {
    throw new AppError('Cliente não encontrado', 404);
  }
  return rows[0] as Cliente;
}

export async function atualizarPreferenciaLembretes(
  telefone: string,
  aceita: boolean,
): Promise<void> {
  const variantes = variantesDoTelefone(telefone);
  await buscarOuCriarClientePorTelefone(telefone);
  await pool.query(
    `UPDATE clientes
     SET aceita_lembretes = $1
     WHERE telefone = ANY($2::text[])`,
    [aceita, variantes],
  );
}

export type OrdenacaoClientes = 'recentes' | 'nome' | 'agendamentos' | 'comparecimento';

export type ServicoEscolhido = {
  nome: string;
  total: number;
};

export type ClienteComEstatisticas = Cliente & {
  totalAgendamentos: number;
  agendamentosAtivos: number;
  concluidos: number;
  naoCompareceu: number;
  cancelados: number;
  taxaComparecimento: number | null;
  servicoMaisEscolhido: ServicoEscolhido | null;
  horarioPreferido: string | null;
  ultimoAgendamento: string | null;
  proximoAgendamento: string | null;
  totalGasto?: number;
};

export type ResumoGeralClientes = {
  totalClientes: number;
  clientesAtivos: number;
  clientesRecorrentes: number;
  aceitamLembretes: number;
  taxaComparecimentoGeral: number | null;
  servicoMaisEscolhido: ServicoEscolhido | null;
  horarioPreferido: string | null;
};

export type AgendamentoResumoCliente = {
  id: number;
  data_hora: string;
  status: string;
  duracao_minutos: number;
  observacoes: string | null;
  servico_nome: string;
  profissional_nome: string;
  preco?: string | null;
};

export type DetalheClienteComEstatisticas = ClienteComEstatisticas & {
  agendamentosRecentes: AgendamentoResumoCliente[];
};

const ORDENACAO_CLIENTES_SQL: Record<OrdenacaoClientes, string> = {
  recentes: 'COALESCE(st.ultimo_agendamento, c.criado_em) DESC, c.id DESC',
  nome: "LOWER(COALESCE(NULLIF(BTRIM(c.nome), ''), c.telefone)) ASC, c.id ASC",
  agendamentos:
    'COALESCE(st.total_agendamentos, 0) DESC, COALESCE(st.ultimo_agendamento, c.criado_em) DESC, c.id DESC',
  comparecimento:
    '(CASE WHEN COALESCE(st.concluidos, 0) + COALESCE(st.nao_compareceu, 0) > 0 THEN (st.concluidos::float / (st.concluidos + st.nao_compareceu)) ELSE -1 END) DESC, COALESCE(st.concluidos, 0) DESC, c.id DESC',
};

type LinhaClienteComStats = Cliente & {
  total_agendamentos: number;
  agendamentos_ativos: number;
  concluidos: number;
  nao_compareceu: number;
  cancelados: number;
  ultimo_agendamento: string | null;
  proximo_agendamento: string | null;
  total_gasto: string | number;
  servico_mais_escolhido_nome: string | null;
  servico_mais_escolhido_total: number | null;
  hora_preferida: number | null;
};

function mapearClienteComEstatisticas(
  row: LinhaClienteComStats,
  incluirReceita: boolean,
): ClienteComEstatisticas {
  const concluidos = row.concluidos ?? 0;
  const naoCompareceu = row.nao_compareceu ?? 0;
  const baseComparecimento = concluidos + naoCompareceu;

  const cliente: ClienteComEstatisticas = {
    id: row.id,
    telefone: row.telefone,
    nome: row.nome,
    nome_editado_manualmente: row.nome_editado_manualmente,
    aceita_lembretes: row.aceita_lembretes,
    criado_em: row.criado_em,
    totalAgendamentos: row.total_agendamentos ?? 0,
    agendamentosAtivos: row.agendamentos_ativos ?? 0,
    concluidos,
    naoCompareceu,
    cancelados: row.cancelados ?? 0,
    taxaComparecimento:
      baseComparecimento > 0 ? Math.round((concluidos / baseComparecimento) * 100) : null,
    servicoMaisEscolhido:
      row.servico_mais_escolhido_nome && row.servico_mais_escolhido_total
        ? { nome: row.servico_mais_escolhido_nome, total: row.servico_mais_escolhido_total }
        : null,
    horarioPreferido:
      row.hora_preferida !== null && row.hora_preferida !== undefined
        ? `${String(row.hora_preferida).padStart(2, '0')}h`
        : null,
    ultimoAgendamento: row.ultimo_agendamento ?? null,
    proximoAgendamento: row.proximo_agendamento ?? null,
  };

  if (incluirReceita) {
    cliente.totalGasto = Number(row.total_gasto ?? 0);
  }

  return cliente;
}

const CTE_ESTATISTICAS_POR_CLIENTE = `
  WITH stats_por_cliente AS (
    SELECT
      a.cliente_id,
      COUNT(*)::int AS total_agendamentos,
      COUNT(*) FILTER (WHERE a.status IN ('agendado', 'confirmado'))::int AS agendamentos_ativos,
      COUNT(*) FILTER (WHERE a.status = 'completo')::int AS concluidos,
      COUNT(*) FILTER (WHERE a.status = 'nao_compareceu')::int AS nao_compareceu,
      COUNT(*) FILTER (WHERE a.status = 'cancelado')::int AS cancelados,
      MAX(a.data_hora) AS ultimo_agendamento,
      MIN(a.data_hora) FILTER (
        WHERE a.status IN ('agendado', 'confirmado') AND a.data_hora >= NOW()
      ) AS proximo_agendamento,
      COALESCE(SUM(a.preco) FILTER (WHERE a.status = 'completo'), 0) AS total_gasto
    FROM agendamentos a
    GROUP BY a.cliente_id
  ),
  top_servico_por_cliente AS (
    SELECT DISTINCT ON (a.cliente_id)
      a.cliente_id,
      s.nome AS servico_nome,
      COUNT(*)::int AS total
    FROM agendamentos a
    JOIN servicos s ON s.id = a.servico_id
    WHERE a.status != 'cancelado'
    GROUP BY a.cliente_id, s.id, s.nome
    ORDER BY a.cliente_id, total DESC, s.nome ASC
  ),
  top_hora_por_cliente AS (
    SELECT DISTINCT ON (a.cliente_id)
      a.cliente_id,
      EXTRACT(HOUR FROM a.data_hora AT TIME ZONE 'America/Sao_Paulo')::int AS hora,
      COUNT(*)::int AS total
    FROM agendamentos a
    WHERE a.status != 'cancelado'
    GROUP BY a.cliente_id, hora
    ORDER BY a.cliente_id, total DESC, hora ASC
  )
`;

const SELECT_CLIENTE_COM_STATS = `
  SELECT
    c.*,
    COALESCE(st.total_agendamentos, 0)::int AS total_agendamentos,
    COALESCE(st.agendamentos_ativos, 0)::int AS agendamentos_ativos,
    COALESCE(st.concluidos, 0)::int AS concluidos,
    COALESCE(st.nao_compareceu, 0)::int AS nao_compareceu,
    COALESCE(st.cancelados, 0)::int AS cancelados,
    st.ultimo_agendamento,
    st.proximo_agendamento,
    COALESCE(st.total_gasto, 0) AS total_gasto,
    ts.servico_nome AS servico_mais_escolhido_nome,
    ts.total AS servico_mais_escolhido_total,
    th.hora AS hora_preferida
  FROM clientes c
  LEFT JOIN stats_por_cliente st ON st.cliente_id = c.id
  LEFT JOIN top_servico_por_cliente ts ON ts.cliente_id = c.id
  LEFT JOIN top_hora_por_cliente th ON th.cliente_id = c.id
`;

export async function listarClientesComEstatisticas(filtros?: {
  busca?: string;
  aceitaLembretes?: boolean;
  ordenar?: OrdenacaoClientes;
  incluirReceita?: boolean;
}): Promise<{ resumo: ResumoGeralClientes; clientes: ClienteComEstatisticas[] }> {
  const condicoes: string[] = [];
  const valores: unknown[] = [];

  if (filtros?.busca && filtros.busca.trim()) {
    const buscaEscapada = filtros.busca.trim().replace(/[%_\\]/g, '\\$&');
    valores.push(`%${buscaEscapada}%`);
    condicoes.push(
      `(c.nome ILIKE $${valores.length} ESCAPE '\\' OR c.telefone ILIKE $${valores.length} ESCAPE '\\')`,
    );
  }

  if (filtros?.aceitaLembretes !== undefined) {
    valores.push(filtros.aceitaLembretes);
    condicoes.push(`c.aceita_lembretes = $${valores.length}`);
  }

  const where = condicoes.length > 0 ? `WHERE ${condicoes.join(' AND ')}` : '';
  const ordenar = filtros?.ordenar ?? 'recentes';
  const orderBy = ORDENACAO_CLIENTES_SQL[ordenar] ?? ORDENACAO_CLIENTES_SQL.recentes;
  const incluirReceita = filtros?.incluirReceita === true;

  const [
    { rows: clienteRows },
    { rows: resumoRows },
    { rows: topServicoRows },
    { rows: topHoraRows },
  ] = await Promise.all([
    pool.query<LinhaClienteComStats>(
      `${CTE_ESTATISTICAS_POR_CLIENTE}
         ${SELECT_CLIENTE_COM_STATS}
         ${where}
         ORDER BY ${orderBy}`,
      valores,
    ),
    pool.query<{
      total_clientes: number;
      aceitam_lembretes: number;
      clientes_ativos: number;
      clientes_recorrentes: number;
      total_concluidos: number;
      total_faltas: number;
    }>(
      `SELECT
           COUNT(*)::int AS total_clientes,
           COUNT(*) FILTER (WHERE c.aceita_lembretes = true)::int AS aceitam_lembretes,
           COUNT(*) FILTER (WHERE COALESCE(st.agendamentos_ativos, 0) > 0)::int AS clientes_ativos,
           COUNT(*) FILTER (WHERE COALESCE(st.nao_cancelados, 0) >= 2)::int AS clientes_recorrentes,
           COALESCE(SUM(st.concluidos), 0)::int AS total_concluidos,
           COALESCE(SUM(st.nao_compareceu), 0)::int AS total_faltas
         FROM clientes c
         LEFT JOIN (
           SELECT
             cliente_id,
             COUNT(*) FILTER (WHERE status IN ('agendado', 'confirmado'))::int AS agendamentos_ativos,
             COUNT(*) FILTER (WHERE status != 'cancelado')::int AS nao_cancelados,
             COUNT(*) FILTER (WHERE status = 'completo')::int AS concluidos,
             COUNT(*) FILTER (WHERE status = 'nao_compareceu')::int AS nao_compareceu
           FROM agendamentos
           GROUP BY cliente_id
         ) st ON st.cliente_id = c.id`,
    ),
    pool.query<ServicoEscolhido>(
      `SELECT s.nome, COUNT(*)::int AS total
         FROM agendamentos a
         JOIN servicos s ON s.id = a.servico_id
         WHERE a.status != 'cancelado'
         GROUP BY s.id, s.nome
         ORDER BY total DESC, s.nome ASC
         LIMIT 1`,
    ),
    pool.query<{ hora: number; total: number }>(
      `SELECT
           EXTRACT(HOUR FROM a.data_hora AT TIME ZONE 'America/Sao_Paulo')::int AS hora,
           COUNT(*)::int AS total
         FROM agendamentos a
         WHERE a.status != 'cancelado'
         GROUP BY 1
         ORDER BY total DESC, hora ASC
         LIMIT 1`,
    ),
  ]);

  const resumoRow = resumoRows[0];
  const concluidosGeral = resumoRow?.total_concluidos ?? 0;
  const faltasGeral = resumoRow?.total_faltas ?? 0;
  const baseGeral = concluidosGeral + faltasGeral;

  const resumo: ResumoGeralClientes = {
    totalClientes: resumoRow?.total_clientes ?? 0,
    clientesAtivos: resumoRow?.clientes_ativos ?? 0,
    clientesRecorrentes: resumoRow?.clientes_recorrentes ?? 0,
    aceitamLembretes: resumoRow?.aceitam_lembretes ?? 0,
    taxaComparecimentoGeral: baseGeral > 0 ? Math.round((concluidosGeral / baseGeral) * 100) : null,
    servicoMaisEscolhido: topServicoRows[0] ?? null,
    horarioPreferido:
      topHoraRows[0] !== undefined ? `${String(topHoraRows[0].hora).padStart(2, '0')}h` : null,
  };

  return {
    resumo,
    clientes: clienteRows.map((row) => mapearClienteComEstatisticas(row, incluirReceita)),
  };
}

export async function obterDetalheClienteComEstatisticas(
  id: number,
  opcoes?: { incluirReceita?: boolean },
): Promise<DetalheClienteComEstatisticas> {
  const incluirReceita = opcoes?.incluirReceita === true;

  const [{ rows: clienteRows }, { rows: agendamentosRows }] = await Promise.all([
    pool.query<LinhaClienteComStats>(
      `${CTE_ESTATISTICAS_POR_CLIENTE}
       ${SELECT_CLIENTE_COM_STATS}
       WHERE c.id = $1`,
      [id],
    ),
    pool.query<AgendamentoResumoCliente>(
      `SELECT
         a.id,
         a.data_hora,
         a.status,
         a.duracao_minutos,
         a.observacoes,
         ${incluirReceita ? 'a.preco,' : ''}
         s.nome AS servico_nome,
         p.nome AS profissional_nome
       FROM agendamentos a
       JOIN servicos s ON s.id = a.servico_id
       JOIN profissionais p ON p.id = a.profissional_id
       WHERE a.cliente_id = $1
       ORDER BY a.data_hora DESC
       LIMIT 20`,
      [id],
    ),
  ]);

  if (clienteRows.length === 0) {
    throw new AppError('Cliente não encontrado', 404);
  }

  return {
    ...mapearClienteComEstatisticas(clienteRows[0], incluirReceita),
    agendamentosRecentes: agendamentosRows,
  };
}

export type ResultadoExclusaoClienteLGPD = {
  clienteId: number;
  agendamentosRemovidos: number;
  atendimentosRemovidos: number;
  conversasBotRemovidas: number;
};

// Remove todos os dados pessoais vinculados ao cliente em transação atômica
// serializada por telefone (LGPD Art. 18), preservando eventual conversa de
// outra variante legada do 9º dígito pertencente a outro registro de cliente.
export async function excluirDadosClienteLGPD(id: number): Promise<ResultadoExclusaoClienteLGPD> {
  const { rows: encontrados } = await pool.query<{ id: number; telefone: string }>(
    `SELECT id, telefone FROM clientes WHERE id = $1`,
    [id],
  );
  if (encontrados.length === 0) {
    throw new AppError('Cliente não encontrado', 404);
  }

  return comLockDeConversa(encontrados[0].telefone, () =>
    withTransaction(async (client) => {
      const { rows: travados } = await client.query<{ id: number; telefone: string }>(
        `SELECT id, telefone FROM clientes WHERE id = $1 FOR UPDATE`,
        [id],
      );
      if (travados.length === 0) {
        throw new AppError('Cliente não encontrado', 404);
      }

      const variantes = variantesDoTelefone(travados[0].telefone);

      const resAtendimentos = await client.query(
        `DELETE FROM conversas_atendimento WHERE cliente_id = $1`,
        [id],
      );
      const resAgendamentos = await client.query(`DELETE FROM agendamentos WHERE cliente_id = $1`, [
        id,
      ]);
      const resConversas = await client.query(
        `DELETE FROM conversas
         WHERE telefone = ANY($1::text[])
           AND NOT EXISTS (
             SELECT 1
             FROM clientes c
             WHERE c.id <> $2
               AND c.telefone = conversas.telefone
           )`,
        [variantes, id],
      );
      await client.query(`DELETE FROM clientes WHERE id = $1`, [id]);

      return {
        clienteId: id,
        agendamentosRemovidos: resAgendamentos.rowCount ?? 0,
        atendimentosRemovidos: resAtendimentos.rowCount ?? 0,
        conversasBotRemovidas: resConversas.rowCount ?? 0,
      };
    }),
  );
}
