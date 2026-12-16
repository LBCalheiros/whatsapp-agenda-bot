import { z } from 'zod';
import { exigirSessao, tratarErroApi } from '@/infra/http';
import { lerJsonRequisicao, validar } from '@/infra/validacao';
import {
  LIMITES_CONFIGURACAO,
  atualizarConfiguracaoEmpresa,
  obterConfiguracaoEmpresa,
} from '@/models/configuracaoEmpresa';

function texto(limite: number) {
  return z.string().max(limite, `No máximo ${limite} caracteres`).nullable().optional();
}

const schemaAtualizarConfiguracao = z.object({
  nome: texto(LIMITES_CONFIGURACAO.nome),
  telefone: texto(LIMITES_CONFIGURACAO.telefone),
  endereco: texto(LIMITES_CONFIGURACAO.endereco),
  mensagem_inicial: texto(LIMITES_CONFIGURACAO.mensagem_inicial),
  mensagem_retorno: texto(LIMITES_CONFIGURACAO.mensagem_retorno),
  mensagem_confirmacao: texto(LIMITES_CONFIGURACAO.mensagem_confirmacao),
  mensagem_encerramento: texto(LIMITES_CONFIGURACAO.mensagem_encerramento),
});

export async function GET() {
  const auth = await exigirSessao();
  if ('resposta' in auth) return auth.resposta;

  try {
    return Response.json(await obterConfiguracaoEmpresa());
  } catch (error) {
    return tratarErroApi(error);
  }
}

export async function PUT(request: Request) {
  const auth = await exigirSessao({
    apenasGerente: true,
    mensagemForbidden: 'Só gerentes podem alterar as configurações',
  });
  if ('resposta' in auth) return auth.resposta;

  try {
    const body = await lerJsonRequisicao(request);
    const dados = validar(schemaAtualizarConfiguracao, body);

    return Response.json(await atualizarConfiguracaoEmpresa(dados));
  } catch (error) {
    return tratarErroApi(error);
  }
}
