// Utilitários de formatação de data/hora em America/Sao_Paulo para o frontend
// (sem imports de servidor).

const FUSO_BRASILIA = 'America/Sao_Paulo';

export function formatarDataHoraBRT(iso: string): string {
  return new Date(iso).toLocaleString('pt-BR', {
    timeZone: FUSO_BRASILIA,
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function paraInputDatetimeLocalBRT(data: Date): string {
  const partes = new Intl.DateTimeFormat('en-CA', {
    timeZone: FUSO_BRASILIA,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(data);

  const obter = (tipo: Intl.DateTimeFormatPartTypes) =>
    partes.find((p) => p.type === tipo)?.value ?? '00';
  const hora = obter('hour') === '24' ? '00' : obter('hour');
  return `${obter('year')}-${obter('month')}-${obter('day')}T${hora}:${obter('minute')}`;
}
