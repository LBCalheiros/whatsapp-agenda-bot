'use client';

import { formatarDataHoraBRT } from '@/lib/formatacao';
import { Badge, TomBadge } from '@/components/ui/Badge';

type StatusAtivo = 'agendado' | 'confirmado';

export type AgendamentoPendenciaPassada = {
  id: number;
  cliente_nome: string | null;
  cliente_telefone: string;
  profissional_nome: string;
  servico_nome: string;
  data_hora: string;
  status: string;
};

const ROTULOS_STATUS: Record<StatusAtivo, string> = {
  agendado: 'Agendado',
  confirmado: 'Confirmado',
};

const TONS_STATUS: Record<StatusAtivo, TomBadge> = {
  agendado: 'info',
  confirmado: 'sucesso',
};

export function BubblePendenciasPassadas<T extends AgendamentoPendenciaPassada>({
  agendamentos,
  selecionadoId,
  onSelecionar,
}: {
  agendamentos: T[];
  selecionadoId: number | null;
  onSelecionar: (agendamento: T) => void;
}) {
  if (agendamentos.length === 0) return null;

  return (
    <div
      role="region"
      aria-label="Atendimentos passados aguardando baixa"
      className="mb-3 flex flex-col gap-2.5 rounded-2xl border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] p-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h2 className="text-xs font-bold text-[var(--status-warning-ink)] uppercase tracking-wide">
            Aguardando baixa
          </h2>
          <Badge tom="aviso" className="text-[11px] tabular-nums">
            {agendamentos.length}
          </Badge>
        </div>
      </div>

      <p className="text-xs leading-relaxed text-tinta-secundaria">
        Atendimentos já passados aguardando confirmação de status. Selecione um item para marcar
        como &ldquo;Concluído&rdquo; ou &ldquo;Não compareceu&rdquo;.
      </p>

      <ul className="flex flex-col gap-1.5">
        {agendamentos.map((agendamento) => {
          const ativo = selecionadoId === agendamento.id;
          const statusAtivo: StatusAtivo =
            agendamento.status === 'confirmado' ? 'confirmado' : 'agendado';

          return (
            <li key={agendamento.id}>
              <button
                type="button"
                onClick={() => onSelecionar(agendamento)}
                className={`foco-visivel w-full cursor-pointer rounded-xl border px-3 py-2.5 text-left text-sm transition-[background-color,border-color,color,transform] duration-150 active:scale-[0.99] ${
                  ativo
                    ? 'border-acento bg-acento-suave text-acento-suave-tinta'
                    : 'border-[var(--status-warning-border)] bg-elevated/95 text-tinta hover:border-borda-forte hover:bg-elevated'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate font-semibold">
                    {agendamento.cliente_nome ?? agendamento.cliente_telefone}
                  </span>
                  <Badge tom={TONS_STATUS[statusAtivo]} className="shrink-0 text-[10px]">
                    {ROTULOS_STATUS[statusAtivo]}
                  </Badge>
                </div>
                <div className="mt-1 flex items-center justify-between gap-2 text-xs opacity-85">
                  <span className="truncate">
                    {agendamento.servico_nome} · {agendamento.profissional_nome}
                  </span>
                  <span className="shrink-0 font-mono text-xs text-[var(--status-warning-ink)] tabular-nums">
                    {formatarDataHoraBRT(agendamento.data_hora)}
                  </span>
                </div>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
