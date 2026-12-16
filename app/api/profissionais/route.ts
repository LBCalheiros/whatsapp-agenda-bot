import { exigirSessao, MAX_INT4, tratarErroApi } from '@/infra/http';
import { lerJsonRequisicao, validar } from '@/infra/validacao';
import {
  criarProfissional,
  listarProfissionaisAtivos,
  listarProfissionaisAtivosComServicos,
  listarTodosProfissionais,
} from '@/models/profissional';
import { z } from 'zod';

const schemaCriarProfissional = z.object({
  nome: z.string().trim().min(1, 'Nome é obrigatório').max(100),
  servicoIds: z.array(z.number().int().positive().max(MAX_INT4)).max(200).optional(),
});

export async function GET(request: Request) {
  const auth = await exigirSessao();
  if ('resposta' in auth) return auth.resposta;

  try {
    const { searchParams } = new URL(request.url);
    const incluirInativos = searchParams.get('incluirInativos') === 'true';

    const comServicos = searchParams.get('comServicos') === 'true';

    const profissionais = incluirInativos
      ? await listarTodosProfissionais()
      : comServicos
        ? await listarProfissionaisAtivosComServicos()
        : await listarProfissionaisAtivos();
    return Response.json(profissionais);
  } catch (error) {
    return tratarErroApi(error);
  }
}

export async function POST(request: Request) {
  const auth = await exigirSessao({
    apenasGerente: true,
    mensagemForbidden: 'Só gerentes podem criar profissionais',
  });
  if ('resposta' in auth) return auth.resposta;

  try {
    const body = await lerJsonRequisicao(request);
    const dados = validar(schemaCriarProfissional, body);

    const profissional = await criarProfissional({
      nome: dados.nome,
      servicoIds: dados.servicoIds,
    });

    return Response.json(profissional, { status: 201 });
  } catch (error) {
    return tratarErroApi(error);
  }
}
