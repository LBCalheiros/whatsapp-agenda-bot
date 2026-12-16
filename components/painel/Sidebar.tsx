'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useSessao } from '@/components/painel/SessaoProvider';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { apiFetch, precarregarApi } from '@/lib/apiClient';
import { definirEscopoCacheSessao, limparCacheApi } from '@/lib/cacheApi';
import { lerProfissionalDisponibilidadeSalvo } from '@/lib/preferenciaDisponibilidade';
import { ThemeToggle } from './ThemeToggle';
import { IconeMarca } from './IconeMarca';
import { IconeNav } from './IconesNav';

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
    href: '/painel/clientes',
    label: 'Clientes',
    labelCurto: 'Clientes',
    icone: 'clientes',
    grupo: 'gestao',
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

const PREFETCH_POR_ROTA: Record<string, string[]> = {
  '/painel': ['/api/dashboard'],
  '/painel/atendimentos': ['/api/atendimentos'],
  '/painel/agenda': [
    '/api/agendamentos?apenasFuturos=true&incluirAtivosPassados=true',
    '/api/servicos',
  ],
  '/painel/disponibilidade': [
    '/api/disponibilidade/regras',
    '/api/disponibilidade/bloqueios',
    '/api/disponibilidade/configuracoes',
  ],
  '/painel/clientes': ['/api/clientes'],
  '/painel/servicos': ['/api/servicos?incluirInativos=true'],
  '/painel/profissionais': ['/api/profissionais?incluirInativos=true', '/api/servicos'],
  '/painel/funcionarios': ['/api/funcionarios'],
  '/painel/configuracoes': ['/api/configuracoes'],
};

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
  const abasInferiores = itensOperacao;
  const itensSheetMais = itensGestao;
  const abaMaisAtiva = itensSheetMais.some((item) => item.href === pathname);

  const precarregarRota = useCallback(
    (href: string) => {
      router.prefetch(href);
      if (href === '/painel/funcionarios' && role !== 'gerente') return;

      if (href === '/painel/disponibilidade' && role === 'gerente') {
        const idSalvo = lerProfissionalDisponibilidadeSalvo(escopoSessao);
        const query = idSalvo ? `?profissionalId=${idSalvo}` : '';
        precarregarApi([
          '/api/profissionais',
          `/api/disponibilidade/regras${query}`,
          `/api/disponibilidade/bloqueios${query}`,
          `/api/disponibilidade/configuracoes${query}`,
        ]);
        return;
      }

      const endpoints = PREFETCH_POR_ROTA[href];
      if (endpoints) {
        precarregarApi(endpoints);
      }
    },
    [router, role, escopoSessao],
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
            ? 'bg-acento-suave font-semibold text-acento-suave-tinta ring-1 ring-inset ring-acento/15'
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
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-acento to-acento-secundario text-acento-tinta ring-1 ring-inset ring-white/20 shadow-[var(--shadow-accent-glow)]"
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
        className="hidden md:sticky md:top-3 md:m-3 md:mr-0 md:flex md:h-[calc(100vh-1.5rem)] md:w-56 md:shrink-0 md:flex-col md:rounded-[26px] md:border md:border-borda/85 md:bg-elevated/95 md:px-3.5 md:py-4 md:shadow-[var(--shadow-float)] xl:w-64"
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
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-acento to-acento-secundario text-acento-tinta ring-1 ring-inset ring-white/20 shadow-[var(--shadow-accent-glow)]"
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
            {/* ph:sign-out-duotone */}
            <svg
              aria-hidden="true"
              viewBox="0 0 256 256"
              fill="none"
              className="h-[18px] w-[18px] shrink-0"
            >
              <g fill="currentColor">
                <path d="M224 56v144a16 16 0 0 1-16 16H48V40h160a16 16 0 0 1 16 16" opacity=".2" />
                <path d="M120 216a8 8 0 0 1-8 8H48a8 8 0 0 1-8-8V40a8 8 0 0 1 8-8h64a8 8 0 0 1 0 16H56v160h56a8 8 0 0 1 8 8m109.66-93.66l-40-40a8 8 0 0 0-11.32 11.32L204.69 120H112a8 8 0 0 0 0 16h92.69l-26.35 26.34a8 8 0 0 0 11.32 11.32l40-40a8 8 0 0 0 0-11.32" />
              </g>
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
            aria-label="Menu de gestão"
            className="animate-sheet barra-inferior-segura relative z-10 rounded-t-[28px] border-t border-borda bg-elevated px-4 pt-3 shadow-[var(--shadow-drawer)]"
          >
            <div
              aria-hidden="true"
              className="mx-auto mb-4 h-1.5 w-11 rounded-full bg-borda-forte"
            />
            <div className="mb-3 flex items-center justify-between px-1">
              <p className="text-sm font-bold text-tinta">Gestão</p>
              <button
                type="button"
                onClick={fecharSheet}
                aria-label="Fechar menu"
                className="foco-visivel flex h-8 w-8 cursor-pointer items-center justify-center rounded-full bg-subtle text-tinta-suave transition-transform active:scale-90"
              >
                {/* ph:x-bold */}
                <svg aria-hidden="true" viewBox="0 0 256 256" fill="none" className="h-4 w-4">
                  <path
                    fill="currentColor"
                    d="M208.49 191.51a12 12 0 0 1-17 17L128 145l-63.51 63.49a12 12 0 0 1-17-17L111 128L47.51 64.49a12 12 0 0 1 17-17L128 111l63.51-63.52a12 12 0 0 1 17 17L145 128Z"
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
            <span>Gestão</span>
          </button>
        </div>
      </nav>
    </>
  );
}
