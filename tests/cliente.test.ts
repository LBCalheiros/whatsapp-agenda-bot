import { pool } from '@/infra/database';
import {
  atualizarNomeCliente,
  buscarOuCriarClienteManual,
  buscarOuCriarClientePorTelefone,
} from '@/models/cliente';

describe('models/cliente (integração)', () => {
  const TELEFONES = [
    '5511900000701',
    '551190000701',
    '5511900000702',
    '551190000702',
    '5511900000703',
    '551190000703',
  ];

  afterEach(async () => {
    await pool.query(`DELETE FROM clientes WHERE telefone = ANY($1::text[])`, [TELEFONES]);
  });

  afterAll(async () => {
    await pool.query(`DELETE FROM clientes WHERE telefone = ANY($1::text[])`, [TELEFONES]);
    await pool.end();
  });

  it('cria cliente novo, reusa em chamadas concorrentes e prioriza match exato sobre variante do 9º dígito', async () => {
    const resultados = await Promise.all([
      buscarOuCriarClientePorTelefone('5511900000701'),
      buscarOuCriarClientePorTelefone('5511900000701'),
      buscarOuCriarClientePorTelefone('5511900000701'),
    ]);

    const ids = new Set(resultados.map((c) => c.id));
    expect(ids.size).toBe(1);

    // quando existem ambas as grafias legadas no banco, busca prioriza o número exato
    await pool.query(`INSERT INTO clientes (telefone) VALUES ('551190000702'), ('5511900000702')`);
    const semNove = await buscarOuCriarClientePorTelefone('551190000702');
    const comNove = await buscarOuCriarClientePorTelefone('5511900000702');

    expect(semNove.telefone).toBe('551190000702');
    expect(comNove.telefone).toBe('5511900000702');
    expect(semNove.id).not.toBe(comNove.id);
  });

  it('preenche nome no agendamento manual quando cliente existente tinha nome nulo, mas nunca sobrescreve nome existente', async () => {
    const semNome = await buscarOuCriarClientePorTelefone('5511900000703');
    expect(semNome.nome).toBeNull();

    const preenchido = await buscarOuCriarClienteManual('(11) 90000-0703', '  Ana Jest  ');
    expect(preenchido.id).toBe(semNome.id);
    expect(preenchido.nome).toBe('Ana Jest');

    const preservado = await buscarOuCriarClienteManual('5511900000703', 'Outro Nome');
    expect(preservado.id).toBe(semNome.id);
    expect(preservado.nome).toBe('Ana Jest');
  });

  it('atualiza nome do cliente e retorna 404 para ID inexistente', async () => {
    const cliente = await buscarOuCriarClientePorTelefone('5511900000701');
    const atualizado = await atualizarNomeCliente(cliente.id, 'Carlos Jest');
    expect(atualizado.nome).toBe('Carlos Jest');

    await expect(atualizarNomeCliente(999999999, 'Ninguém')).rejects.toMatchObject({
      statusCode: 404,
      message: expect.stringContaining('Cliente não encontrado'),
    });
  });
});
