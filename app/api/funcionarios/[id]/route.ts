import { exigirSessao, MAX_INT4, tratarErroApi } from '@/infra/http';
import { lerJsonRequisicao, validar, validarIdInteiro } from '@/infra/validacao';
import {
  atualizarFuncionarioComoGerente,
  atualizarPerfilProprio,
  buscarFuncionarioPorId,
  excluirFuncionarioPorId,
} from '@/models/usuarioAdmin';
import { z } from 'zod';

const schemaPatchProprio = z.object({
  email: z.string().trim().email().max(254).optional(),
  telefoneNotificacao: z.string().max(30).nullable().optional(),
  novaSenha: z.string().min(8, 'A senha precisa ter pelo menos 8 caracteres').max(128).optional(),
});

const schemaPatchGerente = schemaPatchProprio.extend({
  role: z.enum(['gerente', 'funcionario']).optional(),
  profissionalId: z.number().int().positive().max(MAX_INT4).nullable().optional(),
  ativo: z.boolean().optional(),
});

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await exigirSessao();
  if ('resposta' in auth) return auth.resposta;
  const { sessao } = auth;

  try {
    const { id } = await params;
    const idAlvo = validarIdInteiro(id);

    if (sessao.role !== 'gerente' && sessao.usuarioId !== idAlvo) {
      return Response.json({ error: 'Sem permissão pra ver esse funcionário' }, { status: 403 });
    }

    const funcionario = await buscarFuncionarioPorId(idAlvo);
    return Response.json(funcionario);
  } catch (error) {
    return tratarErroApi(error);
  }
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await exigirSessao();
  if ('resposta' in auth) return auth.resposta;
  const { sessao } = auth;

  try {
    const { id } = await params;
    const idAlvo = validarIdInteiro(id);
    const ehVocêMesmo = sessao.usuarioId === idAlvo;

    if (sessao.role !== 'gerente' && !ehVocêMesmo) {
      return Response.json({ error: 'Sem permissão pra editar esse funcionário' }, { status: 403 });
    }

    const body = await lerJsonRequisicao(request);

    // gerente editando alguém (inclusive a si mesmo) pode mexer em papel/vínculo/ativo;
    // funcionário comum editando a si mesmo só mexe nos próprios dados de contato
    if (sessao.role === 'gerente') {
      const dados = validar(schemaPatchGerente, body);
      const funcionario = await atualizarFuncionarioComoGerente(idAlvo, sessao.usuarioId, {
        email: dados.email,
        telefoneNotificacao: dados.telefoneNotificacao,
        novaSenha: dados.novaSenha,
        role: dados.role,
        profissionalId: dados.profissionalId,
        ativo: dados.ativo,
      });

      return Response.json(funcionario);
    }

    const dados = validar(schemaPatchProprio, body);
    const funcionario = await atualizarPerfilProprio(idAlvo, {
      email: dados.email,
      telefoneNotificacao: dados.telefoneNotificacao,
      novaSenha: dados.novaSenha,
    });
    return Response.json(funcionario);
  } catch (error) {
    return tratarErroApi(error);
  }
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await exigirSessao({
    apenasGerente: true,
    mensagemForbidden: 'Só gerentes podem excluir funcionários',
  });
  if ('resposta' in auth) return auth.resposta;

  try {
    const { id } = await params;
    await excluirFuncionarioPorId(validarIdInteiro(id), auth.sessao.usuarioId);
    return Response.json({ ok: true });
  } catch (error) {
    return tratarErroApi(error);
  }
}
