jest.mock('@/infra/whatsapp', () => ({
  enviarMensagemTexto: jest.fn().mockResolvedValue({ messages: [{ id: 'mock-notif' }] }),
}));

import { pool } from '@/infra/database';
import { enviarMensagemTexto } from '@/infra/whatsapp';
import {
  assumirAtendimento,
  buscarAtendimentoAbertoPorTelefone,
  buscarAtendimentoPorId,
  encerrarAtendimento,
  iniciarAtendimento,
  listarAtendimentos,
  listarMensagens,
  registrarMensagem,
} from '@/models/atendimento';
import { criarUsuarioAdmin } from '@/models/usuarioAdmin';

const mockEnviarTexto = enviarMensagemTexto as jest.Mock;

describe('models/atendimento (integração)', () => {
  const TELEFONE_CLIENTE = '5511900000601';
  const TELEFONE_NOTIF = '5511900000602';
  let clienteId: number;
  let funcionarioId: number;

  beforeAll(async () => {
    clienteId = (
      await pool.query(
        `INSERT INTO clientes (telefone, nome)
         VALUES ($1, 'Cliente Atendimento Jest') RETURNING id`,
        [TELEFONE_CLIENTE],
      )
    ).rows[0].id;

    const func = await criarUsuarioAdmin(
      `jest-atend-${Date.now()}@teste.local`,
      'senhaSegura123',
      TELEFONE_NOTIF,
      'funcionario',
    );
    funcionarioId = func.id;
  });

  beforeEach(async () => {
    mockEnviarTexto.mockReset().mockResolvedValue({ messages: [{ id: 'mock-notif' }] });
    await pool.query(
      `DELETE FROM mensagens_atendimento
       WHERE conversa_atendimento_id IN (
         SELECT id FROM conversas_atendimento WHERE cliente_id = $1
       )`,
      [clienteId],
    );
    await pool.query(`DELETE FROM conversas_atendimento WHERE cliente_id = $1`, [clienteId]);
  });

  afterAll(async () => {
    await pool.query(
      `DELETE FROM mensagens_atendimento
       WHERE conversa_atendimento_id IN (
         SELECT id FROM conversas_atendimento WHERE cliente_id = $1
       )`,
      [clienteId],
    );
    await pool.query(`DELETE FROM conversas_atendimento WHERE cliente_id = $1`, [clienteId]);
    await pool.query(`DELETE FROM usuarios_admin WHERE id = $1`, [funcionarioId]);
    await pool.query(`DELETE FROM clientes WHERE id = $1`, [clienteId]);
    await pool.end();
  });

  it('inicia atendimento de forma idempotente e não falha se a notificação WhatsApp der erro', async () => {
    mockEnviarTexto.mockRejectedValueOnce(new Error('WhatsApp fora do ar'));

    const primeiro = await iniciarAtendimento(clienteId);
    expect(primeiro.status).toBe('aguardando_humano');
    expect(mockEnviarTexto).toHaveBeenCalledWith(
      TELEFONE_NOTIF,
      expect.stringContaining('Cliente Atendimento Jest'),
    );

    // segunda chamada para o mesmo cliente retorna o mesmo atendimento sem criar duplicado
    mockEnviarTexto.mockClear();
    const segundo = await iniciarAtendimento(clienteId);
    expect(segundo.id).toBe(primeiro.id);
    expect(mockEnviarTexto).not.toHaveBeenCalled();

    const aberto = await buscarAtendimentoAbertoPorTelefone(TELEFONE_CLIENTE);
    expect(aberto?.id).toBe(primeiro.id);
  });

  it('executa ciclo assumir -> registrar mensagens -> encerrar e bloqueia ações após encerramento', async () => {
    const atendimento = await iniciarAtendimento(clienteId);

    const assumido = await assumirAtendimento(atendimento.id, funcionarioId);
    expect(assumido.status).toBe('humano_ativo');
    expect(assumido.funcionario_id).toBe(funcionarioId);

    await registrarMensagem(atendimento.id, 'cliente', 'Oi, preciso de ajuda');
    await registrarMensagem(atendimento.id, 'funcionario', 'Claro, em que posso ajudar?');

    const mensagens = await listarMensagens(atendimento.id);
    expect(mensagens.map((m) => ({ remetente: m.remetente, texto: m.texto }))).toEqual([
      { remetente: 'cliente', texto: 'Oi, preciso de ajuda' },
      { remetente: 'funcionario', texto: 'Claro, em que posso ajudar?' },
    ]);

    const encerrado = await encerrarAtendimento(atendimento.id);
    expect(encerrado.status).toBe('encerrado');
    expect(await buscarAtendimentoAbertoPorTelefone(TELEFONE_CLIENTE)).toBeNull();

    await expect(assumirAtendimento(atendimento.id, funcionarioId)).rejects.toMatchObject({
      message: expect.stringContaining('já foi encerrado'),
    });
    await expect(encerrarAtendimento(atendimento.id)).rejects.toMatchObject({
      message: expect.stringContaining('já está encerrado'),
    });
  });

  it('valida status na listagem e retorna 404 para atendimento inexistente', async () => {
    await iniciarAtendimento(clienteId);

    const aguardando = await listarAtendimentos({ status: 'aguardando_humano' });
    expect(aguardando.some((a) => a.cliente_id === clienteId)).toBe(true);

    await expect(listarAtendimentos({ status: 'invalido' })).rejects.toMatchObject({
      name: 'AppError',
      message: 'Status inválido',
    });

    await expect(buscarAtendimentoPorId(999999999)).rejects.toMatchObject({
      statusCode: 404,
      message: expect.stringContaining('não encontrado'),
    });
  });

  it('encerramento concorrente só permite uma conclusão e rejeita a segunda', async () => {
    const atendimento = await iniciarAtendimento(clienteId);

    const resultados = await Promise.allSettled([
      encerrarAtendimento(atendimento.id),
      encerrarAtendimento(atendimento.id),
    ]);

    const sucessos = resultados.filter((r) => r.status === 'fulfilled');
    const falhas = resultados.filter((r) => r.status === 'rejected');

    expect(sucessos).toHaveLength(1);
    expect(falhas).toHaveLength(1);
  });
});
