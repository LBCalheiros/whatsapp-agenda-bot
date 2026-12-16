'use client';

import { FormEvent, useMemo, useState } from 'react';
import { useApiPolling } from '@/hooks/useApiPolling';
import { apiFetch, ApiError } from '@/lib/apiClient';
import {
  extrairDataHoraBRT,
  formatarCabecalhoDia,
  formatarDataCurtaDDMMYYYY,
  gerarGradeMes,
  obterHojeYYYYMMDD,
} from '@/lib/calendario';
import { CalendarioMensal } from '@/components/ui/CalendarioMensal';
import { Button } from '@/components/ui/Button';
import { ErrorState } from '@/components/ui/ErrorState';
import { Skeleton } from '@/components/ui/Skeleton';

type AgendamentoParaReagendar = {
  id: number;
  profissional_id: number;
  profissional_nome: string;
  servico_nome: string;
  duracao_minutos: number;
  intervalo_minutos?: number;
  data_hora: string;
};

type RespostaDatasDisponiveis = {
  datasDisponiveis: string[];
};

type RespostaHorariosDia = {
  data: string;
  horarios: string[];
};

export function SecaoReagendar({
  agendamento,
  intervaloMinutosAtual,
  onReagendado,
}: {
  agendamento: AgendamentoParaReagendar;
  intervaloMinutosAtual?: number;
  onReagendado: () => void;
}) {
  const hoje = useMemo(() => obterHojeYYYYMMDD(), []);
  const intervaloMinutos = intervaloMinutosAtual ?? agendamento.intervalo_minutos ?? 0;
  const dataAtualAgendamento = useMemo(() => {
    const dataBRT = extrairDataHoraBRT(agendamento.data_hora).data;
    return dataBRT >= hoje ? dataBRT : hoje;
  }, [agendamento.data_hora, hoje]);

  const [mesReferencia, setMesReferencia] = useState(dataAtualAgendamento);
  const [diaSelecionado, setDiaSelecionado] = useState(dataAtualAgendamento);
  const [horarioSelecionado, setHorarioSelecionado] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [sucesso, setSucesso] = useState<string | null>(null);

  const gradeMes = useMemo(() => gerarGradeMes(mesReferencia), [mesReferencia]);

  const caminhoDatasMes = useMemo(() => {
    const inicioVisivel = gradeMes.inicio < hoje ? hoje : gradeMes.inicio;
    if (inicioVisivel > gradeMes.fim) return null;
    const params = new URLSearchParams({
      profissionalId: String(agendamento.profissional_id),
      duracaoMinutos: String(agendamento.duracao_minutos),
      intervaloMinutos: String(intervaloMinutos),
      agendamentoIdIgnorado: String(agendamento.id),
      dataInicio: inicioVisivel,
      dataFim: gradeMes.fim,
      ignorarAntecedencia: 'true',
    });
    return `/api/disponibilidade/horarios?${params.toString()}`;
  }, [
    agendamento.id,
    agendamento.profissional_id,
    agendamento.duracao_minutos,
    intervaloMinutos,
    gradeMes,
    hoje,
  ]);

  const caminhoHorariosDia = useMemo(() => {
    if (diaSelecionado < hoje) return null;
    const params = new URLSearchParams({
      profissionalId: String(agendamento.profissional_id),
      duracaoMinutos: String(agendamento.duracao_minutos),
      intervaloMinutos: String(intervaloMinutos),
      agendamentoIdIgnorado: String(agendamento.id),
      data: diaSelecionado,
      ignorarAntecedencia: 'true',
    });
    return `/api/disponibilidade/horarios?${params.toString()}`;
  }, [
    agendamento.id,
    agendamento.profissional_id,
    agendamento.duracao_minutos,
    intervaloMinutos,
    diaSelecionado,
    hoje,
  ]);

  const datasMesEstado = useApiPolling<RespostaDatasDisponiveis>(caminhoDatasMes, 60000);
  const horariosDiaEstado = useApiPolling<RespostaHorariosDia>(caminhoHorariosDia, 30000);

  const conjuntoDatasDisponiveis = useMemo(() => {
    if (datasMesEstado.status !== 'sucesso') return new Set<string>();
    return new Set(datasMesEstado.dados.datasDisponiveis);
  }, [datasMesEstado]);

  const horariosDisponiveis = useMemo(() => {
    if (horariosDiaEstado.status !== 'sucesso') return [];
    return horariosDiaEstado.dados.horarios;
  }, [horariosDiaEstado]);

  function selecionarDia(dataYYYYMMDD: string) {
    setDiaSelecionado(dataYYYYMMDD);
    setHorarioSelecionado(null);
    setErro(null);
    setSucesso(null);
    if (!dataYYYYMMDD.startsWith(mesReferencia.slice(0, 7))) {
      setMesReferencia(dataYYYYMMDD);
    }
  }

  async function confirmarReagendamento(evento: FormEvent) {
    evento.preventDefault();
    if (!horarioSelecionado) return;

    setErro(null);
    setSucesso(null);
    setSalvando(true);
    try {
      await apiFetch(`/api/agendamentos/${agendamento.id}/reagendar`, {
        method: 'PATCH',
        body: JSON.stringify({ novaDataHora: horarioSelecionado }),
      });
      const { data, hora } = extrairDataHoraBRT(horarioSelecionado);
      setSucesso(`Reagendado para ${formatarDataCurtaDDMMYYYY(data)} às ${hora}.`);
      setHorarioSelecionado(null);
      onReagendado();
    } catch (error) {
      setErro(error instanceof ApiError ? error.message : 'Erro inesperado ao reagendar');
    } finally {
      setSalvando(false);
    }
  }

  const horarioSelecionadoFormatado = useMemo(() => {
    if (!horarioSelecionado) return null;
    const { data, hora } = extrairDataHoraBRT(horarioSelecionado);
    return `${formatarDataCurtaDDMMYYYY(data)} às ${hora}`;
  }, [horarioSelecionado]);

  return (
    <div className="flex flex-col gap-3 rounded-2xl border border-borda bg-subtle/35 p-3.5 sm:p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-tinta">Reagendar</h3>
          <p className="text-xs text-tinta-suave">
            Escolha a data e um horário disponível para {agendamento.profissional_nome} (
            {agendamento.servico_nome}, {agendamento.duracao_minutos} min).
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_220px]">
        <div className="flex flex-col gap-2.5">
          <CalendarioMensal
            ariaLabel="Calendário mensal para reagendamento"
            mesReferencia={mesReferencia}
            onMudarMesReferencia={setMesReferencia}
            onSelecionarDia={selecionarDia}
            diaSelecionado={diaSelecionado}
            carregando={datasMesEstado.status === 'carregando'}
            desabilitarDia={(dia) => dia.data < hoje}
            descreverDia={(dia) => {
              if (dia.data < hoje) return 'data passada';
              return conjuntoDatasDisponiveis.has(dia.data)
                ? 'com horários disponíveis'
                : 'sem horários disponíveis';
            }}
            renderConteudoDia={(dia) => {
              if (dia.data < hoje) return null;
              const disponivel = conjuntoDatasDisponiveis.has(dia.data);
              return (
                <span
                  aria-hidden="true"
                  className={`h-1.5 w-1.5 rounded-full ${
                    disponivel ? 'bg-[var(--status-success-ink)]' : 'bg-tinta-suave/30'
                  }`}
                />
              );
            }}
          />

          <div className="flex flex-wrap items-center gap-3 text-[11px] text-tinta-suave">
            <span className="inline-flex items-center gap-1.5">
              <span
                aria-hidden="true"
                className="h-1.5 w-1.5 rounded-full bg-[var(--status-success-ink)]"
              />
              <span>Com horários disponíveis</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-tinta-suave/30" />
              <span>Sem horários</span>
            </span>
          </div>
        </div>

        <form
          onSubmit={confirmarReagendamento}
          className="flex flex-col gap-3 rounded-xl border border-borda bg-elevated p-3"
        >
          <div className="border-b border-borda/80 pb-2">
            <p className="text-xs font-semibold text-tinta">
              {formatarCabecalhoDia(diaSelecionado)}
            </p>
            <p className="font-mono text-[11px] text-tinta-suave tabular-nums">
              {formatarDataCurtaDDMMYYYY(diaSelecionado)}
            </p>
          </div>

          {horariosDiaEstado.status === 'carregando' && (
            <div
              role="status"
              aria-live="polite"
              aria-label="Carregando horários disponíveis"
              className="grid grid-cols-3 gap-1.5 xl:grid-cols-2"
            >
              {Array.from({ length: 6 }).map((_, idx) => (
                <Skeleton key={idx} className="h-8 w-full rounded-lg" />
              ))}
            </div>
          )}

          {horariosDiaEstado.status === 'erro' && (
            <ErrorState mensagem={horariosDiaEstado.mensagem} />
          )}

          {horariosDiaEstado.status === 'sucesso' && horariosDisponiveis.length === 0 && (
            <p className="py-3 text-xs text-tinta-suave">
              Nenhum horário disponível nesta data para {agendamento.profissional_nome}.
            </p>
          )}

          {horariosDiaEstado.status === 'sucesso' && horariosDisponiveis.length > 0 && (
            <div
              role="group"
              aria-label={`Horários disponíveis em ${formatarDataCurtaDDMMYYYY(diaSelecionado)}`}
              className="grid max-h-56 grid-cols-3 gap-1.5 overflow-y-auto pr-0.5 xl:grid-cols-2"
            >
              {horariosDisponiveis.map((iso) => {
                const { hora } = extrairDataHoraBRT(iso);
                const selecionado = horarioSelecionado === iso;
                const ehHorarioAtual =
                  new Date(iso).getTime() === new Date(agendamento.data_hora).getTime();
                return (
                  <button
                    key={iso}
                    type="button"
                    aria-pressed={selecionado}
                    onClick={() => {
                      setHorarioSelecionado(iso);
                      setErro(null);
                      setSucesso(null);
                    }}
                    className={`foco-visivel cursor-pointer rounded-lg border px-2 py-1.5 font-mono text-xs font-semibold tabular-nums transition-colors ${
                      selecionado
                        ? 'border-acento bg-acento text-acento-tinta'
                        : ehHorarioAtual
                          ? 'border-acento/50 bg-acento-suave/60 text-acento-suave-tinta hover:border-acento'
                          : 'border-borda bg-subtle/50 text-tinta hover:border-borda-forte hover:bg-subtle'
                    }`}
                  >
                    {hora}
                  </button>
                );
              })}
            </div>
          )}

          {erro && <ErrorState mensagem={erro} />}
          {sucesso && (
            <p
              role="status"
              aria-live="polite"
              className="text-xs font-medium text-[var(--status-success-ink)]"
            >
              {sucesso}
            </p>
          )}

          <div className="mt-auto flex flex-col gap-1.5 pt-1">
            {horarioSelecionadoFormatado && (
              <p className="text-[11px] text-tinta-secundaria">
                Selecionado:{' '}
                <span className="font-mono font-semibold text-tinta tabular-nums">
                  {horarioSelecionadoFormatado}
                </span>
              </p>
            )}
            <Button
              type="submit"
              tamanho="sm"
              disabled={salvando || !horarioSelecionado}
              className="w-full"
            >
              {salvando ? 'Confirmando…' : 'Confirmar horário'}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
