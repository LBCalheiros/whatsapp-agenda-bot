import { exigirSessao, MAX_INT4, tratarErroApi } from '@/infra/http';
import { ocultarPrecoParaNaoGerente, ocultarPrecosParaNaoGerente } from '@/infra/visibilidade';
import { lerJsonRequisicao, validar } from '@/infra/validacao';
import { criarDataBRT } from '@/infra/data';
import { criarAgendamento, listarAgendamentos } from '@/models/agendamento';
import { z } from 'zod';

const STATUS_AGENDAMENTO = [
  'agendado',
  'confirmado',
  'cancelado',
  'completo',
  'nao_compareceu',
] as const;

function schemaData() {
  return z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use o formato YYYY-MM-DD')
    .transform((valor, contexto) => {
      try {
        return criarDataBRT(valor);
      } catch {
        contexto.addIssue({ code: 'custom', message: 'Data inválida' });
        return z.NEVER;
      }
    })
    .optional();
}

function schemaBooleanQuery() {
  return z
    .enum(['true', 'false'])
    .transform((valor) => valor === 'true')
    .optional();
}

const MAX_LIMITE_LISTAGEM = 200;

const schemaListarAgendamentos = z
  .object({
    profissionalId: z.coerce.number().int().positive().max(MAX_INT4).optional(),
    servicoId: z.coerce.number().int().positive().max(MAX_INT4).optional(),
    buscaCliente: z.string().min(1).max(100).optional(),
    dataInicio: schemaData(),
    dataFim: schemaData(),
    status: z.enum(STATUS_AGENDAMENTO).optional(),
    apenasFuturos: schemaBooleanQuery(),
    incluirAtivosPassados: schemaBooleanQuery(),
    historico: schemaBooleanQuery(),
    limite: z.coerce.number().int().positive().max(MAX_LIMITE_LISTAGEM).optional(),
    offset: z.coerce.number().int().min(0).max(MAX_INT4).optional(),
  })
  .refine(
    (dados) =>
      !dados.dataInicio || !dados.dataFim || dados.dataInicio.getTime() <= dados.dataFim.getTime(),
    { message: 'dataInicio deve ser anterior ou igual a dataFim' },
  );

const schemaCriarAgendamento = z.object({
  clienteId: z.number().int().positive().max(MAX_INT4),
  profissionalId: z.number().int().positive().max(MAX_INT4),
  servicoId: z.number().int().positive().max(MAX_INT4),
  dataHora: z.coerce.date(),
});

export async function GET(request: Request) {
  const auth = await exigirSessao();
  if ('resposta' in auth) return auth.resposta;

  try {
    const { searchParams } = new URL(request.url);
    const dados = validar(schemaListarAgendamentos, Object.fromEntries(searchParams.entries()));

    const agendamentos = await listarAgendamentos({
      profissionalId: dados.profissionalId,
      servicoId: dados.servicoId,
      buscaCliente: dados.buscaCliente,
      dataInicio: dados.dataInicio,
      dataFim: dados.dataFim,
      status: dados.status,
      apenasFuturos: dados.apenasFuturos,
      incluirAtivosPassados: dados.incluirAtivosPassados,
      historico: dados.historico,
      limite: dados.limite,
      offset: dados.offset,
    });

    return Response.json(ocultarPrecosParaNaoGerente(agendamentos, auth.sessao.role === 'gerente'));
  } catch (error) {
    return tratarErroApi(error);
  }
}

export async function POST(request: Request) {
  const auth = await exigirSessao();
  if ('resposta' in auth) return auth.resposta;

  try {
    const body = await lerJsonRequisicao(request);
    const dados = validar(schemaCriarAgendamento, body);

    const agendamento = await criarAgendamento({
      clienteId: dados.clienteId,
      profissionalId: dados.profissionalId,
      servicoId: dados.servicoId,
      dataHora: dados.dataHora,
    });

    return Response.json(ocultarPrecoParaNaoGerente(agendamento, auth.sessao.role === 'gerente'), {
      status: 201,
    });
  } catch (error) {
    return tratarErroApi(error);
  }
}
