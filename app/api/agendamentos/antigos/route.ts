import { logger } from '@/infra/logger';
import { exigirSessao, tratarErroApi } from '@/infra/http';
import {
  DIAS_HISTORICO,
  contarAgendamentosAntigos,
  limparAgendamentosAntigos,
} from '@/models/agendamento';

// prévia do que a limpeza apagaria, pra tela confirmar com o número exato
export async function GET() {
  const auth = await exigirSessao({
    apenasGerente: true,
    mensagemForbidden: 'Só gerentes podem limpar agendamentos',
  });
  if ('resposta' in auth) return auth.resposta;

  try {
    const { total } = await contarAgendamentosAntigos();
    return Response.json({ total, dias: DIAS_HISTORICO });
  } catch (error) {
    return tratarErroApi(error);
  }
}

export async function DELETE() {
  const auth = await exigirSessao({
    apenasGerente: true,
    mensagemForbidden: 'Só gerentes podem limpar agendamentos',
  });
  if ('resposta' in auth) return auth.resposta;

  try {
    const { removidos } = await limparAgendamentosAntigos();
    logger.info({ removidos, usuarioId: auth.sessao.usuarioId }, 'Limpeza de agendamentos antigos');
    return Response.json({ removidos, dias: DIAS_HISTORICO });
  } catch (error) {
    return tratarErroApi(error);
  }
}
