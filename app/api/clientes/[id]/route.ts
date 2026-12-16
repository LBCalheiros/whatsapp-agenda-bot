import { NextResponse } from 'next/server';
import { exigirSessao, tratarErroApi } from '@/infra/http';
import { ocultarPrecosParaNaoGerente } from '@/infra/visibilidade';
import {
  atualizarNomeCliente,
  excluirDadosClienteLGPD,
  obterDetalheClienteComEstatisticas,
} from '@/models/cliente';
import { lerJsonRequisicao, validar, validarIdInteiro } from '@/infra/validacao';
import { z } from 'zod';

const schemaAtualizarNome = z.object({
  nome: z.string().trim().min(1).max(100),
});

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await exigirSessao();
  if ('resposta' in auth) return auth.resposta;

  try {
    const { id } = await params;
    const ehGerente = auth.sessao.role === 'gerente';
    const detalhe = await obterDetalheClienteComEstatisticas(validarIdInteiro(id), {
      incluirReceita: ehGerente,
    });

    return NextResponse.json({
      ...detalhe,
      agendamentosRecentes: ocultarPrecosParaNaoGerente(detalhe.agendamentosRecentes, ehGerente),
    });
  } catch (error) {
    return tratarErroApi(error);
  }
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await exigirSessao();
  if ('resposta' in auth) return auth.resposta;

  try {
    const { id } = await params;
    const body = await lerJsonRequisicao(request);
    const { nome } = validar(schemaAtualizarNome, body);
    const cliente = await atualizarNomeCliente(validarIdInteiro(id), nome);
    return NextResponse.json(cliente);
  } catch (error) {
    return tratarErroApi(error);
  }
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await exigirSessao({
    apenasGerente: true,
    mensagemForbidden: 'Apenas gerentes podem excluir dados de clientes',
  });
  if ('resposta' in auth) return auth.resposta;

  try {
    const { id } = await params;
    const resultado = await excluirDadosClienteLGPD(validarIdInteiro(id));
    return NextResponse.json(resultado);
  } catch (error) {
    return tratarErroApi(error);
  }
}
