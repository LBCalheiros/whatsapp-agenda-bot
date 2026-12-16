import { redirect } from 'next/navigation';
import { obterSessaoAtual } from '@/infra/autenticacaoMiddleware';
import { Sidebar } from '@/components/painel/Sidebar';
import { TransicaoRota } from '@/components/painel/TransicaoRota';
import { SessaoProvider } from '@/components/painel/SessaoProvider';

export default async function PainelLayout({ children }: { children: React.ReactNode }) {
  const sessao = await obterSessaoAtual();

  if (!sessao) {
    redirect('/painel/login');
  }

  const escopoSessao = `${sessao.usuarioId}:${sessao.role}:${sessao.versaoToken}`;
  const sessaoCliente = {
    usuarioId: sessao.usuarioId,
    role: sessao.role as 'gerente' | 'funcionario',
    profissionalId: sessao.profissionalId,
    escopoSessao,
  };

  return (
    <SessaoProvider sessao={sessaoCliente}>
      <div className="flex min-h-screen flex-col bg-canvas text-tinta md:flex-row">
        <a
          href="#conteudo-principal"
          className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-xl focus:bg-acento focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-acento-tinta"
        >
          Pular para o conteúdo principal
        </a>
        <Sidebar escopoSessao={escopoSessao} />
        <main
          id="conteudo-principal"
          className="min-w-0 flex-1 px-4 pt-5 pb-28 sm:px-6 sm:pt-6 md:pb-7 lg:px-6 lg:pt-6 xl:px-8"
        >
          <TransicaoRota>{children}</TransicaoRota>
        </main>
      </div>
    </SessaoProvider>
  );
}
