'use client';

import { useState, FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { apiFetch, ApiError } from '@/lib/apiClient';
import { limparCacheApi } from '@/lib/cacheApi';
import { Button } from '@/components/ui/Button';
import { ErrorState } from '@/components/ui/ErrorState';
import { ThemeToggle } from '@/components/painel/ThemeToggle';
import { IconeMarca } from '@/components/painel/IconeMarca';

export function LoginForm() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  async function handleSubmit(evento: FormEvent) {
    evento.preventDefault();
    setErro(null);
    setEnviando(true);

    try {
      limparCacheApi();
      await apiFetch('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, senha }),
      });
      router.push('/painel');
      router.refresh();
    } catch (error) {
      const mensagem = error instanceof ApiError ? error.message : 'Erro inesperado';
      setErro(mensagem);
      setEnviando(false);
    }
  }

  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center overflow-hidden bg-canvas px-4 py-10">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-32 left-1/2 h-80 w-[34rem] -translate-x-1/2 rounded-full bg-acento/10 blur-3xl"
      />

      <div className="fixed top-4 right-4 z-10">
        <ThemeToggle compacto />
      </div>

      <main className="animate-entrar relative z-10 w-full max-w-sm">
        <div className="mb-6 flex items-center justify-center gap-3">
          <span
            aria-hidden="true"
            className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-acento to-acento-secundario text-acento-tinta ring-1 ring-inset ring-white/20 shadow-[var(--shadow-accent-glow)]"
          >
            <IconeMarca className="h-6 w-6" />
          </span>
          <div>
            <p className="text-base font-bold tracking-tight text-tinta">Agenda Bot</p>
            <p className="text-xs text-tinta-suave">Atendimento e agenda</p>
          </div>
        </div>

        <form
          onSubmit={handleSubmit}
          className="overflow-hidden rounded-[26px] border border-borda/90 bg-elevated shadow-[var(--shadow-float)]"
        >
          <div aria-hidden="true" className="h-1 w-full bg-acento" />

          <div className="p-6 sm:p-8">
            <h1 className="text-xl font-bold tracking-tight text-tinta">Entrar na conta</h1>
            <p className="mt-1 text-sm text-tinta-suave">
              Informe seu e-mail e sua senha para acessar a agenda.
            </p>

            <div className="mt-6 flex flex-col gap-4">
              <label className="flex flex-col gap-1.5 text-sm font-medium text-tinta-secundaria">
                E-mail
                <input
                  name="email"
                  type="email"
                  required
                  spellCheck={false}
                  autoComplete="username"
                  placeholder="nome@empresa.com…"
                  value={email}
                  onChange={(evento) => setEmail(evento.target.value)}
                  className="campo-base w-full"
                />
              </label>

              <label className="flex flex-col gap-1.5 text-sm font-medium text-tinta-secundaria">
                Senha
                <input
                  name="password"
                  type="password"
                  required
                  autoComplete="current-password"
                  placeholder="Sua senha…"
                  value={senha}
                  onChange={(evento) => setSenha(evento.target.value)}
                  className="campo-base w-full"
                />
              </label>

              {erro && <ErrorState mensagem={erro} />}

              <Button type="submit" disabled={enviando} className="mt-2 w-full">
                {enviando ? 'Entrando…' : 'Entrar'}
              </Button>

              <Link
                href="/painel/esqueci-senha"
                className="text-center text-sm font-medium text-tinta-suave transition-colors hover:text-tinta"
              >
                Esqueci minha senha
              </Link>
            </div>
          </div>
        </form>

        <div className="mt-5 flex items-center justify-center gap-3 text-xs text-tinta-suave">
          <Link href="/termos" className="foco-visivel rounded transition-colors hover:text-tinta">
            Termos de Uso
          </Link>
          <span aria-hidden="true">·</span>
          <Link
            href="/privacidade"
            className="foco-visivel rounded transition-colors hover:text-tinta"
          >
            Política de Privacidade
          </Link>
        </div>
      </main>
    </div>
  );
}
