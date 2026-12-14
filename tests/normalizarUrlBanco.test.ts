import { parse } from 'pg-connection-string';
import { normalizarUrlBanco } from '@/infra/scripts/normalizar-url-banco';

describe('infra/scripts/normalizar-url-banco', () => {
  it('promove sslmode=require, prefer e verify-ca para verify-full preservando demais parâmetros', () => {
    expect(
      normalizarUrlBanco(
        'postgresql://neondb_owner:senha@ep-demo-pooler.us-east-2.aws.neon.tech/neondb?sslmode=require&channel_binding=require',
      ),
    ).toBe(
      'postgresql://neondb_owner:senha@ep-demo-pooler.us-east-2.aws.neon.tech/neondb?sslmode=verify-full&channel_binding=require',
    );

    expect(normalizarUrlBanco('postgresql://user:pass@host.neon.tech/db?sslmode=prefer')).toBe(
      'postgresql://user:pass@host.neon.tech/db?sslmode=verify-full',
    );

    expect(normalizarUrlBanco('postgresql://user:pass@host.neon.tech/db?sslmode=verify-ca')).toBe(
      'postgresql://user:pass@host.neon.tech/db?sslmode=verify-full',
    );
  });

  it('mantém sslmode=verify-full inalterado e remove duplicidade de sslmode', () => {
    const urlVerifyFull =
      'postgresql://neondb_owner:senha@ep-demo.us-east-2.aws.neon.tech/neondb?sslmode=verify-full&channel_binding=require';
    expect(normalizarUrlBanco(urlVerifyFull)).toBe(urlVerifyFull);

    expect(
      normalizarUrlBanco(
        'postgresql://user:pass@host.neon.tech/db?sslmode=verify-full&sslmode=require',
      ),
    ).toBe('postgresql://user:pass@host.neon.tech/db?sslmode=verify-full');

    expect(
      normalizarUrlBanco(
        'postgresql://user:pass@host.neon.tech/db?sslmode=require&sslmode=verify-full',
      ),
    ).toBe('postgresql://user:pass@host.neon.tech/db?sslmode=verify-full');
  });

  it('preserva uselibpqcompat=true, disable, no-verify, URLs sem sslmode e sockets Unix', () => {
    const libpq = 'postgresql://user:pass@host.neon.tech/db?uselibpqcompat=true&sslmode=require';
    expect(normalizarUrlBanco(libpq)).toBe(libpq);

    const disable = 'postgresql://user:pass@localhost:5432/db?sslmode=disable';
    expect(normalizarUrlBanco(disable)).toBe(disable);

    const noVerify = 'postgresql://user:pass@host/db?sslmode=no-verify';
    expect(normalizarUrlBanco(noVerify)).toBe(noVerify);

    const local = 'postgresql://postgres:postgres@localhost:5432/postgres';
    expect(normalizarUrlBanco(local)).toBe(local);

    const socket = '/var/run/postgresql postgres';
    expect(normalizarUrlBanco(socket)).toBe(socket);

    expect(normalizarUrlBanco(undefined)).toBeUndefined();
  });

  it('não emite SECURITY WARNING do pg-connection-string e mantém validação TLS completa', () => {
    const spyWarning = jest.spyOn(process, 'emitWarning').mockImplementation(() => {});

    try {
      const normalizada = normalizarUrlBanco(
        'postgresql://neondb_owner:p%40ss@ep-demo.us-east-2.aws.neon.tech/neondb?sslmode=require&channel_binding=require',
      );
      const parsed = parse(normalizada);

      expect(spyWarning).not.toHaveBeenCalled();
      expect(parsed.ssl).toEqual({});
      expect(parsed.password).toBe('p@ss');
    } finally {
      spyWarning.mockRestore();
    }
  });
});
