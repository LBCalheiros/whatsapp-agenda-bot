import { pool } from '@/infra/database';
import {
  atualizarNomeCliente,
  buscarOuCriarClienteManual,
  buscarOuCriarClientePorTelefone,
  excluirDadosClienteLGPD,
  listarClientesComEstatisticas,
  obterDetalheClienteComEstatisticas,
} from '@/models/cliente';

describe('models/cliente (integração)', () => {
  const TELEFONES = [
    '5511900000701',
    '551190000701',
    '5511900000702',
    '551190000702',
    '5511900000703',
    '551190000703',
    '5511900000711',
    '5511900000712',
    '5511900000713',
    '5511900000714',
    '5511900000715',
  ];

  let profissionalId: number;
  let servicoCorteId: number;
  let servicoBarbaId: number;

  beforeAll(async () => {
    profissionalId = (
      await pool.query(
        `INSERT INTO profissionais (nome, ativo) VALUES ('Prof Cliente Stats Jest', true) RETURNING id`,
      )
    ).rows[0].id;

    servicoBarbaId = (
      await pool.query(
        `INSERT INTO servicos (nome, duracao_minutos, preco, ativo)
         VALUES ('Barba Stats Jest', 30, 40, true) RETURNING id`,
      )
    ).rows[0].id;

    servicoCorteId = (
      await pool.query(
        `INSERT INTO servicos (nome, duracao_minutos, preco, ativo)
         VALUES ('Corte Stats Jest', 30, 60, true) RETURNING id`,
      )
    ).rows[0].id;
  });

  afterEach(async () => {
    await pool.query(`DELETE FROM conversas WHERE telefone = ANY($1::text[])`, [TELEFONES]);
    await pool.query(
      `DELETE FROM historico_agendamentos
       WHERE agendamento_id IN (
         SELECT a.id FROM agendamentos a
         JOIN clientes c ON c.id = a.cliente_id
         WHERE c.telefone = ANY($1::text[])
       )`,
      [TELEFONES],
    );
    await pool.query(
      `DELETE FROM agendamentos
       WHERE cliente_id IN (SELECT id FROM clientes WHERE telefone = ANY($1::text[]))`,
      [TELEFONES],
    );
    await pool.query(`DELETE FROM clientes WHERE telefone = ANY($1::text[])`, [TELEFONES]);
  });

  afterAll(async () => {
    await pool.query(`DELETE FROM servicos WHERE id = ANY($1::int[])`, [
      [servicoBarbaId, servicoCorteId],
    ]);
    await pool.query(`DELETE FROM profissionais WHERE id = $1`, [profissionalId]);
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

  it('calcula estatísticas individuais corretamente para cliente sem agendamentos, só cancelados e histórico misto', async () => {
    const semAgendamentos = await buscarOuCriarClienteManual('5511900000711', 'Sem Histórico Jest');
    const soCancelados = await buscarOuCriarClienteManual('5511900000712', 'Só Cancelado Jest');
    const clienteMisto = await buscarOuCriarClienteManual('5511900000713', 'Cliente Misto Jest');

    await pool.query(`UPDATE clientes SET aceita_lembretes = false WHERE id = $1`, [
      soCancelados.id,
    ]);

    // Apenas cancelado para soCancelados -> não pode dividir por zero
    await pool.query(
      `INSERT INTO agendamentos
       (cliente_id, profissional_id, servico_id, data_hora, status, duracao_minutos, preco)
       VALUES ($1, $2, $3, '2026-06-10T17:00:00Z', 'cancelado', 30, 60)`,
      [soCancelados.id, profissionalId, servicoCorteId],
    );

    // Histórico misto para clienteMisto:
    // 2 completos (Corte 60 + Corte 60 = 120), 1 nao_compareceu (Barba), 1 cancelado (Barba), 1 agendado futuro (Corte)
    // Horários em BRT (America/Sao_Paulo = UTC-3):
    // 17:00Z = 14h BRT (x2), 20:00Z = 17h BRT (x1), futuro 17:00Z = 14h BRT (x1) -> preferido = 14h (3x)
    // Serviço mais escolhido (excluindo cancelado): Corte Stats Jest (3x) vs Barba Stats Jest (1x)
    // Taxa de comparecimento: 2 / (2 + 1) = 67%
    await pool.query(
      `INSERT INTO agendamentos
       (cliente_id, profissional_id, servico_id, data_hora, status, duracao_minutos, preco)
       VALUES
         ($1, $2, $3, '2026-05-01T17:00:00Z', 'completo', 30, 60),
         ($1, $2, $3, '2026-05-08T17:00:00Z', 'completo', 30, 60),
         ($1, $2, $4, '2026-05-15T20:00:00Z', 'nao_compareceu', 30, 40),
         ($1, $2, $4, '2026-05-22T15:00:00Z', 'cancelado', 30, 40),
         ($1, $2, $3, NOW() + interval '3 days', 'agendado', 30, 60)`,
      [clienteMisto.id, profissionalId, servicoCorteId, servicoBarbaId],
    );

    const semReceita = await listarClientesComEstatisticas({
      busca: '551190000071',
      incluirReceita: false,
    });

    expect(semReceita.clientes).toHaveLength(3);

    const itemSem = semReceita.clientes.find((c) => c.id === semAgendamentos.id)!;
    expect(itemSem.totalAgendamentos).toBe(0);
    expect(itemSem.taxaComparecimento).toBeNull();
    expect(itemSem.servicoMaisEscolhido).toBeNull();
    expect(itemSem.horarioPreferido).toBeNull();
    expect('totalGasto' in itemSem).toBe(false);

    const itemCancelado = semReceita.clientes.find((c) => c.id === soCancelados.id)!;
    expect(itemCancelado.totalAgendamentos).toBe(1);
    expect(itemCancelado.cancelados).toBe(1);
    expect(itemCancelado.taxaComparecimento).toBeNull();
    expect(itemCancelado.servicoMaisEscolhido).toBeNull();
    expect(itemCancelado.horarioPreferido).toBeNull();

    const itemMisto = semReceita.clientes.find((c) => c.id === clienteMisto.id)!;
    expect(itemMisto.totalAgendamentos).toBe(5);
    expect(itemMisto.agendamentosAtivos).toBe(1);
    expect(itemMisto.concluidos).toBe(2);
    expect(itemMisto.naoCompareceu).toBe(1);
    expect(itemMisto.cancelados).toBe(1);
    expect(itemMisto.taxaComparecimento).toBe(67);
    expect(itemMisto.servicoMaisEscolhido).toEqual({ nome: 'Corte Stats Jest', total: 3 });
    expect(itemMisto.proximoAgendamento).not.toBeNull();
    expect('totalGasto' in itemMisto).toBe(false);

    const comReceita = await listarClientesComEstatisticas({
      busca: 'Cliente Misto Jest',
      incluirReceita: true,
    });
    expect(comReceita.clientes).toHaveLength(1);
    expect(comReceita.clientes[0].totalGasto).toBe(120);
    expect(comReceita.resumo.totalClientes).toBeGreaterThanOrEqual(3);
  });

  it('desempata serviço por ordem alfabética e horário pelo menor horário em BRT', async () => {
    const empate = await buscarOuCriarClienteManual('5511900000714', 'Empate Stats Jest');

    // 1x Corte às 19:00Z (16h BRT) e 1x Barba às 13:00Z (10h BRT)
    // Empate 1 vs 1 -> 'Barba Stats Jest' vence alfabeticamente e '10h' vence por menor hora
    await pool.query(
      `INSERT INTO agendamentos
       (cliente_id, profissional_id, servico_id, data_hora, status, duracao_minutos, preco)
       VALUES
         ($1, $2, $3, '2026-06-01T19:00:00Z', 'completo', 30, 60),
         ($1, $2, $4, '2026-06-02T13:00:00Z', 'completo', 30, 40)`,
      [empate.id, profissionalId, servicoCorteId, servicoBarbaId],
    );

    const detalhe = await obterDetalheClienteComEstatisticas(empate.id, { incluirReceita: true });
    expect(detalhe.taxaComparecimento).toBe(100);
    expect(detalhe.servicoMaisEscolhido).toEqual({ nome: 'Barba Stats Jest', total: 1 });
    expect(detalhe.horarioPreferido).toBe('10h');
    expect(detalhe.totalGasto).toBe(100);
    expect(detalhe.agendamentosRecentes).toHaveLength(2);
    expect(detalhe.agendamentosRecentes[0].preco).toBeDefined();

    const detalheSemReceita = await obterDetalheClienteComEstatisticas(empate.id, {
      incluirReceita: false,
    });
    expect('totalGasto' in detalheSemReceita).toBe(false);
    expect('preco' in detalheSemReceita.agendamentosRecentes[0]).toBe(false);
  });

  it('resiste a buscas adversariais com curingas LIKE e caracteres SQL, suporta filtros e ordenações, e retorna 404 para ID inexistente', async () => {
    const a = await buscarOuCriarClienteManual('5511900000714', 'Alfa Stats Jest');
    const b = await buscarOuCriarClienteManual('5511900000715', 'Beta 100% Stats Jest');
    await pool.query(`UPDATE clientes SET aceita_lembretes = false WHERE id = $1`, [b.id]);

    // 2 agendamentos para Alfa, 0 para Beta
    await pool.query(
      `INSERT INTO agendamentos
       (cliente_id, profissional_id, servico_id, data_hora, status, duracao_minutos, preco)
       VALUES
         ($1, $2, $3, '2026-06-01T15:00:00Z', 'completo', 30, 60),
         ($1, $2, $3, '2026-06-02T15:00:00Z', 'nao_compareceu', 30, 60)`,
      [a.id, profissionalId, servicoCorteId],
    );

    // '%' literal não deve casar com Alfa (apenas com Beta que contém '100%')
    const buscaPercent = await listarClientesComEstatisticas({ busca: '100%' });
    expect(buscaPercent.clientes.map((c) => c.id)).toEqual([b.id]);

    // SQL injection string não deve vazar nada nem falhar
    const buscaSqli = await listarClientesComEstatisticas({ busca: "' OR 1=1 --" });
    expect(buscaSqli.clientes).toHaveLength(0);

    // Filtro aceitaLembretes
    const semLembretes = await listarClientesComEstatisticas({
      busca: 'Stats Jest',
      aceitaLembretes: false,
    });
    expect(semLembretes.clientes.map((c) => c.id)).toEqual([b.id]);

    // Ordenações
    const porNome = await listarClientesComEstatisticas({
      busca: 'Stats Jest',
      ordenar: 'nome',
    });
    expect(porNome.clientes.map((c) => c.id)).toEqual([a.id, b.id]);

    const porAgendamentos = await listarClientesComEstatisticas({
      busca: 'Stats Jest',
      ordenar: 'agendamentos',
    });
    expect(porAgendamentos.clientes[0].id).toBe(a.id);

    const porComparecimento = await listarClientesComEstatisticas({
      busca: 'Stats Jest',
      ordenar: 'comparecimento',
    });
    expect(porComparecimento.clientes[0].id).toBe(a.id);

    await expect(obterDetalheClienteComEstatisticas(999999999)).rejects.toMatchObject({
      statusCode: 404,
    });
  });

  it('excluirDadosClienteLGPD remove todos os registros do cliente sem afetar terceiros e resiste a duplo clique concorrente', async () => {
    const alvo = await buscarOuCriarClienteManual('5511900000711', 'Cliente LGPD Alvo Jest');
    const terceiro = await buscarOuCriarClienteManual(
      '5511900000712',
      'Cliente LGPD Preservado Jest',
    );

    const agAlvoId = (
      await pool.query<{ id: number }>(
        `INSERT INTO agendamentos
         (cliente_id, profissional_id, servico_id, data_hora, status, duracao_minutos, preco)
         VALUES ($1, $2, $3, '2026-06-10T15:00:00Z', 'completo', 30, 60)
         RETURNING id`,
        [alvo.id, profissionalId, servicoCorteId],
      )
    ).rows[0].id;

    await pool.query(
      `INSERT INTO historico_agendamentos (agendamento_id, status_anterior, status_novo)
       VALUES ($1, 'agendado', 'completo')`,
      [agAlvoId],
    );
    await pool.query(
      `INSERT INTO lembretes_enviados (agendamento_id, tipo, wamid)
       VALUES ($1, 'lembrete_24h', 'wamid-lgpd-alvo')`,
      [agAlvoId],
    );

    const atendAlvoId = (
      await pool.query<{ id: number }>(
        `INSERT INTO conversas_atendimento (cliente_id, agendamento_id, status)
         VALUES ($1, $2, 'encerrado')
         RETURNING id`,
        [alvo.id, agAlvoId],
      )
    ).rows[0].id;

    await pool.query(
      `INSERT INTO mensagens_atendimento (conversa_atendimento_id, remetente, texto)
       VALUES ($1, 'cliente', 'Quero excluir meus dados')`,
      [atendAlvoId],
    );

    await pool.query(
      `INSERT INTO conversas (telefone, estado)
       VALUES ($1, 'menu'), ($2, 'menu')`,
      [alvo.telefone, terceiro.telefone],
    );

    const agTerceiroId = (
      await pool.query<{ id: number }>(
        `INSERT INTO agendamentos
         (cliente_id, profissional_id, servico_id, data_hora, status, duracao_minutos, preco)
         VALUES ($1, $2, $3, '2026-06-11T15:00:00Z', 'agendado', 30, 60)
         RETURNING id`,
        [terceiro.id, profissionalId, servicoCorteId],
      )
    ).rows[0].id;

    // Chamada concorrente simultânea: uma exclui, a outra falha com 404 sem deadlock nem erro 500
    const resultados = await Promise.allSettled([
      excluirDadosClienteLGPD(alvo.id),
      excluirDadosClienteLGPD(alvo.id),
    ]);

    const sucessos = resultados.filter(
      (r): r is PromiseFulfilledResult<Awaited<ReturnType<typeof excluirDadosClienteLGPD>>> =>
        r.status === 'fulfilled',
    );
    const falhas = resultados.filter((r): r is PromiseRejectedResult => r.status === 'rejected');

    expect(sucessos).toHaveLength(1);
    expect(sucessos[0].value).toEqual({
      clienteId: alvo.id,
      agendamentosRemovidos: 1,
      atendimentosRemovidos: 1,
      conversasBotRemovidas: 1,
    });
    expect(falhas).toHaveLength(1);
    expect(falhas[0].reason).toMatchObject({ statusCode: 404 });

    // Verifica que todas as tabelas do cliente alvo ficaram zeradas
    expect(
      (await pool.query(`SELECT id FROM clientes WHERE id = $1`, [alvo.id])).rows,
    ).toHaveLength(0);
    expect(
      (await pool.query(`SELECT id FROM agendamentos WHERE cliente_id = $1`, [alvo.id])).rows,
    ).toHaveLength(0);
    expect(
      (
        await pool.query(`SELECT id FROM historico_agendamentos WHERE agendamento_id = $1`, [
          agAlvoId,
        ])
      ).rows,
    ).toHaveLength(0);
    expect(
      (await pool.query(`SELECT id FROM lembretes_enviados WHERE agendamento_id = $1`, [agAlvoId]))
        .rows,
    ).toHaveLength(0);
    expect(
      (await pool.query(`SELECT id FROM conversas_atendimento WHERE cliente_id = $1`, [alvo.id]))
        .rows,
    ).toHaveLength(0);
    expect(
      (
        await pool.query(
          `SELECT id FROM mensagens_atendimento WHERE conversa_atendimento_id = $1`,
          [atendAlvoId],
        )
      ).rows,
    ).toHaveLength(0);
    expect(
      (await pool.query(`SELECT id FROM conversas WHERE telefone = $1`, [alvo.telefone])).rows,
    ).toHaveLength(0);

    // Verifica que o cliente terceiro e seus registros permaneceram intactos
    expect(
      (await pool.query(`SELECT id FROM clientes WHERE id = $1`, [terceiro.id])).rows,
    ).toHaveLength(1);
    expect(
      (await pool.query(`SELECT id FROM agendamentos WHERE id = $1`, [agTerceiroId])).rows,
    ).toHaveLength(1);
    expect(
      (await pool.query(`SELECT id FROM conversas WHERE telefone = $1`, [terceiro.telefone])).rows,
    ).toHaveLength(1);
  });

  it('excluirDadosClienteLGPD preserva conversa de outro cliente com variante legada do 9º dígito e retorna 404 para ID inexistente', async () => {
    await pool.query(
      `INSERT INTO clientes (telefone, nome)
       VALUES ('551190000701', 'Legado Sem 9'), ('5511900000701', 'Legado Com 9')`,
    );
    const semNove = await buscarOuCriarClientePorTelefone('551190000701');
    const comNove = await buscarOuCriarClientePorTelefone('5511900000701');

    await pool.query(
      `INSERT INTO conversas (telefone, estado)
       VALUES ('551190000701', 'menu'), ('5511900000701', 'menu')`,
    );

    const res = await excluirDadosClienteLGPD(semNove.id);
    expect(res.conversasBotRemovidas).toBe(1);

    expect(
      (await pool.query(`SELECT id FROM conversas WHERE telefone = '551190000701'`)).rows,
    ).toHaveLength(0);
    expect(
      (await pool.query(`SELECT id FROM conversas WHERE telefone = '5511900000701'`)).rows,
    ).toHaveLength(1);
    expect(
      (await pool.query(`SELECT id FROM clientes WHERE id = $1`, [comNove.id])).rows,
    ).toHaveLength(1);

    await expect(excluirDadosClienteLGPD(999999999)).rejects.toMatchObject({ statusCode: 404 });
  });
});
