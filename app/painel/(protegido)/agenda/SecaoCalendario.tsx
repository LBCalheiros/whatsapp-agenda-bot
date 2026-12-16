'use client';

import { useEffect, useMemo, useState } from 'react';
import { useApiPolling } from '@/hooks/useApiPolling';
import { Card } from '@/components/ui/Card';
import { Badge, TomBadge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { ErrorState } from '@/components/ui/ErrorState';
import {
  adicionarDiasYYYYMMDD,
  adicionarMesesYYYYMMDD,
  agendamentoConflitaComBloqueio,
  bloquearSobrepoeDiaBRT,
  calcularIntervaloHoras,
  calcularLayoutBlocosSemana,
  criarFiltrosStatusPadrao,
  DIAS_SEMANA_CURTOS,
  expandirAgendamentoPorDiaBRT,
  extrairDataHoraBRT,
  FiltrosStatusCalendario,
  formatarCabecalhoDia,
  formatarDataCurtaDDMMYYYY,
  formatarTituloSemana,
  gerarGradeMes,
  gerarProximos7Dias,
  gerarSemana,
  MESES_NOMES,
  obterDiaSemana,
  obterHojeYYYYMMDD,
  obterIdsCanceladosSubstituidos,
  ordenarItensCalendarioDia,
  parsearFiltrosStatus,
  serializarFiltrosStatus,
  StatusAgendamentoCalendario,
  TODOS_STATUS_CALENDARIO,
} from '@/lib/calendario';
import { formatarDataHoraBRT } from '@/lib/formatacao';

export type { StatusAgendamentoCalendario };

export type AgendamentoCalendario = {
  id: number;
  cliente_id: number;
  profissional_id: number;
  servico_id: number;
  cliente_nome: string | null;
  cliente_telefone: string;
  profissional_nome: string;
  servico_nome: string;
  duracao_minutos: number;
  data_hora: string;
  status: StatusAgendamentoCalendario;
  observacoes: string | null;
};

export type BloqueioCalendario = {
  id: number;
  profissional_id: number;
  profissional_nome: string;
  inicio: string;
  fim: string;
  motivo: string | null;
};

type ItemCalendario = AgendamentoCalendario & {
  dataBRT: string;
  horaBRT: string;
  horaFimBRT: string;
  minutosInicio: number;
  duracaoNoDiaMinutos: number;
  cruzaMeiaNoite: boolean;
  ehContinuacao: boolean;
};

function rotuloHorarioCalendario(item: {
  horaBRT: string;
  horaFimBRT: string;
  cruzaMeiaNoite: boolean;
  ehContinuacao: boolean;
}): string {
  if (item.ehContinuacao) return `00:00 - ${item.horaFimBRT}`;
  if (item.cruzaMeiaNoite) return `${item.horaBRT} - ${item.horaFimBRT} (+1d)`;
  return item.horaBRT;
}

export type ModoCalendario = 'mes' | 'semana';
type TipoTransicao = 'nenhuma' | 'zoom-in' | 'zoom-out' | 'proximo' | 'anterior';

const INTERVALO_POLLING_MS = 15000;
const ALTURA_HORA_PX = 56;
const MAX_ITENS_CELULA_MES = 3;
const NOME_COOKIE_FILTROS = 'agenda_calendario_filtros';
const MAX_AGE_COOKIE_SEGUNDOS = 60 * 60 * 24 * 365;

const ROTULOS_STATUS: Record<StatusAgendamentoCalendario, string> = {
  agendado: 'Agendado',
  confirmado: 'Confirmado',
  cancelado: 'Cancelado',
  completo: 'Concluído',
  nao_compareceu: 'Não compareceu',
};

const TONS_STATUS: Record<StatusAgendamentoCalendario, TomBadge> = {
  agendado: 'info',
  confirmado: 'sucesso',
  cancelado: 'neutro',
  completo: 'acento',
  nao_compareceu: 'perigo',
};

const ESTILO_EVENTO: Record<StatusAgendamentoCalendario, string> = {
  agendado:
    'border-[var(--status-info-border)] bg-[var(--status-info-bg)] text-[var(--status-info-ink)]',
  confirmado:
    'border-[var(--status-success-border)] bg-[var(--status-success-bg)] text-[var(--status-success-ink)]',
  completo: 'border-acento/25 bg-acento-suave text-acento-suave-tinta',
  nao_compareceu:
    'border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] text-[var(--status-danger-ink)]',
  cancelado: 'border-borda bg-subtle/80 text-tinta-suave opacity-75',
};

const COR_PONTO_STATUS: Record<StatusAgendamentoCalendario, string> = {
  agendado: 'bg-[var(--status-info-ink)]',
  confirmado: 'bg-[var(--status-success-ink)]',
  completo: 'bg-acento',
  nao_compareceu: 'bg-[var(--status-danger-ink)]',
  cancelado: 'bg-tinta-suave/60',
};

const CLASSE_TRANSICAO: Record<TipoTransicao, string> = {
  nenhuma: '',
  'zoom-in': 'animate-calendario-zoom-in',
  'zoom-out': 'animate-calendario-zoom-out',
  proximo: 'animate-calendario-proximo',
  anterior: 'animate-calendario-anterior',
};

function rotuloCliente(nome: string | null): string {
  return nome?.trim() || 'Cliente sem nome';
}

function lerCookieFiltros(): FiltrosStatusCalendario {
  if (typeof document === 'undefined') return criarFiltrosStatusPadrao();
  const partes = document.cookie.split('; ');
  const prefixo = `${NOME_COOKIE_FILTROS}=`;
  const encontrado = partes.find((p) => p.startsWith(prefixo));
  if (!encontrado) return criarFiltrosStatusPadrao();
  return parsearFiltrosStatus(decodeURIComponent(encontrado.slice(prefixo.length)));
}

function salvarCookieFiltros(filtros: FiltrosStatusCalendario) {
  if (typeof document === 'undefined') return;
  const valor = encodeURIComponent(serializarFiltrosStatus(filtros));
  document.cookie = `${NOME_COOKIE_FILTROS}=${valor}; path=/; max-age=${MAX_AGE_COOKIE_SEGUNDOS}; SameSite=Lax`;
}

export function caminhoCalendarioMesAtual(agora: Date = new Date()): string {
  const hoje = obterHojeYYYYMMDD(agora);
  const grade = gerarGradeMes(hoje);
  return `/api/agendamentos?dataInicio=${grade.inicio}&dataFim=${grade.fim}`;
}

export function caminhoBloqueiosCalendarioMesAtual(agora: Date = new Date()): string {
  const hoje = obterHojeYYYYMMDD(agora);
  const grade = gerarGradeMes(hoje);
  return `/api/disponibilidade/bloqueios?escopo=agenda&dataInicio=${grade.inicio}&dataFim=${grade.fim}`;
}

export function useEstadoCalendario(
  ativo: boolean,
  modoInicial: ModoCalendario = 'mes',
  inicioSemanaAPartirDaReferenciaInicial = false,
  dataInicial?: string,
) {
  const hoje = useMemo(() => obterHojeYYYYMMDD(), []);
  const referenciaInicial = dataInicial ?? hoje;
  const [modo, setModo] = useState<ModoCalendario>(modoInicial);
  const [semanaAPartirDaReferencia, setSemanaAPartirDaReferencia] = useState<boolean>(
    inicioSemanaAPartirDaReferenciaInicial,
  );
  const [dataReferencia, setDataReferencia] = useState<string>(referenciaInicial);
  const [diaSelecionado, setDiaSelecionado] = useState<string>(referenciaInicial);
  const [agendamentoDestacadoId, setAgendamentoDestacadoId] = useState<number | null>(null);
  const [transicao, setTransicao] = useState<TipoTransicao>('nenhuma');
  const [filtrosStatus, setFiltrosStatus] = useState<FiltrosStatusCalendario>(() =>
    criarFiltrosStatusPadrao(),
  );

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- hidrata preferências do cookie no cliente após montagem
    setFiltrosStatus(lerCookieFiltros());
  }, []);

  const intervalo = useMemo(() => {
    if (modo === 'mes') return gerarGradeMes(dataReferencia);
    return semanaAPartirDaReferencia
      ? gerarProximos7Dias(dataReferencia)
      : gerarSemana(dataReferencia);
  }, [modo, dataReferencia, semanaAPartirDaReferencia]);

  const caminho = useMemo(() => {
    if (!ativo) return null;
    return `/api/agendamentos?dataInicio=${intervalo.inicio}&dataFim=${intervalo.fim}`;
  }, [ativo, intervalo.inicio, intervalo.fim]);

  const caminhoBloqueios = useMemo(() => {
    if (!ativo) return null;
    return `/api/disponibilidade/bloqueios?escopo=agenda&dataInicio=${intervalo.inicio}&dataFim=${intervalo.fim}`;
  }, [ativo, intervalo.inicio, intervalo.fim]);

  const estadoApi = useApiPolling<AgendamentoCalendario[]>(caminho, INTERVALO_POLLING_MS);
  const estadoBloqueiosApi = useApiPolling<BloqueioCalendario[]>(
    caminhoBloqueios,
    INTERVALO_POLLING_MS,
  );

  const bloqueios = useMemo(
    () => (estadoBloqueiosApi.status === 'sucesso' ? estadoBloqueiosApi.dados : []),
    [estadoBloqueiosApi],
  );

  const bloqueiosPorDia = useMemo(() => {
    const mapa = new Map<string, BloqueioCalendario[]>();
    if (bloqueios.length === 0) return mapa;
    for (const dia of intervalo.dias) {
      const doDia = bloqueios.filter((b) => bloquearSobrepoeDiaBRT(b.inicio, b.fim, dia.data));
      if (doDia.length > 0) {
        mapa.set(dia.data, doDia);
      }
    }
    return mapa;
  }, [bloqueios, intervalo.dias]);

  const bloqueiosDoDia = useMemo(
    () => bloqueiosPorDia.get(diaSelecionado) ?? [],
    [bloqueiosPorDia, diaSelecionado],
  );

  const itens = useMemo<ItemCalendario[]>(() => {
    if (estadoApi.status !== 'sucesso') return [];
    const resultado: ItemCalendario[] = [];
    for (const ag of estadoApi.dados) {
      if (!filtrosStatus[ag.status]) continue;
      for (const segmento of expandirAgendamentoPorDiaBRT(ag)) {
        resultado.push({
          ...ag,
          ...segmento,
        });
      }
    }
    return resultado;
  }, [estadoApi, filtrosStatus]);

  const porDia = useMemo(() => {
    const mapa = new Map<string, ItemCalendario[]>();
    for (const item of itens) {
      const listaDia = mapa.get(item.dataBRT);
      if (listaDia) {
        listaDia.push(item);
      } else {
        mapa.set(item.dataBRT, [item]);
      }
    }
    for (const [data, listaDia] of mapa.entries()) {
      mapa.set(data, ordenarItensCalendarioDia(listaDia));
    }
    return mapa;
  }, [itens]);

  const agendamentosDoDia = useMemo(
    () => porDia.get(diaSelecionado) ?? [],
    [porDia, diaSelecionado],
  );

  const idsConflitoBloqueio = useMemo(() => {
    const conjunto = new Set<number>();
    if (bloqueios.length === 0) return conjunto;
    for (const item of itens) {
      if (agendamentoConflitaComBloqueio(item, bloqueios)) {
        conjunto.add(item.id);
      }
    }
    return conjunto;
  }, [itens, bloqueios]);

  function alternarFiltroStatus(status: StatusAgendamentoCalendario) {
    setFiltrosStatus((anterior) => {
      const proximo = { ...anterior, [status]: !anterior[status] };
      salvarCookieFiltros(proximo);
      return proximo;
    });
  }

  function irParaHoje() {
    setTransicao(
      hoje < intervalo.inicio ? 'anterior' : hoje > intervalo.fim ? 'proximo' : 'nenhuma',
    );
    setDataReferencia(hoje);
    setDiaSelecionado(hoje);
    setAgendamentoDestacadoId(null);
  }

  function irParaMesAno(ano: number, mes: number) {
    const alvoPrefixo = `${String(ano).padStart(4, '0')}-${String(mes).padStart(2, '0')}`;
    const alvoData = hoje.startsWith(alvoPrefixo) ? hoje : `${alvoPrefixo}-01`;
    if (alvoPrefixo === dataReferencia.slice(0, 7)) return;

    setTransicao(alvoData > dataReferencia ? 'proximo' : 'anterior');
    setDataReferencia(alvoData);
    setDiaSelecionado(alvoData);
    setAgendamentoDestacadoId(null);
  }

  function navegar(direcao: -1 | 1) {
    setTransicao(direcao > 0 ? 'proximo' : 'anterior');
    setAgendamentoDestacadoId(null);

    if (modo === 'mes') {
      const proximoMes = adicionarMesesYYYYMMDD(`${dataReferencia.slice(0, 7)}-01`, direcao);
      setDataReferencia(proximoMes);
      setDiaSelecionado(hoje.startsWith(proximoMes.slice(0, 7)) ? hoje : proximoMes);
    } else {
      const proximaSemana = adicionarDiasYYYYMMDD(dataReferencia, direcao * 7);
      setDataReferencia(proximaSemana);
      setDiaSelecionado(adicionarDiasYYYYMMDD(diaSelecionado, direcao * 7));
    }
  }

  function alterarModo(novoModo: ModoCalendario, dataAlvo?: string) {
    if (novoModo === modo && !dataAlvo) return;
    const alvo = dataAlvo ?? diaSelecionado;
    setTransicao(novoModo === 'semana' ? 'zoom-in' : 'zoom-out');
    setModo(novoModo);
    if (novoModo === 'mes') {
      setSemanaAPartirDaReferencia(false);
    }
    setDataReferencia(alvo);
    setDiaSelecionado(alvo);
  }

  function selecionarDia(data: string, agendamentoId?: number) {
    setDiaSelecionado(data);
    setAgendamentoDestacadoId(agendamentoId ?? null);
    if (modo === 'mes' && !data.startsWith(dataReferencia.slice(0, 7))) {
      setTransicao(data > dataReferencia ? 'proximo' : 'anterior');
      setDataReferencia(data);
    }
  }

  return {
    hoje,
    modo,
    dataReferencia,
    diaSelecionado,
    agendamentoDestacadoId,
    transicao,
    filtrosStatus,
    intervalo,
    estadoApi,
    itens,
    porDia,
    agendamentosDoDia,
    bloqueiosPorDia,
    bloqueiosDoDia,
    idsConflitoBloqueio,
    alternarFiltroStatus,
    irParaHoje,
    irParaMesAno,
    navegar,
    alterarModo,
    selecionarDia,
    setAgendamentoDestacadoId,
  };
}

export type EstadoCalendario = ReturnType<typeof useEstadoCalendario>;

export function PainelDiaCalendario({
  calendario,
  onAbrirAgendamento,
  className = '',
}: {
  calendario: EstadoCalendario;
  onAbrirAgendamento?: (agendamento: AgendamentoCalendario) => void;
  className?: string;
}) {
  const {
    hoje,
    diaSelecionado,
    agendamentoDestacadoId,
    agendamentosDoDia,
    bloqueiosDoDia,
    idsConflitoBloqueio,
    irParaHoje,
    setAgendamentoDestacadoId,
  } = calendario;

  const ehHoje = diaSelecionado === hoje;
  const temConflitoBloqueio = agendamentosDoDia.some((ag) => idsConflitoBloqueio.has(ag.id));
  const canceladosSubstituidos = useMemo(
    () =>
      obterIdsCanceladosSubstituidos(
        agendamentosDoDia.map((ag) => ({
          id: ag.id,
          minutosInicio: ag.minutosInicio,
          duracaoMinutos: ag.duracaoNoDiaMinutos,
          status: ag.status,
        })),
      ),
    [agendamentosDoDia],
  );

  return (
    <div className={`flex flex-col gap-3 ${className}`}>
      <div className="flex items-start justify-between gap-2 border-t border-borda pt-3 lg:border-t-0 lg:pt-0">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h2 className="truncate text-sm font-bold text-tinta">
              {formatarCabecalhoDia(diaSelecionado)}
            </h2>
            {ehHoje && (
              <Badge tom="acento" className="text-[10px]">
                Hoje
              </Badge>
            )}
          </div>
          <p className="text-xs text-tinta-suave">
            {agendamentosDoDia.length === 0
              ? 'Nenhum horário agendado'
              : `${agendamentosDoDia.length} ${
                  agendamentosDoDia.length === 1 ? 'agendamento' : 'agendamentos'
                }`}
          </p>
        </div>

        <Button
          variante="secundario"
          tamanho="sm"
          onClick={irParaHoje}
          aria-label="Ir para hoje"
          className="shrink-0"
        >
          Hoje
        </Button>
      </div>

      {bloqueiosDoDia.length > 0 && (
        <div
          role={temConflitoBloqueio ? 'alert' : 'status'}
          className="flex flex-col gap-1.5 rounded-xl border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] p-3 text-xs text-[var(--status-danger-ink)]"
        >
          <p className="font-semibold">
            {bloqueiosDoDia.length === 1
              ? 'Dia com bloqueio na agenda'
              : 'Dia com bloqueios na agenda'}
          </p>
          <ul className="flex flex-col gap-1">
            {bloqueiosDoDia.map((b) => (
              <li key={b.id} className="leading-snug">
                <span className="font-medium">{b.profissional_nome}</span> ·{' '}
                <span className="font-mono tabular-nums">
                  {formatarDataHoraBRT(b.inicio)} até {formatarDataHoraBRT(b.fim)}
                </span>
                {b.motivo ? ` — ${b.motivo}` : ''}
              </li>
            ))}
          </ul>
          {temConflitoBloqueio && (
            <p className="mt-0.5 border-t border-[var(--status-danger-border)] pt-1.5 font-medium">
              Há agendamentos marcados em conflito com este bloqueio. Reagende ou comunique
              diretamente o cliente.
            </p>
          )}
        </div>
      )}

      {agendamentosDoDia.length === 0 ? (
        <div className="rounded-xl border border-dashed border-borda p-5 text-center text-xs text-tinta-suave">
          Nenhum agendamento neste dia.
        </div>
      ) : (
        <ul className="flex flex-col gap-2">
          {agendamentosDoDia.map((ag) => {
            const destacado = agendamentoDestacadoId === ag.id;
            const cancelado = ag.status === 'cancelado';
            const substituido = cancelado && canceladosSubstituidos.has(ag.id);
            const editavelEmProximos = ag.status === 'agendado' || ag.status === 'confirmado';
            const emDiaBloqueado = idsConflitoBloqueio.has(ag.id);

            if (substituido) {
              return (
                <li key={ag.id}>
                  <div
                    onClick={() => setAgendamentoDestacadoId(destacado ? null : ag.id)}
                    className={`cursor-pointer rounded-xl border border-dashed px-3 py-1.5 transition-[background-color,border-color,box-shadow] duration-150 ${
                      destacado
                        ? 'border-acento bg-acento-suave/50 shadow-xs'
                        : 'border-borda-forte/70 bg-subtle/50 hover:border-borda-forte'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2">
                        <span className="shrink-0 font-mono text-[11px] font-semibold text-tinta-suave line-through tabular-nums">
                          {ag.horaBRT}
                        </span>
                        <span className="truncate text-xs font-medium text-tinta-suave line-through">
                          {ag.servico_nome}
                        </span>
                      </div>
                      <Badge tom="neutro" className="shrink-0 text-[10px]">
                        {ROTULOS_STATUS[ag.status]}
                      </Badge>
                    </div>

                    {destacado && (
                      <div className="mt-2 flex flex-col gap-2 border-t border-borda/80 pt-2 text-xs text-tinta-secundaria">
                        <p className="truncate text-xs text-tinta-suave">
                          {rotuloCliente(ag.cliente_nome)} · {ag.profissional_nome}
                        </p>
                        {ag.observacoes && (
                          <p className="rounded-lg bg-subtle/70 p-2 text-xs text-tinta-secundaria whitespace-pre-wrap">
                            {ag.observacoes}
                          </p>
                        )}
                        {onAbrirAgendamento && (
                          <Button
                            tamanho="sm"
                            variante="secundario"
                            onClick={(e) => {
                              e.stopPropagation();
                              onAbrirAgendamento(ag);
                            }}
                            className="w-full"
                          >
                            Ver no Histórico
                          </Button>
                        )}
                      </div>
                    )}
                  </div>
                </li>
              );
            }

            return (
              <li key={`${ag.id}-${ag.ehContinuacao ? 'cont' : 'ini'}`}>
                <div
                  onClick={() => setAgendamentoDestacadoId(destacado ? null : ag.id)}
                  className={`cursor-pointer rounded-xl border p-3 transition-[background-color,border-color,box-shadow] duration-150 ${
                    ag.ehContinuacao ? 'border-dashed ' : ''
                  }${
                    destacado
                      ? 'border-acento bg-acento-suave/60 shadow-xs'
                      : 'border-borda bg-elevated hover:border-borda-forte'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`font-mono text-xs font-bold tabular-nums ${
                        cancelado ? 'text-tinta-suave line-through' : 'text-tinta'
                      }`}
                    >
                      {rotuloHorarioCalendario(ag)}
                      <span className="ml-1 font-normal text-tinta-suave">
                        ({ag.duracao_minutos}m)
                      </span>
                    </span>
                    <div className="flex flex-wrap items-center justify-end gap-1">
                      {ag.ehContinuacao && (
                        <Badge tom="neutro" className="shrink-0 text-[10px]">
                          Continuação do dia anterior
                        </Badge>
                      )}
                      {emDiaBloqueado && (
                        <Badge tom="perigo" className="shrink-0 text-[10px]">
                          Em dia bloqueado
                        </Badge>
                      )}
                      <Badge tom={TONS_STATUS[ag.status]} className="shrink-0 text-[10px]">
                        {ROTULOS_STATUS[ag.status]}
                      </Badge>
                    </div>
                  </div>

                  <p
                    className={`mt-1 truncate text-sm font-semibold ${
                      cancelado ? 'text-tinta-suave line-through' : 'text-tinta'
                    }`}
                  >
                    {ag.servico_nome}
                  </p>

                  <p className="mt-0.5 truncate text-xs text-tinta-secundaria">
                    {rotuloCliente(ag.cliente_nome)} · {ag.profissional_nome}
                  </p>

                  {destacado && (
                    <div className="mt-2.5 flex flex-col gap-2 border-t border-borda/80 pt-2.5 text-xs text-tinta-secundaria">
                      {ag.observacoes && (
                        <p className="rounded-lg bg-subtle/70 p-2 text-xs text-tinta-secundaria whitespace-pre-wrap">
                          {ag.observacoes}
                        </p>
                      )}
                      {onAbrirAgendamento && (
                        <Button
                          tamanho="sm"
                          variante={editavelEmProximos ? 'primario' : 'secundario'}
                          onClick={(e) => {
                            e.stopPropagation();
                            onAbrirAgendamento(ag);
                          }}
                          className="w-full"
                        >
                          {editavelEmProximos ? 'Editar em Próximos' : 'Ver no Histórico'}
                        </Button>
                      )}
                    </div>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

export function SecaoCalendario({
  calendario,
  onAbrirAgendamento,
}: {
  calendario: EstadoCalendario;
  onAbrirAgendamento?: (agendamento: AgendamentoCalendario) => void;
}) {
  const {
    hoje,
    modo,
    dataReferencia,
    diaSelecionado,
    agendamentoDestacadoId,
    transicao,
    filtrosStatus,
    intervalo,
    estadoApi,
    itens,
    porDia,
    bloqueiosPorDia,
    alternarFiltroStatus,
    irParaMesAno,
    navegar,
    alterarModo,
    selecionarDia,
  } = calendario;

  const [minutosAgora, setMinutosAgora] = useState<number>(
    () => extrairDataHoraBRT(new Date().toISOString()).minutosDoDia,
  );

  useEffect(() => {
    if (modo !== 'semana') return;
    const atualizar = () =>
      setMinutosAgora(extrairDataHoraBRT(new Date().toISOString()).minutosDoDia);
    const id = window.setInterval(atualizar, 60_000);
    return () => window.clearInterval(id);
  }, [modo]);

  const anoAtualRef = Number(dataReferencia.slice(0, 4));
  const mesAtualRef = Number(dataReferencia.slice(5, 7));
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

  const subtituloSemana =
    modo === 'semana' ? formatarTituloSemana(intervalo.inicio, intervalo.fim) : null;

  const { horaInicio, horaFim } = useMemo(
    () =>
      modo === 'semana'
        ? calcularIntervaloHoras(
            itens.map((item) => ({
              minutosInicio: item.minutosInicio,
              duracaoMinutos: item.duracaoNoDiaMinutos,
            })),
          )
        : { horaInicio: 8, horaFim: 20 },
    [modo, itens],
  );

  const horas = useMemo(() => {
    const lista: number[] = [];
    for (let h = horaInicio; h < horaFim; h += 1) {
      lista.push(h);
    }
    return lista;
  }, [horaInicio, horaFim]);

  const layoutPorDia = useMemo(() => {
    if (modo !== 'semana') return new Map<string, ReturnType<typeof calcularLayoutBlocosSemana>>();
    const resultado = new Map<string, ReturnType<typeof calcularLayoutBlocosSemana>>();
    for (const dia of intervalo.dias) {
      const itensDia = porDia.get(dia.data) ?? [];
      resultado.set(
        dia.data,
        calcularLayoutBlocosSemana(
          itensDia.map((item) => ({
            id: item.id,
            minutosInicio: item.minutosInicio,
            duracaoMinutos: item.duracaoNoDiaMinutos,
            cancelado: item.status === 'cancelado',
          })),
          { horaInicio, alturaHoraPx: ALTURA_HORA_PX, alturaMinimaPx: 26 },
        ),
      );
    }
    return resultado;
  }, [modo, intervalo.dias, porDia, horaInicio]);

  const alturaTotalSemana = useMemo(() => {
    let maiorFundo = horas.length * ALTURA_HORA_PX;
    for (const mapaDia of layoutPorDia.values()) {
      for (const bloco of mapaDia.values()) {
        const fundo = bloco.topPx + bloco.heightPx + 8;
        if (fundo > maiorFundo) maiorFundo = fundo;
      }
    }
    return maiorFundo;
  }, [horas.length, layoutPorDia]);
  const linhaAgoraTop =
    minutosAgora >= horaInicio * 60 && minutosAgora <= horaFim * 60
      ? ((minutosAgora - horaInicio * 60) / 60) * ALTURA_HORA_PX
      : null;

  const chaveAnimacao = `${modo}-${intervalo.inicio}`;
  const classeAnimacao = CLASSE_TRANSICAO[transicao];
  const carregando = estadoApi.status === 'carregando';

  return (
    <div className="flex flex-col gap-4 xl:h-full">
      <Card className="@container flex min-h-0 flex-1 flex-col gap-4 p-4 sm:p-5">
        {/* Barra superior responsiva por largura real do card (@container) */}
        <div className="flex flex-col items-center gap-2.5 @[500px]:flex-row @[500px]:justify-between @[680px]:grid @[680px]:grid-cols-[1fr_auto_1fr] @[680px]:items-center">
          {/* Controle de Zoom */}
          <div className="order-2 flex shrink-0 items-center justify-center @[500px]:order-1 @[500px]:justify-start">
            <div
              role="group"
              aria-label="Zoom do calendário"
              className="relative grid w-fit shrink-0 grid-cols-2 rounded-xl border border-borda-forte/80 bg-subtle p-1 shadow-2xs"
            >
              <span
                aria-hidden="true"
                style={{
                  width: 'calc(50% - 0.25rem)',
                  transform: `translateX(${modo === 'semana' ? '100%' : '0%'})`,
                }}
                className="pointer-events-none absolute top-1 bottom-1 left-1 rounded-[10px] bg-acento shadow-[var(--shadow-accent-glow)] transition-transform duration-220 ease-[cubic-bezier(0.32,0.72,0,1)]"
              />
              <button
                type="button"
                aria-pressed={modo === 'mes'}
                title="Zoom out: visão mensal"
                onClick={() => alterarModo('mes')}
                className={`foco-visivel relative z-10 flex shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-[10px] px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors duration-150 ${
                  modo === 'mes' ? 'text-acento-tinta' : 'text-tinta-secundaria hover:text-tinta'
                }`}
              >
                <svg
                  aria-hidden="true"
                  viewBox="0 0 20 20"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  className="h-4 w-4 shrink-0"
                >
                  <circle cx="9" cy="9" r="5.5" />
                  <path strokeLinecap="round" d="M6.75 9h4.5M13.2 13.2 16.5 16.5" />
                </svg>
                <span>Mês</span>
              </button>
              <button
                type="button"
                aria-pressed={modo === 'semana'}
                title="Zoom in: visão semanal"
                onClick={() => alterarModo('semana')}
                className={`foco-visivel relative z-10 flex shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-[10px] px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors duration-150 ${
                  modo === 'semana' ? 'text-acento-tinta' : 'text-tinta-secundaria hover:text-tinta'
                }`}
              >
                <svg
                  aria-hidden="true"
                  viewBox="0 0 20 20"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  className="h-4 w-4 shrink-0"
                >
                  <circle cx="9" cy="9" r="5.5" />
                  <path strokeLinecap="round" d="M6.75 9h4.5M9 6.75v4.5M13.2 13.2 16.5 16.5" />
                </svg>
                <span>Semana</span>
              </button>
            </div>
          </div>

          {/* Centro: < Mês (clicável) Ano (clicável) > */}
          <div className="order-1 flex min-w-0 flex-col items-center @[500px]:order-2">
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => navegar(-1)}
                aria-label={modo === 'mes' ? 'Mês anterior' : 'Semana anterior'}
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
                  className="foco-visivel cursor-pointer rounded-lg bg-transparent px-1.5 py-1 text-sm font-bold tracking-tight text-tinta transition-colors hover:bg-subtle @[420px]:text-base @[680px]:text-lg"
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
                  className="foco-visivel cursor-pointer rounded-lg bg-transparent px-1.5 py-1 font-mono text-sm font-bold text-tinta-secundaria transition-colors hover:bg-subtle hover:text-tinta tabular-nums @[420px]:text-base @[680px]:text-lg"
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
                onClick={() => navegar(1)}
                aria-label={modo === 'mes' ? 'Próximo mês' : 'Próxima semana'}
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
                  aria-label="Carregando agendamentos"
                  className="animate-ponto-vivo ml-1 h-2 w-2 shrink-0 rounded-full bg-acento"
                />
              )}
            </div>

            {subtituloSemana && (
              <span className="mt-0.5 font-mono text-[11px] font-medium text-tinta-suave tabular-nums">
                {subtituloSemana}
              </span>
            )}
          </div>

          {/* Espaçador para manter Mês/Ano centralizado quando o card for largo */}
          <div aria-hidden="true" className="hidden @[680px]:order-3 @[680px]:block" />
        </div>

        {estadoApi.status === 'erro' && <ErrorState mensagem={estadoApi.mensagem} />}

        {/* Área do calendário com transição suave */}
        <div
          key={chaveAnimacao}
          className={`flex min-h-0 flex-1 flex-col overflow-x-clip overflow-y-auto ${classeAnimacao}`}
        >
          {modo === 'mes' ? (
            <div className="flex min-h-0 flex-1 flex-col">
              {/* Cabeçalho dos dias da semana */}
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

              {/* Grade mensal */}
              <div
                className={`grid flex-1 grid-cols-7 gap-1 sm:gap-1.5 ${
                  intervalo.dias.length > 35 ? 'grid-rows-6' : 'grid-rows-5'
                }`}
              >
                {intervalo.dias.map((dia) => {
                  const itensDia = porDia.get(dia.data) ?? [];
                  const bloqueiosDia = bloqueiosPorDia.get(dia.data) ?? [];
                  const bloqueado = bloqueiosDia.length > 0;
                  const motivosBloqueio = bloqueiosDia
                    .map((b) => b.motivo?.trim())
                    .filter((m): m is string => Boolean(m));
                  const tituloBloqueio = bloqueado
                    ? `Dia bloqueado${motivosBloqueio.length > 0 ? `: ${motivosBloqueio.join('; ')}` : ''}`
                    : undefined;
                  const labelDia = bloqueado
                    ? `${formatarDataCurtaDDMMYYYY(dia.data)}, ${tituloBloqueio}`
                    : formatarDataCurtaDDMMYYYY(dia.data);
                  const substituidosDia = obterIdsCanceladosSubstituidos(
                    itensDia.map((i) => ({
                      id: i.id,
                      minutosInicio: i.minutosInicio,
                      duracaoMinutos: i.duracaoNoDiaMinutos,
                      status: i.status,
                    })),
                  );
                  const ehHoje = dia.data === hoje;
                  const selecionado = dia.data === diaSelecionado;
                  const visiveis = itensDia.slice(0, MAX_ITENS_CELULA_MES);
                  const extras = itensDia.length - visiveis.length;

                  return (
                    <button
                      key={dia.data}
                      type="button"
                      onClick={() => selecionarDia(dia.data)}
                      onDoubleClick={() => alterarModo('semana', dia.data)}
                      title={tituloBloqueio}
                      aria-label={labelDia}
                      aria-current={ehHoje ? 'date' : undefined}
                      aria-pressed={selecionado}
                      className={`foco-visivel group flex min-h-[54px] min-w-0 cursor-pointer flex-col overflow-hidden rounded-xl border p-1 text-left transition-[background-color,border-color,transform] duration-150 @[480px]:min-h-[86px] @[480px]:p-2 ${
                        bloqueado
                          ? selecionado
                            ? 'border-[var(--status-danger-ink)] bg-[var(--status-danger-bg)] ring-1 ring-inset ring-[var(--status-danger-border)]'
                            : 'border-[var(--status-danger-border)] bg-[var(--status-danger-bg)]/80 hover:border-[var(--status-danger-ink)]/50 hover:bg-[var(--status-danger-bg)]'
                          : selecionado
                            ? 'border-acento bg-acento-suave/40'
                            : 'border-borda/80 bg-elevated hover:border-borda-forte hover:bg-subtle/60'
                      } ${!dia.mesAtual ? 'opacity-45' : ''}`}
                    >
                      <div className="flex w-full items-center justify-between gap-0.5 @[480px]:gap-1">
                        <div className="flex min-w-0 items-center gap-1">
                          <span
                            className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full font-mono text-[11px] font-semibold tabular-nums @[480px]:h-6 @[480px]:w-6 @[480px]:text-xs ${
                              ehHoje
                                ? 'bg-acento text-acento-tinta'
                                : bloqueado
                                  ? 'text-[var(--status-danger-ink)]'
                                  : selecionado
                                    ? 'text-acento-suave-tinta'
                                    : 'text-tinta'
                            }`}
                          >
                            {dia.diaNumero}
                          </span>
                          {bloqueado && (
                            <>
                              <span
                                aria-hidden="true"
                                className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--status-danger-ink)] @[480px]:hidden"
                              />
                              <span className="hidden truncate text-[10px] font-semibold text-[var(--status-danger-ink)] @[480px]:inline">
                                Bloqueado
                              </span>
                            </>
                          )}
                        </div>
                        {itensDia.length > 0 && (
                          <span className="font-mono text-[10px] font-medium text-tinta-suave tabular-nums @[480px]:hidden">
                            {itensDia.length}
                          </span>
                        )}
                      </div>

                      {/* Card compacto: indicadores por status */}
                      {itensDia.length > 0 && (
                        <div className="mt-auto flex flex-wrap items-center gap-1 pt-1 @[480px]:hidden">
                          {itensDia.slice(0, 4).map((item) => (
                            <span
                              key={item.id}
                              aria-hidden="true"
                              className={`h-1.5 w-1.5 rounded-full ${COR_PONTO_STATUS[item.status]}`}
                            />
                          ))}
                        </div>
                      )}

                      {/* Card largo: pílulas de horário + serviço */}
                      {visiveis.length > 0 && (
                        <div className="mt-1 hidden w-full flex-col gap-0.5 @[480px]:flex">
                          {visiveis.map((item) => {
                            const cancelado = item.status === 'cancelado';
                            const substituido = cancelado && substituidosDia.has(item.id);
                            return (
                              <span
                                key={`${item.id}-${item.ehContinuacao ? 'cont' : 'ini'}`}
                                className={`block truncate rounded-md border px-1.5 py-0.5 text-[11px] leading-tight font-medium ${
                                  ESTILO_EVENTO[item.status]
                                } ${cancelado ? 'line-through' : ''} ${
                                  substituido || item.ehContinuacao
                                    ? 'border-dashed opacity-75'
                                    : ''
                                }`}
                              >
                                <span className="font-mono tabular-nums">
                                  {rotuloHorarioCalendario(item)}
                                </span>{' '}
                                {item.ehContinuacao
                                  ? `(cont.) ${item.servico_nome}`
                                  : item.servico_nome}
                              </span>
                            );
                          })}
                          {extras > 0 && (
                            <span className="px-1 text-[10px] font-semibold text-tinta-suave">
                              +{extras} mais
                            </span>
                          )}
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            /* Visualização Semanal (Zoom In) */
            <div className="flex min-h-0 flex-1 flex-col">
              {/* Card compacto (< 560px): faixa de 7 dias + linha do tempo do dia selecionado */}
              <div className="flex flex-col gap-3 @[560px]:hidden">
                <div className="grid grid-cols-7 gap-1">
                  {intervalo.dias.map((dia) => {
                    const itensDia = porDia.get(dia.data) ?? [];
                    const bloqueado = (bloqueiosPorDia.get(dia.data)?.length ?? 0) > 0;
                    const ehHoje = dia.data === hoje;
                    const selecionado = dia.data === diaSelecionado;
                    return (
                      <button
                        key={dia.data}
                        type="button"
                        onClick={() => selecionarDia(dia.data)}
                        aria-label={
                          bloqueado
                            ? `${formatarDataCurtaDDMMYYYY(dia.data)}, Dia bloqueado`
                            : formatarDataCurtaDDMMYYYY(dia.data)
                        }
                        aria-current={ehHoje ? 'date' : undefined}
                        aria-pressed={selecionado}
                        className={`foco-visivel flex min-w-0 cursor-pointer flex-col items-center gap-1 overflow-hidden rounded-xl border py-2 transition-colors ${
                          bloqueado
                            ? selecionado
                              ? 'border-[var(--status-danger-ink)] bg-[var(--status-danger-bg)] text-[var(--status-danger-ink)]'
                              : 'border-[var(--status-danger-border)] bg-[var(--status-danger-bg)]/80 text-tinta hover:bg-[var(--status-danger-bg)]'
                            : selecionado
                              ? 'border-acento bg-acento-suave text-acento-suave-tinta'
                              : 'border-borda/80 bg-subtle/40 text-tinta hover:bg-subtle'
                        }`}
                      >
                        <span className="text-[10px] font-semibold uppercase opacity-75">
                          {DIAS_SEMANA_CURTOS[obterDiaSemana(dia.data)]}
                        </span>
                        <span
                          className={`inline-flex h-6 w-6 items-center justify-center rounded-full font-mono text-xs font-bold tabular-nums ${
                            ehHoje ? 'bg-acento text-acento-tinta' : ''
                          }`}
                        >
                          {dia.diaNumero}
                        </span>
                        <span
                          aria-hidden="true"
                          className={`h-1.5 w-1.5 rounded-full ${
                            bloqueado
                              ? 'bg-[var(--status-danger-ink)]'
                              : itensDia.length > 0
                                ? 'bg-acento'
                                : 'bg-transparent'
                          }`}
                        />
                      </button>
                    );
                  })}
                </div>

                {/* Grade horária do dia focado no mobile */}
                <div className="max-h-[440px] overflow-y-auto rounded-xl border border-borda/80 bg-canvas/40">
                  <div className="relative flex" style={{ height: `${alturaTotalSemana}px` }}>
                    <div className="w-12 shrink-0 border-r border-borda/70">
                      {horas.map((hora) => (
                        <div
                          key={hora}
                          style={{ height: `${ALTURA_HORA_PX}px` }}
                          className="pr-2 pt-1 text-right font-mono text-[10px] text-tinta-suave tabular-nums"
                        >
                          {String(hora).padStart(2, '0')}:00
                        </div>
                      ))}
                    </div>

                    <div className="relative flex-1">
                      {horas.map((hora, idx) => (
                        <div
                          key={hora}
                          style={{
                            top: `${idx * ALTURA_HORA_PX}px`,
                            height: `${ALTURA_HORA_PX}px`,
                          }}
                          className="pointer-events-none absolute inset-x-0 border-b border-borda/50"
                        />
                      ))}

                      {diaSelecionado === hoje && linhaAgoraTop !== null && (
                        <div
                          aria-hidden="true"
                          style={{ top: `${linhaAgoraTop}px` }}
                          className="pointer-events-none absolute inset-x-0 z-20 flex items-center"
                        >
                          <span className="-ml-1 h-2 w-2 rounded-full bg-acento" />
                          <span className="h-[1.5px] flex-1 bg-acento" />
                        </div>
                      )}

                      {(porDia.get(diaSelecionado) ?? []).map((item) => {
                        const layout = layoutPorDia.get(diaSelecionado)?.get(item.id);
                        const top =
                          layout?.topPx ??
                          ((item.minutosInicio - horaInicio * 60) / 60) * ALTURA_HORA_PX;
                        const height =
                          layout?.heightPx ??
                          Math.max(32, (item.duracaoNoDiaMinutos / 60) * ALTURA_HORA_PX - 2);
                        const totalCols = layout?.totalColunas ?? 1;
                        const col = layout?.coluna ?? 0;
                        const substituido = layout?.substituido ?? false;
                        const larguraPct = 100 / totalCols;
                        const destacado = agendamentoDestacadoId === item.id;

                        return (
                          <button
                            key={`${item.id}-${item.ehContinuacao ? 'cont' : 'ini'}`}
                            type="button"
                            onClick={() => selecionarDia(diaSelecionado, item.id)}
                            style={{
                              top: `${top}px`,
                              height: `${height}px`,
                              left: `calc(${col * larguraPct}% + 3px)`,
                              width: `calc(${larguraPct}% - 6px)`,
                            }}
                            className={`foco-visivel absolute flex cursor-pointer flex-col justify-center overflow-hidden rounded-lg border px-2 py-0.5 text-left transition-shadow ${
                              substituido || item.ehContinuacao
                                ? 'z-[8] border-dashed hover:z-30'
                                : 'z-10 hover:z-20'
                            } ${ESTILO_EVENTO[item.status]} ${destacado ? 'z-30 ring-2 ring-acento' : ''}`}
                          >
                            <div className="flex items-center justify-between gap-1">
                              <span
                                className={`truncate text-xs font-semibold ${
                                  item.status === 'cancelado' ? 'line-through' : ''
                                }`}
                              >
                                <span className="font-mono tabular-nums">
                                  {rotuloHorarioCalendario(item)}
                                </span>{' '}
                                {item.servico_nome}
                              </span>
                            </div>
                            {height >= 42 && (
                              <span className="truncate text-[11px] opacity-80">
                                {item.ehContinuacao
                                  ? `Continuação do dia anterior · ${rotuloCliente(item.cliente_nome)}`
                                  : rotuloCliente(item.cliente_nome)}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>

              {/* Card largo (>= 560px): grade semanal completa com 7 colunas e horários */}
              <div className="hidden min-h-0 flex-1 flex-col @[560px]:flex">
                <div className="grid grid-cols-[3.25rem_repeat(7,minmax(0,1fr))] border-b border-borda pb-2">
                  <div />
                  {intervalo.dias.map((dia) => {
                    const ehHoje = dia.data === hoje;
                    const selecionado = dia.data === diaSelecionado;
                    const bloqueado = (bloqueiosPorDia.get(dia.data)?.length ?? 0) > 0;
                    return (
                      <button
                        key={dia.data}
                        type="button"
                        onClick={() => selecionarDia(dia.data)}
                        aria-label={
                          bloqueado
                            ? `${formatarDataCurtaDDMMYYYY(dia.data)}, Dia bloqueado`
                            : formatarDataCurtaDDMMYYYY(dia.data)
                        }
                        aria-current={ehHoje ? 'date' : undefined}
                        aria-pressed={selecionado}
                        className={`foco-visivel mx-0.5 flex cursor-pointer flex-col items-center rounded-xl py-1.5 transition-colors ${
                          bloqueado
                            ? selecionado
                              ? 'bg-[var(--status-danger-bg)] text-[var(--status-danger-ink)] ring-1 ring-inset ring-[var(--status-danger-border)]'
                              : 'bg-[var(--status-danger-bg)]/70 text-tinta hover:bg-[var(--status-danger-bg)]'
                            : selecionado
                              ? 'bg-acento-suave text-acento-suave-tinta'
                              : 'text-tinta hover:bg-subtle'
                        }`}
                      >
                        <span className="text-[11px] font-semibold text-tinta-suave uppercase">
                          {DIAS_SEMANA_CURTOS[obterDiaSemana(dia.data)]}
                        </span>
                        <span
                          className={`mt-0.5 inline-flex h-7 w-7 items-center justify-center rounded-full font-mono text-xs font-bold tabular-nums ${
                            ehHoje ? 'bg-acento text-acento-tinta' : ''
                          }`}
                        >
                          {dia.diaNumero}
                        </span>
                        {bloqueado && (
                          <span className="mt-0.5 text-[9px] font-semibold text-[var(--status-danger-ink)]">
                            Bloqueado
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>

                <div className="min-h-0 flex-1 overflow-y-auto">
                  <div
                    className="grid grid-cols-[3.25rem_repeat(7,minmax(0,1fr))]"
                    style={{ height: `${alturaTotalSemana}px` }}
                  >
                    {/* Coluna de horários */}
                    <div className="border-r border-borda/70">
                      {horas.map((hora) => (
                        <div
                          key={hora}
                          style={{ height: `${ALTURA_HORA_PX}px` }}
                          className="pr-2 pt-1 text-right font-mono text-[11px] text-tinta-suave tabular-nums"
                        >
                          {String(hora).padStart(2, '0')}:00
                        </div>
                      ))}
                    </div>

                    {/* Colunas dos 7 dias */}
                    {intervalo.dias.map((dia) => {
                      const itensDia = porDia.get(dia.data) ?? [];
                      const layoutDia = layoutPorDia.get(dia.data);
                      const selecionado = dia.data === diaSelecionado;
                      const ehHoje = dia.data === hoje;
                      const bloqueado = (bloqueiosPorDia.get(dia.data)?.length ?? 0) > 0;

                      return (
                        <div
                          key={dia.data}
                          onClick={() => selecionarDia(dia.data)}
                          className={`relative border-r border-borda/50 last:border-r-0 ${
                            bloqueado
                              ? selecionado
                                ? 'bg-[var(--status-danger-bg)]/70'
                                : 'bg-[var(--status-danger-bg)]/45'
                              : selecionado
                                ? 'bg-acento-suave/15'
                                : ''
                          }`}
                        >
                          {horas.map((hora, idx) => (
                            <div
                              key={hora}
                              style={{
                                top: `${idx * ALTURA_HORA_PX}px`,
                                height: `${ALTURA_HORA_PX}px`,
                              }}
                              className="pointer-events-none absolute inset-x-0 border-b border-borda/40"
                            />
                          ))}

                          {ehHoje && linhaAgoraTop !== null && (
                            <div
                              aria-hidden="true"
                              style={{ top: `${linhaAgoraTop}px` }}
                              className="pointer-events-none absolute inset-x-0 z-20 flex items-center"
                            >
                              <span className="-ml-1 h-2 w-2 rounded-full bg-acento" />
                              <span className="h-[1.5px] flex-1 bg-acento" />
                            </div>
                          )}

                          {itensDia.map((item) => {
                            const layout = layoutDia?.get(item.id);
                            const top =
                              layout?.topPx ??
                              ((item.minutosInicio - horaInicio * 60) / 60) * ALTURA_HORA_PX;
                            const height =
                              layout?.heightPx ??
                              Math.max(26, (item.duracaoNoDiaMinutos / 60) * ALTURA_HORA_PX - 2);
                            const totalCols = layout?.totalColunas ?? 1;
                            const col = layout?.coluna ?? 0;
                            const substituido = layout?.substituido ?? false;
                            const larguraPct = 100 / totalCols;
                            const destacado = agendamentoDestacadoId === item.id;
                            const cancelado = item.status === 'cancelado';
                            const horarioTexto = rotuloHorarioCalendario(item);

                            return (
                              <button
                                key={`${item.id}-${item.ehContinuacao ? 'cont' : 'ini'}`}
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  selecionarDia(dia.data, item.id);
                                }}
                                title={`${horarioTexto}${item.ehContinuacao ? ' (continuação do dia anterior)' : ''} · ${item.servico_nome} · ${rotuloCliente(item.cliente_nome)}`}
                                style={{
                                  top: `${top}px`,
                                  height: `${height}px`,
                                  left: `calc(${col * larguraPct}% + 2px)`,
                                  width: `calc(${larguraPct}% - 4px)`,
                                }}
                                className={`foco-visivel absolute flex cursor-pointer flex-col justify-center overflow-hidden rounded-lg border px-1.5 py-0.5 text-left transition-[box-shadow,transform] duration-150 hover:shadow-xs ${
                                  substituido || item.ehContinuacao
                                    ? 'z-[8] border-dashed hover:z-30'
                                    : 'z-10 hover:z-20'
                                } ${ESTILO_EVENTO[item.status]} ${destacado ? 'z-30 ring-2 ring-acento' : ''}`}
                              >
                                <span
                                  className={`truncate text-[11px] leading-tight font-semibold ${
                                    cancelado ? 'line-through' : ''
                                  }`}
                                >
                                  <span className="font-mono tabular-nums">{horarioTexto}</span>{' '}
                                  {item.servico_nome}
                                </span>
                                {height >= 40 && (
                                  <span className="truncate text-[10px] leading-tight opacity-80">
                                    {item.ehContinuacao
                                      ? `Continuação · ${rotuloCliente(item.cliente_nome)}`
                                      : rotuloCliente(item.cliente_nome)}
                                  </span>
                                )}
                              </button>
                            );
                          })}
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Filtros de status (checkboxes salvos em cookie) */}
        <div
          role="group"
          aria-label="Filtrar agendamentos por status"
          className="flex flex-wrap items-center gap-2 border-t border-borda/80 pt-3"
        >
          {TODOS_STATUS_CALENDARIO.map((status) => {
            const ativo = filtrosStatus[status];
            return (
              <label
                key={status}
                className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium transition-[background-color,border-color,opacity] duration-150 select-none ${
                  ativo
                    ? 'border-borda bg-elevated text-tinta hover:border-borda-forte'
                    : 'border-transparent bg-subtle/60 text-tinta-suave opacity-60 hover:opacity-85'
                }`}
              >
                <input
                  type="checkbox"
                  checked={ativo}
                  onChange={() => alternarFiltroStatus(status)}
                  className="h-3.5 w-3.5 cursor-pointer accent-acento"
                />
                <span
                  aria-hidden="true"
                  className={`h-2 w-2 rounded-full ${COR_PONTO_STATUS[status]}`}
                />
                <span>{ROTULOS_STATUS[status]}</span>
              </label>
            );
          })}
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-2.5 py-1 text-[11px] font-medium text-[var(--status-danger-ink)] sm:ml-auto">
            <span
              aria-hidden="true"
              className="h-2 w-2 rounded-full bg-[var(--status-danger-ink)]"
            />
            <span>Dia bloqueado</span>
          </span>
        </div>
      </Card>

      {/* No mobile/tablet, exibe os agendamentos do dia selecionado logo abaixo do calendário */}
      <Card className="p-4 xl:hidden">
        <PainelDiaCalendario calendario={calendario} onAbrirAgendamento={onAbrirAgendamento} />
      </Card>
    </div>
  );
}
