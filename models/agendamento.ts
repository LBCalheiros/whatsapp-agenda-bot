import { pool, withTransaction } from '@/infra/database';
import { AppError } from '@/infra/errors';
import { fimDoDiaBRT, inicioDoDiaBRT } from '@/infra/data';
import { buscarServicoPorId } from '@/models/servico';
import { obterProfissionalDisponivel, validarHorarioDisponivel } from '@/models/disponibilidade';
import {
  buscarAntecedenciaMinima,
  buscarProfissionalPorId,
  profissionalAtendeServico,
} from '@/models/profissional';
import { buscarOuCriarClienteManual } from '@/models/cliente';
import { comLockDeProfissional } from '@/infra/lockProfissional';
import { comLockDeAgendamento } from '@/infra/lockAgendamento';

type StatusAgendamento = 'agendado' | 'confirmado' | 'cancelado' | 'completo' | 'nao_compareceu';

type Agendamento = {
  id: number;
  cliente_id: number;
  profissional_id: number;
  servico_id: number;
  data_hora: string;
  status: StatusAgendamento;
  lembrete_enviado: boolean;
  observacoes: string | null;
  duracao_minutos: number;
  preco: string | null;
};

export const ANTECEDENCIA_MINIMA_HORAS = 2;
export const HORAS_MINIMAS_ALTERACAO_CLIENTE = 24;

export function dentroDoPrazoDeAlteracaoDoCliente(dataHora: Date): boolean {
  const horasAteAgendamento = (dataHora.getTime() - Date.now()) / (1000 * 60 * 60);
  return horasAteAgendamento >= HORAS_MINIMAS_ALTERACAO_CLIENTE;
}

export const DIAS_HISTORICO = 30;

const INDICE_CLIENTE_HORARIO = 'agendamentos_cliente_horario_ativo_unique';

function ehViolacaoDeUnicidade(error: unknown, constraint?: string): boolean {
  if (typeof error !== 'object' || error === null || !('code' in error) || error.code !== '23505') {
    return false;
  }
  if (!constraint) return true;
  return 'constraint' in error && error.constraint === constraint;
}

export async function criarAgendamento(input: {
  clienteId: number;
  profissionalId: number;
  servicoId: number;
  dataHora: Date;
}) {
  const { clienteId, profissionalId, servicoId, dataHora } = input;

  return comLockDeProfissional(profissionalId, async () => {
    const profissional = await buscarProfissionalPorId(profissionalId);

    if (!profissional.ativo) {
      throw new AppError('Esse profissional está desativado');
    }

    const atende = await profissionalAtendeServico(profissionalId, servicoId);

    if (!atende) {
      throw new AppError('Esse profissional não atende esse serviço');
    }

    const antecedenciaMinimaHoras = await buscarAntecedenciaMinima(profissionalId);

    const horasAteAgendamento = (dataHora.getTime() - Date.now()) / (1000 * 60 * 60);

    if (horasAteAgendamento < antecedenciaMinimaHoras) {
      throw new AppError(
        `Agendamentos precisam ser feitos com pelo menos ${antecedenciaMinimaHoras}h de antecedência`,
      );
    }

    const { rows: servicos } = await pool.query(
      `SELECT duracao_minutos, preco
       FROM servicos
       WHERE id = $1 AND ativo = true`,
      [servicoId],
    );

    if (servicos.length === 0) {
      throw new AppError('Serviço não encontrado ou inativo');
    }

    const duracaoMinutos = servicos[0].duracao_minutos;
    const preco = servicos[0].preco;

    await validarHorarioDisponivel(profissionalId, dataHora, duracaoMinutos);
    await validarConflitoDeHorarioCliente(clienteId, 0, dataHora, duracaoMinutos, true);

    try {
      const { rows } = await pool.query(
        `INSERT INTO agendamentos
         (cliente_id, profissional_id, servico_id, data_hora, duracao_minutos, preco)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING *`,
        [clienteId, profissionalId, servicoId, dataHora, duracaoMinutos, preco],
      );

      return rows[0] as Agendamento;
    } catch (error) {
      if (ehViolacaoDeUnicidade(error, INDICE_CLIENTE_HORARIO)) {
        throw new AppError('Você já possui um agendamento nesse horário', 409);
      }
      if (ehViolacaoDeUnicidade(error)) {
        throw new AppError('Esse horário acabou de ser ocupado, escolha outro');
      }

      throw error;
    }
  });
}

// Agendamento criado à mão por gerente ou funcionário, para um cliente identificado só pelo
// telefone (mesmo formato do que o bot grava). Como no reagendamento pelo painel, o
// funcionário decide: expediente, bloqueios e antecedência mínima não são conferidos. O que
// continua valendo é não sobrepor outro agendamento ativo do mesmo profissional.
export async function criarAgendamentoManual(input: {
  telefone: string;
  nomeCliente?: string | null;
  profissionalId: number;
  servicoId: number;
  dataHora: Date;
  observacoes?: string | null;
}) {
  const { telefone, nomeCliente, profissionalId, servicoId, dataHora } = input;
  const observacoes = input.observacoes?.trim() || null;

  if (Number.isNaN(dataHora.getTime())) {
    throw new AppError('Data e hora inválidas');
  }

  if (dataHora.getTime() <= Date.now()) {
    throw new AppError('O horário do agendamento precisa estar no futuro');
  }

  return comLockDeProfissional(profissionalId, async () => {
    const servico = await buscarServicoPorId(servicoId);

    if (!servico.ativo) {
      throw new AppError('Esse serviço está desativado');
    }

    const profissional = await buscarProfissionalPorId(profissionalId);

    if (!profissional.ativo) {
      throw new AppError('Esse profissional está desativado');
    }

    if (!(await profissionalAtendeServico(profissionalId, servicoId))) {
      throw new AppError('Esse profissional não atende esse serviço');
    }

    await validarConflitoDeHorario(profissionalId, 0, dataHora, servico.duracao_minutos);

    // só aqui, com tudo validado, para não deixar cliente órfão por causa de erro de regra
    const cliente = await buscarOuCriarClienteManual(telefone, nomeCliente);

    await validarConflitoDeHorarioCliente(cliente.id, 0, dataHora, servico.duracao_minutos, false);

    try {
      const { rows } = await pool.query(
        `INSERT INTO agendamentos
         (cliente_id, profissional_id, servico_id, data_hora, duracao_minutos, preco, observacoes)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         RETURNING *`,
        [
          cliente.id,
          profissionalId,
          servicoId,
          dataHora,
          servico.duracao_minutos,
          servico.preco,
          observacoes,
        ],
      );

      return rows[0] as Agendamento;
    } catch (error) {
      if (ehViolacaoDeUnicidade(error, INDICE_CLIENTE_HORARIO)) {
        throw new AppError('Esse cliente já possui um agendamento nesse horário', 409);
      }
      if (ehViolacaoDeUnicidade(error)) {
        throw new AppError('Já existe um agendamento nesse exato horário para esse profissional');
      }

      throw error;
    }
  });
}

export async function listarAgendamentos(filtros: {
  clienteId?: number;
  profissionalId?: number;
  servicoId?: number;
  buscaCliente?: string;
  dataInicio?: Date;
  dataFim?: Date;
  status?: string;
  apenasFuturos?: boolean;
  incluirAtivosPassados?: boolean;
  historico?: boolean;
  limite?: number;
  offset?: number;
}) {
  const condicoes: string[] = [];
  const valores: unknown[] = [];

  if (filtros.clienteId) {
    valores.push(filtros.clienteId);
    condicoes.push(`a.cliente_id = $${valores.length}`);
  }

  if (filtros.profissionalId) {
    valores.push(filtros.profissionalId);
    condicoes.push(`a.profissional_id = $${valores.length}`);
  }

  if (filtros.servicoId) {
    valores.push(filtros.servicoId);
    condicoes.push(`a.servico_id = $${valores.length}`);
  }

  if (filtros.buscaCliente) {
    const buscaEscapada = filtros.buscaCliente.replace(/[%_\\]/g, '\\$&');
    valores.push(`%${buscaEscapada}%`);
    condicoes.push(
      `(c.nome ILIKE $${valores.length} ESCAPE '\\' OR c.telefone ILIKE $${valores.length} ESCAPE '\\')`,
    );
  }

  if (filtros.status) {
    valores.push(filtros.status);
    condicoes.push(`a.status = $${valores.length}`);
  }

  if (filtros.apenasFuturos) {
    valores.push(new Date());
    const futuro = `(a.data_hora >= $${valores.length} AND a.status != 'cancelado')`;

    // agendamentos ativos cujo horário já passou continuam listados até alguém
    // marcá-los como concluído ou não compareceu
    condicoes.push(
      filtros.incluirAtivosPassados
        ? `(${futuro} OR a.status IN ('agendado', 'confirmado'))`
        : futuro,
    );
  }

  if (filtros.historico) {
    const agora = new Date();
    const limite = new Date(agora.getTime() - DIAS_HISTORICO * 24 * 60 * 60 * 1000);

    valores.push(limite, agora);

    const iLimite = valores.length - 1;
    const iAgora = valores.length;

    condicoes.push(`(
      (a.status IN ('completo', 'nao_compareceu') AND a.data_hora BETWEEN $${iLimite} AND $${iAgora})
      OR (a.status = 'cancelado' AND EXISTS (
        SELECT 1
        FROM historico_agendamentos h
        WHERE h.agendamento_id = a.id
          AND h.status_novo = 'cancelado'
          AND h.alterado_em BETWEEN $${iLimite} AND $${iAgora}
      ))
    )`);
  }

  if (filtros.dataInicio && filtros.dataFim) {
    const inicioDia = inicioDoDiaBRT(filtros.dataInicio);
    const fimDia = fimDoDiaBRT(filtros.dataFim);

    valores.push(inicioDia, fimDia);

    condicoes.push(`a.data_hora BETWEEN $${valores.length - 1} AND $${valores.length}`);
  }

  const where = condicoes.length > 0 ? `WHERE ${condicoes.join(' AND ')}` : '';

  const ordem = filtros.historico ? 'a.data_hora DESC' : 'a.data_hora ASC';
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
    `SELECT
       a.*,
       c.nome AS cliente_nome,
       c.telefone AS cliente_telefone,
       p.nome AS profissional_nome,
       s.nome AS servico_nome
     FROM agendamentos a
     JOIN clientes c ON c.id = a.cliente_id
     JOIN profissionais p ON p.id = a.profissional_id
     JOIN servicos s ON s.id = a.servico_id
     ${where}
     ORDER BY ${ordem}
     ${clausulaPaginacao}`,
    valores,
  );

  return rows;
}

export async function contarResumoAgendamentosFuturos(
  agora: Date,
  fimDeHoje: Date,
  fimDaSemana: Date,
): Promise<{ agendamentosHoje: number; agendamentosSemana: number }> {
  const { rows } = await pool.query<{
    agendamentos_hoje: number;
    agendamentos_semana: number;
  }>(
    `SELECT
       COUNT(*) FILTER (WHERE data_hora <= $2)::int AS agendamentos_hoje,
       COUNT(*) FILTER (WHERE data_hora <= $3)::int AS agendamentos_semana
     FROM agendamentos
     WHERE data_hora >= $1
       AND status != 'cancelado'`,
    [agora, fimDeHoje, fimDaSemana],
  );

  return {
    agendamentosHoje: rows[0]?.agendamentos_hoje ?? 0,
    agendamentosSemana: rows[0]?.agendamentos_semana ?? 0,
  };
}

export async function calcularReceita(filtros: { dataInicio?: Date; dataFim?: Date }) {
  const condicoes = [`a.status = 'completo'`];
  const valores: unknown[] = [];

  if (filtros.dataInicio && filtros.dataFim) {
    const inicioDia = inicioDoDiaBRT(filtros.dataInicio);
    const fimDia = fimDoDiaBRT(filtros.dataFim);

    valores.push(inicioDia, fimDia);

    condicoes.push(`a.data_hora BETWEEN $${valores.length - 1} AND $${valores.length}`);
  }

  const { rows } = await pool.query(
    `SELECT
       s.id AS servico_id,
       s.nome AS servico_nome,
       COUNT(*)::int AS quantidade,
       COALESCE(SUM(a.preco), 0) AS total,
       COUNT(*) FILTER (WHERE a.preco IS NULL)::int AS sem_preco
     FROM agendamentos a
     JOIN servicos s ON s.id = a.servico_id
     WHERE ${condicoes.join(' AND ')}
     GROUP BY s.id, s.nome
     ORDER BY total DESC`,
    valores,
  );

  const totalGeral = rows.reduce((soma, r) => soma + Number(r.total), 0);

  const quantidadeSemPreco = rows.reduce((soma, r) => soma + r.sem_preco, 0);

  return {
    totalGeral,
    quantidadeSemPreco,
    porServico: rows.map((r) => ({
      servicoId: r.servico_id,
      servicoNome: r.servico_nome,
      quantidade: r.quantidade,
      total: Number(r.total),
      quantidadeSemPreco: r.sem_preco,
    })),
  };
}

function validarTransicaoStatus(statusAtual: StatusAgendamento, statusNovo: StatusAgendamento) {
  const transicoesPermitidas: Record<StatusAgendamento, readonly StatusAgendamento[]> = {
    agendado: ['confirmado', 'cancelado', 'completo', 'nao_compareceu'],
    confirmado: ['cancelado', 'completo', 'nao_compareceu'],
    cancelado: [],
    completo: ['nao_compareceu'],
    nao_compareceu: ['completo'],
  };

  if (statusAtual === statusNovo) return;

  if (!transicoesPermitidas[statusAtual].includes(statusNovo)) {
    throw new AppError(
      `Não é possível alterar um agendamento de ${statusAtual} para ${statusNovo}`,
    );
  }
}

export async function buscarPorId(agendamentoId: number): Promise<Agendamento> {
  const { rows } = await pool.query(`SELECT * FROM agendamentos WHERE id = $1`, [agendamentoId]);

  if (rows.length === 0) {
    throw new AppError('Agendamento não encontrado', 404);
  }

  return rows[0];
}

export async function atualizarObservacoes(agendamentoId: number, observacoes: string | null) {
  const { rows } = await pool.query(
    `UPDATE agendamentos
     SET observacoes = $1
     WHERE id = $2
     RETURNING *`,
    [observacoes, agendamentoId],
  );

  if (rows.length === 0) {
    throw new AppError('Agendamento não encontrado', 404);
  }

  return rows[0] as Agendamento;
}

async function cancelarSemLock(agendamento: Agendamento): Promise<Agendamento> {
  validarTransicaoStatus(agendamento.status, 'cancelado');

  return withTransaction(async (client) => {
    const { rows } = await client.query(
      `UPDATE agendamentos
       SET status = 'cancelado'
       WHERE id = $1 AND status = $2
       RETURNING *`,
      [agendamento.id, agendamento.status],
    );

    if (rows.length === 0) {
      throw new AppError('Agendamento foi alterado por outra operação');
    }

    await registrarHistoricoNaTransacao(client, agendamento.id, agendamento.status, 'cancelado');

    return rows[0] as Agendamento;
  });
}

export async function cancelarAgendamento(agendamentoId: number) {
  return comLockDeAgendamento(agendamentoId, async () => {
    const agendamento = await buscarPorId(agendamentoId);

    if (agendamento.status === 'cancelado') {
      return agendamento;
    }

    return cancelarSemLock(agendamento);
  });
}

export async function cancelarComoCliente(agendamentoId: number) {
  return comLockDeAgendamento(agendamentoId, async () => {
    const agendamento = await buscarPorId(agendamentoId);

    if (agendamento.status === 'cancelado') {
      return agendamento;
    }

    if (!dentroDoPrazoDeAlteracaoDoCliente(new Date(agendamento.data_hora))) {
      throw new AppError('Cancelamento só é permitido até 24h antes do horário agendado');
    }

    return cancelarSemLock(agendamento);
  });
}

async function mudarStatusSemLock(
  agendamento: Agendamento,
  statusNovo: 'confirmado' | 'completo' | 'nao_compareceu',
): Promise<Agendamento> {
  if (agendamento.status === statusNovo) {
    return agendamento;
  }

  validarTransicaoStatus(agendamento.status, statusNovo);

  return withTransaction(async (client) => {
    const { rows } = await client.query(
      `UPDATE agendamentos
       SET status = $3
       WHERE id = $1 AND status = $2
       RETURNING *`,
      [agendamento.id, agendamento.status, statusNovo],
    );

    if (rows.length === 0) {
      throw new AppError('Agendamento foi alterado por outra operação');
    }

    await registrarHistoricoNaTransacao(client, agendamento.id, agendamento.status, statusNovo);

    return rows[0] as Agendamento;
  });
}

function exigirHorarioJaIniciado(agendamento: Agendamento, acao: string) {
  if (new Date(agendamento.data_hora).getTime() > Date.now()) {
    throw new AppError(`Só é possível ${acao} depois do horário agendado`);
  }
}

// confirmação feita pelo funcionário: a partir dela o serviço do agendamento não pode
// mais ser trocado
export async function marcarComoConfirmado(agendamentoId: number): Promise<Agendamento> {
  return comLockDeAgendamento(agendamentoId, async () => {
    const agendamento = await buscarPorId(agendamentoId);

    if (agendamento.status === 'confirmado') {
      return agendamento;
    }

    validarTransicaoStatus(agendamento.status, 'confirmado');

    return mudarStatusSemLock(agendamento, 'confirmado');
  });
}

// Troca o serviço de um agendamento ainda não confirmado. A duração e o preço do
// agendamento passam a ser os do novo serviço (são cópias gravadas no agendamento), e o
// horário continua o mesmo, então o novo serviço não pode invadir o próximo agendamento
// do profissional. Como no reagendamento feito pelo painel, a janela de disponibilidade
// não é conferida: o funcionário decide.
export async function alterarServicoDoAgendamento(
  agendamentoId: number,
  novoServicoId: number,
): Promise<Agendamento> {
  return comLockDeAgendamento(agendamentoId, async () => {
    const agendamento = await buscarPorId(agendamentoId);

    if (agendamento.status !== 'agendado') {
      throw new AppError('O serviço só pode ser alterado antes da confirmação do agendamento');
    }

    if (agendamento.servico_id === novoServicoId) {
      return agendamento;
    }

    return comLockDeProfissional(agendamento.profissional_id, async () => {
      const servico = await buscarServicoPorId(novoServicoId);

      if (!servico.ativo) {
        throw new AppError('Esse serviço está desativado');
      }

      if (!(await profissionalAtendeServico(agendamento.profissional_id, novoServicoId))) {
        throw new AppError('Esse profissional não atende esse serviço');
      }

      try {
        await validarConflitoDeHorario(
          agendamento.profissional_id,
          agendamentoId,
          new Date(agendamento.data_hora),
          servico.duracao_minutos,
        );
      } catch (error) {
        if (error instanceof AppError) {
          throw new AppError(
            'O novo serviço é mais longo e entra em conflito com outro agendamento do profissional',
          );
        }
        throw error;
      }

      return withTransaction(async (client) => {
        const { rows } = await client.query(
          `UPDATE agendamentos
           SET servico_id = $1, duracao_minutos = $2, preco = $3
           WHERE id = $4 AND status = 'agendado'
           RETURNING *`,
          [servico.id, servico.duracao_minutos, servico.preco, agendamentoId],
        );

        if (rows.length === 0) {
          throw new AppError('Agendamento foi alterado por outra operação');
        }

        await registrarHistoricoNaTransacao(
          client,
          agendamentoId,
          agendamento.status,
          agendamento.status,
        );

        return rows[0] as Agendamento;
      });
    });
  });
}

export async function marcarComoCompleto(agendamentoId: number): Promise<Agendamento> {
  return comLockDeAgendamento(agendamentoId, async () => {
    const agendamento = await buscarPorId(agendamentoId);

    if (agendamento.status === 'completo') {
      return agendamento;
    }

    validarTransicaoStatus(agendamento.status, 'completo');
    exigirHorarioJaIniciado(agendamento, 'concluir o agendamento');

    return mudarStatusSemLock(agendamento, 'completo');
  });
}

export async function marcarComoNaoCompareceu(agendamentoId: number): Promise<Agendamento> {
  return comLockDeAgendamento(agendamentoId, async () => {
    const agendamento = await buscarPorId(agendamentoId);

    if (agendamento.status === 'nao_compareceu') {
      return agendamento;
    }

    validarTransicaoStatus(agendamento.status, 'nao_compareceu');
    exigirHorarioJaIniciado(agendamento, 'marcar não comparecimento');

    return mudarStatusSemLock(agendamento, 'nao_compareceu');
  });
}

export async function reagendarAgendamento(agendamentoId: number, novaDataHora: Date) {
  return comLockDeAgendamento(agendamentoId, async () => {
    const agendamento = await buscarPorId(agendamentoId);

    if (!['agendado', 'confirmado'].includes(agendamento.status)) {
      throw new AppError('Só é possível reagendar agendamentos ativos');
    }

    if (!dentroDoPrazoDeAlteracaoDoCliente(new Date(agendamento.data_hora))) {
      throw new AppError('Remarcação só é permitida até 24h antes do horário agendado');
    }

    const duracaoMinutos = agendamento.duracao_minutos;

    const { rows: limites } = await pool.query(
      `SELECT MIN(p.antecedencia_minima_horas)::int AS minima
       FROM profissionais p
       JOIN profissional_servicos ps ON ps.profissional_id = p.id
       WHERE ps.servico_id = $1 AND p.ativo = true`,
      [agendamento.servico_id],
    );
    const menorAntecedencia = limites[0]?.minima;

    if (menorAntecedencia !== null && menorAntecedencia !== undefined) {
      const horasAteNovoAgendamento = (novaDataHora.getTime() - Date.now()) / (1000 * 60 * 60);

      if (horasAteNovoAgendamento < menorAntecedencia) {
        throw new AppError(
          `Reagendamentos precisam ser feitos com pelo menos ${menorAntecedencia}h de antecedência`,
        );
      }
    }

    const profissionalId = await obterProfissionalDisponivel(
      agendamento.servico_id,
      novaDataHora,
      duracaoMinutos,
      agendamentoId,
      agendamento.profissional_id,
    );

    return comLockDeProfissional(profissionalId, async () => {
      const atende = await profissionalAtendeServico(profissionalId, agendamento.servico_id);

      if (!atende) {
        throw new AppError('Esse profissional não atende esse serviço');
      }

      const antecedenciaMinimaHoras = await buscarAntecedenciaMinima(profissionalId);

      const horasAteNovoAgendamento = (novaDataHora.getTime() - Date.now()) / (1000 * 60 * 60);

      if (horasAteNovoAgendamento < antecedenciaMinimaHoras) {
        throw new AppError(
          `Reagendamentos precisam ser feitos com pelo menos ${antecedenciaMinimaHoras}h de antecedência`,
        );
      }

      await validarHorarioDisponivel(profissionalId, novaDataHora, duracaoMinutos, agendamentoId);

      return withTransaction(async (client) => {
        try {
          const { rows } = await client.query(
            `UPDATE agendamentos
             SET data_hora = $1,
                 profissional_id = $2,
                 lembrete_enviado = false
             WHERE id = $3 AND status = $4
             RETURNING *`,
            [novaDataHora, profissionalId, agendamentoId, agendamento.status],
          );

          if (rows.length === 0) {
            throw new AppError('Agendamento foi alterado por outra operação');
          }
        } catch (error) {
          if (ehViolacaoDeUnicidade(error, INDICE_CLIENTE_HORARIO)) {
            throw new AppError('Você já possui outro agendamento nesse horário', 409);
          }
          if (ehViolacaoDeUnicidade(error)) {
            throw new AppError(
              'Já existe um agendamento nesse exato horário para esse profissional',
            );
          }
          throw error;
        }

        await registrarHistoricoNaTransacao(
          client,
          agendamentoId,
          agendamento.status,
          agendamento.status,
          agendamento.data_hora,
        );

        return true;
      });
    });
  });
}

async function validarConflitoDeHorario(
  profissionalId: number,
  agendamentoId: number,
  novaDataHora: Date,
  duracaoMinutos: number,
) {
  const { rows } = await pool.query(
    `SELECT 1
     FROM agendamentos a
     WHERE a.profissional_id = $1
       AND a.id <> $2
       AND a.status IN ('agendado', 'confirmado')
       AND a.data_hora <
           $3::timestamptz + make_interval(mins => $4::integer)
       AND a.data_hora +
           make_interval(mins => a.duracao_minutos) > $3::timestamptz
     LIMIT 1`,
    [profissionalId, agendamentoId, novaDataHora, duracaoMinutos],
  );

  if (rows.length > 0) {
    throw new AppError('Esse horário entra em conflito com outro agendamento do profissional');
  }
}

async function validarConflitoDeHorarioCliente(
  clienteId: number,
  agendamentoId: number,
  novaDataHora: Date,
  duracaoMinutos: number,
  ehCliente: boolean,
) {
  const { rows } = await pool.query(
    `SELECT 1
     FROM agendamentos a
     WHERE a.cliente_id = $1
       AND a.id <> $2
       AND a.status IN ('agendado', 'confirmado')
       AND a.data_hora <
           $3::timestamptz + make_interval(mins => $4::integer)
       AND a.data_hora +
           make_interval(mins => a.duracao_minutos) > $3::timestamptz
     LIMIT 1`,
    [clienteId, agendamentoId, novaDataHora, duracaoMinutos],
  );

  if (rows.length > 0) {
    throw new AppError(
      ehCliente
        ? 'Você já possui um agendamento nesse horário'
        : 'Esse cliente já possui um agendamento nesse horário',
      409,
    );
  }
}

export async function reagendarComoAdmin(agendamentoId: number, novaDataHora: Date) {
  if (Number.isNaN(novaDataHora.getTime())) {
    throw new AppError('Data e hora inválidas');
  }

  if (novaDataHora.getTime() <= Date.now()) {
    throw new AppError('O horário do agendamento precisa estar no futuro');
  }

  return comLockDeAgendamento(agendamentoId, async () => {
    const agendamento = await buscarPorId(agendamentoId);

    if (!['agendado', 'confirmado'].includes(agendamento.status)) {
      throw new AppError('Só é possível reagendar agendamentos ativos');
    }

    return comLockDeProfissional(agendamento.profissional_id, async () => {
      await validarConflitoDeHorario(
        agendamento.profissional_id,
        agendamentoId,
        novaDataHora,
        agendamento.duracao_minutos,
      );
      await validarConflitoDeHorarioCliente(
        agendamento.cliente_id,
        agendamentoId,
        novaDataHora,
        agendamento.duracao_minutos,
        false,
      );

      return withTransaction(async (client) => {
        try {
          const { rows } = await client.query(
            `UPDATE agendamentos
             SET data_hora = $1,
                 lembrete_enviado = false
             WHERE id = $2 AND status = $3
             RETURNING *`,
            [novaDataHora, agendamentoId, agendamento.status],
          );

          if (rows.length === 0) {
            throw new AppError('Agendamento foi alterado por outra operação');
          }
        } catch (error) {
          if (ehViolacaoDeUnicidade(error, INDICE_CLIENTE_HORARIO)) {
            throw new AppError('Esse cliente já possui outro agendamento nesse horário', 409);
          }
          if (ehViolacaoDeUnicidade(error)) {
            throw new AppError(
              'Já existe um agendamento nesse exato horário para esse profissional',
            );
          }
          throw error;
        }

        await registrarHistoricoNaTransacao(
          client,
          agendamentoId,
          agendamento.status,
          agendamento.status,
          agendamento.data_hora,
        );
      });
    });
  });
}

async function registrarHistoricoNaTransacao(
  client: import('pg').PoolClient,
  agendamentoId: number,
  statusAnterior: StatusAgendamento,
  statusNovo: StatusAgendamento,
  dataHoraAnterior?: string,
) {
  await client.query(
    `INSERT INTO historico_agendamentos
       (agendamento_id, status_anterior, status_novo, data_hora_anterior)
     VALUES ($1, $2, $3, $4)`,
    [agendamentoId, statusAnterior, statusNovo, dataHoraAnterior ?? null],
  );
}

// Agendamentos que já saíram da janela do Histórico (últimos DIAS_HISTORICO dias), com a
// mesma regra da listagem: concluído e não compareceu contam pela data do atendimento;
// cancelado conta pela data do cancelamento. Agendado e confirmado nunca entram, mesmo
// antigos, porque ainda precisam ser concluídos ou marcados como não compareceu.
const CONDICAO_AGENDAMENTO_ANTIGO = `(
  (a.status IN ('completo', 'nao_compareceu') AND a.data_hora < $1)
  OR (a.status = 'cancelado' AND NOT EXISTS (
    SELECT 1
    FROM historico_agendamentos h
    WHERE h.agendamento_id = a.id
      AND h.status_novo = 'cancelado'
      AND h.alterado_em >= $1
  ))
)`;

function limiteDoHistorico(): Date {
  return new Date(Date.now() - DIAS_HISTORICO * 24 * 60 * 60 * 1000);
}

export async function contarAgendamentosAntigos(): Promise<{ total: number; limite: Date }> {
  const limite = limiteDoHistorico();

  const { rows } = await pool.query(
    `SELECT COUNT(*)::int AS total FROM agendamentos a WHERE ${CONDICAO_AGENDAMENTO_ANTIGO}`,
    [limite],
  );

  return { total: rows[0].total, limite };
}

// Apaga de vez, e o histórico de status de cada um sai junto (cascade). A receita desses
// períodos deixa de existir, porque ela é calculada em cima dos agendamentos concluídos.
export async function limparAgendamentosAntigos(): Promise<{ removidos: number; limite: Date }> {
  const limite = limiteDoHistorico();

  const { rowCount } = await pool.query(
    `DELETE FROM agendamentos a WHERE ${CONDICAO_AGENDAMENTO_ANTIGO}`,
    [limite],
  );

  return { removidos: rowCount ?? 0, limite };
}
