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

  it('não notifica funcionário desativado (ativo = false) ao iniciar atendimento', async () => {
    const telInativo = '5511900000699';
    const funcInativo = await criarUsuarioAdmin(
      `jest-atend-inativo-${Date.now()}@teste.local`,
      'senhaSegura123',
      telInativo,
      'funcionario',
    );

    try {
      await pool.query(`UPDATE usuarios_admin SET ativo = false WHERE id = $1`, [funcInativo.id]);
      await iniciarAtendimento(clienteId);

      const telefonesNotificados = mockEnviarTexto.mock.calls.map((c) => c[0]);
      expect(telefonesNotificados).toContain(TELEFONE_NOTIF);
      expect(telefonesNotificados).not.toContain(telInativo);
    } finally {
      await pool.query(`DELETE FROM usuarios_admin WHERE id = $1`, [funcInativo.id]);
    }
  });

  it('impede outro funcionário de assumir atendimento já humano_ativo (409) e permite idempotência para o mesmo', async () => {
    const outroFunc = await criarUsuarioAdmin(
      `jest-atend-outro-${Date.now()}@teste.local`,
      'senhaSegura123',
      null,
      'funcionario',
    );

    try {
      const atendimento = await iniciarAtendimento(clienteId);
      const assumido = await assumirAtendimento(atendimento.id, funcionarioId);
      expect(assumido.funcionario_id).toBe(funcionarioId);

      // Mesmo funcionário reassumir é idempotente
      const reassumido = await assumirAtendimento(atendimento.id, funcionarioId);
      expect(reassumido.funcionario_id).toBe(funcionarioId);

      // Outro funcionário recebe 409 com mensagem clara
      await expect(assumirAtendimento(atendimento.id, outroFunc.id)).rejects.toMatchObject({
        name: 'AppError',
        statusCode: 409,
        message: expect.stringMatching(/outro funcionário/i),
      });
    } finally {
      await pool.query(`DELETE FROM usuarios_admin WHERE id = $1`, [outroFunc.id]);
    }
  });

  it('encontra atendimento aberto usando variante de telefone sem o 9º dígito e pagina listagem', async () => {
    const telComNove = '5511990000601';
    const telSemNove = '551190000601';
    const { rows } = await pool.query(
      `INSERT INTO clientes (telefone, nome) VALUES ($1, 'Cliente 9o Digito Jest') RETURNING id`,
      [telComNove],
    );
    const clienteCelularId = rows[0].id as number;

    try {
      const atendimento = await iniciarAtendimento(clienteCelularId);
      const encontrado = await buscarAtendimentoAbertoPorTelefone(telSemNove);
      expect(encontrado?.id).toBe(atendimento.id);

      const pagina1 = await listarAtendimentos({
        status: 'aguardando_humano',
        limite: 1,
        offset: 0,
      });
      expect(pagina1.length).toBeLessThanOrEqual(1);
    } finally {
      await pool.query(`DELETE FROM conversas_atendimento WHERE cliente_id = $1`, [
        clienteCelularId,
      ]);
      await pool.query(`DELETE FROM clientes WHERE id = $1`, [clienteCelularId]);
    }
  });
});
