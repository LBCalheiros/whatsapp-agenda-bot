import { logger } from '@/infra/logger';
import { pool } from '@/infra/database';
import { enviarMensagemTemplate, enviarMensagemTemplateComBotoes } from '@/infra/whatsapp';
import {
  formatarDataDDMMYYYY,
  formatarDataHora,
  formatarDataYYYYMMDD,
  inicioDoDiaBRT,
  fimDoDiaBRT,
} from '@/infra/data';
import { comLockDeAgendamento } from '@/infra/lockAgendamento';
import { comLockDeProfissional } from '@/infra/lockProfissional';
import { compararSegredoSeguro } from '@/infra/seguranca';
import { limparMensagensAntigas } from '@/infra/idempotenciaWebhook';
import { limparTentativasLoginExpiradas } from '@/infra/rateLimitLogin';
import { limparTokensRecuperacaoExpirados } from '@/models/recuperacaoSenha';

export const maxDuration = 60;
const CONCORRENCIA_CRON = process.env.NODE_ENV === 'test' ? 1 : 5;

async function processarEmLotes<T>(
  itens: T[],
  tamanhoLote: number,
  fn: (item: T) => Promise<void>,
): Promise<void> {
  for (let i = 0; i < itens.length; i += tamanhoLote) {
    const lote = itens.slice(i, i + tamanhoLote);
    await Promise.allSettled(lote.map((item) => fn(item)));
  }
}

const NOME_TEMPLATE_LEMBRETE = 'lembrete_agendamento_24h';
const NOME_TEMPLATE_RESUMO_DIARIO = 'resumo_agendamentos_dia';
const IDIOMA_TEMPLATE = 'pt_BR';

export async function GET(request: Request) {
  const cronSecret = process.env.CRON_SECRET;
  const authHeader = request.headers.get('authorization');
  const tokenRecebido = authHeader?.startsWith('Bearer ')
    ? authHeader.slice('Bearer '.length)
    : null;
  if (!compararSegredoSeguro(tokenRecebido, cronSecret)) {
    return Response.json({ error: 'Não autorizado' }, { status: 401 });
  }

  const amanha = new Date(Date.now() + 24 * 60 * 60 * 1000);
  // limites do dia em horário de Brasília, não do servidor (que pode estar em UTC)
  const inicioDia = inicioDoDiaBRT(amanha);
  const fimDia = fimDoDiaBRT(amanha);

  let agendamentos: Array<{
    id: number;
    data_hora: string;
    telefone: string;
    servico_nome: string;
  }>;
  try {
    const resultado = await pool.query(
      `SELECT a.id, a.data_hora, c.telefone, s.nome AS servico_nome
       FROM agendamentos a
       JOIN clientes c ON c.id = a.cliente_id
       JOIN servicos s ON s.id = a.servico_id
       WHERE a.status IN ('agendado', 'confirmado')
         AND a.lembrete_enviado = false
         AND a.data_hora BETWEEN $1 AND $2
       ORDER BY a.data_hora ASC, a.id ASC`,
      [inicioDia, fimDia],
    );
    agendamentos = resultado.rows;
  } catch (error) {
    logger.error({ error }, 'Falha ao consultar agendamentos elegíveis no cron de lembretes');
    return Response.json({ ok: false, error: 'Erro interno' }, { status: 500 });
  }

  let enviados = 0;
  let falhas = 0;

  await processarEmLotes(agendamentos, CONCORRENCIA_CRON, async (agendamento) => {
    try {
      await comLockDeAgendamento(agendamento.id, async () => {
        const { rows } = await pool.query(
          `SELECT
           a.id,
           a.data_hora,
           a.status,
           a.lembrete_enviado,
           c.telefone,
           s.nome AS servico_nome
         FROM agendamentos a
         JOIN clientes c ON c.id = a.cliente_id
         JOIN servicos s ON s.id = a.servico_id
         WHERE a.id = $1`,
          [agendamento.id],
        );

        const atual = rows[0];
        const dataHoraAtual = atual ? new Date(atual.data_hora) : null;
        const elegivel =
          atual &&
          !atual.lembrete_enviado &&
          (atual.status === 'agendado' || atual.status === 'confirmado') &&
          dataHoraAtual !== null &&
          dataHoraAtual >= inicioDia &&
          dataHoraAtual <= fimDia;

        if (!elegivel) {
          return;
        }

        const respostaMeta = await enviarMensagemTemplateComBotoes({
          telefone: atual.telefone,
          nomeTemplate: NOME_TEMPLATE_LEMBRETE,
          idiomaCodigo: IDIOMA_TEMPLATE,
          parametrosCorpo: [formatarDataHora(new Date(atual.data_hora)), atual.servico_nome],
          payloadsBotoes: [`lembrete_confirmar_${atual.id}`, `lembrete_nao_comparecer_${atual.id}`],
        });

        const wamid = respostaMeta?.messages?.[0]?.id;

        try {
          await pool.query(
            `UPDATE agendamentos
           SET lembrete_enviado = true
           WHERE id = $1
             AND lembrete_enviado = false`,
            [atual.id],
          );
        } catch (erroUpdate) {
          logger.error(
            { agendamentoId: atual.id, wamid, error: erroUpdate },
            'Lembrete enviado pela Meta, mas falhou ao marcar lembrete_enviado no banco',
          );
          throw erroUpdate;
        }

        logger.info({ agendamentoId: atual.id, wamid }, 'Lembrete de 24h enviado');
        enviados++;
      });
    } catch (error) {
      logger.error({ agendamentoId: agendamento.id, error }, 'Falha ao enviar lembrete de 24h');

      falhas++;
    }
  });

  const resumoFuncionarios = await enviarResumosDiariosFuncionarios();

  let mensagensAntigasRemovidas = 0;
  try {
    mensagensAntigasRemovidas = await limparMensagensAntigas(30);
    if (mensagensAntigasRemovidas > 0) {
      logger.info(
        { mensagensAntigasRemovidas },
        'Limpeza de mensagens antigas de idempotência concluída',
      );
    }
  } catch (error) {
    logger.error({ error }, 'Falha ao limpar mensagens antigas de idempotência do webhook');
  }

  try {
    await limparTentativasLoginExpiradas();
    await limparTokensRecuperacaoExpirados();
  } catch (error) {
    logger.error({ error }, 'Falha ao limpar registros expirados de autenticação');
  }

  logger.info(
    {
      total: agendamentos.length,
      enviados,
      falhas,
      resumoFuncionarios,
      mensagensAntigasRemovidas,
    },
    'Cron de lembretes de 24h concluído',
  );

  return Response.json({
    ok: true,
    total: agendamentos.length,
    enviados,
    falhas,
    resumoFuncionarios,
  });
}

async function enviarResumosDiariosFuncionarios(): Promise<{
  total: number;
  enviados: number;
  falhas: number;
}> {
  const hoje = new Date();
  const inicioHoje = inicioDoDiaBRT(hoje);
  const fimHoje = fimDoDiaBRT(hoje);
  const dataReferenciaHoje = formatarDataYYYYMMDD(hoje);
  const dataFormatadaHoje = formatarDataDDMMYYYY(hoje);

  let funcionarios: Array<{
    usuario_admin_id: number;
    profissional_id: number;
  }>;

  try {
    const resultado = await pool.query(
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
    funcionarios = resultado.rows;
  } catch (error) {
    logger.error({ error }, 'Falha ao consultar funcionários elegíveis para o resumo diário');
    return { total: 0, enviados: 0, falhas: 0 };
  }

  let enviados = 0;
  let falhas = 0;

  for (const funcionario of funcionarios) {
    try {
      await comLockDeProfissional(funcionario.profissional_id, async () => {
        const { rows } = await pool.query(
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
          [inicioHoje, fimHoje, dataReferenciaHoje, funcionario.usuario_admin_id],
        );

        const atual = rows[0];
        if (!atual || atual.total_agendamentos <= 0) {
          return;
        }

        const respostaMeta = await enviarMensagemTemplate({
          telefone: atual.telefone_notificacao,
          nomeTemplate: NOME_TEMPLATE_RESUMO_DIARIO,
          idiomaCodigo: IDIOMA_TEMPLATE,
          parametrosCorpo: [
            atual.profissional_nome,
            dataFormatadaHoje,
            String(atual.total_agendamentos),
          ],
        });

        const wamid = respostaMeta?.messages?.[0]?.id;

        try {
          await pool.query(
            `INSERT INTO resumos_diarios_funcionarios
               (usuario_admin_id, profissional_id, data_referencia, total_agendamentos)
             VALUES ($1, $2, $3, $4)
             ON CONFLICT (usuario_admin_id, data_referencia) DO NOTHING`,
            [
              atual.usuario_admin_id,
              atual.profissional_id,
              dataReferenciaHoje,
              atual.total_agendamentos,
            ],
          );
        } catch (erroInsert) {
          logger.error(
            {
              usuarioAdminId: atual.usuario_admin_id,
              profissionalId: atual.profissional_id,
              wamid,
              error: erroInsert,
            },
            'Resumo diário enviado pela Meta, mas falhou ao registrar no banco',
          );
          throw erroInsert;
        }

        logger.info(
          {
            usuarioAdminId: atual.usuario_admin_id,
            profissionalId: atual.profissional_id,
            totalAgendamentos: atual.total_agendamentos,
            wamid,
          },
          'Resumo diário de agendamentos enviado ao funcionário',
        );
        enviados++;
      });
    } catch (error) {
      logger.error(
        {
          usuarioAdminId: funcionario.usuario_admin_id,
          profissionalId: funcionario.profissional_id,
          error,
        },
        'Falha ao enviar resumo diário de agendamentos ao funcionário',
      );
      falhas++;
    }
  }

  return { total: funcionarios.length, enviados, falhas };
}
