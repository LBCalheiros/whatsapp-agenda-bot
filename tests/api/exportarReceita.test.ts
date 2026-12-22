jest.mock('@/infra/autenticacaoMiddleware', () => ({
  obterSessaoAtual: jest.fn(),
}));

jest.mock('@/models/agendamento', () => ({
  listarAgendamentosParaPlanilha: jest.fn(),
}));

import { obterSessaoAtual } from '@/infra/autenticacaoMiddleware';
import { listarAgendamentosParaPlanilha } from '@/models/agendamento';
import { GET } from '@/app/api/agendamentos/receita/exportar/route';

const mockSessao = obterSessaoAtual as jest.Mock;
const mockListar = listarAgendamentosParaPlanilha as jest.Mock;

describe('GET /api/agendamentos/receita/exportar', () => {
  const sessaoGerente = { usuarioId: 1, role: 'gerente', profissionalId: null, versaoToken: 0 };
  const sessaoFuncionario = {
    usuarioId: 2,
    role: 'funcionario',
    profissionalId: 5,
    versaoToken: 0,
  };

  beforeEach(() => {
    mockSessao.mockReset();
    mockListar.mockReset();
    mockListar.mockResolvedValue([]);
  });

  it('retorna 401 sem sessão autenticada', async () => {
    mockSessao.mockResolvedValue(null);

    const res = await GET(new Request('http://localhost/api/agendamentos/receita/exportar'));
    expect(res.status).toBe(401);
    expect(mockListar).not.toHaveBeenCalled();
  });

  it('retorna 403 para funcionário', async () => {
    mockSessao.mockResolvedValue(sessaoFuncionario);

    const res = await GET(new Request('http://localhost/api/agendamentos/receita/exportar'));
    expect(res.status).toBe(403);
    expect(mockListar).not.toHaveBeenCalled();
  });

  it('retorna 400 para datas inválidas, incompletas ou invertidas', async () => {
    mockSessao.mockResolvedValue(sessaoGerente);

    const r1 = await GET(
      new Request('http://localhost/api/agendamentos/receita/exportar?dataInicio=2026-05-01'),
    );
    expect(r1.status).toBe(400);

    const r2 = await GET(
      new Request('http://localhost/api/agendamentos/receita/exportar?dataFim=2026-05-01'),
    );
    expect(r2.status).toBe(400);

    const r3 = await GET(
      new Request(
        'http://localhost/api/agendamentos/receita/exportar?dataInicio=10-05-2026&dataFim=2026-05-12',
      ),
    );
    expect(r3.status).toBe(400);

    const r4 = await GET(
      new Request(
        'http://localhost/api/agendamentos/receita/exportar?dataInicio=2026-02-31&dataFim=2026-03-01',
      ),
    );
    expect(r4.status).toBe(400);

    const r5 = await GET(
      new Request(
        'http://localhost/api/agendamentos/receita/exportar?dataInicio=2026-05-20&dataFim=2026-05-10',
      ),
    );
    expect(r5.status).toBe(400);

    expect(mockListar).not.toHaveBeenCalled();
  });

  it('retorna .xlsx completo sem filtro de datas para gerente', async () => {
    mockSessao.mockResolvedValue(sessaoGerente);

    const res = await GET(new Request('http://localhost/api/agendamentos/receita/exportar'));
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toBe(
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    expect(res.headers.get('Content-Disposition')).toBe(
      'attachment; filename="receita-agendamentos-completo.xlsx"',
    );
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(mockListar).toHaveBeenCalledWith({ dataInicio: undefined, dataFim: undefined });

    const bytes = Buffer.from(await res.arrayBuffer());
    expect(bytes.readUInt32LE(0)).toBe(0x04034b50);
  });

  it('retorna .xlsx filtrado por intervalo e por dia único para gerente', async () => {
    mockSessao.mockResolvedValue(sessaoGerente);
    mockListar.mockResolvedValue([
      {
        id: 7,
        data_hora: '2026-05-10T15:00:00.000Z',
        status: 'completo',
        duracao_minutos: 30,
        intervalo_minutos: 5,
        preco: '90.00',
        meio_pagamento: 'pix',
        lembrete_enviado: true,
        observacoes: 'Tudo certo',
        criado_em: '2026-05-09T12:00:00.000Z',
        cliente_nome: 'João',
        cliente_telefone: '5511999990000',
        profissional_id: 1,
        profissional_nome: 'Maria',
        servico_id: 2,
        servico_nome: 'Corte',
      },
    ]);

    const resIntervalo = await GET(
      new Request(
        'http://localhost/api/agendamentos/receita/exportar?dataInicio=2026-05-01&dataFim=2026-05-31',
      ),
    );
    expect(resIntervalo.status).toBe(200);
    expect(resIntervalo.headers.get('Content-Disposition')).toBe(
      'attachment; filename="receita-agendamentos-2026-05-01_a_2026-05-31.xlsx"',
    );
    expect(mockListar).toHaveBeenCalledTimes(1);
    const argsIntervalo = mockListar.mock.calls[0][0];
    expect(argsIntervalo.dataInicio).toBeInstanceOf(Date);
    expect(argsIntervalo.dataFim).toBeInstanceOf(Date);

    const bytesIntervalo = Buffer.from(await resIntervalo.arrayBuffer());
    expect(bytesIntervalo.readUInt32LE(0)).toBe(0x04034b50);

    const resDia = await GET(
      new Request(
        'http://localhost/api/agendamentos/receita/exportar?dataInicio=2026-05-10&dataFim=2026-05-10',
      ),
    );
    expect(resDia.status).toBe(200);
    expect(resDia.headers.get('Content-Disposition')).toBe(
      'attachment; filename="receita-agendamentos-2026-05-10.xlsx"',
    );
  });
});
