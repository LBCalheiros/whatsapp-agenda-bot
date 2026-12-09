import { NextResponse } from 'next/server';
import { obterSessaoAtual } from '@/infra/autenticacaoMiddleware';
import { ocultarPrecosParaNaoGerente } from '@/infra/visibilidade';
import { listarAgendamentos } from '@/models/agendamento';
import { listarAtendimentos } from '@/models/atendimento';
import { AppError } from '@/infra/errors';
import { logger } from '@/infra/logger';
import { fimDoDiaBRT } from '@/infra/data';

const LIMITE_PROXIMOS_AGENDAMENTOS = 5;

export async function GET() {
  const sessao = await obterSessaoAtual();
  if (!sessao) {
    return NextResponse.json({ error: 'Não autenticado' }, { status: 401 });
  }

  try {
    const [agendamentosFuturos, atendimentosAguardando] = await Promise.all([
      listarAgendamentos({ apenasFuturos: true }),
      listarAtendimentos({ status: 'aguardando_humano' }),
    ]);

    const agora = new Date();
    const fimDeHoje = fimDoDiaBRT(agora);
    const fimDaSemana = new Date(agora.getTime() + 7 * 24 * 60 * 60 * 1000);

    const agendamentosHoje = agendamentosFuturos.filter(
      (a) => new Date(a.data_hora) <= fimDeHoje,
    ).length;
    const agendamentosSemana = agendamentosFuturos.filter(
      (a) => new Date(a.data_hora) <= fimDaSemana,
    ).length;

    return NextResponse.json({
      resumo: {
        agendamentosHoje,
        agendamentosSemana,
        atendimentosAguardando: atendimentosAguardando.length,
      },
      proximosAgendamentos: ocultarPrecosParaNaoGerente(
        agendamentosFuturos.slice(0, LIMITE_PROXIMOS_AGENDAMENTOS),
        sessao.role === 'gerente',
      ),
      atendimentosAguardando,
    });
  } catch (error) {
    if (error instanceof AppError) {
      return NextResponse.json({ error: error.message }, { status: error.statusCode });
    }
    logger.error({ error }, 'Erro inesperado ao carregar o dashboard');
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 });
  }
}
