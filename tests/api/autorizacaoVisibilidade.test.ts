jest.mock('@/infra/autenticacaoMiddleware', () => ({
  obterSessaoAtual: jest.fn(),
}));

import { pool } from '@/infra/database';
import { obterSessaoAtual } from '@/infra/autenticacaoMiddleware';
import { GET as getReceita } from '@/app/api/agendamentos/receita/route';
import { GET as getAgendamentos } from '@/app/api/agendamentos/route';
import { PATCH as patchReagendar } from '@/app/api/agendamentos/[id]/reagendar/route';
import { GET as getAntigos, DELETE as deleteAntigos } from '@/app/api/agendamentos/antigos/route';
import { GET as getDashboard } from '@/app/api/dashboard/route';
import { PUT as putConfiguracoes } from '@/app/api/configuracoes/route';
import {
  GET as getFuncionario,
  DELETE as deleteFuncionario,
} from '@/app/api/funcionarios/[id]/route';
import { GET as getFuncionarios, POST as postFuncionario } from '@/app/api/funcionarios/route';
import { POST as postServico } from '@/app/api/servicos/route';
import { POST as postProfissional } from '@/app/api/profissionais/route';
import { PUT as putDispConfig } from '@/app/api/disponibilidade/configuracoes/route';

const mockSessao = obterSessaoAtual as jest.Mock;

describe('app/api: autorização por papel e visibilidade de preço (integração)', () => {
  let profissionalId: number;
  let servicoId: number;
  let clienteId: number;
  let agendamentoId: number;
  let funcionarioId: number;
  let outroFuncionarioId: number;

  const sessaoGerente = { usuarioId: 1, role: 'gerente', profissionalId: null, versaoToken: 0 };
  let sessaoFuncionario: {
    usuarioId: number;
    role: string;
    profissionalId: number;
    versaoToken: number;
  };

  beforeAll(async () => {
    profissionalId = (
      await pool.query(
        `INSERT INTO profissionais (nome, ativo) VALUES ('Prof Auth API Jest', true) RETURNING id`,
      )
    ).rows[0].id;

    servicoId = (
      await pool.query(
        `INSERT INTO servicos (nome, duracao_minutos, preco, ativo)
         VALUES ('Serviço Auth API Jest', 30, 95, true) RETURNING id`,
      )
    ).rows[0].id;

    clienteId = (
      await pool.query(
        `INSERT INTO clientes (telefone, nome)
         VALUES ('5511900000501', 'Cliente Auth API Jest') RETURNING id`,
      )
    ).rows[0].id;

    // horário próximo no futuro para entrar nos próximos 5 agendamentos do dashboard
    agendamentoId = (
      await pool.query(
        `INSERT INTO agendamentos
         (cliente_id, profissional_id, servico_id, data_hora, status, duracao_minutos, preco)
         VALUES ($1, $2, $3, now() + interval '30 minutes', 'agendado', 30, 95) RETURNING id`,
        [clienteId, profissionalId, servicoId],
      )
    ).rows[0].id;

    funcionarioId = (
      await pool.query(
        `INSERT INTO usuarios_admin (email, senha_hash, role, profissional_id)
         VALUES ($1, 'salt:hash', 'funcionario', $2) RETURNING id`,
        [`jest-api-func1-${Date.now()}@teste.local`, profissionalId],
      )
    ).rows[0].id;

    outroFuncionarioId = (
      await pool.query(
        `INSERT INTO usuarios_admin (email, senha_hash, role, profissional_id)
         VALUES ($1, 'salt:hash', 'funcionario', $2) RETURNING id`,
        [`jest-api-func2-${Date.now()}@teste.local`, profissionalId],
      )
    ).rows[0].id;

    sessaoFuncionario = {
      usuarioId: funcionarioId,
      role: 'funcionario',
      profissionalId,
      versaoToken: 0,
    };
  });

  beforeEach(() => {
    mockSessao.mockReset();
  });

  afterAll(async () => {
    await pool.query(`DELETE FROM usuarios_admin WHERE id = ANY($1::int[])`, [
      [funcionarioId, outroFuncionarioId],
    ]);
    await pool.query(`DELETE FROM agendamentos WHERE id = $1`, [agendamentoId]);
    await pool.query(`DELETE FROM clientes WHERE id = $1`, [clienteId]);
    await pool.query(`DELETE FROM servicos WHERE id = $1`, [servicoId]);
    await pool.query(`DELETE FROM profissionais WHERE id = $1`, [profissionalId]);
    await pool.end();
  });

  it('bloqueia acesso sem sessão (401) e acesso de funcionário (403) em rotas exclusivas de gerente', async () => {
    const chamadas = [
      () => getReceita(new Request('http://localhost/api/agendamentos/receita')),
      () =>
        patchReagendar(
          new Request(`http://localhost/api/agendamentos/${agendamentoId}/reagendar`, {
            method: 'PATCH',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ novaDataHora: new Date(Date.now() + 7200_000).toISOString() }),
          }),
          { params: Promise.resolve({ id: String(agendamentoId) }) },
        ),
      () => getAntigos(),
      () => deleteAntigos(),
      () =>
        putConfiguracoes(
          new Request('http://localhost/api/configuracoes', {
            method: 'PUT',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ nome: 'Teste' }),
          }),
        ),
      () =>
        deleteFuncionario(
          new Request(`http://localhost/api/funcionarios/${outroFuncionarioId}`, {
            method: 'DELETE',
          }),
          { params: Promise.resolve({ id: String(outroFuncionarioId) }) },
        ),
      () => getFuncionarios(),
      () =>
        postFuncionario(
          new Request('http://localhost/api/funcionarios', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ email: 'novo@teste.local', senha: 'senhaSegura123' }),
          }),
        ),
      () =>
        postServico(
          new Request('http://localhost/api/servicos', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ nome: 'Novo Servico', duracaoMinutos: 30 }),
          }),
        ),
      () =>
        postProfissional(
          new Request('http://localhost/api/profissionais', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ nome: 'Novo Profissional' }),
          }),
        ),
      () =>
        putDispConfig(
          new Request('http://localhost/api/disponibilidade/configuracoes', {
            method: 'PUT',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ antecedenciaMinimaHoras: 2 }),
          }),
        ),
    ];

    mockSessao.mockResolvedValue(null);
    for (const chamar of chamadas) {
      const res = await chamar();
      expect(res.status).toBe(401);
    }

    mockSessao.mockResolvedValue(sessaoFuncionario);
    for (const chamar of chamadas) {
      const res = await chamar();
      expect(res.status).toBe(403);
    }
  });

  it('permite que gerente acesse receita e prévia de agendamentos antigos (200)', async () => {
    mockSessao.mockResolvedValue(sessaoGerente);

    const resReceita = await getReceita(new Request('http://localhost/api/agendamentos/receita'));
    expect(resReceita.status).toBe(200);
    const receita = await resReceita.json();
    expect(typeof receita.totalGeral).toBe('number');

    const resAntigos = await getAntigos();
    expect(resAntigos.status).toBe(200);
    const antigos = await resAntigos.json();
    expect(typeof antigos.total).toBe('number');
  });

  it('oculta preco para funcionário e exibe para gerente em GET /api/agendamentos e GET /api/dashboard', async () => {
    // 1) Funcionário
    mockSessao.mockResolvedValue(sessaoFuncionario);

    const resAgFunc = await getAgendamentos(
      new Request(`http://localhost/api/agendamentos?profissionalId=${profissionalId}`),
    );
    expect(resAgFunc.status).toBe(200);
    const listaFunc = (await resAgFunc.json()) as Record<string, unknown>[];
    expect(listaFunc.length).toBeGreaterThan(0);
    expect(listaFunc.every((item) => !('preco' in item))).toBe(true);

    const resDashFunc = await getDashboard();
    expect(resDashFunc.status).toBe(200);
    const dashFunc = (await resDashFunc.json()) as {
      proximosAgendamentos: Record<string, unknown>[];
    };
    expect(dashFunc.proximosAgendamentos.length).toBeGreaterThan(0);
    expect(dashFunc.proximosAgendamentos.every((item) => !('preco' in item))).toBe(true);

    // 2) Gerente
    mockSessao.mockResolvedValue(sessaoGerente);

    const resAgGer = await getAgendamentos(
      new Request(`http://localhost/api/agendamentos?profissionalId=${profissionalId}`),
    );
    const listaGer = (await resAgGer.json()) as Record<string, unknown>[];
    const nossoAg = listaGer.find((item) => item.id === agendamentoId);
    expect(Number(nossoAg?.preco)).toBe(95);

    const resDashGer = await getDashboard();
    const dashGer = (await resDashGer.json()) as {
      proximosAgendamentos: Record<string, unknown>[];
    };
    expect(dashGer.proximosAgendamentos.some((item) => 'preco' in item)).toBe(true);
  });

  it('permite funcionário consultar o próprio perfil, mas bloqueia perfil de outro funcionário', async () => {
    mockSessao.mockResolvedValue(sessaoFuncionario);

    const proprio = await getFuncionario(
      new Request(`http://localhost/api/funcionarios/${funcionarioId}`),
      { params: Promise.resolve({ id: String(funcionarioId) }) },
    );
    expect(proprio.status).toBe(200);
    const dadosProprios = await proprio.json();
    expect(dadosProprios.id).toBe(funcionarioId);
    expect('senha_hash' in dadosProprios).toBe(false);

    const outro = await getFuncionario(
      new Request(`http://localhost/api/funcionarios/${outroFuncionarioId}`),
      { params: Promise.resolve({ id: String(outroFuncionarioId) }) },
    );
    expect(outro.status).toBe(403);
  });
});
