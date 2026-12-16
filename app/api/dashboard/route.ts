import { NextResponse } from 'next/server';
import { exigirSessao, tratarErroApi } from '@/infra/http';
import { ocultarPrecosParaNaoGerente } from '@/infra/visibilidade';
import {
  contarResumoAgendamentosFuturos,
  listarAgendamentos,
  listarAgendamentosEmDiasBloqueados,
  listarAvisosDashboard,
  obterEstatisticasDashboard,
} from '@/models/agendamento';
import { listarAtendimentos } from '@/models/atendimento';
import { fimDoDiaBRT } from '@/infra/data';

const LIMITE_PROXIMOS_AGENDAMENTOS = 5;

export async function GET() {
  const auth = await exigirSessao();
  if ('resposta' in auth) return auth.resposta;

  try {
    const agora = new Date();
    const fimDeHoje = fimDoDiaBRT(agora);
    const fimDaSemana = new Date(agora.getTime() + 7 * 24 * 60 * 60 * 1000);

    const [
      contagens,
      proximosAgendamentos,
      atendimentosAguardando,
      estatisticas,
      agendamentosEmDiasBloqueados,
      avisos,
    ] = await Promise.all([
      contarResumoAgendamentosFuturos(agora, fimDeHoje, fimDaSemana),
      listarAgendamentos({ apenasFuturos: true, limite: LIMITE_PROXIMOS_AGENDAMENTOS }),
      listarAtendimentos({ status: 'aguardando_humano' }),
      obterEstatisticasDashboard(agora),
      listarAgendamentosEmDiasBloqueados(agora),
      listarAvisosDashboard(agora),
    ]);

    return NextResponse.json({
      resumo: {
        agendamentosHoje: contagens.agendamentosHoje,
        agendamentosSemana: contagens.agendamentosSemana,
        atendimentosAguardando: atendimentosAguardando.length,
      },
      proximosAgendamentos: ocultarPrecosParaNaoGerente(
        proximosAgendamentos,
        auth.sessao.role === 'gerente',
      ),
      atendimentosAguardando,
      estatisticas,
      agendamentosEmDiasBloqueados,
      avisos,
    });
  } catch (error) {
    return tratarErroApi(error, 'Erro inesperado ao carregar o dashboard');
  }
}
