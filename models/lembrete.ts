import { pool } from '@/infra/database';

export type AgendamentoElegivelLembrete = {
  id: number;
  data_hora: string;
  telefone: string;
  servico_nome: string;
};

export type AgendamentoLembreteAtual = AgendamentoElegivelLembrete & {
  status: string;
  lembrete_enviado: boolean;
  criado_em: string;
  aceita_lembretes: boolean;
};

export type FuncionarioElegivelResumo = {
  usuario_admin_id: number;
  profissional_id: number;
};

export type DadosResumoFuncionario = {
  usuario_admin_id: number;
  profissional_id: number;
  telefone_notificacao: string;
  profissional_nome: string;
  total_agendamentos: number;
};

export async function listarAgendamentosElegiveisLembrete(
  inicioDia: Date,
  fimDia: Date,
  antecedenciaMinimaCriacaoHoras = 6,
): Promise<AgendamentoElegivelLembrete[]> {
  const { rows } = await pool.query<AgendamentoElegivelLembrete>(
    `SELECT a.id, a.data_hora, c.telefone, s.nome AS servico_nome
     FROM agendamentos a
     JOIN clientes c ON c.id = a.cliente_id
     JOIN servicos s ON s.id = a.servico_id
     WHERE a.status IN ('agendado', 'confirmado')
       AND a.lembrete_enviado = false
       AND c.aceita_lembretes = true
       AND a.data_hora BETWEEN $1 AND $2
       AND a.data_hora > now() + interval '2 hours'
       AND a.data_hora - a.criado_em >= ($3::int * interval '1 hour')
       AND NOT EXISTS (
         SELECT 1
         FROM lembretes_enviados le
         WHERE le.agendamento_id = a.id
           AND le.tipo = 'lembrete_24h'
       )
     ORDER BY a.data_hora ASC, a.id ASC`,
    [inicioDia, fimDia, antecedenciaMinimaCriacaoHoras],
  );
  return rows;
}

export async function buscarAgendamentoParaLembrete(
  agendamentoId: number,
): Promise<AgendamentoLembreteAtual | null> {
  const { rows } = await pool.query<AgendamentoLembreteAtual>(
    `SELECT
       a.id,
       a.data_hora,
       a.status,
       a.lembrete_enviado,
       a.criado_em,
       c.telefone,
       c.aceita_lembretes,
       s.nome AS servico_nome
     FROM agendamentos a
     JOIN clientes c ON c.id = a.cliente_id
     JOIN servicos s ON s.id = a.servico_id
     WHERE a.id = $1`,
    [agendamentoId],
  );
  return rows[0] ?? null;
}

export async function reivindicarEnvioLembrete(
  agendamentoId: number,
  tipo = 'lembrete_24h',
): Promise<boolean> {
  const { rows } = await pool.query<{ id: number }>(
    `INSERT INTO lembretes_enviados (agendamento_id, tipo)
     VALUES ($1, $2)
     ON CONFLICT (agendamento_id, tipo) DO NOTHING
     RETURNING id`,
    [agendamentoId, tipo],
  );
  return rows.length > 0;
}

export async function concluirEnvioLembrete(
  agendamentoId: number,
  wamid: string | null,
  tipo = 'lembrete_24h',
): Promise<void> {
  await pool.query(
    `UPDATE agendamentos
     SET lembrete_enviado = true
     WHERE id = $1 AND lembrete_enviado = false`,
    [agendamentoId],
  );
  await pool.query(
    `UPDATE lembretes_enviados
     SET wamid = COALESCE($3, wamid)
     WHERE agendamento_id = $1 AND tipo = $2`,
    [agendamentoId, tipo, wamid],
  );
}

export async function liberarEnvioLembrete(
  agendamentoId: number,
  tipo = 'lembrete_24h',
): Promise<void> {
  await pool.query(
    `DELETE FROM lembretes_enviados
     WHERE agendamento_id = $1 AND tipo = $2 AND wamid IS NULL`,
    [agendamentoId, tipo],
  );
}

export async function contarLembretesEnviadosDesde(
  inicio: Date,
  tipo = 'lembrete_24h',
): Promise<number> {
  const { rows } = await pool.query<{ total: number }>(
    `SELECT COUNT(*)::int AS total
     FROM lembretes_enviados
     WHERE tipo = $2 AND criado_em >= $1`,
    [inicio, tipo],
  );
  return rows[0]?.total ?? 0;
}

export async function marcarLembreteEnviado(agendamentoId: number): Promise<void> {
  await pool.query(
    `UPDATE agendamentos
     SET lembrete_enviado = true
     WHERE id = $1
       AND lembrete_enviado = false`,
    [agendamentoId],
  );
}

export async function listarFuncionariosElegiveisResumoDiario(
  inicioHoje: Date,
  fimHoje: Date,
  dataReferenciaHoje: string,
): Promise<FuncionarioElegivelResumo[]> {
  const { rows } = await pool.query<FuncionarioElegivelResumo>(
    `SELECT
       u.id AS usuario_admin_id,
       u.profissional_id
     FROM usuarios_admin u
     JOIN profissionais p ON p.id = u.profissional_id
     JOIN agendamentos a
       ON a.profissional_id = u.profissional_id
      AND a.status IN ('agendado', 'confirmado')
      AND a.data_hora BETWEEN $1 AND $2
     LEFT JOIN resumos_diarios_funcionarios r
       ON r.usuario_admin_id = u.id
      AND r.data_referencia = $3
     WHERE u.ativo = true
       AND p.ativo = true
       AND u.profissional_id IS NOT NULL
       AND u.telefone_notificacao IS NOT NULL
       AND r.id IS NULL
     GROUP BY u.id, u.profissional_id
     HAVING COUNT(a.id) > 0
     ORDER BY u.id ASC`,
    [inicioHoje, fimHoje, dataReferenciaHoje],
  );
  return rows;
}

export async function buscarResumoAtualFuncionario(
  usuarioAdminId: number,
  inicioHoje: Date,
  fimHoje: Date,
  dataReferenciaHoje: string,
): Promise<DadosResumoFuncionario | null> {
  const { rows } = await pool.query<DadosResumoFuncionario>(
    `SELECT
       u.id AS usuario_admin_id,
       u.profissional_id,
       u.telefone_notificacao,
       p.nome AS profissional_nome,
       COUNT(a.id)::int AS total_agendamentos
     FROM usuarios_admin u
     JOIN profissionais p ON p.id = u.profissional_id
     LEFT JOIN agendamentos a
       ON a.profissional_id = u.profissional_id
      AND a.status IN ('agendado', 'confirmado')
      AND a.data_hora BETWEEN $1 AND $2
     LEFT JOIN resumos_diarios_funcionarios r
       ON r.usuario_admin_id = u.id
      AND r.data_referencia = $3
     WHERE u.id = $4
       AND u.ativo = true
       AND p.ativo = true
       AND u.profissional_id IS NOT NULL
       AND u.telefone_notificacao IS NOT NULL
       AND r.id IS NULL
     GROUP BY u.id, u.profissional_id, u.telefone_notificacao, p.nome`,
    [inicioHoje, fimHoje, dataReferenciaHoje, usuarioAdminId],
  );
  return rows[0] ?? null;
}

export async function registrarResumoDiarioEnviado(input: {
  usuarioAdminId: number;
  profissionalId: number;
  dataReferencia: string;
  totalAgendamentos: number;
}): Promise<void> {
  await pool.query(
    `INSERT INTO resumos_diarios_funcionarios
       (usuario_admin_id, profissional_id, data_referencia, total_agendamentos)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (usuario_admin_id, data_referencia) DO NOTHING`,
    [input.usuarioAdminId, input.profissionalId, input.dataReferencia, input.totalAgendamentos],
  );
}
