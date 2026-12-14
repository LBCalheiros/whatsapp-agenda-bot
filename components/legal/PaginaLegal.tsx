import type { ReactNode } from 'react';
import Link from 'next/link';
import { IconeMarca } from '@/components/painel/IconeMarca';
import { ThemeToggle } from '@/components/painel/ThemeToggle';

export type SecaoIndice = {
  id: string;
  titulo: string;
};

type PaginaLegalProps = {
  etiqueta: string;
  titulo: string;
  subtitulo: string;
  referencia: string;
  paginaAtual: 'termos' | 'privacidade' | 'exclusao-de-dados';
  secoes: SecaoIndice[];
  children: ReactNode;
};

export function PaginaLegal({
  etiqueta,
  titulo,
  subtitulo,
  referencia,
  paginaAtual,
  secoes,
  children,
}: PaginaLegalProps) {
  return (
    <div className="relative flex min-h-screen flex-col overflow-x-clip bg-canvas">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-36 left-1/2 h-80 w-[40rem] -translate-x-1/2 rounded-full bg-acento/10 blur-3xl"
      />

      <header className="app-vidro sticky top-0 z-20 border-b border-borda/80">
        <div className="mx-auto flex w-full max-w-4xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <Link
            href="/painel/login"
            className="foco-visivel flex items-center gap-2.5 rounded-xl transition-opacity hover:opacity-90"
          >
            <span
              aria-hidden="true"
              className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-acento to-acento-secundario text-acento-tinta ring-1 ring-inset ring-white/20 shadow-[var(--shadow-accent-glow)]"
            >
              <IconeMarca className="h-5 w-5" />
            </span>
            <div className="leading-tight">
              <p className="text-sm font-bold tracking-tight text-tinta">Agenda Bot</p>
              <p className="text-xs text-tinta-suave">WhatsApp Agenda Bot</p>
            </div>
          </Link>

          <div className="flex items-center gap-2 sm:gap-3">
            <nav aria-label="Documentos legais" className="flex items-center gap-1">
              <Link
                href="/termos"
                aria-current={paginaAtual === 'termos' ? 'page' : undefined}
                className={`foco-visivel rounded-full px-3 py-1.5 text-xs font-semibold transition-colors sm:text-sm ${
                  paginaAtual === 'termos'
                    ? 'bg-acento-suave text-acento-suave-tinta'
                    : 'text-tinta-secundaria hover:bg-subtle hover:text-tinta'
                }`}
              >
                Termos
              </Link>
              <Link
                href="/privacidade"
                aria-current={paginaAtual === 'privacidade' ? 'page' : undefined}
                className={`foco-visivel rounded-full px-3 py-1.5 text-xs font-semibold transition-colors sm:text-sm ${
                  paginaAtual === 'privacidade'
                    ? 'bg-acento-suave text-acento-suave-tinta'
                    : 'text-tinta-secundaria hover:bg-subtle hover:text-tinta'
                }`}
              >
                Privacidade
              </Link>
              <Link
                href="/exclusao-de-dados"
                aria-current={paginaAtual === 'exclusao-de-dados' ? 'page' : undefined}
                className={`foco-visivel rounded-full px-3 py-1.5 text-xs font-semibold transition-colors sm:text-sm ${
                  paginaAtual === 'exclusao-de-dados'
                    ? 'bg-acento-suave text-acento-suave-tinta'
                    : 'text-tinta-secundaria hover:bg-subtle hover:text-tinta'
                }`}
              >
                Exclusão
              </Link>
            </nav>

            <ThemeToggle compacto />
          </div>
        </div>
      </header>

      <main className="animate-entrar relative z-10 mx-auto w-full max-w-4xl flex-1 px-4 py-8 sm:px-6 sm:py-12">
        <article className="overflow-hidden rounded-[26px] border border-borda/90 bg-elevated shadow-[var(--shadow-float)]">
          <div aria-hidden="true" className="h-1 w-full bg-acento" />

          <div className="border-b border-borda/80 px-6 py-7 sm:px-10 sm:py-9">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="inline-flex items-center rounded-full bg-acento-suave px-3 py-1 text-xs font-semibold text-acento-suave-tinta">
                {etiqueta}
              </span>
              <span className="text-xs text-tinta-suave">{referencia}</span>
            </div>

            <h1 className="mt-4 text-2xl font-bold tracking-tight text-tinta sm:text-3xl">
              {titulo}
            </h1>
            <p className="mt-2.5 max-w-2xl text-sm leading-relaxed text-tinta-secundaria sm:text-base">
              {subtitulo}
            </p>

            <nav aria-label="Índice do documento" className="mt-6">
              <p className="text-xs font-semibold uppercase tracking-wider text-tinta-suave">
                Neste documento
              </p>
              <ul className="mt-2.5 flex flex-wrap gap-2">
                {secoes.map((secao) => (
                  <li key={secao.id}>
                    <a
                      href={`#${secao.id}`}
                      className="foco-visivel inline-block rounded-xl border border-borda bg-subtle/70 px-3 py-1.5 text-xs font-medium text-tinta-secundaria transition-colors hover:border-borda-forte hover:bg-subtle hover:text-tinta"
                    >
                      {secao.titulo}
                    </a>
                  </li>
                ))}
              </ul>
            </nav>
          </div>

          <div className="space-y-8 px-6 py-7 text-sm leading-relaxed text-tinta-secundaria sm:px-10 sm:py-9 sm:text-[15px]">
            {children}
          </div>
        </article>
      </main>

      <footer className="relative z-10 border-t border-borda/80 bg-elevated/60">
        <div className="mx-auto flex w-full max-w-4xl flex-col items-start justify-between gap-3 px-4 py-6 text-xs text-tinta-suave sm:flex-row sm:items-center sm:px-6">
          <p>
            WhatsApp Agenda Bot · Licença de Uso Livre Sem Venda v1.2 · Copyright © 2026 Lucca
            Barros Calheiros (@LBCalheiros)
          </p>
          <div className="flex items-center gap-4">
            <Link
              href="/termos"
              className="foco-visivel rounded transition-colors hover:text-tinta"
            >
              Termos de Uso
            </Link>
            <Link
              href="/privacidade"
              className="foco-visivel rounded transition-colors hover:text-tinta"
            >
              Política de Privacidade
            </Link>
            <Link
              href="/exclusao-de-dados"
              className="foco-visivel rounded transition-colors hover:text-tinta"
            >
              Exclusão de Dados
            </Link>
            <Link
              href="/painel/login"
              className="foco-visivel rounded transition-colors hover:text-tinta"
            >
              Painel
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}

export function SecaoLegal({
  id,
  numero,
  titulo,
  children,
}: {
  id: string;
  numero: string;
  titulo: string;
  children: ReactNode;
}) {
  return (
    <section id={id} className="scroll-mt-24 space-y-3">
      <h2 className="flex items-baseline gap-2.5 text-lg font-bold tracking-tight text-tinta sm:text-xl">
        <span className="font-mono text-sm font-semibold text-acento">{numero}</span>
        <span>{titulo}</span>
      </h2>
      <div className="space-y-3">{children}</div>
    </section>
  );
}
