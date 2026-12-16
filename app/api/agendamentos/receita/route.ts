import { exigirSessao, tratarErroApi } from '@/infra/http';
import { validar } from '@/infra/validacao';
import { criarDataBRT } from '@/infra/data';
import { calcularReceita } from '@/models/agendamento';
import { z } from 'zod';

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

const schemaReceita = z.object({
  dataInicio: schemaData(),
  dataFim: schemaData(),
});

export async function GET(request: Request) {
  const auth = await exigirSessao({
    apenasGerente: true,
    mensagemForbidden: 'Só gerentes podem ver a receita',
  });
  if ('resposta' in auth) return auth.resposta;

  try {
    const { searchParams } = new URL(request.url);
    const dados = validar(schemaReceita, Object.fromEntries(searchParams.entries()));

    const receita = await calcularReceita({
      dataInicio: dados.dataInicio,
      dataFim: dados.dataFim,
    });

    return Response.json(receita);
  } catch (error) {
    return tratarErroApi(error);
  }
}
