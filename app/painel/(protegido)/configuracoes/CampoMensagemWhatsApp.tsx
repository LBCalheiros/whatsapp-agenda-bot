'use client';

import { useEffect, useRef } from 'react';
import { Badge } from '@/components/ui/Badge';

type CampoMensagemWhatsAppProps = {
  id: string;
  name: string;
  titulo: string;
  ajuda: string;
  valor: string;
  onChange: (valor: string) => void;
  limite: number;
  placeholder: string;
  nomeRemetente: string;
  horarioSimulado: string;
  textoFixoAntes?: string;
  textoFixoDepois?: string;
  botoesInterativos?: string[];
  rotuloPadrao?: string;
  rotuloPersonalizado?: string;
  desabilitado: boolean;
};

function iniciaisEmpresa(nome: string): string {
  const partes = nome.trim().split(/\s+/).filter(Boolean);
  if (partes.length === 0) return 'WA';
  if (partes.length === 1) return partes[0].slice(0, 2).toUpperCase();
  return `${partes[0][0]}${partes[1][0]}`.toUpperCase();
}

export function CampoMensagemWhatsApp({
  id,
  name,
  titulo,
  ajuda,
  valor,
  onChange,
  limite,
  placeholder,
  nomeRemetente,
  horarioSimulado,
  textoFixoAntes,
  textoFixoDepois,
  botoesInterativos,
  rotuloPadrao = 'Usando padrão',
  rotuloPersonalizado = 'Personalizada',
  desabilitado,
}: CampoMensagemWhatsAppProps) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [valor]);

  const personalizada = valor.trim().length > 0;
  const remetenteExibido = nomeRemetente.trim() || 'Sua empresa';
  const pertoDoLimite = valor.length >= Math.floor(limite * 0.9);
  const noLimite = valor.length >= limite;
  const temTextoFixo = Boolean(textoFixoAntes || textoFixoDepois);

  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor={id} className="text-sm font-semibold text-tinta">
              {titulo}
            </label>
            <Badge tom={personalizada ? 'sucesso' : 'neutro'}>
              {personalizada ? rotuloPersonalizado : rotuloPadrao}
            </Badge>
          </div>
          <p className="mt-1 text-xs text-tinta-suave">{ajuda}</p>
        </div>

        {!desabilitado && personalizada && (
          <button
            type="button"
            onClick={() => onChange('')}
            className="foco-visivel shrink-0 cursor-pointer rounded-lg px-2.5 py-1 text-xs font-medium text-tinta-suave transition-colors hover:bg-subtle hover:text-tinta"
          >
            Restaurar padrão
          </button>
        )}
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
                Prévia de recebimento no WhatsApp
              </p>
            </div>
          </div>
          {!desabilitado && (
            <span className="hidden shrink-0 items-center gap-1 rounded-full bg-[var(--wa-editable-bg)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--wa-accent)] sm:inline-flex">
              {/* ph:pencil-simple-duotone */}
              <svg aria-hidden="true" viewBox="0 0 256 256" fill="none" className="h-3.5 w-3.5">
                <g fill="currentColor">
                  <path
                    d="M221.66 90.34L192 120l-56-56l29.66-29.66a8 8 0 0 1 11.31 0L221.66 79a8 8 0 0 1 0 11.34"
                    opacity=".2"
                  />
                  <path d="m227.31 73.37l-44.68-44.69a16 16 0 0 0-22.63 0L36.69 152A15.86 15.86 0 0 0 32 163.31V208a16 16 0 0 0 16 16h44.69a15.86 15.86 0 0 0 11.31-4.69L227.31 96a16 16 0 0 0 0-22.63M92.69 208H48v-44.69l88-88L180.69 120ZM192 108.68L147.31 64l24-24L216 84.68Z" />
                </g>
              </svg>
              Editável no balão
            </span>
          )}
        </div>

        <div className="wa-chat-canvas p-4 sm:p-5">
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
                {textoFixoAntes && (
                  <div className="mb-2.5">
                    <p className="whitespace-pre-wrap text-[14.5px] leading-[1.48] text-[var(--wa-bubble-ink)]">
                      {textoFixoAntes}
                    </p>
                  </div>
                )}

                <div className="flex flex-col gap-1">
                  {temTextoFixo && !desabilitado && (
                    <span className="text-[11px] font-medium text-[var(--wa-accent)]">
                      Texto personalizável
                    </span>
                  )}
                  <textarea
                    ref={textareaRef}
                    id={id}
                    name={name}
                    value={valor}
                    onChange={(evento) => onChange(evento.target.value)}
                    maxLength={limite}
                    rows={2}
                    placeholder={placeholder}
                    disabled={desabilitado}
                    className="wa-campo-editavel w-full resize-none overflow-hidden px-2.5 py-2 text-base leading-[1.48] md:text-[14.5px]"
                  />
                </div>

                {textoFixoDepois && (
                  <p className="mt-2.5 whitespace-pre-wrap text-[14.5px] leading-[1.48] text-[var(--wa-bubble-ink)]">
                    {textoFixoDepois}
                  </p>
                )}

                <div className="mt-1.5 flex items-center justify-end gap-1.5">
                  <span className="font-mono text-[11px] text-[var(--wa-bubble-meta)] tabular-nums">
                    {horarioSimulado}
                  </span>
                </div>
              </div>

              {botoesInterativos && botoesInterativos.length > 0 && (
                <div className="border-t border-[var(--wa-button-divider)]">
                  {botoesInterativos.map((rotuloBotao, indice) => (
                    <div
                      key={rotuloBotao}
                      className={`flex items-center justify-center gap-2 px-3 py-2.5 text-[13.5px] font-medium text-[var(--wa-button-ink)] select-none ${
                        indice > 0 ? 'border-t border-[var(--wa-button-divider)]' : ''
                      }`}
                    >
                      {/* ph:arrow-bend-up-left-bold */}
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
                      <span>{rotuloBotao}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      <div className="flex items-center justify-between gap-3 text-xs text-tinta-suave">
        <span>
          Formatação do WhatsApp compatível: <code className="font-mono">*negrito*</code> e{' '}
          <code className="font-mono">_itálico_</code>.
        </span>
        <span
          className={`shrink-0 font-mono tabular-nums ${
            noLimite
              ? 'font-semibold text-[var(--status-danger-ink)]'
              : pertoDoLimite
                ? 'font-semibold text-[var(--status-warning-ink)]'
                : 'text-tinta-suave'
          }`}
        >
          {valor.length}/{limite}
        </span>
      </div>
    </div>
  );
}
