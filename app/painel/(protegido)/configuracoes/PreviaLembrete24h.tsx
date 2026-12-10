'use client';

import { useState } from 'react';
import { Badge } from '@/components/ui/Badge';

type OpcaoSimulada = 'confirmar' | 'nao_comparecer' | null;

const BOTOES_NAO_COMPARECER = ['Reagendar', 'Cancelar', 'Voltar'];

function iniciaisEmpresa(nome: string): string {
  const partes = nome.trim().split(/\s+/).filter(Boolean);
  if (partes.length === 0) return 'WA';
  if (partes.length === 1) return partes[0].slice(0, 2).toUpperCase();
  return `${partes[0][0]}${partes[1][0]}`.toUpperCase();
}

// ph:arrow-bend-up-left-bold
function IconeResposta() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 256 256"
      fill="none"
      className="h-3.5 w-3.5 shrink-0 opacity-85"
    >
      <path
        fill="currentColor"
        d="M236 200a12 12 0 0 1-24 0a84.09 84.09 0 0 0-84-84H61l27.52 27.51a12 12 0 0 1-17 17l-48-48a12 12 0 0 1 0-17l48-48a12 12 0 0 1 17 17L61 92h67a108.12 108.12 0 0 1 108 108"
      />
    </svg>
  );
}

export function PreviaLembrete24h({ nomeRemetente }: { nomeRemetente: string }) {
  const [tipoServico, setTipoServico] = useState('');
  const [opcaoSelecionada, setOpcaoSelecionada] = useState<OpcaoSimulada>(null);
  const remetenteExibido = nomeRemetente.trim() || 'Sua empresa';
  const servicoExibido = tipoServico.trim();

  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-semibold text-tinta">
              Lembrete de 24h e confirmação de presença
            </h3>
            <Badge tom="neutro">Template Meta</Badge>
          </div>
          <p className="mt-1 text-xs text-tinta-suave">
            Enviado automaticamente no dia anterior ao horário marcado. Toque nos botões da prévia
            para visualizar a resposta do bot ao confirmar presença ou informar ausência.
          </p>
        </div>

        {opcaoSelecionada && (
          <button
            type="button"
            onClick={() => setOpcaoSelecionada(null)}
            className="foco-visivel shrink-0 cursor-pointer rounded-lg px-2.5 py-1 text-xs font-medium text-tinta-suave transition-colors hover:bg-subtle hover:text-tinta"
          >
            Limpar simulação
          </button>
        )}
      </div>

      <div className="flex flex-col gap-1.5 sm:max-w-sm">
        <label htmlFor="previa_tipo_servico" className="text-xs font-medium text-tinta-secundaria">
          Tipo de serviço (prévia)
        </label>
        <input
          id="previa_tipo_servico"
          type="text"
          value={tipoServico}
          onChange={(evento) => setTipoServico(evento.target.value)}
          maxLength={80}
          placeholder="Ex: Corte de cabelo, Consulta, Manicure…"
          className="campo-base w-full"
        />
      </div>

      <div className="overflow-hidden rounded-2xl border border-borda">
        <div className="flex items-center justify-between gap-2 border-b border-[var(--wa-header-border)] bg-[var(--wa-header-bg)] px-3.5 py-2">
          <div className="flex min-w-0 items-center gap-2.5">
            <span
              aria-hidden="true"
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--wa-accent)] text-[11px] font-bold text-white"
            >
              {iniciaisEmpresa(remetenteExibido)}
            </span>
            <div className="min-w-0">
              <p className="truncate text-xs font-semibold text-[var(--wa-bubble-ink)]">
                {remetenteExibido}
              </p>
              <p className="truncate text-[11px] text-[var(--wa-bubble-meta)]">
                Prévia interativa • template aprovado na Meta
              </p>
            </div>
          </div>
          <span className="hidden shrink-0 rounded-full bg-subtle px-2.5 py-0.5 text-[11px] font-medium text-tinta-suave sm:inline-flex">
            Somente leitura
          </span>
        </div>

        <div className="wa-chat-canvas flex flex-col gap-3 p-4 sm:p-5">
          <div className="relative max-w-[30rem] pl-2">
            <svg
              aria-hidden="true"
              viewBox="0 0 10 14"
              className="pointer-events-none absolute top-0 left-0 h-3.5 w-2.5 text-[var(--wa-bubble-bg)]"
            >
              <path d="M10 0H1.4C0.5 0 0 1 0.6 1.7L10 13.5V0Z" fill="currentColor" />
            </svg>

            <div className="overflow-hidden rounded-2xl rounded-tl-xs border border-[var(--wa-bubble-border)] bg-[var(--wa-bubble-bg)] shadow-[var(--wa-bubble-shadow)]">
              <div className="px-3.5 pt-3 pb-2.5">
                <p className="whitespace-pre-wrap text-[14.5px] leading-[1.48] text-[var(--wa-bubble-ink)]">
                  Lembrete: você tem{' '}
                  {servicoExibido ? (
                    <span className="font-medium">{servicoExibido}</span>
                  ) : (
                    <span className="rounded bg-[var(--wa-editable-bg)] px-1 py-0.5 text-[var(--wa-accent)]">
                      [tipo de serviço]
                    </span>
                  )}{' '}
                  agendado para 15/12 às 14:00.
                </p>
                <div className="mt-1.5 flex items-center justify-end">
                  <span className="font-mono text-[11px] text-[var(--wa-bubble-meta)] tabular-nums">
                    08:00
                  </span>
                </div>
              </div>

              <div className="border-t border-[var(--wa-button-divider)]">
                <button
                  type="button"
                  aria-pressed={opcaoSelecionada === 'confirmar'}
                  onClick={() => setOpcaoSelecionada('confirmar')}
                  className={`foco-visivel flex w-full cursor-pointer items-center justify-center gap-2 px-3 py-2.5 text-[13.5px] font-medium text-[var(--wa-button-ink)] transition-colors hover:bg-[var(--wa-editable-bg)] ${
                    opcaoSelecionada === 'confirmar' ? 'bg-[var(--wa-editable-bg)]' : ''
                  }`}
                >
                  <IconeResposta />
                  <span>Confirmar</span>
                </button>
                <button
                  type="button"
                  aria-pressed={opcaoSelecionada === 'nao_comparecer'}
                  onClick={() => setOpcaoSelecionada('nao_comparecer')}
                  className={`foco-visivel flex w-full cursor-pointer items-center justify-center gap-2 border-t border-[var(--wa-button-divider)] px-3 py-2.5 text-[13.5px] font-medium text-[var(--wa-button-ink)] transition-colors hover:bg-[var(--wa-editable-bg)] ${
                    opcaoSelecionada === 'nao_comparecer' ? 'bg-[var(--wa-editable-bg)]' : ''
                  }`}
                >
                  <IconeResposta />
                  <span>Não posso comparecer</span>
                </button>
              </div>
            </div>
          </div>

          {opcaoSelecionada === 'confirmar' && (
            <div className="animate-painel relative max-w-[30rem] pl-2">
              <svg
                aria-hidden="true"
                viewBox="0 0 10 14"
                className="pointer-events-none absolute top-0 left-0 h-3.5 w-2.5 text-[var(--wa-bubble-bg)]"
              >
                <path d="M10 0H1.4C0.5 0 0 1 0.6 1.7L10 13.5V0Z" fill="currentColor" />
              </svg>
              <div className="overflow-hidden rounded-2xl rounded-tl-xs border border-[var(--wa-bubble-border)] bg-[var(--wa-bubble-bg)] px-3.5 pt-3 pb-2.5 shadow-[var(--wa-bubble-shadow)]">
                <p className="whitespace-pre-wrap text-[14.5px] leading-[1.48] text-[var(--wa-bubble-ink)]">
                  Presença confirmada para 15/12 às 14:00! Te esperamos lá. ✅
                </p>
                <div className="mt-1.5 flex items-center justify-end">
                  <span className="font-mono text-[11px] text-[var(--wa-bubble-meta)] tabular-nums">
                    08:01
                  </span>
                </div>
              </div>
            </div>
          )}

          {opcaoSelecionada === 'nao_comparecer' && (
            <div className="animate-painel relative max-w-[30rem] pl-2">
              <svg
                aria-hidden="true"
                viewBox="0 0 10 14"
                className="pointer-events-none absolute top-0 left-0 h-3.5 w-2.5 text-[var(--wa-bubble-bg)]"
              >
                <path d="M10 0H1.4C0.5 0 0 1 0.6 1.7L10 13.5V0Z" fill="currentColor" />
              </svg>
              <div className="overflow-hidden rounded-2xl rounded-tl-xs border border-[var(--wa-bubble-border)] bg-[var(--wa-bubble-bg)] shadow-[var(--wa-bubble-shadow)]">
                <div className="px-3.5 pt-3 pb-2.5">
                  <p className="whitespace-pre-wrap text-[14.5px] leading-[1.48] text-[var(--wa-bubble-ink)]">
                    Sem problemas! O que você deseja fazer com o agendamento de 15/12 às 14:00?
                  </p>
                  <div className="mt-1.5 flex items-center justify-end">
                    <span className="font-mono text-[11px] text-[var(--wa-bubble-meta)] tabular-nums">
                      08:01
                    </span>
                  </div>
                </div>
                <div className="border-t border-[var(--wa-button-divider)]">
                  {BOTOES_NAO_COMPARECER.map((rotulo, indice) => (
                    <div
                      key={rotulo}
                      className={`flex items-center justify-center gap-2 px-3 py-2.5 text-[13.5px] font-medium text-[var(--wa-button-ink)] select-none ${
                        indice > 0 ? 'border-t border-[var(--wa-button-divider)]' : ''
                      }`}
                    >
                      <IconeResposta />
                      <span>{rotulo}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      <p className="text-xs text-tinta-suave">
        Ao tocar em <span className="font-medium text-tinta-secundaria">Confirmar</span>, o
        agendamento passa automaticamente para confirmado. No mesmo disparo diário, cada funcionário
        ativo vinculado a um profissional recebe o total de agendamentos do dia pelo template{' '}
        <code className="font-mono">resumo_agendamentos_dia</code> quando houver atendimentos
        marcados.
      </p>
    </div>
  );
}
