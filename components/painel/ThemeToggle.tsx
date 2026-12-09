'use client';

import { useEffect, useState } from 'react';

const CHAVE_TEMA = 'tema';
const COR_TEMA_CLARO = '#f6f5ee';
const COR_TEMA_ESCURO = '#12101c';

function aplicarTema(escuro: boolean) {
  document.documentElement.classList.toggle('dark', escuro);
  localStorage.setItem(CHAVE_TEMA, escuro ? 'escuro' : 'claro');

  const metaTema = document.querySelector('meta[name="theme-color"]');
  if (metaTema) {
    metaTema.setAttribute('content', escuro ? COR_TEMA_ESCURO : COR_TEMA_CLARO);
  }
}

export function ThemeToggle({ compacto = false }: { compacto?: boolean }) {
  const [escuro, setEscuro] = useState(false);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- sincroniza o estado do React com a classe aplicada no <html> pelo script anti-flash na montagem
    setEscuro(document.documentElement.classList.contains('dark'));
  }, []);

  function alternar() {
    const novoValor = !escuro;
    setEscuro(novoValor);
    aplicarTema(novoValor);
  }

  const rotuloAcao = escuro ? 'Mudar para Monokai claro' : 'Mudar para Lavender escuro';

  if (compacto) {
    return (
      <button
        type="button"
        onClick={alternar}
        aria-label={rotuloAcao}
        title={rotuloAcao}
        className="foco-visivel flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg border border-borda bg-subtle text-tinta-secundaria transition-[background-color,color,border-color,transform] duration-150 hover:border-borda-forte hover:text-tinta active:scale-95"
      >
        {escuro ? <IconeSol /> : <IconeLua />}
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={alternar}
      aria-label={rotuloAcao}
      className="foco-visivel flex w-full cursor-pointer items-center justify-between gap-2 rounded-xl border border-borda bg-subtle/70 px-3 py-2 text-left text-xs font-medium text-tinta-secundaria transition-[background-color,border-color,color,transform] duration-150 hover:border-borda-forte hover:bg-subtle hover:text-tinta active:scale-[0.98]"
    >
      <span className="flex min-w-0 items-center gap-2.5">
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-elevated text-acento shadow-2xs">
          {escuro ? <IconeLua /> : <IconeSol />}
        </span>
        <span className="truncate">{escuro ? 'Lavender escuro' : 'Monokai claro'}</span>
      </span>
      <span className="shrink-0 rounded-md bg-elevated px-1.5 py-0.5 text-[10px] font-semibold text-tinta-suave">
        {escuro ? 'Escuro' : 'Claro'}
      </span>
    </button>
  );
}

function IconeSol() {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" className="h-4 w-4">
      <circle cx="10" cy="10" r="3.5" stroke="currentColor" strokeWidth="1.6" />
      <path
        d="M10 2.5v2M10 15.5v2M2.5 10h2M15.5 10h2M4.7 4.7l1.4 1.4M13.9 13.9l1.4 1.4M15.3 4.7l-1.4 1.4M6.1 13.9l-1.4 1.4"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
    </svg>
  );
}

function IconeLua() {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" className="h-4 w-4">
      <path
        d="M15.8 12.6A6.5 6.5 0 0 1 7.4 4.2a6.5 6.5 0 1 0 8.4 8.4Z"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
