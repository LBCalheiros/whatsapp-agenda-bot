'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { OPCOES_MEIO_PAGAMENTO, type MeioPagamento } from '@/lib/pagamento';
import { Button } from '@/components/ui/Button';
import { ErrorState } from '@/components/ui/ErrorState';

type ModalConcluirAgendamentoProps = {
  aberto: boolean;
  modo: 'concluir' | 'alterar_pagamento';
  clienteNome: string;
  servicoNome: string;
  dataHoraFormatada: string;
  meioInicial: MeioPagamento | null;
  salvando: boolean;
  erro: string | null;
  onConfirmar: (meioPagamento: MeioPagamento) => void;
  onCancelar: () => void;
};

function IconeMeioPagamento({ meio }: { meio: MeioPagamento }) {
  if (meio === 'pix') {
    return (
      <svg
        aria-hidden="true"
        className="h-5 w-5"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M12 2.5 21.5 12 12 21.5 2.5 12Z" />
        <path d="m8.2 9.4 2.4 2.4a2 2 0 0 0 2.8 0l2.4-2.4" />
        <path d="m8.2 14.6 2.4-2.4a2 2 0 0 1 2.8 0l2.4 2.4" />
      </svg>
    );
  }
  if (meio === 'dinheiro') {
    return (
      <svg
        aria-hidden="true"
        className="h-5 w-5"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <rect width="20" height="12" x="2" y="6" rx="2" />
        <circle cx="12" cy="12" r="2.5" />
        <path d="M6 12h.01M18 12h.01" />
      </svg>
    );
  }
  return (
    <svg
      aria-hidden="true"
      className="h-5 w-5"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <rect width="20" height="14" x="2" y="5" rx="2" />
      <line x1="2" x2="22" y1="10" y2="10" />
      <line x1="6" x2="10" y1="15" y2="15" />
    </svg>
  );
}

export function ModalConcluirAgendamento({
  aberto,
  modo,
  clienteNome,
  servicoNome,
  dataHoraFormatada,
  meioInicial,
  salvando,
  erro,
  onConfirmar,
  onCancelar,
}: ModalConcluirAgendamentoProps) {
  const tituloId = useId();
  const descricaoId = useId();
  const [meioSelecionado, setMeioSelecionado] = useState<MeioPagamento | null>(meioInicial);
  const primeiroBotaoRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!aberto) return;
    const frame = window.requestAnimationFrame(() => {
      primeiroBotaoRef.current?.focus();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [aberto]);

  useEffect(() => {
    if (!aberto) return;
    function aoPressionarTecla(evento: KeyboardEvent) {
      if (evento.key === 'Escape' && !salvando) {
        onCancelar();
      }
    }
    document.addEventListener('keydown', aoPressionarTecla);
    return () => document.removeEventListener('keydown', aoPressionarTecla);
  }, [aberto, salvando, onCancelar]);

  if (!aberto) return null;

  const titulo = modo === 'concluir' ? 'Concluir agendamento' : 'Alterar meio de pagamento';
  const descricao =
    modo === 'concluir'
      ? 'Selecione como o cliente realizou o pagamento para concluir o atendimento e atualizar a receita.'
      : 'Atualize o meio de pagamento registrado para este atendimento concluído.';
  const rotuloConfirmar = salvando
    ? 'Salvando…'
    : modo === 'concluir'
      ? 'Confirmar conclusão'
      : 'Salvar meio de pagamento';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-[1px]"
      onMouseDown={(evento) => {
        if (evento.target === evento.currentTarget && !salvando) {
          onCancelar();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={tituloId}
        aria-describedby={descricaoId}
        className="animate-painel w-full max-w-md rounded-2xl border border-borda bg-elevated p-5 shadow-xl sm:p-6"
      >
        <div className="border-b border-borda pb-3.5">
          <h2 id={tituloId} className="text-lg font-bold tracking-tight text-tinta">
            {titulo}
          </h2>
          <p id={descricaoId} className="mt-1 text-xs leading-relaxed text-tinta-suave">
            {descricao}
          </p>
        </div>

        <div className="mt-4 rounded-xl border border-borda bg-subtle/45 px-3.5 py-2.5 text-xs">
          <p className="truncate font-semibold text-tinta">{clienteNome}</p>
          <p className="mt-0.5 text-tinta-secundaria">
            {servicoNome} · <span className="font-mono tabular-nums">{dataHoraFormatada}</span>
          </p>
        </div>

        <fieldset className="mt-4">
          <legend className="mb-2 text-sm font-semibold text-tinta">Meio de pagamento</legend>
          <div
            role="radiogroup"
            aria-label="Meio de pagamento"
            className="grid grid-cols-1 gap-2 sm:grid-cols-3"
          >
            {OPCOES_MEIO_PAGAMENTO.map((opcao, idx) => {
              const ativo = meioSelecionado === opcao.valor;
              return (
                <button
                  key={opcao.valor}
                  ref={idx === 0 ? primeiroBotaoRef : undefined}
                  type="button"
                  role="radio"
                  aria-checked={ativo}
                  disabled={salvando}
                  onClick={() => setMeioSelecionado(opcao.valor)}
                  className={`foco-visivel flex cursor-pointer items-center justify-center gap-2 rounded-xl border px-3 py-3 text-sm font-semibold transition-[background-color,border-color,color,transform] duration-150 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60 sm:flex-col sm:gap-1.5 ${
                    ativo
                      ? 'border-acento bg-acento-suave text-acento-suave-tinta shadow-2xs'
                      : 'border-borda bg-elevated text-tinta-secundaria hover:border-borda-forte hover:bg-subtle hover:text-tinta'
                  }`}
                >
                  <IconeMeioPagamento meio={opcao.valor} />
                  <span>{opcao.rotulo}</span>
                </button>
              );
            })}
          </div>
        </fieldset>

        {erro && (
          <div className="mt-4">
            <ErrorState mensagem={erro} />
          </div>
        )}

        <div className="mt-5 flex flex-wrap justify-end gap-2 border-t border-borda pt-4">
          <Button type="button" variante="secundario" onClick={onCancelar} disabled={salvando}>
            Cancelar
          </Button>
          <Button
            type="button"
            disabled={salvando || !meioSelecionado}
            aria-busy={salvando}
            onClick={() => {
              if (meioSelecionado) {
                onConfirmar(meioSelecionado);
              }
            }}
          >
            {rotuloConfirmar}
          </Button>
        </div>
      </div>
    </div>
  );
}
