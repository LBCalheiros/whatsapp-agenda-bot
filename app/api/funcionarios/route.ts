import { exigirSessao, tratarErroApi } from '@/infra/http';
import { lerJsonRequisicao, validar } from '@/infra/validacao';
import { criarUsuarioAdmin, listarFuncionarios } from '@/models/usuarioAdmin';
import { z } from 'zod';

const schemaCriarFuncionario = z.object({
  email: z.string().trim().email().max(254),
  senha: z.string().min(8, 'A senha precisa ter pelo menos 8 caracteres').max(128),
  telefoneNotificacao: z.string().max(30).nullable().optional(),
  role: z.enum(['gerente', 'funcionario']).default('funcionario'),
  profissionalId: z.number().int().positive().nullable().optional(),
});

export async function GET() {
  const auth = await exigirSessao({
    apenasGerente: true,
    mensagemForbidden: 'Só gerentes podem listar funcionários',
  });
  if ('resposta' in auth) return auth.resposta;

  try {
    const funcionarios = await listarFuncionarios();
    return Response.json(funcionarios);
  } catch (error) {
    return tratarErroApi(error);
  }
}

export async function POST(request: Request) {
  const auth = await exigirSessao({
    apenasGerente: true,
    mensagemForbidden: 'Só gerentes podem criar funcionários',
  });
  if ('resposta' in auth) return auth.resposta;

  try {
    const body = await lerJsonRequisicao(request);
    const dados = validar(schemaCriarFuncionario, body);

    const funcionario = await criarUsuarioAdmin(
      dados.email,
      dados.senha,
      dados.telefoneNotificacao ?? null,
      dados.role,
      dados.profissionalId ?? null,
    );

    return Response.json(funcionario, { status: 201 });
  } catch (error) {
    return tratarErroApi(error);
  }
}
