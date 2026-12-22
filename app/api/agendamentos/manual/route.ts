import { exigirSessao, MAX_INT4, tratarErroApi } from '@/infra/http';
import { ocultarPrecoParaNaoGerente } from '@/infra/visibilidade';
import { lerJsonRequisicao, validar } from '@/infra/validacao';
import { MEIOS_PAGAMENTO } from '@/lib/pagamento';
import { criarAgendamentoManual } from '@/models/agendamento';
import { z } from 'zod';

const schemaCriarAgendamentoManual = z.object({
  telefone: z.string().trim().min(1, 'Telefone é obrigatório').max(30),
  nomeCliente: z.string().trim().max(100).nullable().optional(),
  profissionalId: z.number().int().positive().max(MAX_INT4),
  servicoId: z.number().int().positive().max(MAX_INT4),
  dataHora: z.coerce.date(),
  observacoes: z.string().max(1000).nullable().optional(),
  ignorarIntervalo: z.boolean().optional(),
  meioPagamento: z.enum(MEIOS_PAGAMENTO).nullable().optional(),
});

// Gerentes e funcionários podem criar; não passa pelas regras de disponibilidade do bot.
export async function POST(request: Request) {
  const auth = await exigirSessao();
  if ('resposta' in auth) return auth.resposta;

  try {
    const body = await lerJsonRequisicao(request);
    const dados = validar(schemaCriarAgendamentoManual, body);

    const agendamento = await criarAgendamentoManual(dados);

    return Response.json(ocultarPrecoParaNaoGerente(agendamento, auth.sessao.role === 'gerente'), {
      status: 201,
    });
  } catch (error) {
    return tratarErroApi(error);
  }
}
