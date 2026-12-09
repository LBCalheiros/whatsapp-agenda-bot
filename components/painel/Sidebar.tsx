'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { apiFetch } from '@/lib/apiClient';
import { ThemeToggle } from './ThemeToggle';

type ItemNav = {
  href: string;
  label: string;
  icone: string;
};

const ITENS_NAV: ItemNav[] = [
  { href: '/painel', label: 'Dashboard', icone: 'dashboard' },
  { href: '/painel/atendimentos', label: 'Atendimentos', icone: 'atendimentos' },
  { href: '/painel/agenda', label: 'Agenda', icone: 'agenda' },
  { href: '/painel/disponibilidade', label: 'Disponibilidade', icone: 'disponibilidade' },
  { href: '/painel/servicos', label: 'Serviços', icone: 'servicos' },
  { href: '/painel/funcionarios', label: 'Funcionários', icone: 'funcionarios' },
  { href: '/painel/profissionais', label: 'Profissionais', icone: 'profissionais' },
  { href: '/painel/configuracoes', label: 'Configurações', icone: 'configuracoes' },
];

function IconeNav({ nome }: { nome: string }) {
  switch (nome) {
    case 'dashboard':
      return (
        <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" className="h-4 w-4 shrink-0">
          <rect
            x="2.75"
            y="2.75"
            width="6"
            height="6"
            rx="1.5"
            stroke="currentColor"
            strokeWidth="1.6"
          />
          <rect
            x="11.25"
            y="2.75"
            width="6"
            height="4"
            rx="1.5"
            stroke="currentColor"
            strokeWidth="1.6"
          />
          <rect
            x="11.25"
            y="9.25"
            width="6"
            height="8"
            rx="1.5"
            stroke="currentColor"
            strokeWidth="1.6"
          />
          <rect
            x="2.75"
            y="11.25"
            width="6"
            height="6"
            rx="1.5"
            stroke="currentColor"
            strokeWidth="1.6"
          />
        </svg>
      );
    case 'atendimentos':
      return (
        <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" className="h-4 w-4 shrink-0">
          <path
            d="M4 5.5A2.5 2.5 0 0 1 6.5 3h7A2.5 2.5 0 0 1 16 5.5v6A2.5 2.5 0 0 1 13.5 14H8l-3.5 2.75V14A2.5 2.5 0 0 1 4 11.5v-6Z"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinejoin="round"
          />
          <path
            d="M7.25 7.5h5.5M7.25 10.25h3.5"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
          />
        </svg>
      );
    case 'agenda':
      return (
        <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" className="h-4 w-4 shrink-0">
          <rect
            x="3"
            y="4.25"
            width="14"
            height="12.75"
            rx="2.25"
            stroke="currentColor"
            strokeWidth="1.6"
          />
          <path
            d="M6.5 2.75v3M13.5 2.75v3M3 8.25h14"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
          />
          <circle cx="7.5" cy="12" r="1" fill="currentColor" />
          <circle cx="11.5" cy="12" r="1" fill="currentColor" />
        </svg>
      );
    case 'disponibilidade':
      return (
        <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" className="h-4 w-4 shrink-0">
          <circle cx="10" cy="10" r="7" stroke="currentColor" strokeWidth="1.6" />
          <path
            d="M10 6.25V10l2.75 1.75"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'servicos':
      return (
        <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" className="h-4 w-4 shrink-0">
          <path
            d="M3.5 10.2V4.75A1.25 1.25 0 0 1 4.75 3.5h5.45l6.3 6.3a1.5 1.5 0 0 1 0 2.12l-4.58 4.58a1.5 1.5 0 0 1-2.12 0L3.5 10.2Z"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinejoin="round"
          />
          <circle cx="7.25" cy="7.25" r="1.1" fill="currentColor" />
        </svg>
      );
    case 'funcionarios':
      return (
        <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" className="h-4 w-4 shrink-0">
          <circle cx="8" cy="6.75" r="2.75" stroke="currentColor" strokeWidth="1.6" />
          <path
            d="M3 16c.5-2.6 2.5-4.25 5-4.25s4.5 1.65 5 4.25"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
          />
          <path
            d="M13.5 5.5a2.25 2.25 0 0 1 0 4.5M15.25 12.25c1.25.55 2 1.75 2.25 3.5"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
          />
        </svg>
      );
    case 'profissionais':
      return (
        <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" className="h-4 w-4 shrink-0">
          <rect x="3" y="4" width="14" height="12" rx="2" stroke="currentColor" strokeWidth="1.6" />
          <circle cx="7.75" cy="9" r="1.75" stroke="currentColor" strokeWidth="1.5" />
          <path
            d="M5.25 13.5c.45-1.15 1.4-1.75 2.5-1.75s2.05.6 2.5 1.75M12 8.25h2.75M12 11.25h2.25"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
          />
        </svg>
      );
    default:
      return (
        <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" className="h-4 w-4 shrink-0">
          <circle cx="10" cy="10" r="2.5" stroke="currentColor" strokeWidth="1.6" />
          <path
            d="M10 3.25v1.5M10 15.25v1.5M3.25 10h1.5M15.25 10h1.5M5.2 5.2l1.1 1.1M13.7 13.7l1.1 1.1M14.8 5.2l-1.1 1.1M6.3 13.7l-1.1 1.1"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
          />
        </svg>
      );
  }
}

export function Sidebar() {
  const pathname = usePathname();
  const router = useRouter();
  const [aberto, setAberto] = useState(false);

  const itemAtual = ITENS_NAV.find((item) => item.href === pathname);

  useEffect(() => {
    if (!aberto) return;

    function aoPressionarTecla(evento: KeyboardEvent) {
      if (evento.key === 'Escape') {
        setAberto(false);
      }
    }

    window.addEventListener('keydown', aoPressionarTecla);
    return () => window.removeEventListener('keydown', aoPressionarTecla);
  }, [aberto]);

  async function handleLogout() {
    await apiFetch('/api/auth/logout', { method: 'POST' });
    router.push('/painel/login');
    router.refresh();
  }

  function fecharDrawer() {
    setAberto(false);
  }

  return (
    <>
      <header className="sticky top-0 z-30 flex items-center justify-between gap-3 border-b border-borda bg-elevated/90 px-4 py-3 backdrop-blur-md md:hidden">
        <div className="flex min-w-0 items-center gap-2.5">
          <button
            type="button"
            onClick={() => setAberto(true)}
            aria-label="Abrir menu de navegação"
            aria-expanded={aberto}
            aria-controls="menu-lateral-painel"
            className="foco-visivel flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-borda bg-subtle text-tinta transition-[background-color,border-color,transform] duration-150 hover:border-borda-forte active:scale-95"
          >
            <svg aria-hidden="true" width="18" height="18" viewBox="0 0 20 20" fill="none">
              <path
                d="M3 5.5h14M3 10h14M3 14.5h14"
                stroke="currentColor"
                strokeWidth="1.7"
                strokeLinecap="round"
              />
            </svg>
          </button>

          <div className="flex min-w-0 items-center gap-2">
            <span
              aria-hidden="true"
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-acento text-acento-tinta"
            >
              <IconeMarca />
            </span>
            <span className="truncate text-sm font-semibold text-tinta">
              {itemAtual?.label ?? 'Painel'}
            </span>
          </div>
        </div>

        <ThemeToggle compacto />
      </header>

      <div
        aria-hidden="true"
        onClick={fecharDrawer}
        className={`fixed inset-0 z-40 bg-black/50 backdrop-blur-[2px] transition-opacity duration-200 md:hidden ${
          aberto ? 'pointer-events-auto opacity-100' : 'pointer-events-none opacity-0'
        }`}
      />

      <aside
        id="menu-lateral-painel"
        aria-label="Navegação principal"
        className={`fixed inset-y-0 left-0 z-50 flex w-64 shrink-0 flex-col overscroll-contain border-r border-borda bg-elevated px-3.5 py-5 shadow-[var(--shadow-drawer)] transition-transform duration-200 ease-out md:sticky md:top-0 md:h-screen md:translate-x-0 md:shadow-none ${
          aberto ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="mb-6 flex items-center justify-between px-2">
          <Link
            href="/painel"
            onClick={fecharDrawer}
            className="foco-visivel flex items-center gap-2.5 rounded-lg"
          >
            <span
              aria-hidden="true"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-acento text-acento-tinta shadow-xs"
            >
              <IconeMarca />
            </span>
            <div className="min-w-0">
              <div className="truncate text-sm font-bold tracking-tight text-tinta">Agenda Bot</div>
              <div className="truncate text-[11px] text-tinta-suave">Painel operacional</div>
            </div>
          </Link>

          <button
            type="button"
            onClick={fecharDrawer}
            aria-label="Fechar menu de navegação"
            className="foco-visivel flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-tinta-suave transition-[background-color,color] duration-150 hover:bg-subtle hover:text-tinta md:hidden"
          >
            <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" className="h-4 w-4">
              <path
                d="M5 5l10 10M15 5 5 15"
                stroke="currentColor"
                strokeWidth="1.7"
                strokeLinecap="round"
              />
            </svg>
          </button>
        </div>

        <nav className="flex flex-1 flex-col gap-1 overflow-y-auto pr-0.5">
          {ITENS_NAV.map((item) => {
            const ativo = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={fecharDrawer}
                aria-current={ativo ? 'page' : undefined}
                className={`foco-visivel group relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-[background-color,color,transform] duration-150 ${
                  ativo
                    ? 'bg-acento-suave text-acento-suave-tinta font-semibold'
                    : 'text-tinta-secundaria hover:bg-subtle hover:text-tinta'
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`absolute top-2 bottom-2 left-0 w-1 rounded-r-full bg-acento transition-[opacity,transform] duration-200 ${
                    ativo ? 'scale-y-100 opacity-100' : 'scale-y-50 opacity-0'
                  }`}
                />
                <span
                  className={
                    ativo
                      ? 'text-acento'
                      : 'text-tinta-suave transition-colors group-hover:text-tinta'
                  }
                >
                  <IconeNav nome={item.icone} />
                </span>
                <span className="truncate">{item.label}</span>
              </Link>
            );
          })}
        </nav>

        <div className="mt-4 flex flex-col gap-2 border-t border-borda pt-4">
          <ThemeToggle />

          <button
            type="button"
            onClick={handleLogout}
            className="foco-visivel flex w-full cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2 text-left text-sm font-medium text-tinta-suave transition-[background-color,color] duration-150 hover:bg-[var(--status-danger-bg)] hover:text-[var(--status-danger-ink)]"
          >
            <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" className="h-4 w-4 shrink-0">
              <path
                d="M12.5 5.5V4.5A1.5 1.5 0 0 0 11 3H5.5A1.5 1.5 0 0 0 4 4.5v11A1.5 1.5 0 0 0 5.5 17H11a1.5 1.5 0 0 0 1.5-1.5v-1M8.5 10h8m0 0-2.5-2.5M16.5 10 14 12.5"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            <span>Sair</span>
          </button>
        </div>
      </aside>
    </>
  );
}

function IconeMarca() {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" className="h-4 w-4">
      <rect x="3" y="4.5" width="14" height="12" rx="2.5" stroke="currentColor" strokeWidth="1.8" />
      <path
        d="M6.5 2.75v3M13.5 2.75v3M6.75 10.75l2 2 4.5-4.5"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
