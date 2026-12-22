'use client';

import { Suspense, useEffect, useMemo, useRef, useState, FormEvent } from 'react';
import { useSearchParams } from 'next/navigation';
import { useApiPolling } from '@/hooks/useApiPolling';
import { apiFetch, ApiError, precarregarApi } from '@/lib/apiClient';
import { useSessao } from '@/components/painel/SessaoProvider';
import { formatarDataHoraBRT } from '@/lib/formatacao';
import { separarProximosEPendenciasPassadas } from '@/lib/agendaProximos';
import { expandirAgendamentoPorDiaBRT } from '@/lib/calendario';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Badge, TomBadge } from '@/components/ui/Badge';
import { LoadingState } from '@/components/ui/LoadingState';
import { SkeletonLinhas } from '@/components/ui/Skeleton';
import { ErrorState } from '@/components/ui/ErrorState';
import { formatarDataYYYYMMDD } from '@/infra/data';
import { formatarMeioPagamento, ROTULOS_MEIO_PAGAMENTO, type MeioPagamento } from '@/lib/pagamento';
import { BubblePendenciasPassadas } from './BubblePendenciasPassadas';
import { AgendamentoCriado, FormNovoAgendamento } from './FormNovoAgendamento';
import { ModalConcluirAgendamento } from './ModalConcluirAgendamento';
import { SecaoReagendar } from './SecaoReagendar';
import { SecaoServico } from './SecaoServico';
import { SecaoReceita } from './SecaoReceita';
import {
  AgendamentoCalendario,
  caminhoBloqueiosCalendarioMesAtual,
  caminhoCalendarioMesAtual,
  PainelDiaCalendario,
  SecaoCalendario,
  useEstadoCalendario,
} from './SecaoCalendario';

type StatusAgendamento = 'agendado' | 'confirmado' | 'cancelado' | 'completo' | 'nao_compareceu';

type Aba = 'proximos' | 'calendario' | 'historico' | 'receita';
type Periodo = 'todos' | 'hoje' | 'semana' | 'mes';

type Agendamento = {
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
  status: StatusAgendamento;
  meio_pagamento: MeioPagamento | null;
  observacoes: string | null;
};

type Servico = {
  id: number;
  nome: string;
  duracao_minutos: number;
  intervalo_minutos?: number;
};

const ROTULOS_STATUS: Record<StatusAgendamento, string> = {
  agendado: 'Agendado',
  confirmado: 'Confirmado',
  cancelado: 'Cancelado',
  completo: 'Concluído',
  nao_compareceu: 'Não compareceu',
};

const TONS_STATUS: Record<StatusAgendamento, TomBadge> = {
  agendado: 'info',
  confirmado: 'sucesso',
  cancelado: 'neutro',
  completo: 'acento',
  nao_compareceu: 'perigo',
};

const INTERVALO_LISTA_MS = 15000;

const formatarDataHora = formatarDataHoraBRT;

function linkWhatsapp(telefone: string): string {
  return `https://wa.me/${telefone.replace(/\D/g, '')}`;
}

const ABAS_VALIDAS: ReadonlySet<string> = new Set([
  'proximos',
  'calendario',
  'historico',
  'receita',
]);
const PERIODOS_VALIDOS: ReadonlySet<string> = new Set(['todos', 'hoje', 'semana', 'mes']);

function AgendaConteudo() {
  const searchParams = useSearchParams();
  const abaParam = searchParams.get('aba');
  const periodoParam = searchParams.get('periodo');
  const modoParam = searchParams.get('modo') === 'semana' ? 'semana' : 'mes';
  const semanaAPartirDeHoje = searchParams.get('inicio') === 'hoje';
  const dataBruta = searchParams.get('data');
  const dataParam = dataBruta && /^\d{4}-\d{2}-\d{2}$/.test(dataBruta) ? dataBruta : undefined;
  const agendamentoParam = searchParams.get('agendamento');
  const agendamentoIdInicial =
    agendamentoParam && /^\d+$/.test(agendamentoParam) && Number(agendamentoParam) > 0
      ? Number(agendamentoParam)
      : null;

  const [abaEscolhida, setAba] = useState<Aba>(
    abaParam && ABAS_VALIDAS.has(abaParam) ? (abaParam as Aba) : 'proximos',
  );
  const [periodo, setPeriodo] = useState<Periodo>(
    periodoParam && PERIODOS_VALIDOS.has(periodoParam) ? (periodoParam as Periodo) : 'todos',
  );
  const [filtroServicoId, setFiltroServicoId] = useState('');
  const [filtroCliente, setFiltroCliente] = useState(searchParams.get('cliente') ?? '');
  const [filtroStatusHistorico, setFiltroStatusHistorico] = useState<
    '' | 'cancelado' | 'completo' | 'nao_compareceu'
  >('');

  const [selecionadoId, setSelecionadoId] = useState<number | null>(agendamentoIdInicial);
  const [criando, setCriando] = useState(false);
  const [editandoNome, setEditandoNome] = useState(false);
  const [nomeRascunho, setNomeRascunho] = useState('');
  const [salvandoNome, setSalvandoNome] = useState(false);
  const [observacoesRascunho, setObservacoesRascunho] = useState('');
  const [erroAcao, setErroAcao] = useState<string | null>(null);
  const [modalPagamento, setModalPagamento] = useState<{
    modo: 'concluir' | 'alterar_pagamento';
  } | null>(null);
  const [erroModalPagamento, setErroModalPagamento] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [limpando, setLimpando] = useState(false);
  const [erroLimpeza, setErroLimpeza] = useState<string | null>(null);
  const [resultadoLimpeza, setResultadoLimpeza] = useState<string | null>(null);
  const [filtroClienteDebounced, setFiltroClienteDebounced] = useState(() =>
    (searchParams.get('cliente') ?? '').trim(),
  );

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setFiltroClienteDebounced(filtroCliente.trim());
    }, 300);
    return () => window.clearTimeout(timer);
  }, [filtroCliente]);

  const { role } = useSessao();
  const souGerente = role === 'gerente';

  const aba: Aba = abaEscolhida === 'receita' && !souGerente ? 'proximos' : abaEscolhida;
  const abaLista = aba === 'proximos' || aba === 'historico';

  const calendario = useEstadoCalendario(
    aba === 'calendario',
    modoParam,
    semanaAPartirDeHoje,
    dataParam,
  );

  const servicosEstado = useApiPolling<Servico[]>('/api/servicos', 60000);
  const servicos = servicosEstado.status === 'sucesso' ? servicosEstado.dados : [];

  const { dataInicio, dataFim } = useMemo(() => {
    if (aba !== 'proximos' || periodo === 'todos') {
      return { dataInicio: '', dataFim: '' };
    }
    const hoje = new Date();
    const dias = periodo === 'hoje' ? 0 : periodo === 'semana' ? 7 : 30;
    const fim = new Date(hoje.getTime() + dias * 24 * 60 * 60 * 1000);
    return { dataInicio: formatarDataYYYYMMDD(hoje), dataFim: formatarDataYYYYMMDD(fim) };
  }, [aba, periodo]);

  const caminhoLista = useMemo(() => {
    const params = new URLSearchParams();
    if (aba === 'proximos') {
      params.set('apenasFuturos', 'true');
      params.set('incluirAtivosPassados', 'true');
    } else {
      params.set('historico', 'true');
      if (filtroStatusHistorico) params.set('status', filtroStatusHistorico);
    }
    if (dataInicio && dataFim) {
      params.set('dataInicio', dataInicio);
      params.set('dataFim', dataFim);
    }
    if (filtroServicoId) params.set('servicoId', filtroServicoId);
    if (filtroClienteDebounced) params.set('buscaCliente', filtroClienteDebounced);
    return `/api/agendamentos?${params.toString()}`;
  }, [aba, dataInicio, dataFim, filtroServicoId, filtroClienteDebounced, filtroStatusHistorico]);

  const listaEstado = useApiPolling<Agendamento[]>(
    abaLista ? caminhoLista : null,
    INTERVALO_LISTA_MS,
  );
  const lista = useMemo(
    () => (listaEstado.status === 'sucesso' ? listaEstado.dados : []),
    [listaEstado],
  );
  const selecionado = lista.find((a) => a.id === selecionadoId) ?? null;

  const ultimoIdSincronizadoRef = useRef<number | null>(null);
  useEffect(() => {
    if (!selecionado) {
      if (selecionadoId === null) {
        ultimoIdSincronizadoRef.current = null;
      }
      return;
    }
    if (ultimoIdSincronizadoRef.current !== selecionado.id) {
      ultimoIdSincronizadoRef.current = selecionado.id;
      setObservacoesRascunho(selecionado.observacoes ?? '');
    }
  }, [selecionado, selecionadoId]);

  const { pendentesPassados, futuros: listaPrincipal } = useMemo(() => {
    if (aba !== 'proximos') {
      return { pendentesPassados: [], futuros: lista };
    }
    return separarProximosEPendenciasPassadas(lista);
  }, [aba, lista]);

  const mostrandoDetalheMobile = abaLista && (criando || Boolean(selecionado));

  function forcarAtualizacao() {
    // apiFetch já invalida e revalida as chaves de /api/agendamentos automaticamente
  }

  function fecharModalPagamento() {
    setModalPagamento(null);
    setErroModalPagamento(null);
  }

  function trocarAba(novaAba: Aba) {
    setAba(novaAba);
    setCriando(false);
    setFiltroStatusHistorico('');
    setSelecionadoId(null);
    setEditandoNome(false);
    setErroAcao(null);
    fecharModalPagamento();
  }

  function iniciarCriacao() {
    setAba('proximos');
    setSelecionadoId(null);
    setEditandoNome(false);
    setErroAcao(null);
    fecharModalPagamento();
    setCriando(true);
  }

  function aoCriarAgendamento(criado: AgendamentoCriado) {
    if (criado.status === 'completo') {
      setAba('historico');
      setFiltroStatusHistorico('');
    }
    setPeriodo('todos');
    setFiltroServicoId('');
    setFiltroCliente('');
    setCriando(false);
    setSelecionadoId(criado.id);
    setObservacoesRascunho(criado.observacoes ?? '');
    setErroAcao(null);
    fecharModalPagamento();
    forcarAtualizacao();
  }

  function selecionar(agendamento: Agendamento) {
    setCriando(false);
    setSelecionadoId(agendamento.id);
    setEditandoNome(false);
    setObservacoesRascunho(agendamento.observacoes ?? '');
    setErroAcao(null);
    fecharModalPagamento();
  }

  function abrirAgendamentoDoCalendario(agendamento: AgendamentoCalendario) {
    const destino: Aba =
      agendamento.status === 'agendado' || agendamento.status === 'confirmado'
        ? 'proximos'
        : 'historico';
    setAba(destino);
    setCriando(false);
    setPeriodo('todos');
    setFiltroServicoId('');
    setFiltroCliente('');
    setFiltroStatusHistorico('');
    setSelecionadoId(agendamento.id);
    setEditandoNome(false);
    setObservacoesRascunho(agendamento.observacoes ?? '');
    setErroAcao(null);
    fecharModalPagamento();
  }

  function iniciarEdicaoNome() {
    if (!selecionado) return;
    setNomeRascunho(selecionado.cliente_nome ?? '');
    setEditandoNome(true);
  }

  async function salvarNome(evento: FormEvent) {
    evento.preventDefault();
    if (!selecionado || !nomeRascunho.trim()) return;

    setErroAcao(null);
    setSalvandoNome(true);
    try {
      await apiFetch(`/api/clientes/${selecionado.cliente_id}`, {
        method: 'PATCH',
        body: JSON.stringify({ nome: nomeRascunho.trim() }),
      });
      setEditandoNome(false);
      forcarAtualizacao();
    } catch (error) {
      setErroAcao(error instanceof ApiError ? error.message : 'Erro inesperado');
    } finally {
      setSalvandoNome(false);
    }
  }

  async function salvarObservacoes(evento: FormEvent) {
    evento.preventDefault();
    if (!selecionado) return;

    setErroAcao(null);
    setSalvando(true);
    try {
      await apiFetch(`/api/agendamentos/${selecionado.id}/observacoes`, {
        method: 'PATCH',
        body: JSON.stringify({ observacoes: observacoesRascunho.trim() || null }),
      });
      forcarAtualizacao();
    } catch (error) {
      setErroAcao(error instanceof ApiError ? error.message : 'Erro inesperado');
    } finally {
      setSalvando(false);
    }
  }

  async function limparAntigos() {
    setErroLimpeza(null);
    setResultadoLimpeza(null);
    setLimpando(true);
    try {
      const previa = await apiFetch<{ total: number; dias: number }>('/api/agendamentos/antigos');

      if (previa.total === 0) {
        setResultadoLimpeza(`Não há agendamentos com mais de ${previa.dias} dias para limpar.`);
        return;
      }

      const confirmado = confirm(
        `Apagar definitivamente ${previa.total} agendamento(s) concluído(s), cancelado(s) ou de não comparecimento com mais de ${previa.dias} dias?\n\nA receita desses períodos também deixa de aparecer. Essa ação não pode ser desfeita.`,
      );
      if (!confirmado) return;

      const resultado = await apiFetch<{ removidos: number }>('/api/agendamentos/antigos', {
        method: 'DELETE',
      });
      setResultadoLimpeza(`${resultado.removidos} agendamento(s) apagado(s).`);
      forcarAtualizacao();
    } catch (error) {
      setErroLimpeza(error instanceof ApiError ? error.message : 'Erro inesperado');
    } finally {
      setLimpando(false);
    }
  }

  async function confirmar() {
    if (!selecionado) return;
    if (
      !confirm('Confirmar este agendamento? Depois disso o serviço não poderá mais ser alterado.')
    ) {
      return;
    }

    setErroAcao(null);
    setSalvando(true);
    try {
      await apiFetch(`/api/agendamentos/${selecionado.id}/confirmar`, { method: 'PATCH' });
      forcarAtualizacao();
    } catch (error) {
      setErroAcao(error instanceof ApiError ? error.message : 'Erro inesperado');
    } finally {
      setSalvando(false);
    }
  }

  function abrirModalConcluir(modo: 'concluir' | 'alterar_pagamento' = 'concluir') {
    if (!selecionado) return;
    setErroAcao(null);
    setErroModalPagamento(null);
    setModalPagamento({ modo });
  }

  function concluir() {
    abrirModalConcluir('concluir');
  }

  async function confirmarConclusao(meioPagamento: MeioPagamento) {
    if (!selecionado) return;

    setErroModalPagamento(null);
    setSalvando(true);
    try {
      await apiFetch(`/api/agendamentos/${selecionado.id}/concluir`, {
        method: 'PATCH',
        body: JSON.stringify({ meioPagamento }),
      });
      fecharModalPagamento();
      forcarAtualizacao();
    } catch (error) {
      setErroModalPagamento(error instanceof ApiError ? error.message : 'Erro inesperado');
    } finally {
      setSalvando(false);
    }
  }

  async function naoCompareceu() {
    if (!selecionado) return;
    if (!confirm('Marcar este agendamento como não compareceu?')) return;

    setErroAcao(null);
    setSalvando(true);
    try {
      await apiFetch(`/api/agendamentos/${selecionado.id}/nao-compareceu`, { method: 'PATCH' });
      forcarAtualizacao();
    } catch (error) {
      setErroAcao(error instanceof ApiError ? error.message : 'Erro inesperado');
    } finally {
      setSalvando(false);
    }
  }

  async function cancelar() {
    if (!selecionado) return;
    if (!confirm('Cancelar este agendamento?')) return;

    setErroAcao(null);
    setSalvando(true);
    try {
      await apiFetch(`/api/agendamentos/${selecionado.id}/cancelar`, { method: 'PATCH' });
      forcarAtualizacao();
    } catch (error) {
      setErroAcao(error instanceof ApiError ? error.message : 'Erro inesperado');
    } finally {
      setSalvando(false);
    }
  }

  async function excluir() {
    if (!selecionado) return;
    if (
      !confirm(
        `Excluir definitivamente o agendamento de ${selecionado.cliente_nome ?? selecionado.cliente_telefone}?\n\nEssa ação não pode ser desfeita.`,
      )
    ) {
      return;
    }

    setErroAcao(null);
    setSalvando(true);
    try {
      await apiFetch(`/api/agendamentos/${selecionado.id}`, { method: 'DELETE' });
      setSelecionadoId(null);
      forcarAtualizacao();
    } catch (error) {
      setErroAcao(error instanceof ApiError ? error.message : 'Erro inesperado');
    } finally {
      setSalvando(false);
    }
  }

  const abasVisiveis: { id: Aba; label: string }[] = souGerente
    ? [
        { id: 'proximos', label: 'Próximos' },
        { id: 'calendario', label: 'Calendário' },
        { id: 'historico', label: 'Histórico' },
        { id: 'receita', label: 'Receita' },
      ]
    : [
        { id: 'proximos', label: 'Próximos' },
        { id: 'calendario', label: 'Calendário' },
        { id: 'historico', label: 'Histórico' },
      ];
  const indiceAbaAtiva = Math.max(
    0,
    abasVisiveis.findIndex((item) => item.id === aba),
  );

  function precarregarAba(alvo: Aba) {
    if (alvo === 'proximos') {
      precarregarApi(['/api/agendamentos?apenasFuturos=true&incluirAtivosPassados=true']);
    } else if (alvo === 'calendario') {
      precarregarApi([caminhoCalendarioMesAtual(), caminhoBloqueiosCalendarioMesAtual()]);
    } else if (alvo === 'historico') {
      precarregarApi(['/api/agendamentos?historico=true']);
    } else if (alvo === 'receita') {
      const hojeStr = formatarDataYYYYMMDD(new Date());
      const params = new URLSearchParams({
        dataInicio: `${hojeStr.slice(0, 8)}01`,
        dataFim: hojeStr,
      });
      precarregarApi([`/api/agendamentos/receita?${params.toString()}`]);
    }
  }

  return (
    <div
      className={`flex flex-col gap-4 ${
        aba === 'calendario' ? 'xl:h-[calc(100vh-3.25rem)]' : 'lg:h-[calc(100vh-3.25rem)]'
      }`}
    >
      {/* Cabeçalho superior em largura total */}
      <div className="flex shrink-0 flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-center justify-between gap-3">
          <h1 className="text-2xl font-bold tracking-tight text-tinta">Agenda</h1>
          <div className="shrink-0 lg:hidden">
            <Button tamanho="sm" onClick={iniciarCriacao} disabled={criando}>
              Novo agendamento
            </Button>
          </div>
        </div>

        <div className="flex min-w-0 items-center gap-3">
          <div
            role="tablist"
            aria-label="Visualização da agenda"
            className={`relative grid w-full min-w-0 rounded-2xl border border-borda bg-subtle p-1 lg:w-auto lg:min-w-[340px] xl:min-w-[380px] ${
              abasVisiveis.length === 4 ? 'grid-cols-4' : 'grid-cols-3'
            }`}
          >
            <span
              aria-hidden="true"
              style={{
                width: `calc((100% - 0.5rem) / ${abasVisiveis.length})`,
                transform: `translateX(${indiceAbaAtiva * 100}%)`,
              }}
              className="pointer-events-none absolute top-1 bottom-1 left-1 rounded-xl bg-elevated shadow-xs transition-transform duration-250 ease-[cubic-bezier(0.32,0.72,0,1)]"
            />
            {abasVisiveis.map((item) => {
              const selecionada = aba === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={selecionada}
                  onMouseEnter={() => precarregarAba(item.id)}
                  onFocus={() => precarregarAba(item.id)}
                  onClick={() => trocarAba(item.id)}
                  className={`foco-visivel relative z-10 cursor-pointer truncate rounded-xl px-1.5 py-2 text-xs font-semibold transition-colors duration-150 sm:px-3 sm:text-sm ${
                    selecionada ? 'text-tinta' : 'text-tinta-suave hover:text-tinta'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>

          <div className="hidden shrink-0 lg:block">
            <Button tamanho="sm" onClick={iniciarCriacao} disabled={criando}>
              Novo agendamento
            </Button>
          </div>
        </div>
      </div>

      {/* Área principal */}
      <div className="min-h-0 flex-1">
        {aba === 'receita' && (
          <div className="h-full overflow-y-auto pr-0.5">
            <SecaoReceita />
          </div>
        )}

        {aba === 'calendario' && (
          <div className="grid h-full min-h-0 grid-cols-1 gap-4 xl:grid-cols-[320px_minmax(0,1fr)]">
            <Card className="hidden h-full min-h-0 overflow-y-auto p-4 xl:flex xl:flex-col">
              <PainelDiaCalendario
                calendario={calendario}
                onAbrirAgendamento={abrirAgendamentoDoCalendario}
              />
            </Card>
            <div className="min-h-0">
              <SecaoCalendario
                calendario={calendario}
                onAbrirAgendamento={abrirAgendamentoDoCalendario}
              />
            </div>
          </div>
        )}

        {abaLista && (
          <div className="flex h-full min-h-0 flex-col gap-3.5">
            {/* Barra de filtros horizontal */}
            <div
              className={`shrink-0 flex-col gap-2 ${
                mostrandoDetalheMobile ? 'hidden lg:flex' : 'flex'
              }`}
            >
              <div className="grid grid-cols-1 items-center gap-2 sm:grid-cols-2 xl:grid-cols-[minmax(160px,200px)_minmax(180px,220px)_minmax(180px,1fr)_auto]">
                <div className="min-w-0">
                  {aba === 'proximos' ? (
                    <select
                      aria-label="Filtrar por período"
                      value={periodo}
                      onChange={(e) => setPeriodo(e.target.value as Periodo)}
                      className="campo-base w-full"
                    >
                      <option value="todos">Todos os períodos</option>
                      <option value="hoje">Hoje</option>
                      <option value="semana">Próximos 7 dias</option>
                      <option value="mes">Próximo mês</option>
                    </select>
                  ) : (
                    <select
                      aria-label="Filtrar por status do histórico"
                      value={filtroStatusHistorico}
                      onChange={(e) =>
                        setFiltroStatusHistorico(e.target.value as typeof filtroStatusHistorico)
                      }
                      className="campo-base w-full"
                    >
                      <option value="">Todos os status</option>
                      <option value="cancelado">Só cancelados</option>
                      <option value="completo">Só concluídos</option>
                      <option value="nao_compareceu">Só não compareceu</option>
                    </select>
                  )}
                </div>

                <div className="min-w-0">
                  <select
                    aria-label="Filtrar por serviço"
                    value={filtroServicoId}
                    onChange={(e) => setFiltroServicoId(e.target.value)}
                    className="campo-base w-full"
                  >
                    <option value="">Todos os serviços</option>
                    {servicos.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.nome}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="min-w-0 sm:col-span-2 xl:col-span-1">
                  <input
                    aria-label="Buscar cliente por nome ou telefone"
                    type="search"
                    value={filtroCliente}
                    onChange={(e) => setFiltroCliente(e.target.value)}
                    placeholder="Buscar nome ou telefone…"
                    className="campo-base w-full"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 sm:col-span-2 xl:col-span-1 xl:justify-end">
                  {listaEstado.status === 'sucesso' && (
                    <span className="text-xs font-medium whitespace-nowrap text-tinta-suave tabular-nums">
                      {lista.length} {lista.length === 1 ? 'agendamento' : 'agendamentos'}
                    </span>
                  )}
                  {aba === 'historico' && souGerente && (
                    <Button
                      variante="secundario"
                      tamanho="sm"
                      onClick={limparAntigos}
                      disabled={limpando}
                      className="shrink-0 whitespace-nowrap"
                    >
                      {limpando ? 'Limpando…' : 'Limpar agendamentos antigos'}
                    </Button>
                  )}
                </div>
              </div>

              {aba === 'historico' && souGerente && resultadoLimpeza && (
                <p role="status" aria-live="polite" className="text-xs text-tinta-suave">
                  {resultadoLimpeza}
                </p>
              )}
              {aba === 'historico' && souGerente && erroLimpeza && (
                <ErrorState mensagem={erroLimpeza} />
              )}
            </div>

            {/* Grade lista + detalhes */}
            <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 lg:grid-cols-[minmax(250px,290px)_minmax(0,1fr)] xl:grid-cols-[minmax(360px,420px)_minmax(0,1fr)] 2xl:grid-cols-[minmax(380px,460px)_minmax(0,1fr)]">
              <section
                aria-label="Lista de agendamentos"
                className={`min-h-0 min-w-0 flex-col overflow-y-auto pr-3 lg:flex ${
                  mostrandoDetalheMobile ? 'hidden' : 'flex'
                }`}
              >
                {listaEstado.status === 'carregando' && (
                  <SkeletonLinhas linhas={5} alturaLinha="h-[68px]" rotulo="Carregando agenda…" />
                )}
                {listaEstado.status === 'erro' && <ErrorState mensagem={listaEstado.mensagem} />}

                {listaEstado.status === 'sucesso' && (
                  <>
                    {aba === 'proximos' && pendentesPassados.length > 0 && (
                      <BubblePendenciasPassadas
                        agendamentos={pendentesPassados}
                        selecionadoId={selecionadoId}
                        onSelecionar={selecionar}
                      />
                    )}

                    {aba === 'proximos' && pendentesPassados.length > 0 && (
                      <div className="mb-2 flex items-center justify-between gap-2 px-1">
                        <h2 className="text-xs font-semibold tracking-wide text-tinta-suave uppercase">
                          Próximos agendamentos
                        </h2>
                        <span className="font-mono text-xs text-tinta-suave tabular-nums">
                          {listaPrincipal.length}
                        </span>
                      </div>
                    )}

                    <ul className="flex flex-col gap-2">
                      {listaPrincipal.length === 0 && (
                        <li className="rounded-xl border border-dashed border-borda p-6 text-center text-xs text-tinta-suave">
                          {aba === 'proximos' && pendentesPassados.length > 0
                            ? 'Nenhum agendamento futuro encontrado.'
                            : 'Nenhum agendamento encontrado.'}
                        </li>
                      )}

                      {listaPrincipal.map((agendamento) => {
                        const ativo = selecionadoId === agendamento.id;
                        const segmentos = expandirAgendamentoPorDiaBRT(agendamento);
                        const segInicio = segmentos[0];
                        const ehContinuacaoNoPeriodo =
                          Boolean(dataInicio) &&
                          segInicio.cruzaMeiaNoite &&
                          segInicio.dataBRT < dataInicio;

                        return (
                          <li key={agendamento.id}>
                            <button
                              type="button"
                              onClick={() => selecionar(agendamento)}
                              className={`foco-visivel w-full cursor-pointer rounded-xl border px-3.5 py-3 text-left text-sm transition-[background-color,border-color,color,transform] duration-150 active:scale-[0.99] ${
                                ehContinuacaoNoPeriodo ? 'border-dashed ' : ''
                              }${
                                ativo
                                  ? 'border-acento bg-acento-suave text-acento-suave-tinta'
                                  : 'border-borda bg-elevated text-tinta hover:border-borda-forte hover:bg-subtle'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="truncate font-semibold">
                                  {agendamento.cliente_nome ?? agendamento.cliente_telefone}
                                </span>
                                <div className="flex shrink-0 items-center gap-1">
                                  {ehContinuacaoNoPeriodo && (
                                    <Badge tom="neutro" className="text-[10px]">
                                      Continuação do dia anterior
                                    </Badge>
                                  )}
                                  {aba === 'historico' &&
                                    agendamento.status === 'completo' &&
                                    agendamento.meio_pagamento && (
                                      <Badge tom="neutro" className="text-[10px]">
                                        {ROTULOS_MEIO_PAGAMENTO[agendamento.meio_pagamento]}
                                      </Badge>
                                    )}
                                  <Badge
                                    tom={TONS_STATUS[agendamento.status]}
                                    className="text-[10px]"
                                  >
                                    {ROTULOS_STATUS[agendamento.status]}
                                  </Badge>
                                </div>
                              </div>
                              <div className="mt-1.5 flex items-center justify-between gap-2 text-xs opacity-80">
                                <span className="truncate">
                                  {agendamento.servico_nome} · {agendamento.profissional_nome}
                                </span>
                                <span className="shrink-0 font-mono text-xs opacity-90 tabular-nums">
                                  {ehContinuacaoNoPeriodo
                                    ? `00:00 - ${segInicio.horaFimBRT}`
                                    : segInicio.cruzaMeiaNoite
                                      ? `${formatarDataHora(agendamento.data_hora)} - ${segInicio.horaFimBRT} (+1d)`
                                      : formatarDataHora(agendamento.data_hora)}
                                </span>
                              </div>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  </>
                )}
              </section>

              <section
                aria-label="Detalhes do agendamento"
                className={`min-h-0 min-w-0 overflow-y-auto ${
                  mostrandoDetalheMobile ? 'block' : 'hidden lg:block'
                }`}
              >
                {criando && (
                  <FormNovoAgendamento
                    servicos={servicos}
                    onCriado={aoCriarAgendamento}
                    onCancelar={() => setCriando(false)}
                  />
                )}

                {!criando && !selecionado && (
                  <Card className="flex h-full min-h-[320px] flex-col items-center justify-center gap-2 text-center">
                    <p className="text-sm font-medium text-tinta-secundaria">
                      Nenhum agendamento selecionado
                    </p>
                    <p className="text-xs text-tinta-suave">
                      Escolha um item na lista ou clique em Novo agendamento para criar um
                      agendamento manual.
                    </p>
                  </Card>
                )}

                {!criando && selecionado && (
                  <Card
                    key={selecionado.id}
                    className="animate-painel flex flex-col gap-5 overflow-y-auto lg:h-full"
                  >
                    <div className="lg:hidden">
                      <Button
                        variante="fantasma"
                        tamanho="sm"
                        onClick={() => setSelecionadoId(null)}
                        className="-ml-2"
                      >
                        Voltar para agenda
                      </Button>
                    </div>

                    <div className="border-b border-borda pb-4">
                      {editandoNome ? (
                        <form onSubmit={salvarNome} className="flex flex-wrap items-center gap-2">
                          <input
                            aria-label="Nome do cliente"
                            name="nomeCliente"
                            value={nomeRascunho}
                            onChange={(e) => setNomeRascunho(e.target.value)}
                            className="campo-base min-w-0 flex-1 sm:max-w-xs"
                          />
                          <Button
                            type="submit"
                            tamanho="sm"
                            disabled={salvandoNome || !nomeRascunho.trim()}
                          >
                            Salvar
                          </Button>
                          <Button
                            variante="fantasma"
                            tamanho="sm"
                            onClick={() => setEditandoNome(false)}
                          >
                            Cancelar
                          </Button>
                        </form>
                      ) : (
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex min-w-0 flex-wrap items-center gap-2">
                            <h2 className="truncate text-lg font-bold text-tinta">
                              {selecionado.cliente_nome ?? 'Cliente sem nome'}
                            </h2>
                            <button
                              type="button"
                              onClick={iniciarEdicaoNome}
                              className="foco-visivel cursor-pointer rounded text-xs font-medium text-acento hover:underline"
                            >
                              Editar nome
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setFiltroCliente(
                                  filtroCliente === selecionado.cliente_telefone
                                    ? ''
                                    : selecionado.cliente_telefone,
                                )
                              }
                              className="foco-visivel cursor-pointer rounded text-xs font-medium text-acento hover:underline"
                            >
                              {filtroCliente === selecionado.cliente_telefone
                                ? 'Limpar filtro do cliente'
                                : 'Filtrar agendamentos deste cliente'}
                            </button>
                          </div>
                          <Badge tom={TONS_STATUS[selecionado.status]}>
                            {ROTULOS_STATUS[selecionado.status]}
                          </Badge>
                        </div>
                      )}

                      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-tinta-secundaria">
                        <a
                          href={linkWhatsapp(selecionado.cliente_telefone)}
                          target="_blank"
                          rel="noreferrer"
                          className="foco-visivel rounded font-mono text-acento hover:underline tabular-nums"
                        >
                          {selecionado.cliente_telefone}
                        </a>
                        <span className="font-mono tabular-nums">
                          {formatarDataHora(selecionado.data_hora)}
                        </span>
                        <span>
                          {selecionado.servico_nome} ({selecionado.duracao_minutos} min)
                        </span>
                        <span>Profissional: {selecionado.profissional_nome}</span>
                      </div>
                    </div>

                    {erroAcao && <ErrorState mensagem={erroAcao} />}

                    {aba === 'proximos' && (
                      <>
                        {selecionado.status === 'agendado' && (
                          <SecaoServico
                            key={`${selecionado.id}-${selecionado.servico_id}`}
                            agendamento={selecionado}
                            servicos={servicos}
                            onAlterado={forcarAtualizacao}
                          />
                        )}

                        {souGerente &&
                          (() => {
                            const intervaloAtual = servicos.find(
                              (s) => s.id === selecionado.servico_id,
                            )?.intervalo_minutos;
                            return (
                              <SecaoReagendar
                                key={`${selecionado.id}-${selecionado.data_hora}-${selecionado.duracao_minutos}-${intervaloAtual ?? 'padrao'}`}
                                agendamento={selecionado}
                                intervaloMinutosAtual={intervaloAtual}
                                onReagendado={forcarAtualizacao}
                              />
                            );
                          })()}

                        <div className="flex flex-col gap-2">
                          <h3 className="text-sm font-semibold text-tinta">Observações</h3>
                          <form onSubmit={salvarObservacoes} className="flex flex-col gap-2.5">
                            <textarea
                              aria-label="Observações do agendamento"
                              value={observacoesRascunho}
                              onChange={(e) => setObservacoesRascunho(e.target.value)}
                              rows={4}
                              placeholder="Nenhuma observação registrada…"
                              className="campo-base w-full resize-y"
                            />
                            <div>
                              <Button type="submit" tamanho="sm" disabled={salvando}>
                                {salvando ? 'Salvando…' : 'Salvar observações'}
                              </Button>
                            </div>
                          </form>
                        </div>

                        <div className="mt-auto flex flex-wrap gap-2 border-t border-borda pt-4">
                          {['agendado', 'confirmado'].includes(selecionado.status) &&
                            (new Date(selecionado.data_hora) <= new Date() ? (
                              <>
                                <Button onClick={concluir} disabled={salvando}>
                                  Marcar como concluído
                                </Button>
                                <Button
                                  variante="perigo"
                                  onClick={naoCompareceu}
                                  disabled={salvando}
                                >
                                  Não compareceu
                                </Button>
                              </>
                            ) : (
                              <>
                                {selecionado.status === 'agendado' && (
                                  <Button onClick={confirmar} disabled={salvando}>
                                    Confirmar agendamento
                                  </Button>
                                )}
                                <Button variante="perigo" onClick={cancelar} disabled={salvando}>
                                  Cancelar agendamento
                                </Button>
                              </>
                            ))}
                          {['completo', 'cancelado', 'nao_compareceu'].includes(
                            selecionado.status,
                          ) ? (
                            <Button variante="perigo" onClick={excluir} disabled={salvando}>
                              Excluir agendamento
                            </Button>
                          ) : (
                            <p className="self-center text-xs text-tinta-suave">
                              Para excluir, finalize o agendamento como concluído, cancelado ou não
                              compareceu.
                            </p>
                          )}
                        </div>
                      </>
                    )}

                    {aba === 'historico' && (
                      <div className="flex flex-1 flex-col gap-3">
                        {selecionado.status === 'completo' && (
                          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-borda bg-subtle/40 px-3.5 py-2.5">
                            <div>
                              <h3 className="text-xs font-semibold text-tinta-suave">
                                Meio de pagamento
                              </h3>
                              <p className="mt-0.5 text-sm font-semibold text-tinta">
                                {formatarMeioPagamento(selecionado.meio_pagamento)}
                              </p>
                            </div>
                            <Button
                              type="button"
                              variante="secundario"
                              tamanho="sm"
                              onClick={() => abrirModalConcluir('alterar_pagamento')}
                              disabled={salvando}
                            >
                              {selecionado.meio_pagamento ? 'Alterar' : 'Definir'}
                            </Button>
                          </div>
                        )}
                        <h3 className="text-sm font-semibold text-tinta">Observações</h3>
                        <p className="rounded-xl border border-borda bg-subtle/60 p-3.5 text-sm text-tinta-secundaria whitespace-pre-wrap">
                          {selecionado.observacoes || 'Nenhuma observação registrada.'}
                        </p>
                        <p className="text-xs text-tinta-suave">
                          Agendamentos no histórico não podem ser reagendados nem ter observações
                          editadas.
                        </p>
                        <div className="mt-auto flex flex-wrap gap-2 border-t border-borda pt-4">
                          {selecionado.status === 'completo' && (
                            <Button
                              variante="secundario"
                              onClick={naoCompareceu}
                              disabled={salvando}
                            >
                              Alterar para não compareceu
                            </Button>
                          )}
                          {selecionado.status === 'nao_compareceu' && (
                            <Button variante="secundario" onClick={concluir} disabled={salvando}>
                              Alterar para concluído
                            </Button>
                          )}
                          {['completo', 'cancelado', 'nao_compareceu'].includes(
                            selecionado.status,
                          ) && (
                            <Button variante="perigo" onClick={excluir} disabled={salvando}>
                              Excluir agendamento
                            </Button>
                          )}
                        </div>
                      </div>
                    )}
                  </Card>
                )}
              </section>
            </div>
          </div>
        )}
      </div>

      {selecionado && modalPagamento && (
        <ModalConcluirAgendamento
          key={`${selecionado.id}-${modalPagamento.modo}-${selecionado.meio_pagamento ?? 'nenhum'}`}
          aberto
          modo={modalPagamento.modo}
          clienteNome={selecionado.cliente_nome ?? selecionado.cliente_telefone}
          servicoNome={selecionado.servico_nome}
          dataHoraFormatada={formatarDataHora(selecionado.data_hora)}
          meioInicial={
            modalPagamento.modo === 'alterar_pagamento' ? selecionado.meio_pagamento : null
          }
          salvando={salvando}
          erro={erroModalPagamento}
          onConfirmar={confirmarConclusao}
          onCancelar={fecharModalPagamento}
        />
      )}
    </div>
  );
}

export default function AgendaPage() {
  return (
    <Suspense fallback={<LoadingState texto="Carregando agenda…" />}>
      <AgendaConteudo />
    </Suspense>
  );
}
