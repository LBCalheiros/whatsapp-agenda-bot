'use client';

import type { CSSProperties } from 'react';
import Link from 'next/link';
import type { AvisoAgendamentoFuturo, TipoAvisoAgendamento } from '@/models/agendamento/avisos';
import { Badge, TomBadge } from '@/components/ui/Badge';
import { Card } from '@/components/ui/Card';

const ROTULO_TIPO_AVISO: Record<TipoAvisoAgendamento, string> = {
  conflito_horario: 'Conflito',
  margem_intervalo: 'Margem',
  colisao_bloqueio: 'Bloqueio',
  fora_expediente: 'Expediente',
  servico_inativo: 'Serviço inativo',
  profissional_inativo: 'Equipe inativa',
  profissional_sem_servico: 'Sem vínculo',
};

const TOM_TIPO_AVISO: Record<TipoAvisoAgendamento, TomBadge> = {
  conflito_horario: 'perigo',
  margem_intervalo: 'aviso',
  colisao_bloqueio: 'perigo',
  fora_expediente: 'aviso',
  servico_inativo: 'aviso',
  profissional_inativo: 'perigo',
  profissional_sem_servico: 'aviso',
};

function formatarDataHoraBRT(iso: string): string {
  return new Date(iso).toLocaleString('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function QuadroAvisos({ avisos }: { avisos: AvisoAgendamentoFuturo[] }) {
  const totalPerigo = avisos.filter((a) => a.severidade === 'perigo').length;

  return (
    <Card style={{ '--ordem': 4 } as CSSProperties} className="animate-item flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-borda pb-3">
        <div className="flex items-center gap-2">
          <h2 className="text-base font-semibold text-tinta">Quadro de avisos</h2>
          {avisos.length > 0 && (
            <Badge tom={totalPerigo > 0 ? 'perigo' : 'aviso'}>
              {avisos.length} {avisos.length === 1 ? 'aviso' : 'avisos'}
            </Badge>
          )}
        </div>
        <span className="text-xs text-tinta-suave">Apenas agendamentos futuros</span>
      </div>

      {avisos.length === 0 ? (
        <div role="status" className="flex flex-col items-center justify-center py-6 text-center">
          <p className="text-sm font-medium text-tinta-secundaria">
            Nenhum aviso para agendamentos futuros.
          </p>
          <p className="mt-1 text-xs text-tinta-suave">
            Conflitos, margens reduzidas e bloqueios em horários futuros aparecem aqui.
          </p>
        </div>
      ) : (
        <ul
          aria-label="Avisos de agendamentos futuros"
          className="flex max-h-[380px] flex-col gap-2.5 overflow-y-auto pr-1"
        >
          {avisos.map((aviso) => {
            const ehPerigo = aviso.severidade === 'perigo';
            return (
              <li
                key={aviso.id}
                className={`flex flex-col gap-2 rounded-xl border p-3 ${
                  ehPerigo
                    ? 'border-[var(--status-danger-border)] bg-[var(--status-danger-bg)]/55'
                    : 'border-[var(--status-warning-border)] bg-[var(--status-warning-bg)]/55'
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge tom={TOM_TIPO_AVISO[aviso.tipo]} className="text-[10px]">
                        {ROTULO_TIPO_AVISO[aviso.tipo]}
                      </Badge>
                      <span className="text-xs font-semibold text-tinta">{aviso.titulo}</span>
                    </div>
                    <p className="mt-1 truncate text-xs font-medium text-tinta-secundaria">
                      {aviso.clienteNome ?? aviso.clienteTelefone} · {aviso.servicoNome} ·{' '}
                      {aviso.profissionalNome}
                    </p>
                  </div>

                  <span className="shrink-0 rounded-lg bg-elevated/90 px-2 py-0.5 font-mono text-[11px] font-medium text-tinta-secundaria tabular-nums">
                    {formatarDataHoraBRT(aviso.dataHora)}
                  </span>
                </div>

                <p className="text-xs leading-relaxed text-tinta-secundaria">{aviso.descricao}</p>

                <div className="flex flex-wrap items-center gap-2 pt-0.5">
                  {aviso.links.map((link, indice) => (
                    <Link
                      key={`${aviso.id}-${link.href}`}
                      href={link.href}
                      prefetch
                      className={`foco-visivel inline-flex min-h-[30px] items-center rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors ${
                        indice === 0
                          ? 'border border-borda bg-elevated text-tinta hover:border-borda-forte hover:bg-subtle'
                          : 'text-acento hover:bg-acento-suave'
                      }`}
                    >
                      {link.rotulo}
                    </Link>
                  ))}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
