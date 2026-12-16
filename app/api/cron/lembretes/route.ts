import { logger } from '@/infra/logger';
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
import { encerrarAtendimentosExpirados, encerrarConversasBotExpiradas } from '@/models/atendimento';
import {
  AgendamentoElegivelLembrete,
  buscarAgendamentoParaLembrete,
  buscarResumoAtualFuncionario,
  concluirEnvioLembrete,
  contarLembretesEnviadosDesde,
  FuncionarioElegivelResumo,
  liberarEnvioLembrete,
  listarAgendamentosElegiveisLembrete,
  listarFuncionariosElegiveisResumoDiario,
  registrarResumoDiarioEnviado,
  reivindicarEnvioLembrete,
} from '@/models/lembrete';

export const maxDuration = 60;
const CONCORRENCIA_CRON = process.env.NODE_ENV === 'test' ? 1 : 5;
const LIMITE_DIARIO_LEMBRETES_PADRAO = 200;
const ANTECEDENCIA_MINIMA_LEMBRETE_HORAS_PADRAO = 6;

function lerInteiroNaoNegativoEnv(nome: string, padrao: number): number {
  const bruto = process.env[nome];
  if (bruto === undefined || bruto === '') return padrao;
  const valor = Number(bruto);
  return Number.isInteger(valor) && valor >= 0 ? valor : padrao;
}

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
  const inicioHoje = inicioDoDiaBRT(new Date());
  const limiteDiario = lerInteiroNaoNegativoEnv(
    'LIMITE_DIARIO_LEMBRETES',
    LIMITE_DIARIO_LEMBRETES_PADRAO,
  );
  const antecedenciaMinimaCriacaoHoras = lerInteiroNaoNegativoEnv(
    'LEMBRETE_ANTECEDENCIA_MINIMA_HORAS',
    ANTECEDENCIA_MINIMA_LEMBRETE_HORAS_PADRAO,
  );

  let agendamentos: AgendamentoElegivelLembrete[];
  let enviadosHoje = 0;
  try {
    [agendamentos, enviadosHoje] = await Promise.all([
      listarAgendamentosElegiveisLembrete(inicioDia, fimDia, antecedenciaMinimaCriacaoHoras),
      contarLembretesEnviadosDesde(inicioHoje),
    ]);
  } catch (error) {
    logger.error({ error }, 'Falha ao consultar agendamentos elegíveis no cron de lembretes');
    return Response.json({ ok: false, error: 'Erro interno' }, { status: 500 });
  }

  let enviados = 0;
  let falhas = 0;
  let circuitBreakerAtingido = enviadosHoje >= limiteDiario;

  const capacidadeRestante = Math.max(0, limiteDiario - enviadosHoje);
  const agendamentosParaProcessar = agendamentos.slice(0, capacidadeRestante);
  if (agendamentos.length > agendamentosParaProcessar.length) {
    circuitBreakerAtingido = true;
    logger.warn(
      { limiteDiario, enviadosHoje, pendentes: agendamentos.length },
      'Circuit breaker diário de lembretes atingido; limitando envios',
    );
  }

  await processarEmLotes(agendamentosParaProcessar, CONCORRENCIA_CRON, async (agendamento) => {
    if (enviadosHoje + enviados >= limiteDiario) {
      circuitBreakerAtingido = true;
      return;
    }

    try {
      await comLockDeAgendamento(agendamento.id, async () => {
        if (enviadosHoje + enviados >= limiteDiario) {
          circuitBreakerAtingido = true;
          return;
        }

        const atual = await buscarAgendamentoParaLembrete(agendamento.id);
        const dataHoraAtual = atual ? new Date(atual.data_hora) : null;
        const criadoEmAtual = atual ? new Date(atual.criado_em) : null;
        const agoraMs = Date.now();
        const antecedenciaCriacaoMs = antecedenciaMinimaCriacaoHoras * 60 * 60 * 1000;
        const elegivel =
          atual &&
          !atual.lembrete_enviado &&
          atual.aceita_lembretes &&
          (atual.status === 'agendado' || atual.status === 'confirmado') &&
          dataHoraAtual !== null &&
          criadoEmAtual !== null &&
          dataHoraAtual >= inicioDia &&
          dataHoraAtual <= fimDia &&
          dataHoraAtual.getTime() > agoraMs + 2 * 60 * 60 * 1000 &&
          dataHoraAtual.getTime() - criadoEmAtual.getTime() >= antecedenciaCriacaoMs;

        if (!elegivel) {
          return;
        }

        const reivindicado = await reivindicarEnvioLembrete(atual.id);
        if (!reivindicado) {
          return;
        }

        let respostaMeta;
        try {
          respostaMeta = await enviarMensagemTemplateComBotoes({
            telefone: atual.telefone,
            nomeTemplate: NOME_TEMPLATE_LEMBRETE,
            idiomaCodigo: IDIOMA_TEMPLATE,
            parametrosCorpo: [formatarDataHora(new Date(atual.data_hora)), atual.servico_nome],
            payloadsBotoes: [
              `lembrete_confirmar_${atual.id}`,
              `lembrete_nao_comparecer_${atual.id}`,
            ],
          });
        } catch (erroEnvio) {
          await liberarEnvioLembrete(atual.id).catch((erroLiberar) => {
            logger.error(
              { agendamentoId: atual.id, error: erroLiberar },
              'Falha ao liberar reivindicação de lembrete após erro da Meta',
            );
          });
          throw erroEnvio;
        }

        const wamid = respostaMeta?.messages?.[0]?.id ?? null;

        try {
          await concluirEnvioLembrete(atual.id, wamid);
        } catch (erroUpdate) {
          logger.error(
            { agendamentoId: atual.id, wamid, error: erroUpdate },
            'Lembrete enviado pela Meta, mas falhou ao concluir registro no banco',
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
    await encerrarConversasBotExpiradas();
    await encerrarAtendimentosExpirados();
  } catch (error) {
    logger.error({ error }, 'Falha ao limpar registros expirados de autenticação e bot');
  }

  logger.info(
    {
      total: agendamentos.length,
      enviados,
      falhas,
      circuitBreakerAtingido,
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
    circuitBreakerAtingido,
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

  let funcionarios: FuncionarioElegivelResumo[];

  try {
    funcionarios = await listarFuncionariosElegiveisResumoDiario(
      inicioHoje,
      fimHoje,
      dataReferenciaHoje,
    );
  } catch (error) {
    logger.error({ error }, 'Falha ao consultar funcionários elegíveis para o resumo diário');
    return { total: 0, enviados: 0, falhas: 0 };
  }

  let enviados = 0;
  let falhas = 0;

  for (const funcionario of funcionarios) {
    try {
      await comLockDeProfissional(funcionario.profissional_id, async () => {
        const atual = await buscarResumoAtualFuncionario(
          funcionario.usuario_admin_id,
          inicioHoje,
          fimHoje,
          dataReferenciaHoje,
        );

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
          await registrarResumoDiarioEnviado({
            usuarioAdminId: atual.usuario_admin_id,
            profissionalId: atual.profissional_id,
            dataReferencia: dataReferenciaHoje,
            totalAgendamentos: atual.total_agendamentos,
          });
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
