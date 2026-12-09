import { NextResponse } from 'next/server';
import { exigirSessao, tratarErroApi } from '@/infra/http';
import { buscarResumoSessaoPorId } from '@/models/usuarioAdmin';

export async function GET() {
  try {
    const auth = await exigirSessao();
    if ('resposta' in auth) return auth.resposta;

    const resumo = await buscarResumoSessaoPorId(auth.sessao.usuarioId);
    if (!resumo) {
      return NextResponse.json({ error: 'Não autenticado' }, { status: 401 });
    }

    return NextResponse.json(resumo);
  } catch (error) {
    return tratarErroApi(error, 'Erro inesperado ao consultar sessão atual');
  }
}
