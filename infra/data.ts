import { AppError } from '@/infra/errors';

const FUSO_HORARIO = 'America/Sao_Paulo';
// Brasil não tem mais horário de verão desde 2019 — offset fixo é seguro
const OFFSET_FUSO_MINUTOS = -3 * 60;

export function paraHorarioLocal(instante: Date): Date {
  return new Date(instante.getTime() + OFFSET_FUSO_MINUTOS * 60_000);
}

export function paraInstanteReal(horarioLocal: Date): Date {
  return new Date(horarioLocal.getTime() - OFFSET_FUSO_MINUTOS * 60_000);
}

export function inicioDoDiaBRT(data: Date): Date {
  const local = paraHorarioLocal(data);
  local.setUTCHours(0, 0, 0, 0);
  return paraInstanteReal(local);
}

export function fimDoDiaBRT(data: Date): Date {
  const local = paraHorarioLocal(data);
  local.setUTCHours(23, 59, 59, 999);
  return paraInstanteReal(local);
}

export function criarDataBRT(data: string): Date {
  const formatoValido = /^\d{4}-\d{2}-\d{2}$/.test(data);
  if (!formatoValido) {
    throw new AppError('Data inválida, use o formato YYYY-MM-DD', 400);
  }

  const instante = new Date(`${data}T12:00:00-03:00`);
  if (Number.isNaN(instante.getTime())) {
    throw new AppError('Data inválida', 400);
  }

  const dataNormalizada = instante.toLocaleDateString('en-CA', {
    timeZone: FUSO_HORARIO,
  });

  if (dataNormalizada !== data) {
    throw new AppError('Data inválida', 400);
  }

  return instante;
}

export function formatarDataHora(data: Date): string {
  return data.toLocaleString('pt-BR', {
    timeZone: FUSO_HORARIO,
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatarDataDDMMYYYY(data: Date): string {
  return data.toLocaleDateString('pt-BR', {
    timeZone: FUSO_HORARIO,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

export function formatarDataYYYYMMDD(data: Date): string {
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone: FUSO_HORARIO,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(data);
}
