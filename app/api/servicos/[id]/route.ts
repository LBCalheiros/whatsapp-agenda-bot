import { exigirSessao, tratarErroApi } from '@/infra/http';
import { lerJsonRequisicao, validar, validarIdInteiro } from '@/infra/validacao';
import { atualizarServico, excluirServico } from '@/models/servico';
import { z } from 'zod';

const schemaPatchServico = z.object({
  nome: z.string().trim().min(1).max(100).optional(),
  duracaoMinutos: z.number().int().positive().max(1440).optional(),
  intervaloMinutos: z.number().int().min(0).max(720).optional(),
  preco: z.number().nonnegative().max(99_999_999.99).nullable().optional(),
  ativo: z.boolean().optional(),
});

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await exigirSessao({
    apenasGerente: true,
    mensagemForbidden: 'Só gerentes podem editar serviços',
  });
  if ('resposta' in auth) return auth.resposta;

  try {
    const { id } = await params;
    const idNumero = validarIdInteiro(id);
    const body = await lerJsonRequisicao(request);
    const dados = validar(schemaPatchServico, body);

    const servico = await atualizarServico(idNumero, {
      nome: dados.nome,
      duracaoMinutos: dados.duracaoMinutos,
      intervaloMinutos: dados.intervaloMinutos,
      preco: dados.preco,
      ativo: dados.ativo,
    });

    return Response.json(servico);
  } catch (error) {
    return tratarErroApi(error);
  }
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await exigirSessao({
    apenasGerente: true,
    mensagemForbidden: 'Só gerentes podem excluir serviços',
  });
  if ('resposta' in auth) return auth.resposta;

  try {
    const { id } = await params;
    await excluirServico(validarIdInteiro(id));
    return Response.json({ ok: true });
  } catch (error) {
    return tratarErroApi(error);
  }
}
