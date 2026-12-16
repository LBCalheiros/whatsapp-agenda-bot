'use client';

import type { CSSProperties } from 'react';
import Link from 'next/link';
import { useApi } from '@/hooks/useApi';
import { precarregarApi } from '@/lib/apiClient';
import { extrairDataHoraBRT } from '@/lib/calendario';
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

type SerieDiaDashboard = {
  data: string;
  rotulo: string;
  ativos: number;
  confirmados: number;
  pendentes: number;
  concluidos: number;
  faltasCancelados: number;
};

type AgendamentoEmDiaBloqueado = {
  id: number;
  data_hora: string;
  duracao_minutos: number;
  status: 'agendado' | 'confirmado';
  cliente_id: number;
  cliente_nome: string | null;
  cliente_telefone: string;
  profissional_id: number;
  profissional_nome: string;
  servico_nome: string;
  bloqueio_id: number;
  bloqueio_inicio: string;
  bloqueio_fim: string;
  bloqueio_motivo: string | null;
};

type DashboardData = {
  resumo: {
    agendamentosHoje: number;
    agendamentosSemana: number;
    atendimentosAguardando: number;
  };
  proximosAgendamentos: Agendamento[];
  atendimentosAguardando: AtendimentoAguardando[];
  agendamentosEmDiasBloqueados?: AgendamentoEmDiaBloqueado[];
  estatisticas?: {
    ultimos7Dias: SerieDiaDashboard[];
    proximos7Dias: SerieDiaDashboard[];
    resumoPeriodo: {
      taxaComparecimento: number | null;
      servicoMaisProcurado: { nome: string; total: number } | null;
      horarioPico: string | null;
    };
  };
};

function GraficoColunas({ dias, modo }: { dias: SerieDiaDashboard[]; modo: 'futuro' | 'passado' }) {
  const maximo = Math.max(
    1,
    ...dias.map((d) =>
      modo === 'futuro' ? d.confirmados + d.pendentes : d.concluidos + d.faltasCancelados,
    ),
  );

  return (
    <div className="grid grid-cols-7 gap-2 pt-2">
      {dias.map((dia, idx) => {
        const principal = modo === 'futuro' ? dia.confirmados : dia.concluidos;
        const secundario = modo === 'futuro' ? dia.pendentes : dia.faltasCancelados;
        const total = principal + secundario;
        const alturaPrincipalPct = Math.round((principal / maximo) * 100);
        const alturaSecundarioPct = Math.round((secundario / maximo) * 100);
        const ehHoje = (modo === 'futuro' && idx === 0) || (modo === 'passado' && idx === 6);

        return (
          <div
            key={dia.data}
            title={`${dia.rotulo} (${dia.data.slice(8, 10)}/${dia.data.slice(5, 7)}): ${total}`}
            className="flex flex-col items-center gap-1.5"
          >
            <span className="font-mono text-[11px] font-semibold text-tinta-secundaria tabular-nums">
              {total}
            </span>
            <div className="flex h-28 w-full max-w-[36px] flex-col justify-end overflow-hidden rounded-lg bg-subtle/70 p-0.5">
              {total > 0 && (
                <div className="flex h-full w-full flex-col justify-end gap-0.5">
                  {secundario > 0 && (
                    <div
                      style={{ height: `${Math.max(alturaSecundarioPct, 10)}%` }}
                      className={`w-full rounded-sm transition-all duration-300 ${
                        modo === 'futuro'
                          ? 'bg-[var(--status-info-ink)]/75'
                          : 'bg-[var(--status-danger-ink)]/70'
                      }`}
                    />
                  )}
                  {principal > 0 && (
                    <div
                      style={{ height: `${Math.max(alturaPrincipalPct, 10)}%` }}
                      className={`w-full rounded-sm transition-all duration-300 ${
                        modo === 'futuro' ? 'bg-[var(--status-success-ink)]' : 'bg-acento'
                      }`}
                    />
                  )}
                </div>
              )}
            </div>
            <div className="flex flex-col items-center leading-tight">
              <span
                className={`text-[11px] font-semibold ${
                  ehHoje ? 'text-acento' : 'text-tinta-secundaria'
                }`}
              >
                {ehHoje ? 'Hoje' : dia.rotulo}
              </span>
              <span className="font-mono text-[10px] text-tinta-suave tabular-nums">
                {dia.data.slice(8, 10)}/{dia.data.slice(5, 7)}
              </span>
            </div>
          </div>
        );
      })}
    </div>
  );
}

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
            className="foco-visivel inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-acento px-4 py-2 text-xs font-semibold text-acento-tinta shadow-xs transition-[background-color,transform,box-shadow] duration-150 hover:bg-acento-hover hover:shadow-[var(--shadow-accent-glow)] active:scale-[0.97]"
          >
            Ver atendimentos
          </Link>
        </div>
      </div>

      {estado.status === 'carregando' && <DashboardSkeleton />}
      {estado.status === 'erro' && <ErrorState mensagem={estado.mensagem} />}

      {estado.status === 'sucesso' && (
        <>
          {(estado.dados.agendamentosEmDiasBloqueados?.length ?? 0) > 0 && (
            <Card
              role="alert"
              className="animate-item flex flex-col gap-3 border-[var(--status-danger-border)] bg-[var(--status-danger-bg)]"
            >
              <div className="flex items-start gap-3">
                <span
                  aria-hidden="true"
                  className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--status-danger-ink)]/12 text-[var(--status-danger-ink)] ring-1 ring-inset ring-[var(--status-danger-border)]"
                >
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    className="h-5 w-5"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126ZM12 15.75h.007v.008H12v-.008Z"
                    />
                  </svg>
                </span>
                <div className="min-w-0 flex-1">
                  <h2 className="text-sm font-bold text-[var(--status-danger-ink)] sm:text-base">
                    {estado.dados.agendamentosEmDiasBloqueados!.length === 1
                      ? 'Atenção: 1 agendamento em dia bloqueado'
                      : `Atenção: ${estado.dados.agendamentosEmDiasBloqueados!.length} agendamentos em dias bloqueados`}
                  </h2>
                  <p className="mt-0.5 text-xs text-tinta-secundaria">
                    Esses agendamentos continuam ativos mesmo com o bloqueio na agenda. Reagende o
                    horário ou comunique diretamente o cliente para confirmar como proceder.
                  </p>
                </div>
              </div>

              <ul className="flex flex-col gap-2">
                {estado.dados.agendamentosEmDiasBloqueados!.slice(0, 5).map((item) => {
                  const dataBRT = extrairDataHoraBRT(item.data_hora).data;
                  return (
                    <li
                      key={item.id}
                      className="flex flex-col justify-between gap-2.5 rounded-xl border border-[var(--status-danger-border)] bg-elevated/90 p-3 sm:flex-row sm:items-center"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="truncate text-sm font-semibold text-tinta">
                            {item.cliente_nome ?? item.cliente_telefone}
                          </span>
                          <Badge tom="perigo" className="text-[10px]">
                            {item.status === 'confirmado' ? 'Confirmado' : 'Agendado'}
                          </Badge>
                          <span className="font-mono text-xs font-medium text-[var(--status-danger-ink)] tabular-nums">
                            {formatarDataHora(item.data_hora)}
                          </span>
                        </div>
                        <p className="mt-0.5 truncate text-xs text-tinta-secundaria">
                          {item.servico_nome} · {item.profissional_nome}
                          {item.bloqueio_motivo ? ` · Bloqueio: ${item.bloqueio_motivo}` : ''}
                        </p>
                      </div>

                      <div className="flex shrink-0 flex-wrap items-center gap-2">
                        <Link
                          href={`/painel/agenda?aba=calendario&data=${dataBRT}`}
                          prefetch
                          className="foco-visivel inline-flex min-h-[32px] items-center rounded-lg border border-borda bg-elevated px-2.5 py-1 text-xs font-semibold text-tinta transition-colors hover:border-borda-forte hover:bg-subtle"
                        >
                          Ver no calendário
                        </Link>
                        <Link
                          href={`/painel/atendimentos?cliente=${encodeURIComponent(item.cliente_telefone)}`}
                          prefetch
                          className="foco-visivel inline-flex min-h-[32px] items-center rounded-lg bg-[var(--status-danger-ink)] px-2.5 py-1 text-xs font-semibold text-white transition-opacity hover:opacity-90 dark:text-canvas"
                        >
                          Comunicar cliente
                        </Link>
                      </div>
                    </li>
                  );
                })}
              </ul>

              {estado.dados.agendamentosEmDiasBloqueados!.length > 5 && (
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--status-danger-border)] pt-2 text-xs">
                  <span className="font-medium text-[var(--status-danger-ink)]">
                    +{estado.dados.agendamentosEmDiasBloqueados!.length - 5} outros agendamentos em
                    dias bloqueados
                  </span>
                  <Link
                    href="/painel/agenda?aba=calendario"
                    prefetch
                    className="foco-visivel rounded font-semibold text-[var(--status-danger-ink)] hover:underline"
                  >
                    Abrir calendário
                  </Link>
                </div>
              )}
            </Card>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Link
              href="/painel/agenda?aba=proximos&periodo=hoje"
              prefetch
              onMouseEnter={() =>
                precarregarApi([
                  '/api/agendamentos?apenasFuturos=true&incluirAtivosPassados=true',
                  '/api/servicos',
                ])
              }
              className="foco-visivel block rounded-2xl"
            >
              <Card
                interativo
                style={{ '--ordem': 0 } as CSSProperties}
                className="animate-item relative h-full overflow-hidden"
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
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-acento-suave text-acento ring-1 ring-inset ring-acento/15"
                  >
                    {/* ph:calendar-dot-duotone */}
                    <svg aria-hidden="true" viewBox="0 0 256 256" fill="none" className="h-5 w-5">
                      <g fill="currentColor">
                        <path d="M216 48v40H40V48a8 8 0 0 1 8-8h160a8 8 0 0 1 8 8" opacity=".2" />
                        <path d="M208 32h-24v-8a8 8 0 0 0-16 0v8H88v-8a8 8 0 0 0-16 0v8H48a16 16 0 0 0-16 16v160a16 16 0 0 0 16 16h160a16 16 0 0 0 16-16V48a16 16 0 0 0-16-16M72 48v8a8 8 0 0 0 16 0v-8h80v8a8 8 0 0 0 16 0v-8h24v32H48V48Zm136 160H48V96h160zm-64-56a16 16 0 1 1-16-16a16 16 0 0 1 16 16" />
                      </g>
                    </svg>
                  </span>
                </div>
              </Card>
            </Link>

            <Link
              href="/painel/agenda?aba=calendario&modo=semana&inicio=hoje"
              prefetch
              onMouseEnter={() => precarregarApi(['/api/servicos'])}
              className="foco-visivel block rounded-2xl"
            >
              <Card
                interativo
                style={{ '--ordem': 1 } as CSSProperties}
                className="animate-item relative h-full overflow-hidden"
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
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[var(--status-info-bg)] text-[var(--status-info-ink)] ring-1 ring-inset ring-[var(--status-info-border)]"
                  >
                    {/* ph:clock-countdown-duotone */}
                    <svg aria-hidden="true" viewBox="0 0 256 256" fill="none" className="h-5 w-5">
                      <g fill="currentColor">
                        <path d="M224 128a96 96 0 1 1-96-96a96 96 0 0 1 96 96" opacity=".2" />
                        <path d="M232 136.66A104.12 104.12 0 1 1 119.34 24a8 8 0 0 1 1.32 16A88.12 88.12 0 1 0 216 135.34a8 8 0 0 1 16 1.32M120 72v56a8 8 0 0 0 8 8h56a8 8 0 0 0 0-16h-48V72a8 8 0 0 0-16 0m40-24a12 12 0 1 0-12-12a12 12 0 0 0 12 12m36 24a12 12 0 1 0-12-12a12 12 0 0 0 12 12m24 36a12 12 0 1 0-12-12a12 12 0 0 0 12 12" />
                      </g>
                    </svg>
                  </span>
                </div>
              </Card>
            </Link>

            <Link
              href="/painel/atendimentos?status=aguardando_humano"
              prefetch
              onMouseEnter={() => precarregarApi(['/api/atendimentos'])}
              className="foco-visivel block rounded-2xl"
            >
              <Card
                interativo
                style={{ '--ordem': 2 } as CSSProperties}
                className="animate-item relative h-full overflow-hidden"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <p className="text-xs font-medium text-tinta-suave">
                        Atendimentos aguardando
                      </p>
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
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[var(--status-warning-bg)] text-[var(--status-warning-ink)] ring-1 ring-inset ring-[var(--status-warning-border)]"
                  >
                    {/* ph:chat-circle-dots-duotone */}
                    <svg aria-hidden="true" viewBox="0 0 256 256" fill="none" className="h-5 w-5">
                      <g fill="currentColor">
                        <path
                          d="M224 128a96 96 0 0 1-144.07 83.11l-37.39 12.47a8 8 0 0 1-10.12-10.12l12.47-37.39A96 96 0 1 1 224 128"
                          opacity=".2"
                        />
                        <path d="M128 24a104 104 0 0 0-91.82 152.88l-11.35 34.05a16 16 0 0 0 20.24 20.24l34.05-11.35A104 104 0 1 0 128 24m0 192a87.87 87.87 0 0 1-44.06-11.81a8 8 0 0 0-4-1.08a7.9 7.9 0 0 0-2.53.42L40 216l12.47-37.4a8 8 0 0 0-.66-6.54A88 88 0 1 1 128 216m12-88a12 12 0 1 1-12-12a12 12 0 0 1 12 12m-44 0a12 12 0 1 1-12-12a12 12 0 0 1 12 12m88 0a12 12 0 1 1-12-12a12 12 0 0 1 12 12" />
                      </g>
                    </svg>
                  </span>
                </div>
              </Card>
            </Link>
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

          {estado.dados.estatisticas && (
            <>
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                <Card
                  style={{ '--ordem': 5 } as CSSProperties}
                  className="animate-item flex flex-col gap-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-borda pb-3">
                    <div>
                      <h2 className="text-base font-semibold text-tinta">
                        Movimento dos próximos 7 dias
                      </h2>
                      <p className="text-xs text-tinta-suave">
                        Distribuição diária de agendamentos ativos.
                      </p>
                    </div>
                    <div className="flex items-center gap-3 text-[11px] text-tinta-suave">
                      <span className="inline-flex items-center gap-1.5">
                        <span
                          aria-hidden="true"
                          className="h-2 w-2 rounded-xs bg-[var(--status-success-ink)]"
                        />
                        Confirmados
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span
                          aria-hidden="true"
                          className="h-2 w-2 rounded-xs bg-[var(--status-info-ink)]/75"
                        />
                        Agendados
                      </span>
                    </div>
                  </div>
                  <GraficoColunas dias={estado.dados.estatisticas.proximos7Dias} modo="futuro" />
                </Card>

                <Card
                  style={{ '--ordem': 6 } as CSSProperties}
                  className="animate-item flex flex-col gap-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-borda pb-3">
                    <div>
                      <h2 className="text-base font-semibold text-tinta">
                        Histórico dos últimos 7 dias
                      </h2>
                      <p className="text-xs text-tinta-suave">
                        Concluídos em comparação a cancelamentos e faltas.
                      </p>
                    </div>
                    <div className="flex items-center gap-3 text-[11px] text-tinta-suave">
                      <span className="inline-flex items-center gap-1.5">
                        <span aria-hidden="true" className="h-2 w-2 rounded-xs bg-acento" />
                        Concluídos
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span
                          aria-hidden="true"
                          className="h-2 w-2 rounded-xs bg-[var(--status-danger-ink)]/70"
                        />
                        Faltas/Canc.
                      </span>
                    </div>
                  </div>
                  <GraficoColunas dias={estado.dados.estatisticas.ultimos7Dias} modo="passado" />
                </Card>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <Card style={{ '--ordem': 7 } as CSSProperties} className="animate-item">
                  <p className="text-xs font-medium text-tinta-suave">
                    Taxa de comparecimento (30 dias)
                  </p>
                  <p className="mt-1.5 font-mono text-2xl font-semibold text-tinta tabular-nums">
                    {estado.dados.estatisticas.resumoPeriodo.taxaComparecimento !== null
                      ? `${estado.dados.estatisticas.resumoPeriodo.taxaComparecimento}%`
                      : '—'}
                  </p>
                </Card>

                <Card style={{ '--ordem': 8 } as CSSProperties} className="animate-item">
                  <p className="text-xs font-medium text-tinta-suave">
                    Serviço mais procurado (30 dias)
                  </p>
                  <p className="mt-1.5 truncate text-base font-semibold text-tinta">
                    {estado.dados.estatisticas.resumoPeriodo.servicoMaisProcurado
                      ? `${estado.dados.estatisticas.resumoPeriodo.servicoMaisProcurado.nome} (${estado.dados.estatisticas.resumoPeriodo.servicoMaisProcurado.total})`
                      : '—'}
                  </p>
                </Card>

                <Card style={{ '--ordem': 9 } as CSSProperties} className="animate-item">
                  <p className="text-xs font-medium text-tinta-suave">Horário de pico (30 dias)</p>
                  <p className="mt-1.5 font-mono text-2xl font-semibold text-tinta tabular-nums">
                    {estado.dados.estatisticas.resumoPeriodo.horarioPico ?? '—'}
                  </p>
                </Card>
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}
