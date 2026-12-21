import { z } from 'zod';
import { AppError } from '@/infra/errors';
import { exigirSessao, tratarErroApi } from '@/infra/http';
import { validar } from '@/infra/validacao';
import { criarDataBRT, formatarDataDDMMYYYY } from '@/infra/data';
import { listarAgendamentosParaPlanilha } from '@/models/agendamento';
import { gerarPlanilhaReceita } from '@/models/planilhaReceita';

const schemaExportarReceita = z.object({
  dataInicio: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use o formato YYYY-MM-DD')
    .optional(),
  dataFim: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use o formato YYYY-MM-DD')
    .optional(),
});

export async function GET(request: Request) {
  const auth = await exigirSessao({
    apenasGerente: true,
    mensagemForbidden: 'Só gerentes podem exportar a receita',
  });
  if ('resposta' in auth) return auth.resposta;

  try {
    const { searchParams } = new URL(request.url);
    const dados = validar(schemaExportarReceita, Object.fromEntries(searchParams.entries()));

    const temInicio = Boolean(dados.dataInicio);
    const temFim = Boolean(dados.dataFim);

    if (temInicio !== temFim) {
      throw new AppError('Informe dataInicio e dataFim juntos', 400);
    }

    let dataInicio: Date | undefined;
    let dataFim: Date | undefined;
    let rotuloPeriodo = 'Todo o histórico';
    let nomeArquivo = 'receita-agendamentos-completo.xlsx';

    if (dados.dataInicio && dados.dataFim) {
      dataInicio = criarDataBRT(dados.dataInicio);
      dataFim = criarDataBRT(dados.dataFim);

      if (dataInicio.getTime() > dataFim.getTime()) {
        throw new AppError('dataInicio não pode ser maior que dataFim', 400);
      }

      if (dados.dataInicio === dados.dataFim) {
        rotuloPeriodo = formatarDataDDMMYYYY(dataInicio);
        nomeArquivo = `receita-agendamentos-${dados.dataInicio}.xlsx`;
      } else {
        rotuloPeriodo = `${formatarDataDDMMYYYY(dataInicio)} até ${formatarDataDDMMYYYY(dataFim)}`;
        nomeArquivo = `receita-agendamentos-${dados.dataInicio}_a_${dados.dataFim}.xlsx`;
      }
    }

    const agendamentos = await listarAgendamentosParaPlanilha({ dataInicio, dataFim });
    const buffer = gerarPlanilhaReceita({
      agendamentos,
      rotuloPeriodo,
    });

    return new Response(new Uint8Array(buffer), {
      status: 200,
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="${nomeArquivo}"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (error) {
    return tratarErroApi(error);
  }
}
