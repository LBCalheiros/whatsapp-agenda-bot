'use client';

import { useEffect, useMemo, useState } from 'react';
import { useApiPolling } from '@/hooks/useApiPolling';
import { formatarDataHoraBRT } from '@/lib/formatacao';
import { Badge } from '@/components/ui/Badge';
import { Card } from '@/components/ui/Card';
import { ErrorState } from '@/components/ui/ErrorState';
import { Skeleton, SkeletonLinhas } from '@/components/ui/Skeleton';
import { DetalheCliente, ResultadoExclusaoClienteLGPD } from './DetalheCliente';

type OrdenacaoClientes = 'recentes' | 'nome' | 'agendamentos' | 'comparecimento';

type ClienteComEstatisticas = {
  id: number;
  telefone: string;
  nome: string | null;
  aceita_lembretes: boolean;
  criado_em: string;
  totalAgendamentos: number;
  agendamentosAtivos: number;
  concluidos: number;
  naoCompareceu: number;
  cancelados: number;
  taxaComparecimento: number | null;
  servicoMaisEscolhido: { nome: string; total: number } | null;
  horarioPreferido: string | null;
  ultimoAgendamento: string | null;
  proximoAgendamento: string | null;
  totalGasto?: number;
};

type ResumoGeralClientes = {
  totalClientes: number;
  clientesAtivos: number;
  clientesRecorrentes: number;
  aceitamLembretes: number;
  taxaComparecimentoGeral: number | null;
  servicoMaisEscolhido: { nome: string; total: number } | null;
  horarioPreferido: string | null;
};

type RespostaClientes = {
  resumo: ResumoGeralClientes;
  clientes: ClienteComEstatisticas[];
};

const INTERVALO_POLLING_MS = 30000;

export default function ClientesPage() {
  const [busca, setBusca] = useState('');
  const [buscaDebounced, setBuscaDebounced] = useState('');
  const [filtroLembretes, setFiltroLembretes] = useState<'todos' | 'true' | 'false'>('todos');
  const [ordenar, setOrdenar] = useState<OrdenacaoClientes>('recentes');
  const [selecionadoId, setSelecionadoId] = useState<number | null>(null);
  const [feedbackExclusao, setFeedbackExclusao] = useState<string | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setBuscaDebounced(busca.trim());
    }, 300);
    return () => window.clearTimeout(timer);
  }, [busca]);

  const caminho = useMemo(() => {
    const params = new URLSearchParams();
    if (buscaDebounced) params.set('busca', buscaDebounced);
    if (filtroLembretes !== 'todos') params.set('aceitaLembretes', filtroLembretes);
    if (ordenar !== 'recentes') params.set('ordenar', ordenar);
    const qs = params.toString();
    return qs ? `/api/clientes?${qs}` : '/api/clientes';
  }, [buscaDebounced, filtroLembretes, ordenar]);

  const estado = useApiPolling<RespostaClientes>(caminho, INTERVALO_POLLING_MS);

  const clientes = estado.status === 'sucesso' ? estado.dados.clientes : [];
  const resumo = estado.status === 'sucesso' ? estado.dados.resumo : null;
  const selecionado = clientes.find((c) => c.id === selecionadoId) ?? null;
  const mostrandoDetalheMobile = selecionadoId !== null;

  return (
    <div className="flex flex-col gap-5 lg:h-[calc(100vh-3.25rem)]">
      {/* Cabeçalho */}
      <div className="flex shrink-0 flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-tinta">Clientes</h1>
          <p className="text-xs text-tinta-suave">
            Cadastro completo, preferências de serviço e taxa de comparecimento da base.
          </p>
        </div>
      </div>

      {/* Cards de resumo geral */}
      {estado.status === 'carregando' && !resumo ? (
        <div className="grid shrink-0 grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <Card key={i} className="flex flex-col gap-2 p-4">
              <Skeleton className="h-3.5 w-28" />
              <Skeleton className="h-7 w-16" />
              <Skeleton className="h-3 w-36" />
            </Card>
          ))}
        </div>
      ) : (
        resumo && (
          <div
            className={`grid shrink-0 grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4 ${
              mostrandoDetalheMobile ? 'hidden lg:grid' : 'grid'
            }`}
          >
            <Card className="p-4">
              <p className="text-xs font-medium text-tinta-suave">Clientes cadastrados</p>
              <p className="mt-1 font-mono text-2xl font-bold text-tinta tabular-nums">
                {resumo.totalClientes}
              </p>
              <p className="mt-1 text-xs text-tinta-suave">
                {resumo.clientesAtivos} com horário ativo · {resumo.clientesRecorrentes} recorrentes
              </p>
            </Card>

            <Card className="p-4">
              <p className="text-xs font-medium text-tinta-suave">Taxa de comparecimento geral</p>
              <p className="mt-1 font-mono text-2xl font-bold text-tinta tabular-nums">
                {resumo.taxaComparecimentoGeral !== null
                  ? `${resumo.taxaComparecimentoGeral}%`
                  : '—'}
              </p>
              <p className="mt-1 text-xs text-tinta-suave">
                Média entre concluídos e faltas na base
              </p>
            </Card>

            <Card className="p-4">
              <p className="text-xs font-medium text-tinta-suave">Serviço mais escolhido</p>
              <p className="mt-1 truncate text-lg font-bold text-tinta">
                {resumo.servicoMaisEscolhido ? resumo.servicoMaisEscolhido.nome : '—'}
              </p>
              <p className="mt-1 text-xs text-tinta-suave">
                {resumo.servicoMaisEscolhido
                  ? `${resumo.servicoMaisEscolhido.total} agendamentos na base`
                  : 'Sem agendamentos registrados'}
              </p>
            </Card>

            <Card className="p-4">
              <p className="text-xs font-medium text-tinta-suave">Horário preferido</p>
              <p className="mt-1 font-mono text-2xl font-bold text-tinta tabular-nums">
                {resumo.horarioPreferido ?? '—'}
              </p>
              <p className="mt-1 text-xs text-tinta-suave">
                {resumo.aceitamLembretes} de {resumo.totalClientes} aceitam lembretes
              </p>
            </Card>
          </div>
        )
      )}

      {/* Barra de busca e filtros */}
      <div
        className={`shrink-0 grid-cols-1 items-center gap-2 sm:grid-cols-2 lg:grid-cols-[minmax(0,1fr)_200px_220px_auto] ${
          mostrandoDetalheMobile ? 'hidden lg:grid' : 'grid'
        }`}
      >
        <input
          aria-label="Buscar cliente por nome ou telefone"
          type="search"
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
          placeholder="Buscar por nome ou telefone…"
          className="campo-base w-full"
        />

        <select
          aria-label="Filtrar por preferência de lembretes"
          value={filtroLembretes}
          onChange={(e) => setFiltroLembretes(e.target.value as typeof filtroLembretes)}
          className="campo-base w-full"
        >
          <option value="todos">Todos os lembretes</option>
          <option value="true">Aceita lembretes</option>
          <option value="false">Não aceita lembretes</option>
        </select>

        <select
          aria-label="Ordenar clientes"
          value={ordenar}
          onChange={(e) => setOrdenar(e.target.value as OrdenacaoClientes)}
          className="campo-base w-full"
        >
          <option value="recentes">Atividade mais recente</option>
          <option value="nome">Ordem alfabética</option>
          <option value="agendamentos">Mais agendamentos</option>
          <option value="comparecimento">Maior comparecimento</option>
        </select>

        {estado.status === 'sucesso' && (
          <span className="text-xs font-medium text-tinta-suave tabular-nums lg:text-right">
            {clientes.length} {clientes.length === 1 ? 'cliente' : 'clientes'}
          </span>
        )}
      </div>

      {estado.status === 'erro' && <ErrorState mensagem={estado.mensagem} />}

      {feedbackExclusao && (
        <div
          role="status"
          aria-live="polite"
          className="flex shrink-0 items-center justify-between gap-3 rounded-2xl border border-[var(--status-success-border)] bg-[var(--status-success-bg)] px-4 py-2.5 text-xs font-medium text-[var(--status-success-ink)]"
        >
          <span>{feedbackExclusao}</span>
          <button
            type="button"
            onClick={() => setFeedbackExclusao(null)}
            className="foco-visivel cursor-pointer rounded px-1.5 py-0.5 font-semibold hover:underline"
          >
            Fechar
          </button>
        </div>
      )}

      {/* Grade lista + detalhes */}
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 lg:grid-cols-[minmax(360px,1fr)_minmax(360px,460px)]">
        <section
          aria-label="Lista de clientes"
          className={`min-h-0 flex-col overflow-y-auto pr-0.5 lg:flex ${
            mostrandoDetalheMobile ? 'hidden' : 'flex'
          }`}
        >
          {estado.status === 'carregando' && (
            <SkeletonLinhas linhas={6} alturaLinha="h-[84px]" rotulo="Carregando clientes…" />
          )}

          {estado.status === 'sucesso' && (
            <ul className="flex flex-col gap-2">
              {clientes.length === 0 && (
                <li className="rounded-xl border border-dashed border-borda p-6 text-center text-xs text-tinta-suave">
                  Nenhum cliente encontrado com esses filtros.
                </li>
              )}

              {clientes.map((cliente) => {
                const ativo = selecionado?.id === cliente.id;
                return (
                  <li key={cliente.id}>
                    <button
                      type="button"
                      onClick={() => {
                        setFeedbackExclusao(null);
                        setSelecionadoId(cliente.id);
                      }}
                      className={`foco-visivel w-full cursor-pointer rounded-2xl border px-4 py-3 text-left transition-[background-color,border-color,color,transform] duration-150 active:scale-[0.99] ${
                        ativo
                          ? 'border-acento bg-acento-suave text-acento-suave-tinta'
                          : 'border-borda bg-elevated text-tinta hover:border-borda-forte hover:bg-subtle'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold">
                            {cliente.nome ?? 'Cliente sem nome'}
                          </p>
                          <p className="font-mono text-xs opacity-80 tabular-nums">
                            {cliente.telefone}
                          </p>
                        </div>

                        <div className="flex shrink-0 items-center gap-1.5">
                          <Badge
                            tom={
                              cliente.taxaComparecimento === null
                                ? 'neutro'
                                : cliente.taxaComparecimento >= 80
                                  ? 'sucesso'
                                  : cliente.taxaComparecimento >= 50
                                    ? 'aviso'
                                    : 'perigo'
                            }
                            className="text-[10px]"
                          >
                            {cliente.taxaComparecimento !== null
                              ? `${cliente.taxaComparecimento}% comparec.`
                              : 'Sem histórico'}
                          </Badge>
                        </div>
                      </div>

                      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs opacity-80">
                        <span className="truncate">
                          {cliente.servicoMaisEscolhido
                            ? `Prefere: ${cliente.servicoMaisEscolhido.nome}`
                            : 'Sem serviço preferido'}
                          {cliente.horarioPreferido ? ` · ${cliente.horarioPreferido}` : ''}
                        </span>
                        <span className="shrink-0 font-mono tabular-nums">
                          {cliente.totalAgendamentos}{' '}
                          {cliente.totalAgendamentos === 1 ? 'agendamento' : 'agendamentos'}
                          {cliente.ultimoAgendamento
                            ? ` · último ${formatarDataHoraBRT(cliente.ultimoAgendamento)}`
                            : ''}
                        </span>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section
          aria-label="Detalhes e estatísticas do cliente"
          className={`min-h-0 overflow-y-auto ${
            mostrandoDetalheMobile ? 'block' : 'hidden lg:block'
          }`}
        >
          {selecionadoId === null ? (
            <Card className="flex h-full min-h-[320px] flex-col items-center justify-center gap-2 text-center">
              <p className="text-sm font-medium text-tinta-secundaria">
                Nenhum cliente selecionado
              </p>
              <p className="max-w-xs text-xs text-tinta-suave">
                Selecione um cliente na lista para visualizar suas estatísticas individuais,
                preferências e histórico de agendamentos.
              </p>
            </Card>
          ) : (
            <DetalheCliente
              key={selecionadoId}
              clienteId={selecionadoId}
              onVoltarMobile={() => setSelecionadoId(null)}
              onAtualizado={() => {
                // apiFetch já invalida /api/clientes automaticamente
              }}
              onExcluido={(resultado: ResultadoExclusaoClienteLGPD) => {
                setSelecionadoId(null);
                setFeedbackExclusao(
                  `Dados do cliente apagados (LGPD): ${resultado.agendamentosRemovidos} agendamento(s), ${resultado.atendimentosRemovidos} atendimento(s) e ${resultado.conversasBotRemovidas} conversa(s) do bot removidos.`,
                );
              }}
            />
          )}
        </section>
      </div>
    </div>
  );
}
