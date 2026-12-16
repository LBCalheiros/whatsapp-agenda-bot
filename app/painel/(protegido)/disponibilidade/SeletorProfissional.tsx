'use client';

import { useEffect, useId, useRef, useState, KeyboardEvent } from 'react';
import { Skeleton } from '@/components/ui/Skeleton';

export type ItemProfissionalSeletor = {
  id: number;
  nome: string;
  padrao?: boolean;
};

function obterIniciais(nome: string): string {
  const partes = nome.trim().split(/\s+/).filter(Boolean);
  if (partes.length === 0) return '?';
  if (partes.length === 1) return partes[0].slice(0, 2).toUpperCase();
  return `${partes[0][0]}${partes[partes.length - 1][0]}`.toUpperCase();
}

export function SeletorProfissional({
  profissionais,
  selecionadoId,
  onSelecionar,
  carregando = false,
}: {
  profissionais: ItemProfissionalSeletor[];
  selecionadoId: number | null;
  onSelecionar: (profissionalId: number) => void;
  carregando?: boolean;
}) {
  const [aberto, setAberto] = useState(false);
  const [indiceAtivo, setIndiceAtivo] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listaRef = useRef<HTMLUListElement>(null);
  const idLista = useId();

  useEffect(() => {
    if (!aberto) return;

    function aoClicarFora(evento: PointerEvent) {
      if (containerRef.current && !containerRef.current.contains(evento.target as Node)) {
        setAberto(false);
      }
    }

    document.addEventListener('pointerdown', aoClicarFora);
    return () => document.removeEventListener('pointerdown', aoClicarFora);
  }, [aberto]);

  useEffect(() => {
    if (!aberto) return;
    listaRef.current?.focus({ preventScroll: true });
  }, [aberto]);

  useEffect(() => {
    if (!aberto) return;
    const profissionalAtivo = profissionais[indiceAtivo];
    if (!profissionalAtivo) return;
    document
      .getElementById(`${idLista}-opcao-${profissionalAtivo.id}`)
      ?.scrollIntoView({ block: 'nearest' });
  }, [aberto, indiceAtivo, profissionais, idLista]);

  if (carregando) {
    return <Skeleton className="h-[52px] w-full rounded-2xl sm:w-64" />;
  }

  if (profissionais.length === 0) {
    return null;
  }

  const indiceSelecionado = Math.max(
    0,
    profissionais.findIndex((p) => p.id === selecionadoId),
  );
  const profissionalAtual = profissionais[indiceSelecionado] ?? profissionais[0];
  const profissionalDestacado = profissionais[indiceAtivo] ?? profissionalAtual;
  const idOpcaoAtiva = aberto ? `${idLista}-opcao-${profissionalDestacado.id}` : undefined;

  function abrirLista(indiceInicial = indiceSelecionado) {
    setIndiceAtivo(Math.max(0, Math.min(indiceInicial, profissionais.length - 1)));
    setAberto(true);
  }

  function fecharLista(devolverFoco = false) {
    setAberto(false);
    if (devolverFoco) {
      triggerRef.current?.focus();
    }
  }

  function confirmarIndice(indice: number) {
    const escolhido = profissionais[indice];
    if (!escolhido) return;
    setAberto(false);
    if (escolhido.id !== selecionadoId) {
      onSelecionar(escolhido.id);
    }
    triggerRef.current?.focus();
  }

  function aoTeclarNoTrigger(evento: KeyboardEvent<HTMLButtonElement>) {
    if (evento.key === 'ArrowDown') {
      evento.preventDefault();
      abrirLista(indiceSelecionado);
    } else if (evento.key === 'ArrowUp') {
      evento.preventDefault();
      abrirLista(profissionais.length - 1);
    }
  }

  function aoTeclarNaLista(evento: KeyboardEvent<HTMLUListElement>) {
    switch (evento.key) {
      case 'ArrowDown':
        evento.preventDefault();
        setIndiceAtivo((atual) => (atual + 1) % profissionais.length);
        break;
      case 'ArrowUp':
        evento.preventDefault();
        setIndiceAtivo((atual) => (atual - 1 + profissionais.length) % profissionais.length);
        break;
      case 'Home':
        evento.preventDefault();
        setIndiceAtivo(0);
        break;
      case 'End':
        evento.preventDefault();
        setIndiceAtivo(profissionais.length - 1);
        break;
      case 'Enter':
      case ' ':
        evento.preventDefault();
        confirmarIndice(indiceAtivo);
        break;
      case 'Escape':
        evento.preventDefault();
        fecharLista(true);
        break;
      case 'Tab':
        fecharLista(false);
        break;
    }
  }

  return (
    <div ref={containerRef} className="relative w-full sm:w-auto">
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={aberto}
        aria-controls={idLista}
        aria-label="Selecionar profissional"
        onClick={() => (aberto ? fecharLista(false) : abrirLista(indiceSelecionado))}
        onKeyDown={aoTeclarNoTrigger}
        className="foco-visivel flex w-full cursor-pointer items-center gap-3 rounded-2xl border border-borda/90 bg-elevated px-3 py-2 text-left shadow-[var(--shadow-card)] transition-[background-color,border-color,box-shadow,transform] duration-150 hover:border-borda-forte hover:bg-subtle/40 active:scale-[0.99] sm:w-64"
      >
        <span
          aria-hidden="true"
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-acento-suave text-xs font-bold text-acento-suave-tinta ring-1 ring-inset ring-acento/15"
        >
          {obterIniciais(profissionalAtual.nome)}
        </span>

        <span className="min-w-0 flex-1">
          <span className="block text-[11px] leading-tight font-medium text-tinta-suave">
            Profissional
          </span>
          <span className="block truncate text-sm leading-tight font-semibold text-tinta">
            {profissionalAtual.nome}
          </span>
        </span>

        {/* ph:caret-down-bold */}
        <svg
          aria-hidden="true"
          viewBox="0 0 256 256"
          fill="none"
          className={`h-4 w-4 shrink-0 text-tinta-suave transition-transform duration-150 ${
            aberto ? 'rotate-180' : ''
          }`}
        >
          <path
            fill="currentColor"
            d="m216.49 104.49l-80 80a12 12 0 0 1-17 0l-80-80a12 12 0 0 1 17-17L128 159l71.51-71.52a12 12 0 0 1 17 17Z"
          />
        </svg>
      </button>

      {aberto && (
        <div className="animate-painel absolute right-0 z-30 mt-2 w-full rounded-2xl border border-borda/90 bg-elevated p-1.5 shadow-[var(--shadow-float)] sm:w-72">
          <p className="px-2.5 py-1.5 text-[11px] font-semibold text-tinta-suave">
            Selecionar profissional
          </p>

          <ul
            ref={listaRef}
            id={idLista}
            role="listbox"
            tabIndex={0}
            aria-label="Profissionais"
            aria-activedescendant={idOpcaoAtiva}
            onKeyDown={aoTeclarNaLista}
            className="foco-visivel flex max-h-64 flex-col gap-0.5 overflow-y-auto rounded-xl"
          >
            {profissionais.map((profissional, idx) => {
              const selecionado = profissional.id === profissionalAtual.id;
              const destacado = idx === indiceAtivo;

              return (
                <li
                  key={profissional.id}
                  id={`${idLista}-opcao-${profissional.id}`}
                  role="option"
                  aria-selected={selecionado}
                  onMouseEnter={() => setIndiceAtivo(idx)}
                  onClick={() => confirmarIndice(idx)}
                  className={`flex cursor-pointer items-center gap-2.5 rounded-xl px-2.5 py-2 transition-[background-color,color] duration-100 select-none ${
                    selecionado
                      ? 'bg-acento-suave font-semibold text-acento-suave-tinta ring-1 ring-inset ring-acento/15'
                      : destacado
                        ? 'bg-subtle font-medium text-tinta'
                        : 'font-medium text-tinta-secundaria hover:bg-subtle/90 hover:text-tinta'
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[11px] font-bold ${
                      selecionado
                        ? 'bg-acento text-acento-tinta'
                        : 'bg-subtle text-tinta-secundaria ring-1 ring-inset ring-borda'
                    }`}
                  >
                    {obterIniciais(profissional.nome)}
                  </span>

                  <span className="min-w-0 flex-1 truncate text-sm">{profissional.nome}</span>

                  {profissional.padrao && (
                    <span className="shrink-0 rounded-full border border-borda bg-elevated/80 px-2 py-0.5 text-[10px] font-semibold text-tinta-suave">
                      Padrão
                    </span>
                  )}

                  {selecionado && (
                    /* ph:check-bold */
                    <svg
                      aria-hidden="true"
                      viewBox="0 0 256 256"
                      fill="none"
                      className="h-4 w-4 shrink-0 text-acento"
                    >
                      <path
                        fill="currentColor"
                        d="m232.49 80.49l-128 128a12 12 0 0 1-17 0l-56-56a12 12 0 1 1 17-17L96 183L215.51 63.51a12 12 0 0 1 17 17Z"
                      />
                    </svg>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
