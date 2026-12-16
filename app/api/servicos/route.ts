import { exigirSessao, tratarErroApi } from '@/infra/http';
import { lerJsonRequisicao, validar } from '@/infra/validacao';
import { criarServico, listarServicosAtivos, listarTodosServicos } from '@/models/servico';
import { z } from 'zod';

const schemaCriarServico = z.object({
  nome: z.string().trim().min(1, 'Nome é obrigatório').max(100),
  duracaoMinutos: z.number().int().positive().max(1440),
  intervaloMinutos: z.number().int().min(0).max(720).optional(),
  preco: z.number().nonnegative().max(99_999_999.99).nullable().optional(),
});

export async function GET(request: Request) {
  const auth = await exigirSessao();
  if ('resposta' in auth) return auth.resposta;

  try {
    const { searchParams } = new URL(request.url);
    const incluirInativos = searchParams.get('incluirInativos') === 'true';

    // comportamento padrão inalterado desde o #27 (só ativos) — a tela de
    // gestão de serviços é quem pede explicitamente os inativos também
    const servicos = incluirInativos ? await listarTodosServicos() : await listarServicosAtivos();
    return Response.json(servicos);
  } catch (error) {
    return tratarErroApi(error);
  }
}

export async function POST(request: Request) {
  const auth = await exigirSessao({
    apenasGerente: true,
    mensagemForbidden: 'Só gerentes podem criar serviços',
  });
  if ('resposta' in auth) return auth.resposta;

  try {
    const body = await lerJsonRequisicao(request);
    const dados = validar(schemaCriarServico, body);

    const servico = await criarServico({
      nome: dados.nome,
      duracaoMinutos: dados.duracaoMinutos,
      intervaloMinutos: dados.intervaloMinutos,
      preco: dados.preco,
    });

    return Response.json(servico, { status: 201 });
  } catch (error) {
    return tratarErroApi(error);
  }
}
