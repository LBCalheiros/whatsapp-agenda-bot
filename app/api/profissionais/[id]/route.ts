import { exigirSessao, MAX_INT4, tratarErroApi } from '@/infra/http';
import { lerJsonRequisicao, validar, validarIdInteiro } from '@/infra/validacao';
import {
  atualizarProfissional,
  buscarProfissionalPorId,
  excluirProfissional,
  listarServicoIdsDoProfissional,
} from '@/models/profissional';
import { z } from 'zod';

const schemaPatchProfissional = z.object({
  nome: z.string().trim().min(1).max(100).optional(),
  telefoneContato: z.string().max(30).nullable().optional(),
  ativo: z.boolean().optional(),
  servicoIds: z.array(z.number().int().positive().max(MAX_INT4)).max(200).optional(),
});

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await exigirSessao();
  if ('resposta' in auth) return auth.resposta;

  try {
    const { id } = await params;
    const idNumero = validarIdInteiro(id);
    const profissional = await buscarProfissionalPorId(idNumero);
    const servicoIds = await listarServicoIdsDoProfissional(idNumero);
    return Response.json({ ...profissional, servicoIds });
  } catch (error) {
    return tratarErroApi(error);
  }
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await exigirSessao({
    apenasGerente: true,
    mensagemForbidden: 'Só gerentes podem editar profissionais',
  });
  if ('resposta' in auth) return auth.resposta;

  try {
    const { id } = await params;
    const idNumero = validarIdInteiro(id);
    const body = await lerJsonRequisicao(request);
    const dados = validar(schemaPatchProfissional, body);

    const profissional = await atualizarProfissional(idNumero, {
      nome: dados.nome,
      telefoneContato: dados.telefoneContato,
      servicoIds: dados.servicoIds,
      ativo: dados.ativo,
    });

    const servicoIds = await listarServicoIdsDoProfissional(idNumero);
    return Response.json({ ...profissional, servicoIds });
  } catch (error) {
    return tratarErroApi(error);
  }
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await exigirSessao({
    apenasGerente: true,
    mensagemForbidden: 'Só gerentes podem excluir profissionais',
  });
  if ('resposta' in auth) return auth.resposta;

  try {
    const { id } = await params;
    await excluirProfissional(validarIdInteiro(id));
    return Response.json({ ok: true });
  } catch (error) {
    return tratarErroApi(error);
  }
}
