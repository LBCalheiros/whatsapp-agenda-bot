jest.mock('@/infra/autenticacaoMiddleware', () => ({
  obterSessaoAtual: jest.fn(),
}));

jest.mock('@/models/agendamento', () => ({
  marcarComoCompleto: jest.fn(),
}));

import { obterSessaoAtual } from '@/infra/autenticacaoMiddleware';
import { marcarComoCompleto } from '@/models/agendamento';
import { PATCH } from '@/app/api/agendamentos/[id]/concluir/route';

const mockSessao = obterSessaoAtual as jest.Mock;
const mockMarcar = marcarComoCompleto as jest.Mock;

function criarParams(id: string) {
  return { params: Promise.resolve({ id }) };
}

describe('PATCH /api/agendamentos/[id]/concluir', () => {
  const sessaoFuncionario = {
    usuarioId: 2,
    role: 'funcionario',
    profissionalId: 5,
    versaoToken: 0,
  };

  beforeEach(() => {
    mockSessao.mockReset();
    mockMarcar.mockReset();
    mockMarcar.mockResolvedValue({ id: 10, status: 'completo' });
  });

  it('retorna 401 sem sessão autenticada', async () => {
    mockSessao.mockResolvedValue(null);

    const res = await PATCH(
      new Request('http://localhost/api/agendamentos/10/concluir', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ meioPagamento: 'pix' }),
      }),
      criarParams('10'),
    );

    expect(res.status).toBe(401);
    expect(mockMarcar).not.toHaveBeenCalled();
  });

  it('retorna 400 sem body, sem meioPagamento ou com meioPagamento inválido', async () => {
    mockSessao.mockResolvedValue(sessaoFuncionario);

    const semBody = await PATCH(
      new Request('http://localhost/api/agendamentos/10/concluir', { method: 'PATCH' }),
      criarParams('10'),
    );
    expect(semBody.status).toBe(400);

    const vazio = await PATCH(
      new Request('http://localhost/api/agendamentos/10/concluir', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      }),
      criarParams('10'),
    );
    expect(vazio.status).toBe(400);

    const invalido = await PATCH(
      new Request('http://localhost/api/agendamentos/10/concluir', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ meioPagamento: 'boleto' }),
      }),
      criarParams('10'),
    );
    expect(invalido.status).toBe(400);

    expect(mockMarcar).not.toHaveBeenCalled();
  });

  it.each(['pix', 'dinheiro', 'cartao'] as const)(
    'retorna 200 e repassa meioPagamento="%s" para marcarComoCompleto',
    async (meioPagamento) => {
      mockSessao.mockResolvedValue(sessaoFuncionario);

      const res = await PATCH(
        new Request('http://localhost/api/agendamentos/10/concluir', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ meioPagamento }),
        }),
        criarParams('10'),
      );

      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ ok: true });
      expect(mockMarcar).toHaveBeenCalledWith(10, meioPagamento);
    },
  );
});
