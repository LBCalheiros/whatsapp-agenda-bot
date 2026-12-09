import { logger } from '@/infra/logger';
import { pool } from '@/infra/database';
import { enviarMensagemTemplateComBotoes } from '@/infra/whatsapp';
import { formatarDataHora, inicioDoDiaBRT, fimDoDiaBRT } from '@/infra/data';
import { comLockDeAgendamento } from '@/infra/lockAgendamento';
import { compararSegredoSeguro } from '@/infra/seguranca';
import { limparMensagensAntigas } from '@/infra/idempotenciaWebhook';

const NOME_TEMPLATE_LEMBRETE = 'lembrete_agendamento_24h';
const IDIOMA_TEMPLATE = 'pt_BR';

export async function GET(request: Request) {
  const cronSecret = process.env.CRON_SECRET;
  const authHeader = request.headers.get('authorization');
  const tokenRecebido = authHeader?.startsWith('Bearer ')
    ? authHeader.slice('Bearer '.length)
    : null;
  if (!compararSegredoSeguro(tokenRecebido, cronSecret)) {
    return new Response('Forbidden', { status: 401 });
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

  for (const agendamento of agendamentos) {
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
          payloadsBotoes: [`lembrete_remarcar_${atual.id}`, `lembrete_cancelar_${atual.id}`],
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
  }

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

  logger.info(
    { total: agendamentos.length, enviados, falhas, mensagensAntigasRemovidas },
    'Cron de lembretes de 24h concluído',
  );

  return Response.json({ ok: true, total: agendamentos.length, enviados, falhas });
}
