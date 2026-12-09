import { redirect } from 'next/navigation';
import { obterSessaoAtual } from '@/infra/autenticacaoMiddleware';
import { RecuperacaoSenhaForm } from './RecuperacaoSenhaForm';

export default async function PainelEsqueciSenhaPage() {
  const sessao = await obterSessaoAtual();

  if (sessao) {
    redirect('/painel');
  }

  return <RecuperacaoSenhaForm />;
}
