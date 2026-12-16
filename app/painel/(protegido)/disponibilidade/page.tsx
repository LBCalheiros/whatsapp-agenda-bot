'use client';

import { useEffect, useMemo, useState, useSyncExternalStore, FormEvent } from 'react';
import { useApiPolling } from '@/hooks/useApiPolling';
import { apiFetch, ApiError } from '@/lib/apiClient';
import { useSessao } from '@/components/painel/SessaoProvider';
import {
  inscreverPreferenciaDisponibilidade,
  lerProfissionalDisponibilidadeSalvo,
  limparProfissionalDisponibilidadeSalvo,
  resolverProfissionalIdEfetivo,
  salvarProfissionalDisponibilidade,
} from '@/lib/preferenciaDisponibilidade';
import { formatarDataHoraBRT } from '@/lib/formatacao';
import {
  bloquearSobrepoeDiaBRT,
  bloquearSobrepoePeriodoBRT,
  formatarCabecalhoDia,
  formatarDataCurtaDDMMYYYY,
  montarIntervaloBloqueioBRT,
  obterDiaSemana,
  obterHojeYYYYMMDD,
} from '@/lib/calendario';
import { CalendarioMensal } from '@/components/ui/CalendarioMensal';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Skeleton, SkeletonLinhas } from '@/components/ui/Skeleton';
import { ErrorState } from '@/components/ui/ErrorState';
import { SeletorProfissional } from './SeletorProfissional';

type Regra = {
  id: number;
  dia_semana: number;
  horario_inicio: string;
  horario_fim: string;
};

type Bloqueio = {
  id: number;
  inicio: string;
  fim: string;
  motivo: string | null;
};

type Configuracoes = {
  profissionalId: number;
  antecedenciaMinimaHoras: number;
};

type Profissional = {
  id: number;
  nome: string;
  padrao?: boolean;
};

const NOMES_DIAS = [
  'Domingo',
  'Segunda-feira',
  'Terça-feira',
  'Quarta-feira',
  'Quinta-feira',
  'Sexta-feira',
  'Sábado',
];

const INTERVALO_POLLING_MS = 60000;

const formatarDataHora = formatarDataHoraBRT;

function LinhaDia({
  diaSemana,
  regra,
  onSalvar,
  onRemover,
}: {
  diaSemana: number;
  regra: Regra | undefined;
  onSalvar: (dados: {
    diaSemana: number;
    horarioInicio: string;
    horarioFim: string;
  }) => Promise<void>;
  onRemover: (diaSemana: number) => Promise<void>;
}) {
  const [editando, setEditando] = useState(false);
  const [horarioInicio, setHorarioInicio] = useState(regra?.horario_inicio.slice(0, 5) ?? '09:00');
  const [horarioFim, setHorarioFim] = useState(regra?.horario_fim.slice(0, 5) ?? '18:00');
  const [salvando, setSalvando] = useState(false);

  async function salvar(evento: FormEvent) {
    evento.preventDefault();
    setSalvando(true);
    try {
      await onSalvar({ diaSemana, horarioInicio, horarioFim });
      setEditando(false);
    } finally {
      setSalvando(false);
    }
  }

  async function remover() {
    if (!confirm(`Fechar ${NOMES_DIAS[diaSemana]}? Nenhum horário será oferecido nesse dia.`)) {
      return;
    }
    setSalvando(true);
    try {
      await onRemover(diaSemana);
    } finally {
      setSalvando(false);
    }
  }

  if (editando) {
    return (
      <form
        onSubmit={salvar}
        className="animate-painel flex flex-col gap-3 rounded-xl border border-acento/40 bg-subtle/60 p-3.5 sm:flex-row sm:flex-wrap sm:items-center"
      >
        <span className="text-sm font-semibold text-tinta sm:w-32">{NOMES_DIAS[diaSemana]}</span>
        <div className="flex flex-wrap items-center gap-2">
          <input
            aria-label={`Horário inicial de ${NOMES_DIAS[diaSemana]}`}
            type="time"
            value={horarioInicio}
            onChange={(e) => setHorarioInicio(e.target.value)}
            className="campo-base font-mono tabular-nums"
          />
          <span className="text-xs text-tinta-suave">até</span>
          <input
            aria-label={`Horário final de ${NOMES_DIAS[diaSemana]}`}
            type="time"
            value={horarioFim}
            onChange={(e) => setHorarioFim(e.target.value)}
            className="campo-base font-mono tabular-nums"
          />
        </div>
        <div className="flex items-center gap-2 sm:ml-auto">
          <Button type="submit" tamanho="sm" disabled={salvando}>
            {salvando ? 'Salvando…' : 'Salvar'}
          </Button>
          <Button variante="fantasma" tamanho="sm" onClick={() => setEditando(false)}>
            Cancelar
          </Button>
        </div>
      </form>
    );
  }

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-borda py-3 last:border-0">
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1">
        <span className="w-32 shrink-0 text-sm font-semibold text-tinta">
          {NOMES_DIAS[diaSemana]}
        </span>
        {regra ? (
          <div className="flex flex-wrap items-center gap-2">
            <Badge tom="sucesso">Aberto</Badge>
            <span className="font-mono text-xs text-tinta-secundaria tabular-nums">
              {regra.horario_inicio.slice(0, 5)} às {regra.horario_fim.slice(0, 5)}
            </span>
          </div>
        ) : (
          <Badge tom="neutro">Fechado</Badge>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-3">
        <button
          type="button"
          onClick={() => setEditando(true)}
          className="foco-visivel cursor-pointer rounded text-xs font-semibold text-acento hover:underline"
        >
          {regra ? 'Editar' : 'Abrir'}
        </button>
        {regra && (
          <button
            type="button"
            onClick={remover}
            disabled={salvando}
            className="foco-visivel cursor-pointer rounded text-xs font-medium text-tinta-suave hover:text-[var(--status-danger-ink)] hover:underline disabled:opacity-50"
          >
            Fechar
          </button>
        )}
      </div>
    </div>
  );
}

function SecaoAntecedenciaMinima({
  profissionalId,
  habilitado,
}: {
  profissionalId: number | null;
  habilitado: boolean;
}) {
  const query = profissionalId ? `?profissionalId=${profissionalId}` : '';
  const configEstado = useApiPolling<Configuracoes>(
    habilitado ? `/api/disponibilidade/configuracoes${query}` : null,
    INTERVALO_POLLING_MS,
  );
  const [horas, setHoras] = useState<number | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [salvo, setSalvo] = useState(false);

  const valorAtual =
    horas ?? (configEstado.status === 'sucesso' ? configEstado.dados.antecedenciaMinimaHoras : 2);

  async function salvar(evento: FormEvent) {
    evento.preventDefault();
    setErro(null);
    setSalvo(false);
    setSalvando(true);
    try {
      await apiFetch('/api/disponibilidade/configuracoes', {
        method: 'PUT',
        body: JSON.stringify({
          antecedenciaMinimaHoras: valorAtual,
          ...(profissionalId ? { profissionalId } : {}),
        }),
      });
      setSalvo(true);
    } catch (error) {
      setErro(error instanceof ApiError ? error.message : 'Erro inesperado');
    } finally {
      setSalvando(false);
    }
  }

  if (configEstado.status === 'carregando') {
    return (
      <div
        role="status"
        aria-live="polite"
        aria-label="Carregando antecedência mínima"
        className="flex min-h-[76px] flex-col justify-center gap-3"
      >
        <div className="flex flex-wrap items-center gap-2.5">
          <Skeleton className="h-9 w-64 max-w-full" />
          <Skeleton className="h-9 w-20" />
        </div>
        <Skeleton className="h-3.5 w-80 max-w-full" />
      </div>
    );
  }

  if (configEstado.status === 'erro') {
    return <ErrorState mensagem={configEstado.mensagem} />;
  }

  return (
    <form onSubmit={salvar} className="flex min-h-[76px] flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2.5">
        <label className="flex flex-wrap items-center gap-2 text-sm text-tinta-secundaria">
          <span>Exigir pelo menos</span>
          <input
            name="antecedenciaMinimaHoras"
            type="number"
            min={0}
            value={valorAtual}
            onChange={(e) => {
              setHoras(Number(e.target.value));
              setSalvo(false);
            }}
            className="campo-base w-20 font-mono tabular-nums"
          />
          <span>horas de antecedência para agendar ou reagendar</span>
        </label>
        <Button type="submit" tamanho="sm" disabled={salvando}>
          {salvando ? 'Salvando…' : 'Salvar'}
        </Button>
        {salvo && (
          <span
            role="status"
            aria-live="polite"
            className="text-xs font-medium text-[var(--status-success-ink)]"
          >
            Salvo.
          </span>
        )}
      </div>

      {erro && <ErrorState mensagem={erro} />}

      <p className="text-xs text-tinta-suave">
        Vale para o atendimento pelo WhatsApp. Reagendamentos feitos pelo painel ignoram esse
        limite.
      </p>
    </form>
  );
}

export default function DisponibilidadePage() {
  const [erroBloqueio, setErroBloqueio] = useState<string | null>(null);
  const [salvandoBloqueio, setSalvandoBloqueio] = useState(false);

  const hoje = useMemo(() => obterHojeYYYYMMDD(), []);
  const [dataInicioBloqueio, setDataInicioBloqueio] = useState(hoje);
  const [dataFimBloqueio, setDataFimBloqueio] = useState(hoje);
  const [diaInteiro, setDiaInteiro] = useState(true);
  const [horaInicioBloqueio, setHoraInicioBloqueio] = useState('09:00');
  const [horaFimBloqueio, setHoraFimBloqueio] = useState('18:00');
  const [motivoBloqueio, setMotivoBloqueio] = useState('');
  const [mesCalendario, setMesCalendario] = useState(hoje);
  const [diaSelecionado, setDiaSelecionado] = useState(hoje);
  const [ancoraSelecao, setAncoraSelecao] = useState<string | null>(null);

  const { role, escopoSessao } = useSessao();
  const souGerente = role === 'gerente';

  const profissionalSalvo = useSyncExternalStore<number | null | undefined>(
    inscreverPreferenciaDisponibilidade,
    () => (souGerente ? lerProfissionalDisponibilidadeSalvo(escopoSessao) : null),
    () => (souGerente ? undefined : null),
  );
  const preferenciaPronta = !souGerente || profissionalSalvo !== undefined;

  const profissionaisEstado = useApiPolling<Profissional[]>(
    souGerente ? '/api/profissionais' : null,
    60000,
  );

  const profissionalEfetivoId = !souGerente
    ? null
    : profissionaisEstado.status === 'sucesso'
      ? resolverProfissionalIdEfetivo(profissionalSalvo, profissionaisEstado.dados)
      : typeof profissionalSalvo === 'number'
        ? profissionalSalvo
        : null;

  useEffect(() => {
    if (
      souGerente &&
      profissionaisEstado.status === 'sucesso' &&
      typeof profissionalSalvo === 'number' &&
      !profissionaisEstado.dados.some((p) => p.id === profissionalSalvo)
    ) {
      limparProfissionalDisponibilidadeSalvo();
    }
  }, [souGerente, profissionaisEstado, profissionalSalvo]);

  const queryIsolada =
    souGerente && profissionalEfetivoId ? `?profissionalId=${profissionalEfetivoId}` : '';

  const regrasEstado = useApiPolling<Regra[]>(
    preferenciaPronta ? `/api/disponibilidade/regras${queryIsolada}` : null,
    INTERVALO_POLLING_MS,
  );
  const bloqueiosEstado = useApiPolling<Bloqueio[]>(
    preferenciaPronta ? `/api/disponibilidade/bloqueios${queryIsolada}` : null,
    INTERVALO_POLLING_MS,
  );

  const regrasPorDiaSemana = useMemo(() => {
    const mapa = new Map<number, Regra>();
    if (regrasEstado.status === 'sucesso') {
      for (const r of regrasEstado.dados) {
        mapa.set(r.dia_semana, r);
      }
    }
    return mapa;
  }, [regrasEstado]);

  const bloqueios = useMemo(
    () => (bloqueiosEstado.status === 'sucesso' ? bloqueiosEstado.dados : []),
    [bloqueiosEstado],
  );

  const ehPeriodoMultiplo = dataInicioBloqueio !== dataFimBloqueio;
  const regraDiaSelecionado = regrasPorDiaSemana.get(obterDiaSemana(diaSelecionado));

  const bloqueiosDoPeriodo = useMemo(
    () =>
      bloqueios.filter((b) =>
        bloquearSobrepoePeriodoBRT(b.inicio, b.fim, dataInicioBloqueio, dataFimBloqueio),
      ),
    [bloqueios, dataInicioBloqueio, dataFimBloqueio],
  );

  function selecionarDiaCalendario(dataYYYYMMDD: string) {
    setErroBloqueio(null);
    setDiaSelecionado(dataYYYYMMDD);
    if (!dataYYYYMMDD.startsWith(mesCalendario.slice(0, 7))) {
      setMesCalendario(dataYYYYMMDD);
    }

    if (!ancoraSelecao) {
      setAncoraSelecao(dataYYYYMMDD);
      setDataInicioBloqueio(dataYYYYMMDD);
      setDataFimBloqueio(dataYYYYMMDD);
      const regra = regrasPorDiaSemana.get(obterDiaSemana(dataYYYYMMDD));
      setHoraInicioBloqueio(regra ? regra.horario_inicio.slice(0, 5) : '09:00');
      setHoraFimBloqueio(regra ? regra.horario_fim.slice(0, 5) : '18:00');
      return;
    }

    if (dataYYYYMMDD === ancoraSelecao) {
      setAncoraSelecao(null);
      return;
    }

    const [inicio, fim] =
      dataYYYYMMDD < ancoraSelecao ? [dataYYYYMMDD, ancoraSelecao] : [ancoraSelecao, dataYYYYMMDD];
    setDataInicioBloqueio(inicio);
    setDataFimBloqueio(fim);
    setAncoraSelecao(null);
  }

  async function salvarRegra(dados: {
    diaSemana: number;
    horarioInicio: string;
    horarioFim: string;
  }) {
    setErroBloqueio(null);
    try {
      await apiFetch('/api/disponibilidade/regras', {
        method: 'PUT',
        body: JSON.stringify({
          ...dados,
          ...(souGerente && profissionalEfetivoId ? { profissionalId: profissionalEfetivoId } : {}),
        }),
      });
    } catch (error) {
      setErroBloqueio(error instanceof ApiError ? error.message : 'Erro ao salvar expediente');
      throw error;
    }
  }

  async function removerRegra(diaSemana: number) {
    setErroBloqueio(null);
    try {
      await apiFetch(`/api/disponibilidade/regras/${diaSemana}${queryIsolada}`, {
        method: 'DELETE',
      });
    } catch (error) {
      setErroBloqueio(error instanceof ApiError ? error.message : 'Erro ao fechar dia');
    }
  }

  async function criarBloqueio(evento: FormEvent) {
    evento.preventDefault();
    setErroBloqueio(null);

    const intervalo = montarIntervaloBloqueioBRT({
      dataInicio: dataInicioBloqueio,
      dataFim: dataFimBloqueio,
      diaInteiro,
      horaInicio: horaInicioBloqueio,
      horaFim: horaFimBloqueio,
    });

    if (!intervalo.ok) {
      setErroBloqueio(intervalo.erro);
      return;
    }

    setSalvandoBloqueio(true);
    try {
      await apiFetch('/api/disponibilidade/bloqueios', {
        method: 'POST',
        body: JSON.stringify({
          inicio: intervalo.inicio,
          fim: intervalo.fim,
          motivo: motivoBloqueio.trim() || undefined,
          ...(souGerente && profissionalEfetivoId ? { profissionalId: profissionalEfetivoId } : {}),
        }),
      });
      setMotivoBloqueio('');
      setAncoraSelecao(null);
    } catch (error) {
      setErroBloqueio(error instanceof ApiError ? error.message : 'Erro inesperado');
    } finally {
      setSalvandoBloqueio(false);
    }
  }

  async function removerBloqueio(id: number) {
    if (!confirm('Remover este bloqueio?')) return;
    setErroBloqueio(null);
    try {
      await apiFetch(`/api/disponibilidade/bloqueios/${id}${queryIsolada}`, {
        method: 'DELETE',
      });
    } catch (error) {
      setErroBloqueio(error instanceof ApiError ? error.message : 'Erro ao remover bloqueio');
    }
  }

  return (
    <div className="flex max-w-4xl flex-col gap-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-tinta sm:text-3xl">
            Disponibilidade
          </h1>
          <p className="mt-1 text-sm text-tinta-suave">
            Configure expediente semanal, antecedência mínima e bloqueios de agenda.
          </p>
        </div>

        {souGerente && (
          <div className="flex min-h-[52px] items-center sm:min-w-[256px] sm:justify-end">
            <SeletorProfissional
              profissionais={
                profissionaisEstado.status === 'sucesso' ? profissionaisEstado.dados : []
              }
              selecionadoId={profissionalEfetivoId}
              carregando={!preferenciaPronta || profissionaisEstado.status === 'carregando'}
              onSelecionar={(novoId) => {
                salvarProfissionalDisponibilidade(escopoSessao, novoId);
                setErroBloqueio(null);
                setAncoraSelecao(null);
              }}
            />
          </div>
        )}
      </div>

      <Card>
        <h2 className="mb-3 border-b border-borda pb-3 text-base font-semibold text-tinta">
          Dias de atendimento
        </h2>

        <div className="min-h-[346px]">
          {regrasEstado.status === 'carregando' && (
            <SkeletonLinhas
              linhas={7}
              alturaLinha="h-[41px]"
              rotulo="Carregando expediente semanal…"
            />
          )}
          {regrasEstado.status === 'erro' && <ErrorState mensagem={regrasEstado.mensagem} />}

          {regrasEstado.status === 'sucesso' && (
            <div className="flex flex-col">
              {Array.from({ length: 7 }, (_, diaSemana) => (
                <LinhaDia
                  key={`${profissionalEfetivoId ?? 'padrao'}-${diaSemana}`}
                  diaSemana={diaSemana}
                  regra={regrasEstado.dados.find((r) => r.dia_semana === diaSemana)}
                  onSalvar={salvarRegra}
                  onRemover={removerRegra}
                />
              ))}
            </div>
          )}
        </div>
      </Card>

      <Card>
        <h2 className="mb-3 border-b border-borda pb-3 text-base font-semibold text-tinta">
          Antecedência mínima
        </h2>
        <SecaoAntecedenciaMinima
          key={profissionalEfetivoId ?? 'padrao'}
          profissionalId={souGerente ? profissionalEfetivoId : null}
          habilitado={preferenciaPronta}
        />
      </Card>

      <Card className="flex flex-col gap-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-borda pb-3">
          <div>
            <h2 className="text-base font-semibold text-tinta">Bloqueios</h2>
            <p className="text-xs text-tinta-suave">
              {ancoraSelecao
                ? `Início em ${formatarDataCurtaDDMMYYYY(ancoraSelecao)}: clique em outra data para selecionar um período ou bloqueie no painel ao lado.`
                : 'Selecione um dia ou período no calendário para consultar e criar bloqueios.'}
            </p>
          </div>
          {ancoraSelecao && (
            <Button
              type="button"
              variante="fantasma"
              tamanho="sm"
              onClick={() => setAncoraSelecao(null)}
            >
              Cancelar seleção
            </Button>
          )}
        </div>

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_288px]">
          <div className="flex flex-col gap-3">
            <CalendarioMensal
              ariaLabel="Calendário mensal de disponibilidade e bloqueios"
              mesReferencia={mesCalendario}
              onMudarMesReferencia={setMesCalendario}
              onSelecionarDia={selecionarDiaCalendario}
              diaSelecionado={diaSelecionado}
              intervaloInicio={dataInicioBloqueio}
              intervaloFim={dataFimBloqueio}
              carregando={
                regrasEstado.status === 'carregando' || bloqueiosEstado.status === 'carregando'
              }
              onIrParaHoje={() => {
                setErroBloqueio(null);
                setAncoraSelecao(null);
                setDiaSelecionado(hoje);
                setMesCalendario(hoje);
                setDataInicioBloqueio(hoje);
                setDataFimBloqueio(hoje);
              }}
              desabilitarDia={(dia) => dia.data < hoje}
              descreverDia={(dia) => {
                if (dia.data < hoje) return 'data passada';
                const regra = regrasPorDiaSemana.get(obterDiaSemana(dia.data));
                const temBloqueio = bloqueios.some((b) =>
                  bloquearSobrepoeDiaBRT(b.inicio, b.fim, dia.data),
                );
                if (temBloqueio) return 'com bloqueio';
                return regra
                  ? `aberto ${regra.horario_inicio.slice(0, 5)} às ${regra.horario_fim.slice(0, 5)}`
                  : 'fechado';
              }}
              renderConteudoDia={(dia) => {
                if (dia.data < hoje) return null;
                const regra = regrasPorDiaSemana.get(obterDiaSemana(dia.data));
                const temBloqueio = bloqueios.some((b) =>
                  bloquearSobrepoeDiaBRT(b.inicio, b.fim, dia.data),
                );
                return (
                  <span
                    aria-hidden="true"
                    className={`h-1.5 w-1.5 rounded-full ${
                      temBloqueio
                        ? 'bg-[var(--status-warning-ink)]'
                        : regra
                          ? 'bg-[var(--status-success-ink)]'
                          : 'bg-tinta-suave/30'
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
                <span>Aberto pelo expediente</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span
                  aria-hidden="true"
                  className="h-1.5 w-1.5 rounded-full bg-[var(--status-warning-ink)]"
                />
                <span>Com bloqueio</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-tinta-suave/30" />
                <span>Fechado</span>
              </span>
            </div>
          </div>

          <aside className="flex flex-col gap-3 rounded-xl border border-borda bg-subtle/40 p-3.5">
            <div className="flex items-start justify-between gap-2 border-b border-borda/80 pb-2.5">
              <div>
                <h3 className="text-sm font-bold text-tinta">
                  {ehPeriodoMultiplo ? 'Período selecionado' : formatarCabecalhoDia(diaSelecionado)}
                </h3>
                <p className="mt-0.5 font-mono text-[11px] text-tinta-suave tabular-nums">
                  {ehPeriodoMultiplo
                    ? `${formatarDataCurtaDDMMYYYY(dataInicioBloqueio)} até ${formatarDataCurtaDDMMYYYY(dataFimBloqueio)}`
                    : formatarDataCurtaDDMMYYYY(diaSelecionado)}
                </p>
              </div>
              {ehPeriodoMultiplo && (
                <button
                  type="button"
                  onClick={() => {
                    setErroBloqueio(null);
                    setAncoraSelecao(null);
                    setDataInicioBloqueio(diaSelecionado);
                    setDataFimBloqueio(diaSelecionado);
                  }}
                  className="foco-visivel shrink-0 cursor-pointer rounded text-[11px] font-semibold text-acento hover:underline"
                >
                  Limpar período
                </button>
              )}
            </div>

            {!ehPeriodoMultiplo && (
              <div className="flex flex-col gap-1.5 text-xs">
                <span className="font-semibold text-tinta-secundaria">Expediente</span>
                {regraDiaSelecionado ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tom="sucesso">Aberto</Badge>
                    <span className="font-mono text-tinta tabular-nums">
                      {regraDiaSelecionado.horario_inicio.slice(0, 5)} às{' '}
                      {regraDiaSelecionado.horario_fim.slice(0, 5)}
                    </span>
                  </div>
                ) : (
                  <div className="flex items-center gap-2">
                    <Badge tom="neutro">Fechado</Badge>
                  </div>
                )}
              </div>
            )}

            <div className="flex flex-col gap-1.5 text-xs">
              <span className="font-semibold text-tinta-secundaria">
                {ehPeriodoMultiplo ? 'Bloqueios no período' : 'Bloqueios do dia'}
              </span>
              {bloqueiosDoPeriodo.length === 0 ? (
                <p className="text-tinta-suave">
                  {ehPeriodoMultiplo
                    ? 'Nenhum bloqueio neste período.'
                    : 'Nenhum bloqueio neste dia.'}
                </p>
              ) : (
                <ul className="flex flex-col gap-1.5">
                  {bloqueiosDoPeriodo.map((b) => (
                    <li
                      key={b.id}
                      className="flex flex-col gap-1 rounded-lg border border-borda bg-elevated p-2"
                    >
                      <span className="font-mono text-[11px] text-tinta tabular-nums">
                        {formatarDataHora(b.inicio)} até {formatarDataHora(b.fim)}
                      </span>
                      {b.motivo && <span className="text-[11px] text-tinta-suave">{b.motivo}</span>}
                      <button
                        type="button"
                        onClick={() => removerBloqueio(b.id)}
                        className="foco-visivel self-start rounded text-[11px] font-medium text-[var(--status-danger-ink)] hover:underline"
                      >
                        Remover
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <form
              onSubmit={criarBloqueio}
              className="mt-auto flex flex-col gap-2.5 border-t border-borda/80 pt-3"
            >
              <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-tinta">
                <input
                  type="checkbox"
                  name="diaInteiro"
                  checked={diaInteiro}
                  onChange={(e) => {
                    setDiaInteiro(e.target.checked);
                    setErroBloqueio(null);
                  }}
                  className="foco-visivel h-4 w-4 rounded border-borda accent-[var(--acento)]"
                />
                <span>Dia inteiro</span>
              </label>

              {!diaInteiro && (
                <div className="grid grid-cols-2 gap-2">
                  <label className="flex flex-col gap-1 text-xs font-medium text-tinta-suave">
                    Início
                    <input
                      name="horaInicioBloqueio"
                      type="time"
                      value={horaInicioBloqueio}
                      onChange={(e) => {
                        setHoraInicioBloqueio(e.target.value);
                        setErroBloqueio(null);
                      }}
                      className="campo-base w-full font-mono tabular-nums"
                    />
                  </label>
                  <label className="flex flex-col gap-1 text-xs font-medium text-tinta-suave">
                    Fim
                    <input
                      name="horaFimBloqueio"
                      type="time"
                      value={horaFimBloqueio}
                      onChange={(e) => {
                        setHoraFimBloqueio(e.target.value);
                        setErroBloqueio(null);
                      }}
                      className="campo-base w-full font-mono tabular-nums"
                    />
                  </label>
                </div>
              )}

              <label className="flex flex-col gap-1 text-xs font-medium text-tinta-suave">
                Motivo (opcional)
                <input
                  name="motivoBloqueio"
                  type="text"
                  maxLength={200}
                  value={motivoBloqueio}
                  onChange={(e) => setMotivoBloqueio(e.target.value)}
                  placeholder="Ex: férias…"
                  className="campo-base w-full"
                />
              </label>

              {erroBloqueio && <ErrorState mensagem={erroBloqueio} />}

              <Button type="submit" disabled={salvandoBloqueio} className="w-full">
                {salvandoBloqueio
                  ? 'Bloqueando…'
                  : ehPeriodoMultiplo
                    ? 'Bloquear período'
                    : 'Bloquear dia'}
              </Button>
            </form>
          </aside>
        </div>

        <div className="min-h-[56px] border-t border-borda pt-3">
          <h3 className="mb-2 text-xs font-semibold text-tinta-secundaria">Bloqueios futuros</h3>
          {bloqueiosEstado.status === 'carregando' && (
            <SkeletonLinhas linhas={1} alturaLinha="h-12" rotulo="Carregando bloqueios…" />
          )}
          {bloqueiosEstado.status === 'erro' && <ErrorState mensagem={bloqueiosEstado.mensagem} />}

          {bloqueiosEstado.status === 'sucesso' && (
            <ul className="flex flex-col divide-y divide-borda">
              {bloqueiosEstado.dados.length === 0 && (
                <li className="py-4 text-center text-xs text-tinta-suave">
                  Nenhum bloqueio futuro cadastrado.
                </li>
              )}
              {bloqueiosEstado.dados.map((bloqueio) => (
                <li
                  key={bloqueio.id}
                  className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm first:pt-1 last:pb-0"
                >
                  <div className="min-w-0">
                    <p className="font-mono text-xs text-tinta tabular-nums">
                      {formatarDataHora(bloqueio.inicio)} até {formatarDataHora(bloqueio.fim)}
                    </p>
                    {bloqueio.motivo && (
                      <p className="mt-0.5 text-xs text-tinta-suave break-words">
                        {bloqueio.motivo}
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => removerBloqueio(bloqueio.id)}
                    className="foco-visivel cursor-pointer rounded text-xs font-medium text-[var(--status-danger-ink)] hover:underline"
                  >
                    Remover
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </Card>
    </div>
  );
}
