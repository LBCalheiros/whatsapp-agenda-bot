import { exigirSessao, tratarErroApi } from '@/infra/http';
import { resolverProfissionalAutorizado } from '@/infra/autorizacaoProfissional';
import { lerJsonRequisicao, validar, validarIdOpcional } from '@/infra/validacao';
import { obterProfissionalPadrao } from '@/models/disponibilidade';
import { atualizarAntecedenciaMinima, buscarAntecedenciaMinima } from '@/models/profissional';
import { z } from 'zod';

const schemaAntecedencia = z.object({
  antecedenciaMinimaHoras: z.number().int().min(0),
  profissionalId: z.number().int().positive().optional(),
});

export async function GET(request: Request) {
  const auth = await exigirSessao();
  if ('resposta' in auth) return auth.resposta;

  try {
    const { searchParams } = new URL(request.url);
    const profissionalIdParam = searchParams.get('profissionalId');

    const profissionalId = resolverProfissionalAutorizado(
      auth.sessao,
      validarIdOpcional(profissionalIdParam, 'profissionalId'),
      await obterProfissionalPadrao(),
    );

    const antecedenciaMinimaHoras = await buscarAntecedenciaMinima(profissionalId);
    // devolve profissionalId sempre, pra tela saber qual está selecionado por
    // padrão antes do gerente escolher outro explicitamente
    return Response.json({ profissionalId, antecedenciaMinimaHoras });
  } catch (error) {
    return tratarErroApi(error);
  }
}

export async function PUT(request: Request) {
  const auth = await exigirSessao({
    apenasGerente: true,
    mensagemForbidden: 'Só gerentes podem alterar essa configuração',
  });
  if ('resposta' in auth) return auth.resposta;

  try {
    const body = await lerJsonRequisicao(request);
    const dados = validar(schemaAntecedencia, body);
    const profissionalId = dados.profissionalId ?? (await obterProfissionalPadrao());
    const antecedenciaMinimaHoras = await atualizarAntecedenciaMinima(
      profissionalId,
      dados.antecedenciaMinimaHoras,
    );
    return Response.json({ profissionalId, antecedenciaMinimaHoras });
  } catch (error) {
    return tratarErroApi(error);
  }
}
