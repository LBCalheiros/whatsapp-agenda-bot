jest.mock('@/infra/autenticacaoMiddleware', () => ({
  obterSessaoAtual: jest.fn(),
}));

import { pool } from '@/infra/database';
import { obterSessaoAtual } from '@/infra/autenticacaoMiddleware';
import { GET as getClientes } from '@/app/api/clientes/route';
import {
  DELETE as deleteCliente,
  GET as getClienteDetalhe,
  PATCH as patchCliente,
} from '@/app/api/clientes/[id]/route';

const mockSessao = obterSessaoAtual as jest.Mock;

describe('app/api/clientes (autorização, privacidade e inputs adversariais)', () => {
  let profissionalId: number;
  let servicoId: number;
  let clienteComHistoricoId: number;
  let clienteSemHistoricoId: number;

  const sessaoGerente = { usuarioId: 1, role: 'gerente', profissionalId: null, versaoToken: 0 };
  const sessaoFuncionario = {
    usuarioId: 2,
    role: 'funcionario',
    profissionalId: 1,
    versaoToken: 0,
  };

  beforeAll(async () => {
    profissionalId = (
      await pool.query(
        `INSERT INTO profissionais (nome, ativo) VALUES ('Prof API Clientes Jest', true) RETURNING id`,
      )
    ).rows[0].id;

    servicoId = (
      await pool.query(
        `INSERT INTO servicos (nome, duracao_minutos, preco, ativo)
         VALUES ('Serviço API Clientes Jest', 30, 120, true) RETURNING id`,
      )
    ).rows[0].id;

    clienteComHistoricoId = (
      await pool.query(
        `INSERT INTO clientes (telefone, nome)
         VALUES ('5511900000721', 'Cliente API Com Histórico Jest') RETURNING id`,
      )
    ).rows[0].id;

    clienteSemHistoricoId = (
      await pool.query(
        `INSERT INTO clientes (telefone, nome, aceita_lembretes)
         VALUES ('5511900000722', 'Cliente API Sem Histórico Jest', false) RETURNING id`,
      )
    ).rows[0].id;

    await pool.query(
      `INSERT INTO agendamentos
       (cliente_id, profissional_id, servico_id, data_hora, status, duracao_minutos, preco)
       VALUES ($1, $2, $3, '2026-06-10T18:00:00Z', 'completo', 30, 120)`,
      [clienteComHistoricoId, profissionalId, servicoId],
    );
  });

  beforeEach(() => {
    mockSessao.mockReset();
  });

  afterAll(async () => {
    await pool.query(`DELETE FROM agendamentos WHERE cliente_id = ANY($1::int[])`, [
      [clienteComHistoricoId, clienteSemHistoricoId],
    ]);
    await pool.query(`DELETE FROM clientes WHERE id = ANY($1::int[])`, [
      [clienteComHistoricoId, clienteSemHistoricoId],
    ]);
    await pool.query(`DELETE FROM servicos WHERE id = $1`, [servicoId]);
    await pool.query(`DELETE FROM profissionais WHERE id = $1`, [profissionalId]);
    await pool.end();
  });

  it('retorna 401 quando não há sessão em GET /api/clientes, GET /api/clientes/[id] e PATCH /api/clientes/[id]', async () => {
    mockSessao.mockResolvedValue(null);

    const r1 = await getClientes(new Request('http://localhost/api/clientes'));
    expect(r1.status).toBe(401);

    const r2 = await getClienteDetalhe(
      new Request(`http://localhost/api/clientes/${clienteComHistoricoId}`),
      { params: Promise.resolve({ id: String(clienteComHistoricoId) }) },
    );
    expect(r2.status).toBe(401);

    const r3 = await patchCliente(
      new Request(`http://localhost/api/clientes/${clienteComHistoricoId}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ nome: 'Teste' }),
      }),
      { params: Promise.resolve({ id: String(clienteComHistoricoId) }) },
    );
    expect(r3.status).toBe(401);
  });

  it('entrega totalGasto e preco apenas ao gerente e oculta completamente para funcionário', async () => {
    mockSessao.mockResolvedValue(sessaoGerente);
    const resGerenteLista = await getClientes(
      new Request('http://localhost/api/clientes?busca=5511900000721'),
    );
    expect(resGerenteLista.status).toBe(200);
    const bodyGerenteLista = await resGerenteLista.json();
    expect(bodyGerenteLista.clientes).toHaveLength(1);
    expect(bodyGerenteLista.clientes[0].totalGasto).toBe(120);

    const resGerenteDetalhe = await getClienteDetalhe(
      new Request(`http://localhost/api/clientes/${clienteComHistoricoId}`),
      { params: Promise.resolve({ id: String(clienteComHistoricoId) }) },
    );
    expect(resGerenteDetalhe.status).toBe(200);
    const bodyGerenteDetalhe = await resGerenteDetalhe.json();
    expect(bodyGerenteDetalhe.totalGasto).toBe(120);
    expect(bodyGerenteDetalhe.agendamentosRecentes[0].preco).toBeDefined();

    // Funcionário: nenhum campo de gasto ou preço pode vazar
    mockSessao.mockResolvedValue(sessaoFuncionario);
    const resFuncLista = await getClientes(
      new Request('http://localhost/api/clientes?busca=5511900000721'),
    );
    expect(resFuncLista.status).toBe(200);
    const bodyFuncLista = await resFuncLista.json();
    expect(bodyFuncLista.clientes[0]).not.toHaveProperty('totalGasto');

    const resFuncDetalhe = await getClienteDetalhe(
      new Request(`http://localhost/api/clientes/${clienteComHistoricoId}`),
      { params: Promise.resolve({ id: String(clienteComHistoricoId) }) },
    );
    expect(resFuncDetalhe.status).toBe(200);
    const bodyFuncDetalhe = await resFuncDetalhe.json();
    expect(bodyFuncDetalhe).not.toHaveProperty('totalGasto');
    expect(bodyFuncDetalhe.agendamentosRecentes[0]).not.toHaveProperty('preco');
  });

  it('rejeita parâmetros inválidos e entradas adversariais com 400 ou 404', async () => {
    mockSessao.mockResolvedValue(sessaoGerente);

    // Ordenação inválida / tentativa de SQL injection no parâmetro ordenar
    const resOrdemInvalida = await getClientes(
      new Request('http://localhost/api/clientes?ordenar=nome;DROP%20TABLE%20clientes'),
    );
    expect(resOrdemInvalida.status).toBe(400);

    // aceitaLembretes inválido
    const resLembreteInvalido = await getClientes(
      new Request('http://localhost/api/clientes?aceitaLembretes=talvez'),
    );
    expect(resLembreteInvalido.status).toBe(400);

    // busca > 100 caracteres
    const resBuscaLonga = await getClientes(
      new Request(`http://localhost/api/clientes?busca=${'a'.repeat(101)}`),
    );
    expect(resBuscaLonga.status).toBe(400);

    // IDs inválidos no GET detalhe
    for (const idInvalido of ['abc', '-5', '0', '999999999999999']) {
      const resId = await getClienteDetalhe(
        new Request(`http://localhost/api/clientes/${idInvalido}`),
        { params: Promise.resolve({ id: idInvalido }) },
      );
      expect(resId.status).toBe(400);
    }

    // ID inexistente -> 404
    const res404 = await getClienteDetalhe(new Request('http://localhost/api/clientes/999999999'), {
      params: Promise.resolve({ id: '999999999' }),
    });
    expect(res404.status).toBe(404);

    // PATCH com nome vazio, nome > 100 caracteres e JSON malformado
    const resPatchVazio = await patchCliente(
      new Request(`http://localhost/api/clientes/${clienteSemHistoricoId}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ nome: '   ' }),
      }),
      { params: Promise.resolve({ id: String(clienteSemHistoricoId) }) },
    );
    expect(resPatchVazio.status).toBe(400);

    const resPatchLongo = await patchCliente(
      new Request(`http://localhost/api/clientes/${clienteSemHistoricoId}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ nome: 'X'.repeat(101) }),
      }),
      { params: Promise.resolve({ id: String(clienteSemHistoricoId) }) },
    );
    expect(resPatchLongo.status).toBe(400);

    const resPatchJsonInvalido = await patchCliente(
      new Request(`http://localhost/api/clientes/${clienteSemHistoricoId}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: '{nome:',
      }),
      { params: Promise.resolve({ id: String(clienteSemHistoricoId) }) },
    );
    expect(resPatchJsonInvalido.status).toBe(400);

    // PATCH válido persiste e marca nome_editado_manualmente
    const resPatchOk = await patchCliente(
      new Request(`http://localhost/api/clientes/${clienteSemHistoricoId}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ nome: 'Nome Editado API Jest' }),
      }),
      { params: Promise.resolve({ id: String(clienteSemHistoricoId) }) },
    );
    expect(resPatchOk.status).toBe(200);
    const atualizado = await resPatchOk.json();
    expect(atualizado.nome).toBe('Nome Editado API Jest');
    expect(atualizado.nome_editado_manualmente).toBe(true);
  });

  it('DELETE /api/clientes/[id] exige gerente, valida IDs adversariais, exclui dados (LGPD) e retorna 404 após exclusão', async () => {
    const alvoId = (
      await pool.query<{ id: number }>(
        `INSERT INTO clientes (telefone, nome)
         VALUES ('5511900000723', 'Cliente Delete LGPD API Jest') RETURNING id`,
      )
    ).rows[0].id;

    await pool.query(
      `INSERT INTO agendamentos
       (cliente_id, profissional_id, servico_id, data_hora, status, duracao_minutos, preco)
       VALUES ($1, $2, $3, '2026-06-15T18:00:00Z', 'agendado', 30, 120)`,
      [alvoId, profissionalId, servicoId],
    );
    await pool.query(
      `INSERT INTO conversas_atendimento (cliente_id, status) VALUES ($1, 'aguardando_humano')`,
      [alvoId],
    );
    await pool.query(`INSERT INTO conversas (telefone, estado) VALUES ('5511900000723', 'menu')`);

    try {
      // Sem sessão -> 401
      mockSessao.mockResolvedValue(null);
      const r401 = await deleteCliente(new Request(`http://localhost/api/clientes/${alvoId}`), {
        params: Promise.resolve({ id: String(alvoId) }),
      });
      expect(r401.status).toBe(401);

      // Funcionário -> 403 e cliente continua intacto
      mockSessao.mockResolvedValue(sessaoFuncionario);
      const r403 = await deleteCliente(new Request(`http://localhost/api/clientes/${alvoId}`), {
        params: Promise.resolve({ id: String(alvoId) }),
      });
      expect(r403.status).toBe(403);
      expect(
        (await pool.query(`SELECT id FROM clientes WHERE id = $1`, [alvoId])).rows,
      ).toHaveLength(1);

      // Gerente com IDs adversariais -> 400
      mockSessao.mockResolvedValue(sessaoGerente);
      for (const idInvalido of ['abc', '-1', '0', '999999999999999', '1;DROP TABLE clientes']) {
        const r400 = await deleteCliente(
          new Request(`http://localhost/api/clientes/${encodeURIComponent(idInvalido)}`),
          { params: Promise.resolve({ id: idInvalido }) },
        );
        expect(r400.status).toBe(400);
      }

      // Gerente com ID inexistente -> 404
      const r404 = await deleteCliente(new Request('http://localhost/api/clientes/999999999'), {
        params: Promise.resolve({ id: '999999999' }),
      });
      expect(r404.status).toBe(404);

      // Gerente exclui -> 200 com contagens
      const r200 = await deleteCliente(new Request(`http://localhost/api/clientes/${alvoId}`), {
        params: Promise.resolve({ id: String(alvoId) }),
      });
      expect(r200.status).toBe(200);
      const body = await r200.json();
      expect(body).toEqual({
        clienteId: alvoId,
        agendamentosRemovidos: 1,
        atendimentosRemovidos: 1,
        conversasBotRemovidas: 1,
      });

      // GET e segundo DELETE após exclusão -> 404
      const rGetApos = await getClienteDetalhe(
        new Request(`http://localhost/api/clientes/${alvoId}`),
        { params: Promise.resolve({ id: String(alvoId) }) },
      );
      expect(rGetApos.status).toBe(404);

      const rDeleteApos = await deleteCliente(
        new Request(`http://localhost/api/clientes/${alvoId}`),
        { params: Promise.resolve({ id: String(alvoId) }) },
      );
      expect(rDeleteApos.status).toBe(404);
    } finally {
      await pool.query(`DELETE FROM conversas WHERE telefone = '5511900000723'`);
      await pool.query(`DELETE FROM clientes WHERE id = $1`, [alvoId]);
    }
  });
});
