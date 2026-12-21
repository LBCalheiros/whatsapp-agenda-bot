export type StatusPollingGrade = 'carregando' | 'erro' | 'sucesso';

export type EstadoGradeManual = 'sem_servico' | 'sem_profissional' | 'inativo' | StatusPollingGrade;

export function montarCaminhoDatasManual(params: {
  profissionalId: string;
  duracaoMinutos: number;
  intervaloMinutos: number;
  dataInicio: string;
  dataFim: string;
  ignorarIntervalo?: boolean;
}): string | null {
  const {
    profissionalId,
    duracaoMinutos,
    intervaloMinutos,
    dataInicio,
    dataFim,
    ignorarIntervalo,
  } = params;
  if (!profissionalId || duracaoMinutos <= 0 || dataInicio > dataFim) {
    return null;
  }

  const query = new URLSearchParams({
    profissionalId,
    duracaoMinutos: String(duracaoMinutos),
    intervaloMinutos: String(intervaloMinutos),
    dataInicio,
    dataFim,
    modoManual: 'true',
  });
  if (ignorarIntervalo) {
    query.set('ignorarIntervalo', 'true');
  }
  return `/api/disponibilidade/horarios?${query.toString()}`;
}

export function montarCaminhoHorariosManual(params: {
  profissionalId: string;
  duracaoMinutos: number;
  intervaloMinutos: number;
  diaSelecionado: string | null;
  ignorarIntervalo?: boolean;
}): string | null {
  const { profissionalId, duracaoMinutos, intervaloMinutos, diaSelecionado, ignorarIntervalo } =
    params;
  if (!profissionalId || duracaoMinutos <= 0 || !diaSelecionado) {
    return null;
  }

  const query = new URLSearchParams({
    profissionalId,
    duracaoMinutos: String(duracaoMinutos),
    intervaloMinutos: String(intervaloMinutos),
    data: diaSelecionado,
    modoManual: 'true',
  });
  if (ignorarIntervalo) {
    query.set('ignorarIntervalo', 'true');
  }
  return `/api/disponibilidade/horarios?${query.toString()}`;
}

export function ehDataHoraManualNoPassado(
  diaSelecionado: string | null,
  hora: string,
  hoje: string,
  agoraMs: number,
): boolean {
  if (!diaSelecionado) return false;
  if (!hora) return diaSelecionado < hoje;
  const ms = new Date(`${diaSelecionado}T${hora}:00-03:00`).getTime();
  return !Number.isNaN(ms) && ms <= agoraMs;
}

export function resolverEstadoGradeManual(params: {
  servicoSelecionado: boolean;
  profissionalSelecionado: boolean;
  caminhoConsulta: string | null;
  statusPolling: StatusPollingGrade;
}): EstadoGradeManual {
  if (!params.servicoSelecionado) return 'sem_servico';
  if (!params.profissionalSelecionado) return 'sem_profissional';
  if (!params.caminhoConsulta) return 'inativo';
  return params.statusPolling;
}
