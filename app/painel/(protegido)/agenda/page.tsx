'use client';

import { useEffect, useMemo, useState, FormEvent } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useApiPolling } from '@/hooks/useApiPolling';
import { apiFetch, ApiError, precarregarApi } from '@/lib/apiClient';
import { useSessao } from '@/components/painel/SessaoProvider';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Badge, TomBadge } from '@/components/ui/Badge';
import { LoadingState } from '@/components/ui/LoadingState';
import { SkeletonLinhas } from '@/components/ui/Skeleton';
import { ErrorState } from '@/components/ui/ErrorState';
import { formatarDataYYYYMMDD } from '@/infra/data';
import { AgendamentoCriado, FormNovoAgendamento } from './FormNovoAgendamento';

type StatusAgendamento = 'agendado' | 'confirmado' | 'cancelado' | 'completo' | 'nao_compareceu';

type Aba = 'proximos' | 'historico' | 'receita';
type Periodo = 'todos' | 'hoje' | 'semana' | 'mes';
type PeriodoReceita = 'mes' | 'hoje' | 'tudo' | 'personalizado';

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
  observacoes: string | null;
};

type Servico = {
  id: number;
  nome: string;
};

type Receita = {
  totalGeral: number;
  quantidadeSemPreco: number;
  porServico: {
    servicoId: number;
    servicoNome: string;
    quantidade: number;
    total: number;
    quantidadeSemPreco: number;
  }[];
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

function formatarDataHora(iso: string): string {
  return new Date(iso).toLocaleString('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatarMoeda(valor: number): string {
  return valor.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function paraInputDatetimeLocal(iso: string): string {
  const partes = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(iso));
  return partes.replace(' ', 'T');
}

function linkWhatsapp(telefone: string): string {
  return `https://wa.me/${telefone.replace(/\D/g, '')}`;
}

function SecaoServico({
  agendamento,
  servicos,
  onAlterado,
}: {
  agendamento: Agendamento;
  servicos: Servico[];
  onAlterado: () => void;
}) {
  const [servicoId, setServicoId] = useState(agendamento.servico_id);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const opcoes = servicos.some((servico) => servico.id === agendamento.servico_id)
    ? servicos
    : [{ id: agendamento.servico_id, nome: agendamento.servico_nome }, ...servicos];

  async function salvar(evento: FormEvent) {
    evento.preventDefault();
    setErro(null);
    setSalvando(true);
    try {
      await apiFetch(`/api/agendamentos/${agendamento.id}/servico`, {
        method: 'PATCH',
        body: JSON.stringify({ servicoId }),
      });
      onAlterado();
    } catch (error) {
      setErro(error instanceof ApiError ? error.message : 'Erro inesperado');
    } finally {
      setSalvando(false);
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <h3 className="text-sm font-semibold text-tinta">Alterar serviço</h3>
      <form onSubmit={salvar} className="flex flex-wrap items-center gap-2">
        <select
          aria-label="Serviço do agendamento"
          value={servicoId}
          onChange={(e) => setServicoId(Number(e.target.value))}
          className="campo-base min-w-0 flex-1 sm:max-w-xs"
        >
          {opcoes.map((servico) => (
            <option key={servico.id} value={servico.id}>
              {servico.nome}
            </option>
          ))}
        </select>
        <Button
          type="submit"
          tamanho="sm"
          disabled={salvando || servicoId === agendamento.servico_id}
        >
          {salvando ? 'Salvando…' : 'Salvar serviço'}
        </Button>
      </form>
      {erro && <ErrorState mensagem={erro} />}
      <p className="text-xs text-tinta-suave">
        Disponível até a confirmação. Duração e preço passam a refletir o novo serviço.
      </p>
    </div>
  );
}

function SecaoReceita() {
  const [periodo, setPeriodo] = useState<PeriodoReceita>('mes');
  const hoje = new Date();
  const [dataInicioCustom, setDataInicioCustom] = useState(formatarDataYYYYMMDD(hoje));
  const [dataFimCustom, setDataFimCustom] = useState(formatarDataYYYYMMDD(hoje));

  const { dataInicio, dataFim } = useMemo(() => {
    if (periodo === 'tudo') return { dataInicio: '', dataFim: '' };
    if (periodo === 'personalizado')
      return { dataInicio: dataInicioCustom, dataFim: dataFimCustom };
    if (periodo === 'hoje') {
      const hojeStr = formatarDataYYYYMMDD(new Date());
      return { dataInicio: hojeStr, dataFim: hojeStr };
    }
    const hojeStr = formatarDataYYYYMMDD(new Date());
    const inicioMesStr = `${hojeStr.slice(0, 8)}01`;
    return { dataInicio: inicioMesStr, dataFim: hojeStr };
  }, [periodo, dataInicioCustom, dataFimCustom]);

  const caminho = useMemo(() => {
    const params = new URLSearchParams();
    if (dataInicio && dataFim) {
      params.set('dataInicio', dataInicio);
      params.set('dataFim', dataFim);
    }
    return `/api/agendamentos/receita?${params.toString()}`;
  }, [dataInicio, dataFim]);

  const receitaEstado = useApiPolling<Receita>(caminho, 30000);

  return (
    <div className="animate-painel flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-2.5">
        <select
          aria-label="Período da receita"
          value={periodo}
          onChange={(e) => setPeriodo(e.target.value as PeriodoReceita)}
          className="campo-base"
        >
          <option value="mes">Este mês</option>
          <option value="hoje">Hoje</option>
          <option value="tudo">Desde sempre</option>
          <option value="personalizado">Personalizado</option>
        </select>
        {periodo === 'personalizado' && (
          <div className="flex flex-wrap items-center gap-2">
            <input
              aria-label="Data inicial"
              type="date"
              value={dataInicioCustom}
              onChange={(e) => setDataInicioCustom(e.target.value)}
              className="campo-base font-mono tabular-nums"
            />
            <span className="text-xs text-tinta-suave">até</span>
            <input
              aria-label="Data final"
              type="date"
              value={dataFimCustom}
              onChange={(e) => setDataFimCustom(e.target.value)}
              className="campo-base font-mono tabular-nums"
            />
          </div>
        )}
      </div>

      {receitaEstado.status === 'carregando' && <LoadingState texto="Calculando receita…" />}
      {receitaEstado.status === 'erro' && <ErrorState mensagem={receitaEstado.mensagem} />}

      {receitaEstado.status === 'sucesso' && (
        <>
          <Card className="relative overflow-hidden">
            <div aria-hidden="true" className="absolute inset-x-0 top-0 h-1 bg-acento" />
            <p className="text-xs font-medium text-tinta-suave">Total no período</p>
            <p className="mt-2 font-mono text-3xl font-bold tracking-tight text-tinta tabular-nums">
              {formatarMoeda(receitaEstado.dados.totalGeral)}
            </p>
            {receitaEstado.dados.quantidadeSemPreco > 0 && (
              <p className="mt-2 text-xs text-tinta-suave">
                {receitaEstado.dados.quantidadeSemPreco} agendamento(s) concluído(s) sem preço
                definido (somam R$ 0,00). Ajuste os valores em{' '}
                <Link href="/painel/servicos" className="font-medium text-acento hover:underline">
                  Serviços
                </Link>
                .
              </p>
            )}
          </Card>

          <Card>
            <h2 className="mb-3 border-b border-borda pb-3 text-base font-semibold text-tinta">
              Por serviço
            </h2>
            {receitaEstado.dados.porServico.length === 0 ? (
              <p className="py-4 text-center text-xs text-tinta-suave">
                Nenhum agendamento concluído nesse período.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[320px] text-sm">
                  <thead>
                    <tr className="border-b border-borda text-left text-xs text-tinta-suave">
                      <th className="pb-2.5 font-semibold">Serviço</th>
                      <th className="pb-2.5 font-semibold">Qtd.</th>
                      <th className="pb-2.5 text-right font-semibold">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-borda">
                    {receitaEstado.dados.porServico.map((linha) => (
                      <tr key={linha.servicoId}>
                        <td className="py-2.5 font-medium text-tinta">{linha.servicoNome}</td>
                        <td className="py-2.5 font-mono text-tinta-secundaria tabular-nums">
                          {linha.quantidade}
                        </td>
                        <td className="py-2.5 text-right font-mono font-semibold text-tinta tabular-nums">
                          {formatarMoeda(linha.total)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </>
      )}
    </div>
  );
}

export default function AgendaPage() {
  const searchParams = useSearchParams();

  const [abaEscolhida, setAba] = useState<Aba>('proximos');
  const [periodo, setPeriodo] = useState<Periodo>('todos');
  const [filtroServicoId, setFiltroServicoId] = useState('');
  const [filtroCliente, setFiltroCliente] = useState(searchParams.get('cliente') ?? '');
  const [filtroStatusHistorico, setFiltroStatusHistorico] = useState<
    '' | 'cancelado' | 'completo' | 'nao_compareceu'
  >('');

  const [selecionadoId, setSelecionadoId] = useState<number | null>(null);
  const [criando, setCriando] = useState(false);
  const [editandoNome, setEditandoNome] = useState(false);
  const [nomeRascunho, setNomeRascunho] = useState('');
  const [salvandoNome, setSalvandoNome] = useState(false);
  const [observacoesRascunho, setObservacoesRascunho] = useState('');
  const [novaDataHora, setNovaDataHora] = useState('');
  const [erroAcao, setErroAcao] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [limpando, setLimpando] = useState(false);
  const [erroLimpeza, setErroLimpeza] = useState<string | null>(null);
  const [resultadoLimpeza, setResultadoLimpeza] = useState<string | null>(null);
  const [filtroClienteDebounced, setFiltroClienteDebounced] = useState('');

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setFiltroClienteDebounced(filtroCliente.trim());
    }, 300);
    return () => window.clearTimeout(timer);
  }, [filtroCliente]);

  const { role } = useSessao();
  const souGerente = role === 'gerente';

  const aba: Aba = abaEscolhida === 'receita' && !souGerente ? 'proximos' : abaEscolhida;

  const servicosEstado = useApiPolling<Servico[]>('/api/servicos', 60000);
  const servicos = servicosEstado.status === 'sucesso' ? servicosEstado.dados : [];

  const { dataInicio, dataFim } = useMemo(() => {
    if (aba === 'historico' || aba === 'receita' || periodo === 'todos') {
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
    aba !== 'receita' ? caminhoLista : null,
    INTERVALO_LISTA_MS,
  );
  const lista = listaEstado.status === 'sucesso' ? listaEstado.dados : [];
  const selecionado = lista.find((a) => a.id === selecionadoId) ?? null;

  const mostrandoDetalheMobile = aba !== 'receita' && (criando || Boolean(selecionado));

  function forcarAtualizacao() {
    // apiFetch já invalida e revalida as chaves de /api/agendamentos automaticamente
  }

  function trocarAba(novaAba: Aba) {
    setAba(novaAba);
    setCriando(false);
    setFiltroStatusHistorico('');
    setSelecionadoId(null);
    setEditandoNome(false);
    setErroAcao(null);
  }

  function iniciarCriacao() {
    setAba('proximos');
    setSelecionadoId(null);
    setEditandoNome(false);
    setErroAcao(null);
    setCriando(true);
  }

  function aoCriarAgendamento(criado: AgendamentoCriado) {
    setPeriodo('todos');
    setFiltroServicoId('');
    setFiltroCliente('');
    setCriando(false);
    setSelecionadoId(criado.id);
    setObservacoesRascunho(criado.observacoes ?? '');
    setNovaDataHora(paraInputDatetimeLocal(criado.data_hora));
    setErroAcao(null);
    forcarAtualizacao();
  }

  function selecionar(agendamento: Agendamento) {
    setCriando(false);
    setSelecionadoId(agendamento.id);
    setEditandoNome(false);
    setObservacoesRascunho(agendamento.observacoes ?? '');
    setNovaDataHora(paraInputDatetimeLocal(agendamento.data_hora));
    setErroAcao(null);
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

  async function reagendar(evento: FormEvent) {
    evento.preventDefault();
    if (!selecionado || !novaDataHora) return;

    setErroAcao(null);
    setSalvando(true);
    try {
      await apiFetch(`/api/agendamentos/${selecionado.id}/reagendar`, {
        method: 'PATCH',
        body: JSON.stringify({ novaDataHora: `${novaDataHora}:00-03:00` }),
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

  async function concluir() {
    if (!selecionado) return;
    if (!confirm('Marcar este agendamento como concluído?')) return;

    setErroAcao(null);
    setSalvando(true);
    try {
      await apiFetch(`/api/agendamentos/${selecionado.id}/concluir`, { method: 'PATCH' });
      forcarAtualizacao();
    } catch (error) {
      setErroAcao(error instanceof ApiError ? error.message : 'Erro inesperado');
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

  const abasVisiveis: { id: Aba; label: string }[] = souGerente
    ? [
        { id: 'proximos', label: 'Próximos' },
        { id: 'historico', label: 'Histórico' },
        { id: 'receita', label: 'Receita' },
      ]
    : [
        { id: 'proximos', label: 'Próximos' },
        { id: 'historico', label: 'Histórico' },
      ];
  const indiceAbaAtiva = Math.max(
    0,
    abasVisiveis.findIndex((item) => item.id === aba),
  );

  function precarregarAba(alvo: Aba) {
    if (alvo === 'proximos') {
      precarregarApi(['/api/agendamentos?apenasFuturos=true&incluirAtivosPassados=true']);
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
    <div className="flex flex-col gap-5 lg:h-[calc(100vh-3.5rem)] lg:flex-row">
      <section
        aria-label="Lista e filtros da agenda"
        className={`w-full shrink-0 flex-col overflow-y-auto lg:flex lg:w-84 ${
          mostrandoDetalheMobile ? 'hidden' : 'flex'
        }`}
      >
        <div className="mb-4 flex items-center justify-between gap-2">
          <h1 className="text-2xl font-bold tracking-tight text-tinta">Agenda</h1>
          <Button tamanho="sm" onClick={iniciarCriacao} disabled={criando}>
            Novo
          </Button>
        </div>

        <div
          role="tablist"
          aria-label="Visualização da agenda"
          className={`relative mb-4 grid rounded-2xl border border-borda bg-subtle p-1 ${
            abasVisiveis.length === 3 ? 'grid-cols-3' : 'grid-cols-2'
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
                className={`foco-visivel relative z-10 cursor-pointer rounded-xl px-2.5 py-2 text-xs font-semibold transition-colors duration-150 ${
                  selecionada ? 'text-tinta' : 'text-tinta-suave hover:text-tinta'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>

        {aba !== 'receita' && (
          <div className="mb-4 flex flex-col gap-2">
            {aba === 'proximos' && (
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
            )}
            {aba === 'historico' && (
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
            <input
              aria-label="Buscar cliente por nome ou telefone"
              type="search"
              value={filtroCliente}
              onChange={(e) => setFiltroCliente(e.target.value)}
              placeholder="Buscar nome ou telefone…"
              className="campo-base w-full"
            />
          </div>
        )}

        {aba !== 'receita' && listaEstado.status === 'carregando' && (
          <SkeletonLinhas linhas={4} alturaLinha="h-[68px]" rotulo="Carregando agenda…" />
        )}
        {aba !== 'receita' && listaEstado.status === 'erro' && (
          <ErrorState mensagem={listaEstado.mensagem} />
        )}

        {aba !== 'receita' && listaEstado.status === 'sucesso' && (
          <div className="flex flex-col gap-2">
            {aba === 'historico' && souGerente && (
              <div className="mb-1 flex flex-col gap-1.5">
                <Button
                  variante="secundario"
                  tamanho="sm"
                  onClick={limparAntigos}
                  disabled={limpando}
                >
                  {limpando ? 'Limpando…' : 'Limpar agendamentos antigos'}
                </Button>
                {resultadoLimpeza && (
                  <p role="status" aria-live="polite" className="text-xs text-tinta-suave">
                    {resultadoLimpeza}
                  </p>
                )}
                {erroLimpeza && <ErrorState mensagem={erroLimpeza} />}
              </div>
            )}

            <ul className="flex flex-col gap-1.5">
              {lista.length === 0 && (
                <li className="rounded-xl border border-dashed border-borda p-6 text-center text-xs text-tinta-suave">
                  Nenhum agendamento encontrado.
                </li>
              )}

              {lista.map((agendamento) => {
                const ativo = selecionadoId === agendamento.id;
                return (
                  <li key={agendamento.id}>
                    <button
                      type="button"
                      onClick={() => selecionar(agendamento)}
                      className={`foco-visivel w-full cursor-pointer rounded-xl border px-3.5 py-2.5 text-left text-sm transition-[background-color,border-color,color,transform] duration-150 active:scale-[0.99] ${
                        ativo
                          ? 'border-acento bg-acento-suave text-acento-suave-tinta'
                          : 'border-borda bg-elevated text-tinta hover:border-borda-forte hover:bg-subtle'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate font-semibold">
                          {agendamento.cliente_nome ?? agendamento.cliente_telefone}
                        </span>
                        <span className="shrink-0 font-mono text-[11px] opacity-80 tabular-nums">
                          {formatarDataHora(agendamento.data_hora)}
                        </span>
                      </div>
                      <div className="mt-1 flex items-center justify-between gap-2 text-xs opacity-80">
                        <span className="truncate">{agendamento.servico_nome}</span>
                        <Badge
                          tom={TONS_STATUS[agendamento.status]}
                          className="shrink-0 text-[10px]"
                        >
                          {ROTULOS_STATUS[agendamento.status]}
                        </Badge>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </section>

      <section
        aria-label="Detalhes do agendamento"
        className={`min-w-0 flex-1 ${
          aba === 'receita' || mostrandoDetalheMobile ? 'block' : 'hidden lg:block'
        }`}
      >
        {aba === 'receita' && <SecaoReceita />}

        {criando && (
          <FormNovoAgendamento
            servicos={servicos}
            onCriado={aoCriarAgendamento}
            onCancelar={() => setCriando(false)}
          />
        )}

        {!criando && aba !== 'receita' && !selecionado && (
          <Card className="flex h-full min-h-[320px] flex-col items-center justify-center gap-2 text-center">
            <p className="text-sm font-medium text-tinta-secundaria">
              Nenhum agendamento selecionado
            </p>
            <p className="text-xs text-tinta-suave">
              Escolha um item na lista ou clique em Novo para criar um agendamento manual.
            </p>
          </Card>
        )}

        {!criando && aba !== 'receita' && selecionado && (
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
                  <Button variante="fantasma" tamanho="sm" onClick={() => setEditandoNome(false)}>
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

                {souGerente && (
                  <div className="flex flex-col gap-2">
                    <h3 className="text-sm font-semibold text-tinta">Reagendar</h3>
                    <form onSubmit={reagendar} className="flex flex-wrap items-center gap-2">
                      <input
                        aria-label="Nova data e hora"
                        type="datetime-local"
                        value={novaDataHora}
                        onChange={(e) => setNovaDataHora(e.target.value)}
                        className="campo-base font-mono tabular-nums"
                      />
                      <Button type="submit" tamanho="sm" disabled={salvando || !novaDataHora}>
                        {salvando ? 'Confirmando…' : 'Confirmar horário'}
                      </Button>
                    </form>
                    <p className="text-xs text-tinta-suave">
                      Reagendamento administrativo aceita qualquer horário sem conflito.
                    </p>
                  </div>
                )}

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

                {['agendado', 'confirmado'].includes(selecionado.status) && (
                  <div className="mt-auto flex flex-wrap gap-2 border-t border-borda pt-4">
                    {new Date(selecionado.data_hora) <= new Date() ? (
                      <>
                        <Button onClick={concluir} disabled={salvando}>
                          Marcar como concluído
                        </Button>
                        <Button variante="perigo" onClick={naoCompareceu} disabled={salvando}>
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
                    )}
                  </div>
                )}
              </>
            )}

            {aba === 'historico' && (
              <div className="flex flex-1 flex-col gap-3">
                <h3 className="text-sm font-semibold text-tinta">Observações</h3>
                <p className="rounded-xl border border-borda bg-subtle/60 p-3.5 text-sm text-tinta-secundaria whitespace-pre-wrap">
                  {selecionado.observacoes || 'Nenhuma observação registrada.'}
                </p>
                <p className="text-xs text-tinta-suave">
                  Agendamentos no histórico não podem ser reagendados nem ter observações editadas.
                </p>
                {selecionado.status === 'completo' && (
                  <div className="mt-auto border-t border-borda pt-4">
                    <Button variante="secundario" onClick={naoCompareceu} disabled={salvando}>
                      Alterar para não compareceu
                    </Button>
                  </div>
                )}
                {selecionado.status === 'nao_compareceu' && (
                  <div className="mt-auto border-t border-borda pt-4">
                    <Button variante="secundario" onClick={concluir} disabled={salvando}>
                      Alterar para concluído
                    </Button>
                  </div>
                )}
              </div>
            )}
          </Card>
        )}
      </section>
    </div>
  );
}
