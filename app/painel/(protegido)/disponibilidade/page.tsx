'use client';

import { useMemo, useState, FormEvent } from 'react';
import { useApiPolling } from '@/hooks/useApiPolling';
import { apiFetch, ApiError } from '@/lib/apiClient';
import { useSessao } from '@/components/painel/SessaoProvider';
import { formatarDataHoraBRT, paraInputDatetimeLocalBRT } from '@/lib/formatacao';
import {
  bloquearSobrepoeDiaBRT,
  formatarCabecalhoDia,
  formatarDataCurtaDDMMYYYY,
  obterDiaSemana,
  obterHojeYYYYMMDD,
} from '@/lib/calendario';
import { CalendarioMensal } from '@/components/ui/CalendarioMensal';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Skeleton, SkeletonLinhas } from '@/components/ui/Skeleton';
import { ErrorState } from '@/components/ui/ErrorState';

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
const paraInputDatetimeLocal = paraInputDatetimeLocalBRT;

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

function SecaoAntecedenciaMinima({ profissionalId }: { profissionalId: number | null }) {
  const query = profissionalId ? `?profissionalId=${profissionalId}` : '';
  const configEstado = useApiPolling<Configuracoes>(
    `/api/disponibilidade/configuracoes${query}`,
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

  const [profissionalSelecionadoId, setProfissionalSelecionadoId] = useState<number | null>(null);

  const hoje = useMemo(() => obterHojeYYYYMMDD(), []);
  const [inicioBloqueio, setInicioBloqueio] = useState(() => paraInputDatetimeLocal(new Date()));
  const [fimBloqueio, setFimBloqueio] = useState(() =>
    paraInputDatetimeLocal(new Date(Date.now() + 60 * 60 * 1000)),
  );
  const [motivoBloqueio, setMotivoBloqueio] = useState('');
  const [mesCalendario, setMesCalendario] = useState(hoje);
  const [diaSelecionado, setDiaSelecionado] = useState(hoje);
  const [ancoraSelecao, setAncoraSelecao] = useState<string | null>(null);

  const { role } = useSessao();
  const souGerente = role === 'gerente';

  const profissionaisEstado = useApiPolling<Profissional[]>(
    souGerente ? '/api/profissionais' : null,
    60000,
  );

  const idProfissionalPadrao =
    profissionaisEstado.status === 'sucesso' && profissionaisEstado.dados.length > 0
      ? Math.min(...profissionaisEstado.dados.map((p) => p.id))
      : null;

  const queryIsolada = profissionalSelecionadoId
    ? `?profissionalId=${profissionalSelecionadoId}`
    : '';

  const regrasEstado = useApiPolling<Regra[]>(
    `/api/disponibilidade/regras${queryIsolada}`,
    INTERVALO_POLLING_MS,
  );
  const bloqueiosEstado = useApiPolling<Bloqueio[]>(
    `/api/disponibilidade/bloqueios${queryIsolada}`,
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

  const regraDiaSelecionado = regrasPorDiaSemana.get(obterDiaSemana(diaSelecionado));
  const bloqueiosDiaSelecionado = useMemo(
    () => bloqueios.filter((b) => bloquearSobrepoeDiaBRT(b.inicio, b.fim, diaSelecionado)),
    [bloqueios, diaSelecionado],
  );

  const intervaloInicioData = inicioBloqueio.slice(0, 10) || null;
  const intervaloFimData = fimBloqueio.slice(0, 10) || null;

  function selecionarDiaCalendario(dataYYYYMMDD: string) {
    setDiaSelecionado(dataYYYYMMDD);
    if (!dataYYYYMMDD.startsWith(mesCalendario.slice(0, 7))) {
      setMesCalendario(dataYYYYMMDD);
    }

    if (!ancoraSelecao) {
      setAncoraSelecao(dataYYYYMMDD);
      const regra = regrasPorDiaSemana.get(obterDiaSemana(dataYYYYMMDD));
      const horaIni = regra ? regra.horario_inicio.slice(0, 5) : '09:00';
      const horaFim = regra ? regra.horario_fim.slice(0, 5) : '18:00';
      setInicioBloqueio(`${dataYYYYMMDD}T${horaIni}`);
      setFimBloqueio(`${dataYYYYMMDD}T${horaFim}`);
      return;
    }

    const [inicio, fim] =
      dataYYYYMMDD < ancoraSelecao ? [dataYYYYMMDD, ancoraSelecao] : [ancoraSelecao, dataYYYYMMDD];
    setInicioBloqueio(`${inicio}T00:00`);
    setFimBloqueio(`${fim}T23:59`);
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
          ...(profissionalSelecionadoId ? { profissionalId: profissionalSelecionadoId } : {}),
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
    setSalvandoBloqueio(true);
    try {
      await apiFetch('/api/disponibilidade/bloqueios', {
        method: 'POST',
        body: JSON.stringify({
          inicio: `${inicioBloqueio}:00-03:00`,
          fim: `${fimBloqueio}:00-03:00`,
          motivo: motivoBloqueio.trim() || undefined,
          ...(profissionalSelecionadoId ? { profissionalId: profissionalSelecionadoId } : {}),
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

        <div className="flex min-h-[42px] items-center sm:min-w-[230px] sm:justify-end">
          {souGerente && profissionaisEstado.status === 'sucesso' && (
            <label className="animate-painel flex w-full items-center gap-2 sm:w-auto">
              <span className="sr-only">Editando disponibilidade de</span>
              <select
                aria-label="Editando disponibilidade de"
                name="profissionalId"
                value={profissionalSelecionadoId ?? idProfissionalPadrao ?? ''}
                onChange={(e) => {
                  setProfissionalSelecionadoId(e.target.value ? Number(e.target.value) : null);
                }}
                className="campo-base w-full sm:w-56"
              >
                {profissionaisEstado.dados.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.nome}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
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
                  key={`${profissionalSelecionadoId ?? 'padrao'}-${diaSemana}`}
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
          key={profissionalSelecionadoId ?? 'padrao'}
          profissionalId={profissionalSelecionadoId}
        />
      </Card>

      <Card className="flex flex-col gap-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-borda pb-3">
          <div>
            <h2 className="text-base font-semibold text-tinta">Bloqueios</h2>
            <p className="text-xs text-tinta-suave">
              {ancoraSelecao
                ? `Início em ${formatarDataCurtaDDMMYYYY(ancoraSelecao)}: clique em outra data para fechar o intervalo ou ajuste os horários abaixo.`
                : 'Clique em um dia para inspecionar ou selecione início e fim no calendário.'}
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

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_260px]">
          <div className="flex flex-col gap-3">
            <CalendarioMensal
              ariaLabel="Calendário mensal de disponibilidade e bloqueios"
              mesReferencia={mesCalendario}
              onMudarMesReferencia={setMesCalendario}
              onSelecionarDia={selecionarDiaCalendario}
              diaSelecionado={diaSelecionado}
              intervaloInicio={intervaloInicioData}
              intervaloFim={intervaloFimData}
              carregando={
                regrasEstado.status === 'carregando' || bloqueiosEstado.status === 'carregando'
              }
              onIrParaHoje={() => {
                setAncoraSelecao(null);
                selecionarDiaCalendario(hoje);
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
            <div className="border-b border-borda/80 pb-2.5">
              <h3 className="text-sm font-bold text-tinta">
                {formatarCabecalhoDia(diaSelecionado)}
              </h3>
              <p className="mt-0.5 font-mono text-[11px] text-tinta-suave tabular-nums">
                {formatarDataCurtaDDMMYYYY(diaSelecionado)}
              </p>
            </div>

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

            <div className="flex flex-col gap-1.5 text-xs">
              <span className="font-semibold text-tinta-secundaria">Bloqueios do dia</span>
              {bloqueiosDiaSelecionado.length === 0 ? (
                <p className="text-tinta-suave">Nenhum bloqueio neste dia.</p>
              ) : (
                <ul className="flex flex-col gap-1.5">
                  {bloqueiosDiaSelecionado.map((b) => (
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

            <Button
              type="button"
              variante="secundario"
              tamanho="sm"
              onClick={() => {
                setAncoraSelecao(null);
                setInicioBloqueio(`${diaSelecionado}T00:00`);
                setFimBloqueio(`${diaSelecionado}T23:59`);
              }}
              className="mt-auto w-full"
            >
              Preencher dia inteiro
            </Button>
          </aside>
        </div>

        {erroBloqueio && <ErrorState mensagem={erroBloqueio} />}

        <form
          onSubmit={criarBloqueio}
          className="grid grid-cols-1 gap-3 border-t border-borda pt-4 sm:grid-cols-2 lg:grid-cols-4"
        >
          <label className="flex flex-col gap-1 text-xs font-medium text-tinta-suave">
            Início
            <input
              name="inicioBloqueio"
              type="datetime-local"
              value={inicioBloqueio}
              onChange={(e) => {
                setAncoraSelecao(null);
                setInicioBloqueio(e.target.value);
              }}
              className="campo-base w-full font-mono tabular-nums"
            />
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium text-tinta-suave">
            Fim
            <input
              name="fimBloqueio"
              type="datetime-local"
              value={fimBloqueio}
              onChange={(e) => {
                setAncoraSelecao(null);
                setFimBloqueio(e.target.value);
              }}
              className="campo-base w-full font-mono tabular-nums"
            />
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium text-tinta-suave">
            Motivo (opcional)
            <input
              name="motivoBloqueio"
              type="text"
              value={motivoBloqueio}
              onChange={(e) => setMotivoBloqueio(e.target.value)}
              placeholder="Ex: férias…"
              className="campo-base w-full"
            />
          </label>
          <div className="flex items-end">
            <Button type="submit" disabled={salvandoBloqueio} className="w-full">
              {salvandoBloqueio ? 'Adicionando…' : 'Adicionar bloqueio'}
            </Button>
          </div>
        </form>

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
