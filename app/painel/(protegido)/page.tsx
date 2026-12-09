'use client';

import Link from 'next/link';
import { useApi } from '@/hooks/useApi';
import { LoadingState } from '@/components/ui/LoadingState';
import { ErrorState } from '@/components/ui/ErrorState';
import { Card } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';

type Agendamento = {
  id: number;
  data_hora: string;
  cliente_nome: string | null;
  servico_nome: string;
};

type AtendimentoAguardando = {
  id: number;
  cliente_nome: string | null;
  cliente_telefone: string;
  criado_em: string;
};

type DashboardData = {
  resumo: {
    agendamentosHoje: number;
    agendamentosSemana: number;
    atendimentosAguardando: number;
  };
  proximosAgendamentos: Agendamento[];
  atendimentosAguardando: AtendimentoAguardando[];
};

function formatarDataHora(iso: string): string {
  return new Date(iso).toLocaleString('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export default function PainelDashboardPage() {
  const estado = useApi<DashboardData>('/api/dashboard');

  return (
    <div className="animate-entrar flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-tinta sm:text-3xl">Dashboard</h1>
          <p className="mt-1 text-sm text-tinta-suave">
            Resumo dos próximos agendamentos e atendimentos pendentes.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            href="/painel/agenda"
            className="foco-visivel inline-flex min-h-[38px] items-center rounded-[10px] border border-borda bg-elevated px-3.5 py-2 text-xs font-semibold text-tinta transition-[background-color,border-color,transform] duration-150 hover:border-borda-forte hover:bg-subtle active:scale-[0.98]"
          >
            Abrir agenda
          </Link>
          <Link
            href="/painel/atendimentos"
            className="foco-visivel inline-flex min-h-[38px] items-center rounded-[10px] bg-acento px-3.5 py-2 text-xs font-semibold text-acento-tinta transition-[background-color,transform] duration-150 hover:bg-acento-hover active:scale-[0.98]"
          >
            Ver atendimentos
          </Link>
        </div>
      </div>

      {estado.status === 'carregando' && <LoadingState texto="Carregando dashboard…" />}
      {estado.status === 'erro' && <ErrorState mensagem={estado.mensagem} />}

      {estado.status === 'sucesso' && (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Card interativo className="relative overflow-hidden">
              <div aria-hidden="true" className="absolute inset-x-0 top-0 h-1 bg-acento" />
              <p className="text-xs font-medium text-tinta-suave">Agendamentos hoje</p>
              <p className="mt-2 font-mono text-3xl font-semibold tracking-tight text-tinta tabular-nums">
                {estado.dados.resumo.agendamentosHoje}
              </p>
            </Card>

            <Card interativo className="relative overflow-hidden">
              <div
                aria-hidden="true"
                className="absolute inset-x-0 top-0 h-1 bg-acento-secundario"
              />
              <p className="text-xs font-medium text-tinta-suave">Próximos 7 dias</p>
              <p className="mt-2 font-mono text-3xl font-semibold tracking-tight text-tinta tabular-nums">
                {estado.dados.resumo.agendamentosSemana}
              </p>
            </Card>

            <Card interativo className="relative overflow-hidden">
              <div
                aria-hidden="true"
                className="absolute inset-x-0 top-0 h-1 bg-[var(--status-warning-ink)]"
              />
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-medium text-tinta-suave">Atendimentos aguardando</p>
                {estado.dados.resumo.atendimentosAguardando > 0 && (
                  <Badge tom="aviso" pulsante>
                    Na fila
                  </Badge>
                )}
              </div>
              <p className="mt-2 font-mono text-3xl font-semibold tracking-tight text-tinta tabular-nums">
                {estado.dados.resumo.atendimentosAguardando}
              </p>
            </Card>
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <Card className="flex flex-col gap-4">
              <div className="flex items-center justify-between gap-2 border-b border-borda pb-3">
                <h2 className="text-base font-semibold text-tinta">Próximos agendamentos</h2>
                <Link
                  href="/painel/agenda"
                  className="foco-visivel rounded text-xs font-medium text-acento hover:underline"
                >
                  Ver todos
                </Link>
              </div>

              {estado.dados.proximosAgendamentos.length === 0 ? (
                <p className="py-6 text-center text-sm text-tinta-suave">
                  Nenhum agendamento futuro no momento.
                </p>
              ) : (
                <ul className="flex flex-col divide-y divide-borda">
                  {estado.dados.proximosAgendamentos.map((agendamento) => (
                    <li
                      key={agendamento.id}
                      className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-tinta">
                          {agendamento.cliente_nome ?? 'Cliente sem nome'}
                        </p>
                        <p className="truncate text-xs text-tinta-suave">
                          {agendamento.servico_nome}
                        </p>
                      </div>
                      <span className="shrink-0 rounded-lg bg-subtle px-2.5 py-1 font-mono text-xs text-tinta-secundaria tabular-nums">
                        {formatarDataHora(agendamento.data_hora)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            <Card className="flex flex-col gap-4">
              <div className="flex items-center justify-between gap-2 border-b border-borda pb-3">
                <h2 className="text-base font-semibold text-tinta">Atendimentos aguardando</h2>
                <Link
                  href="/painel/atendimentos"
                  className="foco-visivel rounded text-xs font-medium text-acento hover:underline"
                >
                  Abrir fila
                </Link>
              </div>

              {estado.dados.atendimentosAguardando.length === 0 ? (
                <p className="py-6 text-center text-sm text-tinta-suave">
                  Nenhum cliente aguardando atendimento humano.
                </p>
              ) : (
                <ul className="flex flex-col divide-y divide-borda">
                  {estado.dados.atendimentosAguardando.map((atendimento) => (
                    <li
                      key={atendimento.id}
                      className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-tinta">
                          {atendimento.cliente_nome ?? atendimento.cliente_telefone}
                        </p>
                        {atendimento.cliente_nome && (
                          <p className="truncate font-mono text-xs text-tinta-suave tabular-nums">
                            {atendimento.cliente_telefone}
                          </p>
                        )}
                      </div>
                      <span className="shrink-0 rounded-lg bg-subtle px-2.5 py-1 font-mono text-xs text-tinta-secundaria tabular-nums">
                        {formatarDataHora(atendimento.criado_em)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
