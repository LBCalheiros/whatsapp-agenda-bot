import { pool, withTransaction } from '@/infra/database';
import { AppError } from '@/infra/errors';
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
import { variantesDoTelefone } from '@/infra/telefone';
import type { MeioPagamento } from '@/lib/pagamento';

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
  intervalo_minutos: number;
  preco: string | null;
  meio_pagamento: MeioPagamento | null;
};

export const ANTECEDENCIA_MINIMA_HORAS = 2;
export const HORAS_MINIMAS_ALTERACAO_CLIENTE = 24;
export const LIMITE_AGENDAMENTOS_ATIVOS_CLIENTE_PADRAO = 3;
export const LIMITE_OPERACOES_AGENDAMENTO_24H_PADRAO = 5;

function lerLimitePositivoEnv(nome: string, padrao: number): number {
  const bruto = process.env[nome];
  if (!bruto) return padrao;
  const parsed = Number(bruto);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : padrao;
}

export async function validarLimitesAntiSpamCliente(
  clienteId: number,
  operacao: 'criar' | 'remarcar',
): Promise<void> {
  const { rows: clientes } = await pool.query<{ telefone: string }>(
    `SELECT telefone FROM clientes WHERE id = $1`,
    [clienteId],
  );
  const telefone = clientes[0]?.telefone;
  if (!telefone) return;

  const variantes = variantesDoTelefone(telefone);
  const limiteAtivos = lerLimitePositivoEnv(
    'LIMITE_AGENDAMENTOS_ATIVOS_CLIENTE',
    LIMITE_AGENDAMENTOS_ATIVOS_CLIENTE_PADRAO,
  );
  const limite24h = lerLimitePositivoEnv(
    'LIMITE_OPERACOES_AGENDAMENTO_24H',
    LIMITE_OPERACOES_AGENDAMENTO_24H_PADRAO,
  );

  if (operacao === 'criar') {
    const { rows: ativos } = await pool.query<{ total: number }>(
      `SELECT COUNT(*)::int AS total
       FROM agendamentos a
       JOIN clientes c ON c.id = a.cliente_id
       WHERE c.telefone = ANY($1::text[])
         AND a.status IN ('agendado', 'confirmado')
         AND a.data_hora >= now()`,
      [variantes],
    );
    if ((ativos[0]?.total ?? 0) >= limiteAtivos) {
      throw new AppError(
        `Você já atingiu o limite de ${limiteAtivos} agendamentos ativos. Para marcar um novo horário, remarque ou cancele um agendamento em "Ver agendamentos", ou fale com um atendente.`,
        429,
      );
    }
  }

  const { rows: operacoes } = await pool.query<{ total: number }>(
    `SELECT (
       (SELECT COUNT(*)::int
        FROM agendamentos a
        JOIN clientes c ON c.id = a.cliente_id
        WHERE c.telefone = ANY($1::text[])
          AND a.criado_em >= now() - interval '24 hours')
       +
       (SELECT COUNT(*)::int
        FROM historico_agendamentos h
        JOIN agendamentos a ON a.id = h.agendamento_id
        JOIN clientes c ON c.id = a.cliente_id
        WHERE c.telefone = ANY($1::text[])
          AND h.data_hora_anterior IS NOT NULL
          AND h.alterado_em >= now() - interval '24 hours')
     )::int AS total`,
    [variantes],
  );

  if ((operacoes[0]?.total ?? 0) >= limite24h) {
    throw new AppError(
      'Você atingiu o limite de agendamentos e reagendamentos nas últimas 24h. Para ajustar seus horários, fale com um atendente.',
      429,
    );
  }
}

export function dentroDoPrazoDeAlteracaoDoCliente(dataHora: Date): boolean {
  const horasAteAgendamento = (dataHora.getTime() - Date.now()) / (1000 * 60 * 60);
  return horasAteAgendamento >= HORAS_MINIMAS_ALTERACAO_CLIENTE;
}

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
  validarLimitesCliente?: boolean;
}) {
  const { clienteId, profissionalId, servicoId, dataHora, validarLimitesCliente } = input;

  return comLockDeProfissional(profissionalId, async () => {
    if (validarLimitesCliente) {
      await validarLimitesAntiSpamCliente(clienteId, 'criar');
    }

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
      `SELECT duracao_minutos, intervalo_minutos, preco
       FROM servicos
       WHERE id = $1 AND ativo = true`,
      [servicoId],
    );

    if (servicos.length === 0) {
      throw new AppError('Serviço não encontrado ou inativo');
    }

    const duracaoMinutos = servicos[0].duracao_minutos;
    const intervaloMinutos = servicos[0].intervalo_minutos ?? 0;
    const preco = servicos[0].preco;

    await validarHorarioDisponivel(
      profissionalId,
      dataHora,
      duracaoMinutos,
      undefined,
      intervaloMinutos,
    );
    await validarConflitoDeHorarioCliente(clienteId, 0, dataHora, duracaoMinutos, true);

    try {
      const { rows } = await pool.query(
        `INSERT INTO agendamentos
         (cliente_id, profissional_id, servico_id, data_hora, duracao_minutos, intervalo_minutos, preco)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         RETURNING *`,
        [clienteId, profissionalId, servicoId, dataHora, duracaoMinutos, intervaloMinutos, preco],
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
// continua valendo é não sobrepor outro agendamento ativo do mesmo profissional. Horários no
// passado são permitidos e gravados diretamente como 'completo' (entrando no histórico e nos
// rendimentos imediatamente).
export async function criarAgendamentoManual(input: {
  telefone: string;
  nomeCliente?: string | null;
  profissionalId: number;
  servicoId: number;
  dataHora: Date;
  observacoes?: string | null;
  ignorarIntervalo?: boolean;
  meioPagamento?: MeioPagamento | null;
}) {
  const { telefone, nomeCliente, profissionalId, servicoId, dataHora } = input;
  const observacoes = input.observacoes?.trim() || null;
  const ignorarIntervalo = Boolean(input.ignorarIntervalo);

  if (Number.isNaN(dataHora.getTime())) {
    throw new AppError('Data e hora inválidas');
  }

  const ehNoPassado = dataHora.getTime() <= Date.now();
  const statusInicial: StatusAgendamento = ehNoPassado ? 'completo' : 'agendado';
  const meioPagamento = ehNoPassado ? (input.meioPagamento ?? null) : null;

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

    await validarConflitoDeHorario(
      profissionalId,
      0,
      dataHora,
      servico.duracao_minutos,
      servico.intervalo_minutos ?? 0,
      ignorarIntervalo,
    );

    // só aqui, com tudo validado, para não deixar cliente órfão por causa de erro de regra
    const cliente = await buscarOuCriarClienteManual(telefone, nomeCliente);

    await validarConflitoDeHorarioCliente(cliente.id, 0, dataHora, servico.duracao_minutos, false);

    try {
      const { rows } = await pool.query(
        `INSERT INTO agendamentos
         (cliente_id, profissional_id, servico_id, data_hora, status, duracao_minutos, intervalo_minutos, preco, observacoes, meio_pagamento)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
         RETURNING *`,
        [
          cliente.id,
          profissionalId,
          servicoId,
          dataHora,
          statusInicial,
          servico.duracao_minutos,
          servico.intervalo_minutos ?? 0,
          servico.preco,
          observacoes,
          meioPagamento,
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

export {
  DIAS_HISTORICO,
  listarAgendamentos,
  listarAgendamentosEmDiasBloqueados,
  listarAgendamentosParaPlanilha,
  contarResumoAgendamentosFuturos,
  obterEstatisticasDashboard,
  calcularReceita,
  type AgendamentoEmBloqueio,
  type AgendamentoParaPlanilha,
} from '@/models/agendamento/consultas';
export {
  contarAgendamentosAntigos,
  excluirAgendamento,
  limparAgendamentosAntigos,
} from '@/models/agendamento/retencao';
export {
  avaliarAvisosAgendamentosFuturos,
  listarAvisosDashboard,
  type AgendamentoParaAviso,
  type AvisoAgendamentoFuturo,
  type BloqueioParaAviso,
  type LinkAviso,
  type RegraParaAviso,
  type SeveridadeAviso,
  type TipoAvisoAgendamento,
} from '@/models/agendamento/avisos';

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
  opcoes?: { meioPagamento?: MeioPagamento | null; limparMeioPagamento?: boolean },
): Promise<Agendamento> {
  if (agendamento.status === statusNovo) {
    return agendamento;
  }

  validarTransicaoStatus(agendamento.status, statusNovo);

  return withTransaction(async (client) => {
    const query = opcoes?.limparMeioPagamento
      ? {
          text: `UPDATE agendamentos
                 SET status = $3, meio_pagamento = NULL
                 WHERE id = $1 AND status = $2
                 RETURNING *`,
          values: [agendamento.id, agendamento.status, statusNovo],
        }
      : opcoes?.meioPagamento !== undefined
        ? {
            text: `UPDATE agendamentos
                   SET status = $3, meio_pagamento = $4
                   WHERE id = $1 AND status = $2
                   RETURNING *`,
            values: [agendamento.id, agendamento.status, statusNovo, opcoes.meioPagamento],
          }
        : {
            text: `UPDATE agendamentos
                   SET status = $3
                   WHERE id = $1 AND status = $2
                   RETURNING *`,
            values: [agendamento.id, agendamento.status, statusNovo],
          };

    const { rows } = await client.query(query.text, query.values);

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
          servico.intervalo_minutos ?? 0,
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
           SET servico_id = $1, duracao_minutos = $2, intervalo_minutos = $3, preco = $4
           WHERE id = $5 AND status = 'agendado'
           RETURNING *`,
          [
            servico.id,
            servico.duracao_minutos,
            servico.intervalo_minutos ?? 0,
            servico.preco,
            agendamentoId,
          ],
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

export async function marcarComoCompleto(
  agendamentoId: number,
  meioPagamento?: MeioPagamento | null,
): Promise<Agendamento> {
  return comLockDeAgendamento(agendamentoId, async () => {
    const agendamento = await buscarPorId(agendamentoId);

    if (agendamento.status === 'completo') {
      if (meioPagamento !== undefined && agendamento.meio_pagamento !== meioPagamento) {
        return withTransaction(async (client) => {
          const { rows } = await client.query(
            `UPDATE agendamentos
             SET meio_pagamento = $1
             WHERE id = $2 AND status = 'completo'
             RETURNING *`,
            [meioPagamento, agendamentoId],
          );

          if (rows.length === 0) {
            throw new AppError('Agendamento foi alterado por outra operação');
          }

          return rows[0] as Agendamento;
        });
      }

      return agendamento;
    }

    validarTransicaoStatus(agendamento.status, 'completo');
    exigirHorarioJaIniciado(agendamento, 'concluir o agendamento');

    return mudarStatusSemLock(agendamento, 'completo', {
      meioPagamento: meioPagamento ?? null,
    });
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

    return mudarStatusSemLock(agendamento, 'nao_compareceu', {
      limparMeioPagamento: true,
    });
  });
}

export async function reagendarAgendamento(
  agendamentoId: number,
  novaDataHora: Date,
  opcoes?: { validarLimitesCliente?: boolean },
) {
  return comLockDeAgendamento(agendamentoId, async () => {
    const agendamento = await buscarPorId(agendamentoId);

    if (!['agendado', 'confirmado'].includes(agendamento.status)) {
      throw new AppError('Só é possível reagendar agendamentos ativos');
    }

    if (!dentroDoPrazoDeAlteracaoDoCliente(new Date(agendamento.data_hora))) {
      throw new AppError('Reagendamento só é permitido até 24h antes do horário agendado');
    }

    if (opcoes?.validarLimitesCliente) {
      await validarLimitesAntiSpamCliente(agendamento.cliente_id, 'remarcar');
    }

    const duracaoMinutos = agendamento.duracao_minutos;
    const intervaloMinutos = await obterIntervaloAtualServico(
      agendamento.servico_id,
      agendamento.intervalo_minutos ?? 0,
    );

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

      await validarHorarioDisponivel(
        profissionalId,
        novaDataHora,
        duracaoMinutos,
        agendamentoId,
        intervaloMinutos,
      );
      await validarConflitoDeHorarioCliente(
        agendamento.cliente_id,
        agendamentoId,
        novaDataHora,
        duracaoMinutos,
        true,
      );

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

        await client.query(
          `DELETE FROM lembretes_enviados WHERE agendamento_id = $1 AND tipo = 'lembrete_24h'`,
          [agendamentoId],
        );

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

async function obterIntervaloAtualServico(servicoId: number, fallback: number): Promise<number> {
  const { rows } = await pool.query<{ intervalo_minutos: number }>(
    `SELECT intervalo_minutos FROM servicos WHERE id = $1`,
    [servicoId],
  );
  return rows[0]?.intervalo_minutos ?? fallback;
}

async function validarConflitoDeHorario(
  profissionalId: number,
  agendamentoId: number,
  novaDataHora: Date,
  duracaoMinutos: number,
  intervaloMinutos = 0,
  ignorarIntervalo = false,
) {
  const { rows } = ignorarIntervalo
    ? await pool.query(
        `SELECT 1
         FROM agendamentos a
         WHERE a.profissional_id = $1
           AND a.id <> $2
           AND a.status IN ('agendado', 'confirmado')
           AND a.data_hora < $3::timestamptz + make_interval(mins => $4::integer)
           AND a.data_hora + make_interval(mins => a.duracao_minutos) > $3::timestamptz
         LIMIT 1`,
        [profissionalId, agendamentoId, novaDataHora, duracaoMinutos],
      )
    : await pool.query(
        `SELECT 1
         FROM agendamentos a
         JOIN servicos s ON s.id = a.servico_id
         WHERE a.profissional_id = $1
           AND a.id <> $2
           AND a.status IN ('agendado', 'confirmado')
           AND a.data_hora <
               $3::timestamptz + make_interval(mins => ($4::integer + GREATEST(COALESCE(s.intervalo_minutos, a.intervalo_minutos, 0), $5::integer)))
           AND a.data_hora +
               make_interval(mins => (a.duracao_minutos + GREATEST(COALESCE(s.intervalo_minutos, a.intervalo_minutos, 0), $5::integer))) > $3::timestamptz
         LIMIT 1`,
        [profissionalId, agendamentoId, novaDataHora, duracaoMinutos, intervaloMinutos],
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
      const intervaloMinutos = await obterIntervaloAtualServico(
        agendamento.servico_id,
        agendamento.intervalo_minutos ?? 0,
      );
      await validarConflitoDeHorario(
        agendamento.profissional_id,
        agendamentoId,
        novaDataHora,
        agendamento.duracao_minutos,
        intervaloMinutos,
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

        await client.query(
          `DELETE FROM lembretes_enviados WHERE agendamento_id = $1 AND tipo = 'lembrete_24h'`,
          [agendamentoId],
        );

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
