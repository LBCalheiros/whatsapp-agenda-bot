import { z } from 'zod';
import { AppError } from '@/infra/errors';
import { validar } from '@/infra/validacao';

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
});
