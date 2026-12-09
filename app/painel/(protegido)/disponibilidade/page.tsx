'use client';

import { useState, FormEvent } from 'react';
import { useApiPolling } from '@/hooks/useApiPolling';
import { apiFetch, ApiError } from '@/lib/apiClient';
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
  intervalo_minutos: number;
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

type EuMesmo = {
  id: number;
  email: string;
  role: 'gerente' | 'funcionario';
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

function formatarDataHora(iso: string): string {
  return new Date(iso).toLocaleString('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function paraInputDatetimeLocal(data: Date): string {
  const partes = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(data);
  return partes.replace(' ', 'T');
}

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
    intervaloMinutos: number;
  }) => Promise<void>;
  onRemover: (diaSemana: number) => Promise<void>;
}) {
  const [editando, setEditando] = useState(false);
  const [horarioInicio, setHorarioInicio] = useState(regra?.horario_inicio.slice(0, 5) ?? '09:00');
  const [horarioFim, setHorarioFim] = useState(regra?.horario_fim.slice(0, 5) ?? '18:00');
  const [intervaloMinutos, setIntervaloMinutos] = useState(regra?.intervalo_minutos ?? 30);
  const [salvando, setSalvando] = useState(false);

  async function salvar(evento: FormEvent) {
    evento.preventDefault();
    setSalvando(true);
    try {
      await onSalvar({ diaSemana, horarioInicio, horarioFim, intervaloMinutos });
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
          <input
            aria-label={`Intervalo em minutos de ${NOMES_DIAS[diaSemana]}`}
            type="number"
            min={5}
            step={5}
            value={intervaloMinutos}
            onChange={(e) => setIntervaloMinutos(Number(e.target.value))}
            className="campo-base w-20 font-mono tabular-nums"
          />
          <span className="text-xs text-tinta-suave">min/consulta</span>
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
            <span className="text-xs text-tinta-suave">
              intervalo de {regra.intervalo_minutos} min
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
  refreshKey,
}: {
  profissionalId: number | null;
  refreshKey: number;
}) {
  const query = profissionalId ? `&profissionalId=${profissionalId}` : '';
  const configEstado = useApiPolling<Configuracoes>(
    `/api/disponibilidade/configuracoes?_r=${refreshKey}${query}`,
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
  const [refreshKey, setRefreshKey] = useState(0);
  const [erroBloqueio, setErroBloqueio] = useState<string | null>(null);
  const [salvandoBloqueio, setSalvandoBloqueio] = useState(false);

  const [profissionalSelecionadoId, setProfissionalSelecionadoId] = useState<number | null>(null);

  const agora = new Date();
  const daquiUmaHora = new Date(agora.getTime() + 60 * 60 * 1000);
  const [inicioBloqueio, setInicioBloqueio] = useState(paraInputDatetimeLocal(agora));
  const [fimBloqueio, setFimBloqueio] = useState(paraInputDatetimeLocal(daquiUmaHora));
  const [motivoBloqueio, setMotivoBloqueio] = useState('');

  const euEstado = useApiPolling<EuMesmo>('/api/auth/me', 60000);
  const souGerente = euEstado.status === 'sucesso' && euEstado.dados.role === 'gerente';

  const profissionaisEstado = useApiPolling<Profissional[]>(
    souGerente ? '/api/profissionais' : null,
    60000,
  );

  const idProfissionalPadrao =
    profissionaisEstado.status === 'sucesso' && profissionaisEstado.dados.length > 0
      ? Math.min(...profissionaisEstado.dados.map((p) => p.id))
      : null;

  const query = profissionalSelecionadoId ? `&profissionalId=${profissionalSelecionadoId}` : '';
  const queryIsolada = profissionalSelecionadoId
    ? `?profissionalId=${profissionalSelecionadoId}`
    : '';

  const regrasEstado = useApiPolling<Regra[]>(
    `/api/disponibilidade/regras?_r=${refreshKey}${query}`,
    INTERVALO_POLLING_MS,
  );
  const bloqueiosEstado = useApiPolling<Bloqueio[]>(
    `/api/disponibilidade/bloqueios?_r=${refreshKey}${query}`,
    INTERVALO_POLLING_MS,
  );

  function forcarAtualizacao() {
    setRefreshKey((k) => k + 1);
  }

  async function salvarRegra(dados: {
    diaSemana: number;
    horarioInicio: string;
    horarioFim: string;
    intervaloMinutos: number;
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
      forcarAtualizacao();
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
      forcarAtualizacao();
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
      forcarAtualizacao();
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
      forcarAtualizacao();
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
                  forcarAtualizacao();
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
          refreshKey={refreshKey}
        />
      </Card>

      <Card className="flex flex-col gap-4">
        <h2 className="border-b border-borda pb-3 text-base font-semibold text-tinta">Bloqueios</h2>

        {erroBloqueio && <ErrorState mensagem={erroBloqueio} />}

        <form
          onSubmit={criarBloqueio}
          className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4"
        >
          <label className="flex flex-col gap-1 text-xs font-medium text-tinta-suave">
            Início
            <input
              name="inicioBloqueio"
              type="datetime-local"
              value={inicioBloqueio}
              onChange={(e) => setInicioBloqueio(e.target.value)}
              className="campo-base w-full font-mono tabular-nums"
            />
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium text-tinta-suave">
            Fim
            <input
              name="fimBloqueio"
              type="datetime-local"
              value={fimBloqueio}
              onChange={(e) => setFimBloqueio(e.target.value)}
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

        <div className="min-h-[56px]">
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
