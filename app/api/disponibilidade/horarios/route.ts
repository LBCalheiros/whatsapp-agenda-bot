import { exigirSessao, MAX_INT4, tratarErroApi } from '@/infra/http';
import { resolverProfissionalAutorizado } from '@/infra/autorizacaoProfissional';
import { criarDataBRT } from '@/infra/data';
import { AppError } from '@/infra/errors';
import { validar, validarIdOpcional } from '@/infra/validacao';
import {
  consultarDatasDisponiveisParaProfissional,
  consultarHorariosDisponiveis,
  obterProfissionalPadrao,
} from '@/models/disponibilidade';
import { z } from 'zod';

const REGEX_DATA = /^\d{4}-\d{2}-\d{2}$/;
const MAX_DIAS_JANELA = 45;

const schemaConsultaHorarios = z.object({
  duracaoMinutos: z.coerce.number().int().positive().max(720),
  intervaloMinutos: z.coerce.number().int().min(0).max(720).optional(),
  data: z.string().regex(REGEX_DATA, 'Use o formato YYYY-MM-DD').optional(),
  dataInicio: z.string().regex(REGEX_DATA, 'Use o formato YYYY-MM-DD').optional(),
  dataFim: z.string().regex(REGEX_DATA, 'Use o formato YYYY-MM-DD').optional(),
  agendamentoIdIgnorado: z.coerce.number().int().positive().max(MAX_INT4).optional(),
  ignorarAntecedencia: z.boolean().optional(),
  modoManual: z.boolean().optional(),
  ignorarIntervalo: z.boolean().optional(),
});

export async function GET(request: Request) {
  const auth = await exigirSessao();
  if ('resposta' in auth) return auth.resposta;

  try {
    const { searchParams } = new URL(request.url);
    const profissionalIdParam = searchParams.get('profissionalId');

    const profissionalId = resolverProfissionalAutorizado(
      auth.sessao,
      validarIdOpcional(profissionalIdParam, 'profissionalId'),
      await obterProfissionalPadrao(),
    );

    const modoManual = searchParams.get('modoManual') === 'true';

    const dados = validar(schemaConsultaHorarios, {
      duracaoMinutos: searchParams.get('duracaoMinutos') ?? undefined,
      intervaloMinutos: searchParams.get('intervaloMinutos') ?? undefined,
      data: searchParams.get('data') ?? undefined,
      dataInicio: searchParams.get('dataInicio') ?? undefined,
      dataFim: searchParams.get('dataFim') ?? undefined,
      agendamentoIdIgnorado: searchParams.get('agendamentoIdIgnorado') ?? undefined,
      ignorarAntecedencia:
        searchParams.get('ignorarAntecedencia') === 'true' && auth.sessao.role === 'gerente',
      modoManual,
      ignorarIntervalo: modoManual && searchParams.get('ignorarIntervalo') === 'true',
    });

    const opcoes = {
      ignorarAntecedencia: dados.ignorarAntecedencia,
      intervaloMinutos: dados.intervaloMinutos,
      modoManual: dados.modoManual,
      ignorarIntervalo: dados.ignorarIntervalo,
    };

    if (dados.data) {
      const horarios = await consultarHorariosDisponiveis(
        profissionalId,
        criarDataBRT(dados.data),
        dados.duracaoMinutos,
        dados.agendamentoIdIgnorado,
        opcoes,
      );
      return Response.json({
        data: dados.data,
        horarios: horarios.map((horario) => horario.toISOString()),
      });
    }

    if (dados.dataInicio && dados.dataFim) {
      const inicio = criarDataBRT(dados.dataInicio);
      const fim = criarDataBRT(dados.dataFim);
      if (dados.dataInicio > dados.dataFim) {
        throw new AppError('dataInicio precisa ser anterior ou igual a dataFim', 400);
      }
      const totalDias = Math.round((fim.getTime() - inicio.getTime()) / (24 * 60 * 60 * 1000)) + 1;
      if (totalDias > MAX_DIAS_JANELA) {
        throw new AppError(`A janela de consulta não pode exceder ${MAX_DIAS_JANELA} dias`, 400);
      }

      const datasDisponiveis = await consultarDatasDisponiveisParaProfissional(
        profissionalId,
        dados.duracaoMinutos,
        dados.dataInicio,
        dados.dataFim,
        dados.agendamentoIdIgnorado,
        opcoes,
      );
      return Response.json({ datasDisponiveis });
    }

    throw new AppError('Informe "data" ou o intervalo "dataInicio" e "dataFim"', 400);
  } catch (error) {
    return tratarErroApi(error);
  }
}
