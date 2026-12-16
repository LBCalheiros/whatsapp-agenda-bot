'use client';

import { ReactNode, useMemo } from 'react';
import {
  adicionarMesesYYYYMMDD,
  DiaGradeCalendario,
  DIAS_SEMANA_CURTOS,
  formatarDataCurtaDDMMYYYY,
  gerarGradeMes,
  MESES_NOMES,
  obterHojeYYYYMMDD,
} from '@/lib/calendario';
import { Button } from '@/components/ui/Button';

type PropsCalendarioMensal = {
  mesReferencia: string; // YYYY-MM-DD (qualquer dia do mês visível)
  onMudarMesReferencia: (novaData: string) => void;
  onSelecionarDia: (dataYYYYMMDD: string) => void;
  diaSelecionado?: string | null;
  intervaloInicio?: string | null;
  intervaloFim?: string | null;
  carregando?: boolean;
  mostrarBotaoHoje?: boolean;
  onIrParaHoje?: () => void;
  renderConteudoDia?: (dia: DiaGradeCalendario) => ReactNode;
  descreverDia?: (dia: DiaGradeCalendario) => string;
  desabilitarDia?: (dia: DiaGradeCalendario) => boolean;
  ariaLabel?: string;
};

/**
 * Grade mensal reutilizável alinhada ao visual e acessibilidade do calendário principal da Agenda.
 */
export function CalendarioMensal({
  mesReferencia,
  onMudarMesReferencia,
  onSelecionarDia,
  diaSelecionado = null,
  intervaloInicio = null,
  intervaloFim = null,
  carregando = false,
  mostrarBotaoHoje = true,
  onIrParaHoje,
  renderConteudoDia,
  descreverDia,
  desabilitarDia,
  ariaLabel = 'Calendário mensal',
}: PropsCalendarioMensal) {
  const hoje = useMemo(() => obterHojeYYYYMMDD(), []);
  const grade = useMemo(() => gerarGradeMes(mesReferencia), [mesReferencia]);

  const anoAtualRef = Number(mesReferencia.slice(0, 4));
  const mesAtualRef = Number(mesReferencia.slice(5, 7));
  const anoHoje = Number(hoje.slice(0, 4));

  const anosDisponiveis = useMemo(() => {
    const inicio = Math.min(anoHoje - 3, anoAtualRef - 1);
    const fim = Math.max(anoHoje + 3, anoAtualRef + 1);
    const lista: number[] = [];
    for (let a = inicio; a <= fim; a += 1) {
      lista.push(a);
    }
    return lista;
  }, [anoHoje, anoAtualRef]);

  function navegarMes(direcao: -1 | 1) {
    const proximoMes = adicionarMesesYYYYMMDD(`${mesReferencia.slice(0, 7)}-01`, direcao);
    onMudarMesReferencia(proximoMes);
  }

  function irParaMesAno(ano: number, mes: number) {
    const prefixo = `${String(ano).padStart(4, '0')}-${String(mes).padStart(2, '0')}`;
    if (prefixo === mesReferencia.slice(0, 7)) return;
    onMudarMesReferencia(hoje.startsWith(prefixo) ? hoje : `${prefixo}-01`);
  }

  function irParaHoje() {
    onMudarMesReferencia(hoje);
    if (onIrParaHoje) {
      onIrParaHoje();
    } else {
      onSelecionarDia(hoje);
    }
  }

  const temIntervalo = Boolean(intervaloInicio && intervaloFim);

  return (
    <div role="region" aria-label={ariaLabel} className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => navegarMes(-1)}
            aria-label="Mês anterior"
            className="foco-visivel flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-borda bg-elevated text-tinta-secundaria transition-colors hover:border-borda-forte hover:bg-subtle hover:text-tinta active:scale-95"
          >
            <svg aria-hidden="true" viewBox="0 0 20 20" fill="currentColor" className="h-4 w-4">
              <path
                fillRule="evenodd"
                d="M12.79 5.23a.75.75 0 0 1-.02 1.06L8.832 10l3.938 3.71a.75.75 0 1 1-1.04 1.08l-4.5-4.25a.75.75 0 0 1 0-1.08l4.5-4.25a.75.75 0 0 1 1.06.02Z"
                clipRule="evenodd"
              />
            </svg>
          </button>

          <div className="flex items-center gap-0.5 rounded-xl px-0.5">
            <select
              aria-label="Selecionar mês"
              value={mesAtualRef}
              onChange={(e) => irParaMesAno(anoAtualRef, Number(e.target.value))}
              className="foco-visivel cursor-pointer rounded-lg bg-transparent px-1.5 py-1 text-sm font-bold tracking-tight text-tinta transition-colors hover:bg-subtle sm:text-base"
            >
              {MESES_NOMES.map((nomeMes, idx) => (
                <option key={nomeMes} value={idx + 1}>
                  {nomeMes}
                </option>
              ))}
            </select>

            <select
              aria-label="Selecionar ano"
              value={anoAtualRef}
              onChange={(e) => irParaMesAno(Number(e.target.value), mesAtualRef)}
              className="foco-visivel cursor-pointer rounded-lg bg-transparent px-1.5 py-1 font-mono text-sm font-bold text-tinta-secundaria transition-colors hover:bg-subtle hover:text-tinta tabular-nums sm:text-base"
            >
              {anosDisponiveis.map((ano) => (
                <option key={ano} value={ano}>
                  {ano}
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            onClick={() => navegarMes(1)}
            aria-label="Próximo mês"
            className="foco-visivel flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-borda bg-elevated text-tinta-secundaria transition-colors hover:border-borda-forte hover:bg-subtle hover:text-tinta active:scale-95"
          >
            <svg aria-hidden="true" viewBox="0 0 20 20" fill="currentColor" className="h-4 w-4">
              <path
                fillRule="evenodd"
                d="M7.21 14.77a.75.75 0 0 1 .02-1.06L11.168 10 7.23 6.29a.75.75 0 1 1 1.04-1.08l4.5 4.25a.75.75 0 0 1 0 1.08l-4.5 4.25a.75.75 0 0 1-1.06-.02Z"
                clipRule="evenodd"
              />
            </svg>
          </button>

          {carregando && (
            <span
              aria-label="Carregando calendário"
              className="animate-ponto-vivo ml-1 h-2 w-2 shrink-0 rounded-full bg-acento"
            />
          )}
        </div>

        {mostrarBotaoHoje && (
          <Button
            type="button"
            variante="secundario"
            tamanho="sm"
            onClick={irParaHoje}
            aria-label="Ir para hoje"
          >
            Hoje
          </Button>
        )}
      </div>

      <div className="flex flex-col">
        <div className="mb-1.5 grid grid-cols-7 gap-1 text-center">
          {DIAS_SEMANA_CURTOS.map((dia) => (
            <div
              key={dia}
              className="py-1 text-[11px] font-semibold tracking-wide text-tinta-suave uppercase"
            >
              {dia}
            </div>
          ))}
        </div>

        <div
          className={`grid grid-cols-7 gap-1 sm:gap-1.5 ${
            grade.dias.length > 35 ? 'grid-rows-6' : 'grid-rows-5'
          }`}
        >
          {grade.dias.map((dia) => {
            const ehHoje = dia.data === hoje;
            const ehExtremidade =
              dia.data === diaSelecionado ||
              dia.data === intervaloInicio ||
              dia.data === intervaloFim;
            const noIntervalo =
              temIntervalo && dia.data > intervaloInicio! && dia.data < intervaloFim!;
            const desabilitado = desabilitarDia ? desabilitarDia(dia) : false;
            const descricaoExtra = descreverDia ? descreverDia(dia) : '';
            const labelCompleta = descricaoExtra
              ? `${formatarDataCurtaDDMMYYYY(dia.data)}, ${descricaoExtra}`
              : formatarDataCurtaDDMMYYYY(dia.data);

            return (
              <button
                key={dia.data}
                type="button"
                disabled={desabilitado}
                onClick={() => onSelecionarDia(dia.data)}
                aria-label={labelCompleta}
                aria-current={ehHoje ? 'date' : undefined}
                aria-pressed={ehExtremidade || noIntervalo}
                className={`foco-visivel group flex min-h-[52px] min-w-0 cursor-pointer flex-col justify-between overflow-hidden rounded-xl border p-1.5 text-left transition-[background-color,border-color,transform] duration-150 disabled:cursor-not-allowed disabled:opacity-40 sm:min-h-[62px] sm:p-2 ${
                  ehExtremidade
                    ? 'border-acento bg-acento-suave/60 shadow-2xs'
                    : noIntervalo
                      ? 'border-acento/40 bg-acento-suave/30'
                      : 'border-borda/80 bg-elevated hover:border-borda-forte hover:bg-subtle/60'
                } ${!dia.mesAtual ? 'opacity-45' : ''}`}
              >
                <div className="flex w-full items-center justify-between gap-1">
                  <span
                    className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full font-mono text-[11px] font-semibold tabular-nums sm:h-6 sm:w-6 sm:text-xs ${
                      ehHoje
                        ? 'bg-acento text-acento-tinta'
                        : ehExtremidade
                          ? 'text-acento-suave-tinta'
                          : 'text-tinta'
                    }`}
                  >
                    {dia.diaNumero}
                  </span>
                </div>
                {renderConteudoDia && (
                  <div className="mt-1 flex w-full items-center gap-1">
                    {renderConteudoDia(dia)}
                  </div>
                )}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
