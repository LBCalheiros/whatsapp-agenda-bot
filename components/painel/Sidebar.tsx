'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useSessao } from '@/components/painel/SessaoProvider';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { apiFetch, precarregarApi } from '@/lib/apiClient';
import { definirEscopoCacheSessao, limparCacheApi } from '@/lib/cacheApi';
import { ThemeToggle } from './ThemeToggle';

type GrupoNav = 'operacao' | 'gestao';

type ItemNav = {
  href: string;
  label: string;
  labelCurto: string;
  icone: string;
  grupo: GrupoNav;
};

const ITENS_NAV: ItemNav[] = [
  {
    href: '/painel',
    label: 'Dashboard',
    labelCurto: 'Início',
    icone: 'dashboard',
    grupo: 'operacao',
  },
  {
    href: '/painel/atendimentos',
    label: 'Atendimentos',
    labelCurto: 'Chat',
    icone: 'atendimentos',
    grupo: 'operacao',
  },
  {
    href: '/painel/agenda',
    label: 'Agenda',
    labelCurto: 'Agenda',
    icone: 'agenda',
    grupo: 'operacao',
  },
  {
    href: '/painel/disponibilidade',
    label: 'Disponibilidade',
    labelCurto: 'Horários',
    icone: 'disponibilidade',
    grupo: 'operacao',
  },
  {
    href: '/painel/servicos',
    label: 'Serviços',
    labelCurto: 'Serviços',
    icone: 'servicos',
    grupo: 'gestao',
  },
  {
    href: '/painel/profissionais',
    label: 'Profissionais',
    labelCurto: 'Equipe',
    icone: 'profissionais',
    grupo: 'gestao',
  },
  {
    href: '/painel/funcionarios',
    label: 'Funcionários',
    labelCurto: 'Acessos',
    icone: 'funcionarios',
    grupo: 'gestao',
  },
  {
    href: '/painel/configuracoes',
    label: 'Configurações',
    labelCurto: 'Ajustes',
    icone: 'configuracoes',
    grupo: 'gestao',
  },
];

const ABAS_INFERIORES_HREF = [
  '/painel',
  '/painel/atendimentos',
  '/painel/agenda',
  '/painel/servicos',
];

const PREFETCH_POR_ROTA: Record<string, string[]> = {
  '/painel': ['/api/dashboard'],
  '/painel/atendimentos': ['/api/atendimentos'],
  '/painel/agenda': [
    '/api/agendamentos?apenasFuturos=true&incluirAtivosPassados=true',
    '/api/servicos',
  ],
  '/painel/disponibilidade': [
    '/api/disponibilidade/regras?_r=0',
    '/api/disponibilidade/bloqueios?_r=0',
    '/api/disponibilidade/configuracoes?_r=0',
  ],
  '/painel/servicos': ['/api/servicos?incluirInativos=true&_r=0'],
  '/painel/profissionais': ['/api/profissionais?incluirInativos=true&_r=0', '/api/servicos'],
  '/painel/funcionarios': ['/api/funcionarios?_r=0'],
  '/painel/configuracoes': ['/api/configuracoes'],
};

function IconeNav({ nome, tamanho = 'md' }: { nome: string; tamanho?: 'md' | 'lg' }) {
  const cls = tamanho === 'lg' ? 'h-5 w-5 shrink-0' : 'h-4 w-4 shrink-0';

  switch (nome) {
    case 'dashboard':
      return (
        <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" className={cls}>
          <rect
            x="2.75"
            y="2.75"
            width="6"
            height="6"
            rx="1.75"
            stroke="currentColor"
            strokeWidth="1.65"
          />
          <rect
            x="11.25"
            y="2.75"
            width="6"
            height="4"
            rx="1.5"
            stroke="currentColor"
            strokeWidth="1.65"
          />
          <rect
            x="11.25"
            y="9.25"
            width="6"
            height="8"
            rx="1.75"
            stroke="currentColor"
            strokeWidth="1.65"
          />
          <rect
            x="2.75"
            y="11.25"
            width="6"
            height="6"
            rx="1.75"
            stroke="currentColor"
            strokeWidth="1.65"
          />
        </svg>
      );
    case 'atendimentos':
      return (
        <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" className={cls}>
          <path
            d="M4 5.5A2.5 2.5 0 0 1 6.5 3h7A2.5 2.5 0 0 1 16 5.5v6A2.5 2.5 0 0 1 13.5 14H8l-3.5 2.75V14A2.5 2.5 0 0 1 4 11.5v-6Z"
            stroke="currentColor"
            strokeWidth="1.65"
            strokeLinejoin="round"
          />
          <path
            d="M7.25 7.5h5.5M7.25 10.25h3.5"
            stroke="currentColor"
            strokeWidth="1.55"
            strokeLinecap="round"
          />
        </svg>
      );
    case 'agenda':
      return (
        <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" className={cls}>
          <rect
            x="3"
            y="4.25"
            width="14"
            height="12.75"
            rx="2.5"
            stroke="currentColor"
            strokeWidth="1.65"
          />
          <path
            d="M6.5 2.75v3M13.5 2.75v3M3 8.25h14"
            stroke="currentColor"
            strokeWidth="1.65"
            strokeLinecap="round"
          />
          <circle cx="7.5" cy="12" r="1.1" fill="currentColor" />
          <circle cx="11.5" cy="12" r="1.1" fill="currentColor" />
        </svg>
      );
    case 'disponibilidade':
      return (
        <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" className={cls}>
          <circle cx="10" cy="10" r="7" stroke="currentColor" strokeWidth="1.65" />
          <path
            d="M10 6.25V10l2.75 1.75"
            stroke="currentColor"
            strokeWidth="1.65"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'servicos':
      return (
        <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" className={cls}>
          <path
            d="M3.5 10.2V4.75A1.25 1.25 0 0 1 4.75 3.5h5.45l6.3 6.3a1.5 1.5 0 0 1 0 2.12l-4.58 4.58a1.5 1.5 0 0 1-2.12 0L3.5 10.2Z"
            stroke="currentColor"
            strokeWidth="1.65"
            strokeLinejoin="round"
          />
          <circle cx="7.25" cy="7.25" r="1.1" fill="currentColor" />
        </svg>
      );
    case 'funcionarios':
      return (
        <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" className={cls}>
          <circle cx="8" cy="6.75" r="2.75" stroke="currentColor" strokeWidth="1.65" />
          <path
            d="M3 16c.5-2.6 2.5-4.25 5-4.25s4.5 1.65 5 4.25"
            stroke="currentColor"
            strokeWidth="1.65"
            strokeLinecap="round"
          />
          <path
            d="M13.5 5.5a2.25 2.25 0 0 1 0 4.5M15.25 12.25c1.25.55 2 1.75 2.25 3.5"
            stroke="currentColor"
            strokeWidth="1.55"
            strokeLinecap="round"
          />
        </svg>
      );
    case 'profissionais':
      return (
        <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" className={cls}>
          <rect
            x="3"
            y="4"
            width="14"
            height="12"
            rx="2.25"
            stroke="currentColor"
            strokeWidth="1.65"
          />
          <circle cx="7.75" cy="9" r="1.75" stroke="currentColor" strokeWidth="1.55" />
          <path
            d="M5.25 13.5c.45-1.15 1.4-1.75 2.5-1.75s2.05.6 2.5 1.75M12 8.25h2.75M12 11.25h2.25"
            stroke="currentColor"
            strokeWidth="1.55"
            strokeLinecap="round"
          />
        </svg>
      );
    case 'mais':
      return (
        <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" className={cls}>
          <rect
            x="3"
            y="3"
            width="5.75"
            height="5.75"
            rx="1.75"
            stroke="currentColor"
            strokeWidth="1.65"
          />
          <rect
            x="11.25"
            y="3"
            width="5.75"
            height="5.75"
            rx="1.75"
            stroke="currentColor"
            strokeWidth="1.65"
          />
          <rect
            x="3"
            y="11.25"
            width="5.75"
            height="5.75"
            rx="1.75"
            stroke="currentColor"
            strokeWidth="1.65"
          />
          <rect
            x="11.25"
            y="11.25"
            width="5.75"
            height="5.75"
            rx="1.75"
            stroke="currentColor"
            strokeWidth="1.65"
          />
        </svg>
      );
    default:
      return (
        <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" className={cls}>
          <circle cx="10" cy="10" r="2.5" stroke="currentColor" strokeWidth="1.65" />
          <path
            d="M10 3.25v1.5M10 15.25v1.5M3.25 10h1.5M15.25 10h1.5M5.2 5.2l1.1 1.1M13.7 13.7l1.1 1.1M14.8 5.2l-1.1 1.1M6.3 13.7l-1.1 1.1"
            stroke="currentColor"
            strokeWidth="1.65"
            strokeLinecap="round"
          />
        </svg>
      );
  }
}

export function Sidebar({ escopoSessao }: { escopoSessao: string }) {
  const pathname = usePathname();
  const router = useRouter();
  const { role } = useSessao();
  const [sheetAberta, setSheetAberta] = useState(false);
  const aqueceuRotasRef = useRef(false);

  useEffect(() => {
    definirEscopoCacheSessao(escopoSessao);
  }, [escopoSessao]);

  const itemAtual = ITENS_NAV.find((item) => item.href === pathname);
  const itensOperacao = ITENS_NAV.filter((item) => item.grupo === 'operacao');
  const itensGestao = ITENS_NAV.filter((item) => item.grupo === 'gestao');
  const abasInferiores = ITENS_NAV.filter((item) => ABAS_INFERIORES_HREF.includes(item.href));
  const itensSheetMais = ITENS_NAV.filter((item) => !ABAS_INFERIORES_HREF.includes(item.href));
  const abaMaisAtiva = itensSheetMais.some((item) => item.href === pathname);

  const precarregarRota = useCallback(
    (href: string) => {
      router.prefetch(href);
      if (href === '/painel/funcionarios' && role !== 'gerente') return;
      const endpoints = PREFETCH_POR_ROTA[href];
      if (endpoints) {
        precarregarApi(endpoints);
      }
    },
    [router, role],
  );

  // Aquece suavemente em segundo plano apenas uma vez após montar o layout.
  useEffect(() => {
    if (aqueceuRotasRef.current) return;
    aqueceuRotasRef.current = true;
    const timer = window.setTimeout(() => {
      const rotasPrioritarias = ['/painel', '/painel/atendimentos', '/painel/agenda'];
      for (const rota of rotasPrioritarias) {
        if (rota !== pathname) {
          precarregarRota(rota);
        }
      }
    }, 1400);

    return () => window.clearTimeout(timer);
  }, [pathname, precarregarRota]);

  useEffect(() => {
    if (!sheetAberta) return;

    function aoPressionarTecla(evento: KeyboardEvent) {
      if (evento.key === 'Escape') {
        setSheetAberta(false);
      }
    }

    window.addEventListener('keydown', aoPressionarTecla);
    return () => window.removeEventListener('keydown', aoPressionarTecla);
  }, [sheetAberta]);

  async function handleLogout() {
    limparCacheApi();
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } finally {
      limparCacheApi();
      router.push('/painel/login');
      router.refresh();
    }
  }

  function fecharSheet() {
    setSheetAberta(false);
  }

  function renderizarLinkDesktop(item: ItemNav) {
    const ativo = pathname === item.href;
    return (
      <Link
        key={item.href}
        href={item.href}
        prefetch
        onMouseEnter={() => precarregarRota(item.href)}
        onFocus={() => precarregarRota(item.href)}
        aria-current={ativo ? 'page' : undefined}
        className={`foco-visivel group relative flex items-center gap-3 rounded-2xl px-3.5 py-2.5 text-sm transition-[background-color,color,transform,box-shadow] duration-150 active:scale-[0.98] ${
          ativo
            ? 'bg-acento-suave font-semibold text-acento-suave-tinta shadow-2xs'
            : 'font-medium text-tinta-secundaria hover:bg-subtle/90 hover:text-tinta'
        }`}
      >
        <span
          aria-hidden="true"
          className={`absolute top-2.5 bottom-2.5 left-1 w-1 rounded-full bg-acento transition-[opacity,transform] duration-200 ${
            ativo ? 'scale-y-100 opacity-100' : 'scale-y-50 opacity-0'
          }`}
        />
        <span
          className={
            ativo
              ? 'animate-icone-ativo text-acento'
              : 'text-tinta-suave transition-colors duration-150 group-hover:text-tinta'
          }
        >
          <IconeNav nome={item.icone} />
        </span>
        <span className="truncate">{item.label}</span>
      </Link>
    );
  }

  return (
    <>
      {/* Barra superior compacta estilo aplicativo (mobile) */}
      <header className="app-vidro sticky top-0 z-30 flex items-center justify-between gap-3 border-b border-borda/70 px-4 py-2.5 md:hidden">
        <div className="flex min-w-0 items-center gap-2.5">
          <span
            aria-hidden="true"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-acento to-acento-secundario text-acento-tinta shadow-xs"
          >
            <IconeMarca />
          </span>
          <div className="min-w-0">
            <span className="block truncate text-sm font-bold tracking-tight text-tinta">
              {itemAtual?.label ?? 'Agenda Bot'}
            </span>
          </div>
        </div>

        <ThemeToggle compacto />
      </header>

      {/* Dock flutuante lateral estilo aplicativo (desktop) */}
      <aside
        id="menu-lateral-painel"
        aria-label="Navegação principal"
        className="hidden md:sticky md:top-3 md:m-3 md:mr-0 md:flex md:h-[calc(100vh-1.5rem)] md:w-64 md:shrink-0 md:flex-col md:rounded-[26px] md:border md:border-borda/85 md:bg-elevated/95 md:px-3.5 md:py-4 md:shadow-[var(--shadow-float)]"
      >
        <div className="mb-5 flex items-center gap-3 px-2 pt-1">
          <Link
            href="/painel"
            prefetch
            onMouseEnter={() => precarregarRota('/painel')}
            className="foco-visivel flex min-w-0 items-center gap-2.5 rounded-2xl transition-transform duration-150 active:scale-[0.98]"
          >
            <span
              aria-hidden="true"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-acento to-acento-secundario text-acento-tinta shadow-sm"
            >
              <IconeMarca />
            </span>
            <div className="min-w-0">
              <div className="truncate text-sm font-bold tracking-tight text-tinta">Agenda Bot</div>
              <div className="truncate text-xs text-tinta-suave">Atendimento e agenda</div>
            </div>
          </Link>
        </div>

        <nav className="flex flex-1 flex-col gap-4 overflow-y-auto pr-0.5">
          <div className="flex flex-col gap-1">
            <p className="px-3.5 pb-1 text-xs font-semibold text-tinta-suave">Operação</p>
            {itensOperacao.map(renderizarLinkDesktop)}
          </div>

          <div className="flex flex-col gap-1">
            <p className="px-3.5 pb-1 text-xs font-semibold text-tinta-suave">Gestão</p>
            {itensGestao.map(renderizarLinkDesktop)}
          </div>
        </nav>

        <div className="mt-4 flex flex-col gap-2 border-t border-borda/80 pt-3.5">
          <ThemeToggle />

          <button
            type="button"
            onClick={handleLogout}
            className="foco-visivel flex w-full cursor-pointer items-center gap-2.5 rounded-2xl px-3.5 py-2.5 text-left text-sm font-medium text-tinta-suave transition-[background-color,color,transform] duration-150 hover:bg-[var(--status-danger-bg)] hover:text-[var(--status-danger-ink)] active:scale-[0.98]"
          >
            <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" className="h-4 w-4 shrink-0">
              <path
                d="M12.5 5.5V4.5A1.5 1.5 0 0 0 11 3H5.5A1.5 1.5 0 0 0 4 4.5v11A1.5 1.5 0 0 0 5.5 17H11a1.5 1.5 0 0 0 1.5-1.5v-1M8.5 10h8m0 0-2.5-2.5M16.5 10 14 12.5"
                stroke="currentColor"
                strokeWidth="1.65"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            <span>Sair</span>
          </button>
        </div>
      </aside>

      {/* Bottom Sheet mobile ("Mais") */}
      {sheetAberta && (
        <div className="fixed inset-0 z-50 flex flex-col justify-end md:hidden">
          <div
            aria-hidden="true"
            onClick={fecharSheet}
            className="fixed inset-0 bg-black/45 backdrop-blur-[2px] transition-opacity duration-200"
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Mais opções do aplicativo"
            className="animate-sheet barra-inferior-segura relative z-10 rounded-t-[28px] border-t border-borda bg-elevated px-4 pt-3 shadow-[var(--shadow-drawer)]"
          >
            <div
              aria-hidden="true"
              className="mx-auto mb-4 h-1.5 w-11 rounded-full bg-borda-forte"
            />
            <div className="mb-3 flex items-center justify-between px-1">
              <p className="text-sm font-bold text-tinta">Mais opções</p>
              <button
                type="button"
                onClick={fecharSheet}
                aria-label="Fechar menu"
                className="foco-visivel flex h-8 w-8 cursor-pointer items-center justify-center rounded-full bg-subtle text-tinta-suave transition-transform active:scale-90"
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

            <div className="grid grid-cols-2 gap-2">
              {itensSheetMais.map((item) => {
                const ativo = pathname === item.href;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    prefetch
                    onTouchStart={() => precarregarRota(item.href)}
                    onClick={fecharSheet}
                    aria-current={ativo ? 'page' : undefined}
                    className={`foco-visivel flex items-center gap-2.5 rounded-2xl border px-3.5 py-3 text-sm transition-[background-color,border-color,transform] duration-150 active:scale-[0.97] ${
                      ativo
                        ? 'border-acento/40 bg-acento-suave font-semibold text-acento-suave-tinta'
                        : 'border-borda/80 bg-subtle/60 font-medium text-tinta'
                    }`}
                  >
                    <span className={ativo ? 'text-acento' : 'text-tinta-suave'}>
                      <IconeNav nome={item.icone} />
                    </span>
                    <span className="truncate">{item.label}</span>
                  </Link>
                );
              })}
            </div>

            <div className="mt-4 flex flex-col gap-2 border-t border-borda/80 pt-3 pb-2">
              <ThemeToggle />
              <button
                type="button"
                onClick={() => {
                  fecharSheet();
                  void handleLogout();
                }}
                className="foco-visivel flex w-full cursor-pointer items-center justify-center gap-2 rounded-2xl border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-4 py-2.5 text-sm font-semibold text-[var(--status-danger-ink)] transition-transform active:scale-[0.98]"
              >
                Sair da conta
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Barra de abas inferior flutuante estilo aplicativo nativo (mobile) */}
      <nav
        aria-label="Navegação inferior"
        className="app-vidro fixed inset-x-3 bottom-3 z-40 rounded-[24px] border border-borda/85 px-1.5 py-1.5 shadow-[var(--shadow-float)] md:hidden"
      >
        <div className="grid grid-cols-5 gap-1">
          {abasInferiores.map((item) => {
            const ativo = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                prefetch
                onTouchStart={() => precarregarRota(item.href)}
                onMouseEnter={() => precarregarRota(item.href)}
                aria-current={ativo ? 'page' : undefined}
                className={`foco-visivel flex flex-col items-center justify-center gap-0.5 rounded-2xl py-2 text-[11px] transition-[background-color,color,transform] duration-150 active:scale-95 ${
                  ativo
                    ? 'bg-acento-suave font-semibold text-acento-suave-tinta'
                    : 'font-medium text-tinta-suave hover:text-tinta'
                }`}
              >
                <span className={ativo ? 'animate-icone-ativo text-acento' : ''}>
                  <IconeNav nome={item.icone} tamanho="lg" />
                </span>
                <span className="truncate">{item.labelCurto}</span>
              </Link>
            );
          })}

          <button
            type="button"
            onClick={() => setSheetAberta(true)}
            aria-expanded={sheetAberta}
            className={`foco-visivel flex cursor-pointer flex-col items-center justify-center gap-0.5 rounded-2xl py-2 text-[11px] transition-[background-color,color,transform] duration-150 active:scale-95 ${
              abaMaisAtiva || sheetAberta
                ? 'bg-acento-suave font-semibold text-acento-suave-tinta'
                : 'font-medium text-tinta-suave hover:text-tinta'
            }`}
          >
            <span className={abaMaisAtiva || sheetAberta ? 'animate-icone-ativo text-acento' : ''}>
              <IconeNav nome="mais" tamanho="lg" />
            </span>
            <span>Mais</span>
          </button>
        </div>
      </nav>
    </>
  );
}

function IconeMarca() {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" className="h-4.5 w-4.5">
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
