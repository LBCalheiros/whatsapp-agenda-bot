import { z } from 'zod';
import { AppError } from '@/infra/errors';
import {
  lerJsonRequisicao,
  validar,
  validarDiaSemanaParam,
  validarIdInteiro,
  validarIdOpcional,
} from '@/infra/validacao';

describe('infra/validacao', () => {
  const schemaUsuario = z.object({
    email: z.string().email('E-mail inválido'),
    idade: z.coerce.number().int().positive('Idade deve ser positiva'),
    endereco: z
      .object({
        cidade: z.string().min(1, 'Cidade obrigatória'),
      })
      .optional(),
  });

  it('retorna os dados validados e transformados quando o payload é válido', () => {
    const dados = validar(schemaUsuario, { email: 'a@b.com', idade: '25' });
    expect(dados).toEqual({ email: 'a@b.com', idade: 25 });
  });

  it('lança AppError 400 listando caminhos de campos aninhados e múltiplos problemas', () => {
    let erroCapturado: unknown;
    try {
      validar(schemaUsuario, { email: 'invalido', idade: -1, endereco: { cidade: '' } });
    } catch (error) {
      erroCapturado = error;
    }

    expect(erroCapturado).toBeInstanceOf(AppError);
    expect(erroCapturado).toMatchObject({
      statusCode: 400,
      message: expect.stringContaining('email: E-mail inválido'),
    });
    expect((erroCapturado as AppError).message).toContain('idade: Idade deve ser positiva');
    expect((erroCapturado as AppError).message).toContain('endereco.cidade: Cidade obrigatória');
  });

  it('usa prefixo "corpo" quando o erro ocorre na raiz do schema', () => {
    let erroCapturado: unknown;
    try {
      validar(z.string().min(3, 'Muito curto'), 'a');
    } catch (error) {
      erroCapturado = error;
    }

    expect(erroCapturado).toBeInstanceOf(AppError);
    expect(erroCapturado).toMatchObject({
      statusCode: 400,
      message: 'corpo: Muito curto',
    });
  });

  it('valida IDs inteiros positivos, opcionais e dia da semana rejeitando entradas malformadas com 400', () => {
    expect(validarIdInteiro('42')).toBe(42);
    expect(validarIdInteiro(7)).toBe(7);
    expect(validarIdOpcional(null)).toBeUndefined();
    expect(validarIdOpcional('')).toBeUndefined();
    expect(validarIdOpcional('15')).toBe(15);
    expect(validarDiaSemanaParam('0')).toBe(0);
    expect(validarDiaSemanaParam('6')).toBe(6);

    for (const invalido of ['0', '-1', 'abc', '12abc', '1.5', '', '9999999999']) {
      expect(() => validarIdInteiro(invalido)).toThrow(AppError);
    }
    expect(() => validarIdOpcional('abc', 'profissionalId')).toThrow(AppError);
    expect(() => validarDiaSemanaParam('7')).toThrow(AppError);
    expect(() => validarDiaSemanaParam('seg')).toThrow(AppError);
  });

  it('lerJsonRequisicao lê JSON válido e lança AppError 400 para JSON malformado', async () => {
    const ok = new Request('http://localhost/test', {
      method: 'POST',
      body: JSON.stringify({ ok: true }),
    });
    expect(await lerJsonRequisicao(ok)).toEqual({ ok: true });

    const invalido = new Request('http://localhost/test', {
      method: 'POST',
      body: '{json-quebrado',
    });
    await expect(lerJsonRequisicao(invalido)).rejects.toMatchObject({
      name: 'AppError',
      statusCode: 400,
      message: expect.stringContaining('JSON válido'),
    });
  });
});
