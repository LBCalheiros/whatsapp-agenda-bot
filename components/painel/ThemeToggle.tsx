'use client';

import { useEffect, useState } from 'react';

const CHAVE_TEMA = 'tema';
const COR_TEMA_CLARO = '#f7f8fa';
const COR_TEMA_ESCURO = '#111317';

function aplicarTema(escuro: boolean) {
  document.documentElement.classList.toggle('dark', escuro);
  try {
    localStorage.setItem(CHAVE_TEMA, escuro ? 'escuro' : 'claro');
  } catch {
    // storage indisponível (ex.: aba privada restrita)
  }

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

  const rotuloAcao = escuro ? 'Mudar para modo claro' : 'Mudar para modo escuro';

  if (compacto) {
    return (
      <button
        type="button"
        onClick={alternar}
        aria-label={rotuloAcao}
        aria-pressed={escuro}
        title={rotuloAcao}
        className="foco-visivel flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border border-borda bg-elevated/90 text-tinta-secundaria shadow-2xs transition-[background-color,color,border-color,transform] duration-200 hover:border-borda-forte hover:text-tinta active:scale-90"
      >
        <span
          className={`inline-flex transition-transform duration-300 ease-out ${
            escuro ? 'rotate-0' : 'rotate-180'
          }`}
        >
          {escuro ? <IconeSol /> : <IconeLua />}
        </span>
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={alternar}
      aria-pressed={escuro}
      title={rotuloAcao}
      className="foco-visivel flex w-full cursor-pointer items-center justify-between gap-2 rounded-2xl border border-borda bg-subtle/75 px-3 py-2.5 text-left text-xs font-medium text-tinta-secundaria transition-[background-color,border-color,color,transform] duration-150 hover:border-borda-forte hover:bg-subtle hover:text-tinta active:scale-[0.98]"
    >
      <span className="flex min-w-0 items-center gap-2.5">
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-xl border border-borda/70 bg-elevated text-acento shadow-2xs transition-transform duration-300">
          {escuro ? <IconeLua /> : <IconeSol />}
        </span>
        <span className="truncate font-semibold text-tinta">
          {escuro ? 'Modo escuro' : 'Modo claro'}
        </span>
      </span>
      <span
        aria-hidden="true"
        className="relative inline-flex h-5 w-9 shrink-0 items-center rounded-full bg-borda/80 p-0.5 transition-colors duration-200 dark:bg-acento/35"
      >
        <span
          className={`h-4 w-4 rounded-full bg-elevated shadow-xs transition-transform duration-200 ease-out ${
            escuro ? 'translate-x-4 bg-acento' : 'translate-x-0'
          }`}
        />
      </span>
    </button>
  );
}

// ph:sun-duotone
function IconeSol() {
  return (
    <svg aria-hidden="true" viewBox="0 0 256 256" fill="none" className="h-[18px] w-[18px]">
      <g fill="currentColor">
        <path d="M184 128a56 56 0 1 1-56-56a56 56 0 0 1 56 56" opacity=".2" />
        <path d="M120 40V16a8 8 0 0 1 16 0v24a8 8 0 0 1-16 0m72 88a64 64 0 1 1-64-64a64.07 64.07 0 0 1 64 64m-16 0a48 48 0 1 0-48 48a48.05 48.05 0 0 0 48-48M58.34 69.66a8 8 0 0 0 11.32-11.32l-16-16a8 8 0 0 0-11.32 11.32Zm0 116.68l-16 16a8 8 0 0 0 11.32 11.32l16-16a8 8 0 0 0-11.32-11.32M192 72a8 8 0 0 0 5.66-2.34l16-16a8 8 0 0 0-11.32-11.32l-16 16A8 8 0 0 0 192 72m5.66 114.34a8 8 0 0 0-11.32 11.32l16 16a8 8 0 0 0 11.32-11.32ZM48 128a8 8 0 0 0-8-8H16a8 8 0 0 0 0 16h24a8 8 0 0 0 8-8m80 80a8 8 0 0 0-8 8v24a8 8 0 0 0 16 0v-24a8 8 0 0 0-8-8m112-88h-24a8 8 0 0 0 0 16h24a8 8 0 0 0 0-16" />
      </g>
    </svg>
  );
}

// ph:moon-stars-duotone
function IconeLua() {
  return (
    <svg aria-hidden="true" viewBox="0 0 256 256" fill="none" className="h-[18px] w-[18px]">
      <g fill="currentColor">
        <path
          d="M210.69 158.18A88 88 0 1 1 97.82 45.31A96.08 96.08 0 0 0 192 160a97 97 0 0 0 18.69-1.82"
          opacity=".2"
        />
        <path d="M240 96a8 8 0 0 1-8 8h-16v16a8 8 0 0 1-16 0v-16h-16a8 8 0 0 1 0-16h16V72a8 8 0 0 1 16 0v16h16a8 8 0 0 1 8 8m-96-40h8v8a8 8 0 0 0 16 0v-8h8a8 8 0 0 0 0-16h-8v-8a8 8 0 0 0-16 0v8h-8a8 8 0 0 0 0 16m72.77 97a8 8 0 0 1 1.43 8A96 96 0 1 1 95.07 37.8a8 8 0 0 1 10.6 9.06a88.07 88.07 0 0 0 103.47 103.47a8 8 0 0 1 7.63 2.67m-19.39 14.88c-1.79.09-3.59.14-5.38.14A104.11 104.11 0 0 1 88 64c0-1.79 0-3.59.14-5.38a80 80 0 1 0 109.24 109.24Z" />
      </g>
    </svg>
  );
}
