'use client';

import { useState, FormEvent } from 'react';
import Link from 'next/link';
import { apiFetch, ApiError } from '@/lib/apiClient';
import { Button } from '@/components/ui/Button';
import { ErrorState } from '@/components/ui/ErrorState';
import { ThemeToggle } from '@/components/painel/ThemeToggle';

type Etapa = 'solicitar' | 'redefinir' | 'concluido';
type Canal = 'email' | 'whatsapp';

export function RecuperacaoSenhaForm() {
  const [etapa, setEtapa] = useState<Etapa>('solicitar');
  const [canal, setCanal] = useState<Canal>('email');
  const [email, setEmail] = useState('');
  const [codigo, setCodigo] = useState('');
  const [novaSenha, setNovaSenha] = useState('');
  const [confirmacaoSenha, setConfirmacaoSenha] = useState('');
  const [aviso, setAviso] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  async function solicitarCodigo(evento: FormEvent) {
    evento.preventDefault();
    setErro(null);
    setEnviando(true);

    try {
      const resposta = await apiFetch<{ ok: boolean; mensagem?: string }>(
        '/api/auth/recuperacao/solicitar',
        {
          method: 'POST',
          body: JSON.stringify({ email, canal }),
        },
      );
      setAviso(
        resposta.mensagem ??
          (canal === 'email'
            ? 'Se o e-mail estiver cadastrado, você receberá um código de verificação.'
            : 'Se o e-mail estiver cadastrado com um WhatsApp ativo, você receberá um código de verificação.'),
      );
      setEtapa('redefinir');
    } catch (error) {
      setErro(error instanceof ApiError ? error.message : 'Erro inesperado');
    } finally {
      setEnviando(false);
    }
  }

  async function redefinirSenha(evento: FormEvent) {
    evento.preventDefault();
    setErro(null);

    if (novaSenha !== confirmacaoSenha) {
      setErro('As senhas não conferem.');
      return;
    }

    setEnviando(true);
    try {
      await apiFetch('/api/auth/recuperacao/redefinir', {
        method: 'POST',
        body: JSON.stringify({ email, codigo, novaSenha }),
      });
      setEtapa('concluido');
    } catch (error) {
      setErro(error instanceof ApiError ? error.message : 'Erro inesperado');
    } finally {
      setEnviando(false);
    }
  }

  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center overflow-hidden bg-canvas px-4 py-10">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-32 left-1/2 h-80 w-[34rem] -translate-x-1/2 rounded-full bg-acento/15 blur-3xl"
      />

      <div className="fixed top-4 right-4 z-10">
        <ThemeToggle compacto />
      </div>

      <main className="animate-entrar relative z-10 w-full max-w-sm">
        <div className="mb-6 flex items-center justify-center gap-3">
          <span
            aria-hidden="true"
            className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-acento to-acento-secundario text-acento-tinta shadow-md"
          >
            <svg viewBox="0 0 20 20" fill="none" className="h-5.5 w-5.5">
              <rect
                x="3"
                y="4.5"
                width="14"
                height="12"
                rx="2.5"
                stroke="currentColor"
                strokeWidth="1.8"
              />
              <path
                d="M6.5 2.75v3M13.5 2.75v3M6.75 10.75l2 2 4.5-4.5"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </span>
          <div>
            <p className="text-base font-bold tracking-tight text-tinta">Agenda Bot</p>
            <p className="text-xs text-tinta-suave">Recuperação de acesso</p>
          </div>
        </div>

        <div className="overflow-hidden rounded-[26px] border border-borda/90 bg-elevated shadow-[var(--shadow-float)]">
          <div aria-hidden="true" className="h-1 w-full bg-acento" />

          <div className="p-6 sm:p-8">
            {etapa === 'solicitar' && (
              <form onSubmit={solicitarCodigo}>
                <h1 className="text-xl font-bold tracking-tight text-tinta">Recuperar senha</h1>
                <p className="mt-1 text-sm text-tinta-suave">
                  {canal === 'email'
                    ? 'Informe seu e-mail. Enviaremos um código de 6 dígitos para a sua caixa de entrada.'
                    : 'Informe seu e-mail. Enviaremos um código de 6 dígitos para o WhatsApp cadastrado na sua conta.'}
                </p>

                <div
                  role="group"
                  aria-label="Canal de recuperação"
                  className="mt-5 grid grid-cols-2 gap-1.5 rounded-xl border border-borda bg-superficie p-1"
                >
                  <button
                    type="button"
                    onClick={() => {
                      setCanal('email');
                      setErro(null);
                    }}
                    className={`rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${
                      canal === 'email'
                        ? 'bg-acento text-acento-tinta shadow-xs'
                        : 'text-tinta-suave hover:text-tinta'
                    }`}
                  >
                    E-mail
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setCanal('whatsapp');
                      setErro(null);
                    }}
                    className={`rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${
                      canal === 'whatsapp'
                        ? 'bg-acento text-acento-tinta shadow-xs'
                        : 'text-tinta-suave hover:text-tinta'
                    }`}
                  >
                    WhatsApp
                  </button>
                </div>

                <div className="mt-5 flex flex-col gap-4">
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

                  {erro && <ErrorState mensagem={erro} />}

                  <Button type="submit" disabled={enviando} className="mt-2 w-full">
                    {enviando
                      ? 'Enviando…'
                      : canal === 'email'
                        ? 'Enviar código por e-mail'
                        : 'Enviar código no WhatsApp'}
                  </Button>

                  <Link
                    href="/painel/login"
                    className="text-center text-sm font-medium text-tinta-suave transition-colors hover:text-tinta"
                  >
                    Voltar para o login
                  </Link>
                </div>
              </form>
            )}

            {etapa === 'redefinir' && (
              <form onSubmit={redefinirSenha}>
                <h1 className="text-xl font-bold tracking-tight text-tinta">Definir nova senha</h1>
                {aviso && (
                  <p className="mt-2 rounded-xl border border-borda bg-superficie px-3 py-2 text-xs text-tinta-secundaria">
                    {aviso}
                  </p>
                )}

                <div className="mt-5 flex flex-col gap-4">
                  <label className="flex flex-col gap-1.5 text-sm font-medium text-tinta-secundaria">
                    Código de 6 dígitos
                    <input
                      name="codigo"
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      required
                      maxLength={6}
                      pattern="\d{6}"
                      placeholder="000000"
                      value={codigo}
                      onChange={(evento) =>
                        setCodigo(evento.target.value.replace(/\D/g, '').slice(0, 6))
                      }
                      className="campo-base w-full tracking-[0.25em]"
                    />
                  </label>

                  <label className="flex flex-col gap-1.5 text-sm font-medium text-tinta-secundaria">
                    Nova senha
                    <input
                      name="novaSenha"
                      type="password"
                      required
                      minLength={8}
                      maxLength={128}
                      autoComplete="new-password"
                      placeholder="Mínimo de 8 caracteres"
                      value={novaSenha}
                      onChange={(evento) => setNovaSenha(evento.target.value)}
                      className="campo-base w-full"
                    />
                  </label>

                  <label className="flex flex-col gap-1.5 text-sm font-medium text-tinta-secundaria">
                    Confirmar nova senha
                    <input
                      name="confirmacaoSenha"
                      type="password"
                      required
                      minLength={8}
                      maxLength={128}
                      autoComplete="new-password"
                      placeholder="Repita a nova senha"
                      value={confirmacaoSenha}
                      onChange={(evento) => setConfirmacaoSenha(evento.target.value)}
                      className="campo-base w-full"
                    />
                  </label>

                  {erro && <ErrorState mensagem={erro} />}

                  <Button type="submit" disabled={enviando} className="mt-2 w-full">
                    {enviando ? 'Salvando…' : 'Redefinir senha'}
                  </Button>

                  <button
                    type="button"
                    onClick={() => {
                      setErro(null);
                      setCodigo('');
                      setEtapa('solicitar');
                    }}
                    className="text-center text-sm font-medium text-tinta-suave transition-colors hover:text-tinta"
                  >
                    Reenviar código ou trocar e-mail
                  </button>
                </div>
              </form>
            )}

            {etapa === 'concluido' && (
              <div className="flex flex-col gap-4">
                <h1 className="text-xl font-bold tracking-tight text-tinta">Senha redefinida</h1>
                <p className="text-sm text-tinta-suave">
                  Sua senha foi atualizada e sessões anteriores foram encerradas. Já é possível
                  entrar com a nova senha.
                </p>
                <Link
                  href="/painel/login"
                  className="inline-flex w-full items-center justify-center rounded-xl bg-acento px-4 py-2.5 text-sm font-semibold text-acento-tinta transition-opacity hover:opacity-90"
                >
                  Ir para o login
                </Link>
              </div>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
