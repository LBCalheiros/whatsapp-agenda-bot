jest.mock('@/infra/autenticacaoMiddleware', () => ({
  obterSessaoAtual: jest.fn(),
}));

import { obterSessaoAtual } from '@/infra/autenticacaoMiddleware';
import { AppError } from '@/infra/errors';
import { exigirSessao, MAX_INT4, tratarErroApi } from '@/infra/http';
import { logger } from '@/infra/logger';

const mockSessao = obterSessaoAtual as jest.Mock;

describe('infra/http', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('exporta MAX_INT4 igual ao limite de integer do PostgreSQL (2^31 - 1)', () => {
    expect(MAX_INT4).toBe(2_147_483_647);
  });

  it('exigirSessao retorna 401 com mensagem clara quando não há sessão autenticada', async () => {
    mockSessao.mockResolvedValue(null);

    const resultado = await exigirSessao();
    expect('resposta' in resultado).toBe(true);
    if ('resposta' in resultado) {
      expect(resultado.resposta.status).toBe(401);
      expect(await resultado.resposta.json()).toEqual({ error: 'Não autenticado' });
    }
  });

  it('exigirSessao retorna 403 para funcionário quando apenasGerente=true', async () => {
    mockSessao.mockResolvedValue({
      usuarioId: 10,
      role: 'funcionario',
      profissionalId: 2,
      versaoToken: 1,
    });

    const resultado = await exigirSessao({
      apenasGerente: true,
      mensagemForbidden: 'Só gerentes podem editar serviços',
    });
    expect('resposta' in resultado).toBe(true);
    if ('resposta' in resultado) {
      expect(resultado.resposta.status).toBe(403);
      expect(await resultado.resposta.json()).toEqual({
        error: 'Só gerentes podem editar serviços',
      });
    }
  });

  it('exigirSessao retorna a sessão quando autenticado e autorizado', async () => {
    const sessaoEsperada = {
      usuarioId: 1,
      role: 'gerente',
      profissionalId: null,
      versaoToken: 3,
    };
    mockSessao.mockResolvedValue(sessaoEsperada);

    const resultado = await exigirSessao({ apenasGerente: true });
    expect('sessao' in resultado).toBe(true);
    if ('sessao' in resultado) {
      expect(resultado.sessao).toEqual(sessaoEsperada);
    }
  });

  it('tratarErroApi traduz AppError preservando statusCode e mensagem sem logar erro 500', async () => {
    const spyErro = jest.spyOn(logger, 'error').mockImplementation(() => logger);
    try {
      const resposta = tratarErroApi(new AppError('Conflito de horário', 409));
      expect(resposta.status).toBe(409);
      expect(await resposta.json()).toEqual({ error: 'Conflito de horário' });
      expect(spyErro).not.toHaveBeenCalled();
    } finally {
      spyErro.mockRestore();
    }
  });

  it('tratarErroApi loga erro inesperado e devolve 500 genérico sem vazar detalhes internos', async () => {
    const spyErro = jest.spyOn(logger, 'error').mockImplementation(() => logger);
    try {
      const resposta = tratarErroApi(
        new Error('detalhe sensível de SQL'),
        'Falha ao consultar tabela',
      );
      expect(resposta.status).toBe(500);
      expect(await resposta.json()).toEqual({ error: 'Erro interno' });
      expect(spyErro).toHaveBeenCalledWith(
        expect.objectContaining({ error: expect.any(Error) }),
        'Falha ao consultar tabela',
      );
    } finally {
      spyErro.mockRestore();
    }
  });
});
