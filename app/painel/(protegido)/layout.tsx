import { redirect } from 'next/navigation';
import { obterSessaoAtual } from '@/infra/autenticacaoMiddleware';
import { Sidebar } from '@/components/painel/Sidebar';

export default async function PainelLayout({ children }: { children: React.ReactNode }) {
  const sessao = await obterSessaoAtual();

  if (!sessao) {
    redirect('/painel/login');
  }

  return (
    <div className="flex min-h-screen flex-col bg-canvas text-tinta md:flex-row">
      <a
        href="#conteudo-principal"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-lg focus:bg-acento focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-acento-tinta"
      >
        Pular para o conteúdo principal
      </a>
      <Sidebar />
      <main
        id="conteudo-principal"
        className="min-w-0 flex-1 px-4 py-5 sm:px-6 sm:py-6 lg:px-8 lg:py-7"
      >
        <div className="mx-auto w-full max-w-7xl">{children}</div>
      </main>
    </div>
  );
}
