export type AgendamentoParaSeparacao = {
  data_hora: string;
  status: string;
};

const STATUS_ATIVOS = new Set(['agendado', 'confirmado']);

export function ehPendenciaPassada(
  agendamento: AgendamentoParaSeparacao,
  agora: Date = new Date(),
): boolean {
  if (!STATUS_ATIVOS.has(agendamento.status)) {
    return false;
  }
  return new Date(agendamento.data_hora).getTime() <= agora.getTime();
}

export function separarProximosEPendenciasPassadas<T extends AgendamentoParaSeparacao>(
  agendamentos: T[],
  agora: Date = new Date(),
): { pendentesPassados: T[]; futuros: T[] } {
  const pendentesPassados: T[] = [];
  const futuros: T[] = [];

  for (const agendamento of agendamentos) {
    if (ehPendenciaPassada(agendamento, agora)) {
      pendentesPassados.push(agendamento);
    } else {
      futuros.push(agendamento);
    }
  }

  return { pendentesPassados, futuros };
}
