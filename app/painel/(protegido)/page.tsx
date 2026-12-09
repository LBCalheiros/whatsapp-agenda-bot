'use client';

import type { CSSProperties } from 'react';
import Link from 'next/link';
import { useApi } from '@/hooks/useApi';
import { precarregarApi } from '@/lib/apiClient';
import { ErrorState } from '@/components/ui/ErrorState';
import { Card } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Skeleton, SkeletonLinhas } from '@/components/ui/Skeleton';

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

function DashboardSkeleton() {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-label="Carregando dashboard…"
      className="flex flex-col gap-6"
    >
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        {[0, 1, 2].map((indice) => (
          <Card key={indice} className="flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <Skeleton className="h-3.5 w-28" />
              <Skeleton className="h-9 w-9 rounded-2xl" />
            </div>
            <Skeleton className="h-9 w-16" />
          </Card>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {[0, 1].map((indice) => (
          <Card key={indice} className="flex flex-col gap-4">
            <div className="flex items-center justify-between border-b border-borda pb-3">
              <Skeleton className="h-5 w-40" />
              <Skeleton className="h-4 w-16" />
            </div>
            <SkeletonLinhas linhas={3} alturaLinha="h-12" />
          </Card>
        ))}
      </div>
    </div>
  );
}

export default function PainelDashboardPage() {
  const estado = useApi<DashboardData>('/api/dashboard');

  return (
    <div className="flex flex-col gap-6">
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
            prefetch
            onMouseEnter={() =>
              precarregarApi([
                '/api/agendamentos?apenasFuturos=true&incluirAtivosPassados=true',
                '/api/servicos',
              ])
            }
            className="foco-visivel inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-borda bg-elevated px-4 py-2 text-xs font-semibold text-tinta shadow-2xs transition-[background-color,border-color,transform] duration-150 hover:border-borda-forte hover:bg-subtle active:scale-[0.97]"
          >
            Abrir agenda
          </Link>
          <Link
            href="/painel/atendimentos"
            prefetch
            onMouseEnter={() => precarregarApi(['/api/atendimentos'])}
            className="foco-visivel inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-acento px-4 py-2 text-xs font-semibold text-acento-tinta shadow-xs transition-[background-color,transform,box-shadow] duration-150 hover:bg-acento-hover hover:shadow-sm active:scale-[0.97]"
          >
            Ver atendimentos
          </Link>
        </div>
      </div>

      {estado.status === 'carregando' && <DashboardSkeleton />}
      {estado.status === 'erro' && <ErrorState mensagem={estado.mensagem} />}

      {estado.status === 'sucesso' && (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Card
              interativo
              style={{ '--ordem': 0 } as CSSProperties}
              className="animate-item relative overflow-hidden"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-medium text-tinta-suave">Agendamentos hoje</p>
                  <p className="mt-2 font-mono text-3xl font-semibold tracking-tight text-tinta tabular-nums">
                    {estado.dados.resumo.agendamentosHoje}
                  </p>
                </div>
                <span
                  aria-hidden="true"
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-acento-suave text-acento"
                >
                  <svg viewBox="0 0 20 20" fill="none" className="h-5 w-5">
                    <rect
                      x="3"
                      y="4.25"
                      width="14"
                      height="12.75"
                      rx="2.5"
                      stroke="currentColor"
                      strokeWidth="1.65"
                    />
                    <path
                      d="M6.5 2.75v3M13.5 2.75v3M3 8.25h14"
                      stroke="currentColor"
                      strokeWidth="1.65"
                      strokeLinecap="round"
                    />
                    <circle cx="10" cy="12.5" r="1.25" fill="currentColor" />
                  </svg>
                </span>
              </div>
            </Card>

            <Card
              interativo
              style={{ '--ordem': 1 } as CSSProperties}
              className="animate-item relative overflow-hidden"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-medium text-tinta-suave">Próximos 7 dias</p>
                  <p className="mt-2 font-mono text-3xl font-semibold tracking-tight text-tinta tabular-nums">
                    {estado.dados.resumo.agendamentosSemana}
                  </p>
                </div>
                <span
                  aria-hidden="true"
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[var(--status-info-bg)] text-[var(--status-info-ink)]"
                >
                  <svg viewBox="0 0 20 20" fill="none" className="h-5 w-5">
                    <circle cx="10" cy="10" r="7" stroke="currentColor" strokeWidth="1.65" />
                    <path
                      d="M10 6.25V10l2.75 1.75"
                      stroke="currentColor"
                      strokeWidth="1.65"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </span>
              </div>
            </Card>

            <Card
              interativo
              style={{ '--ordem': 2 } as CSSProperties}
              className="animate-item relative overflow-hidden"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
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
                </div>
                <span
                  aria-hidden="true"
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[var(--status-warning-bg)] text-[var(--status-warning-ink)]"
                >
                  <svg viewBox="0 0 20 20" fill="none" className="h-5 w-5">
                    <path
                      d="M4 5.5A2.5 2.5 0 0 1 6.5 3h7A2.5 2.5 0 0 1 16 5.5v6A2.5 2.5 0 0 1 13.5 14H8l-3.5 2.75V14A2.5 2.5 0 0 1 4 11.5v-6Z"
                      stroke="currentColor"
                      strokeWidth="1.65"
                      strokeLinejoin="round"
                    />
                    <path
                      d="M7.25 7.5h5.5M7.25 10.25h3.5"
                      stroke="currentColor"
                      strokeWidth="1.55"
                      strokeLinecap="round"
                    />
                  </svg>
                </span>
              </div>
            </Card>
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <Card
              style={{ '--ordem': 3 } as CSSProperties}
              className="animate-item flex flex-col gap-4"
            >
              <div className="flex items-center justify-between gap-2 border-b border-borda pb-3">
                <h2 className="text-base font-semibold text-tinta">Próximos agendamentos</h2>
                <Link
                  href="/painel/agenda"
                  prefetch
                  onMouseEnter={() =>
                    precarregarApi(['/api/agendamentos?escopo=proximos', '/api/servicos'])
                  }
                  className="foco-visivel rounded-lg px-2 py-1 text-xs font-semibold text-acento transition-colors hover:bg-acento-suave"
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
                      <span className="shrink-0 rounded-xl bg-subtle px-2.5 py-1 font-mono text-xs text-tinta-secundaria tabular-nums">
                        {formatarDataHora(agendamento.data_hora)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            <Card
              style={{ '--ordem': 4 } as CSSProperties}
              className="animate-item flex flex-col gap-4"
            >
              <div className="flex items-center justify-between gap-2 border-b border-borda pb-3">
                <h2 className="text-base font-semibold text-tinta">Atendimentos aguardando</h2>
                <Link
                  href="/painel/atendimentos"
                  prefetch
                  onMouseEnter={() => precarregarApi(['/api/atendimentos'])}
                  className="foco-visivel rounded-lg px-2 py-1 text-xs font-semibold text-acento transition-colors hover:bg-acento-suave"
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
                      <span className="shrink-0 rounded-xl bg-subtle px-2.5 py-1 font-mono text-xs text-tinta-secundaria tabular-nums">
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
