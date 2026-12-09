import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { carregarEnvDesenvolvimento } from '@/infra/scripts/carregar-env';

describe('infra/scripts/carregar-env', () => {
  let diretorioTemp: string;

  beforeEach(() => {
    diretorioTemp = fs.mkdtempSync(path.join(os.tmpdir(), 'whatsapp-agenda-env-'));
  });

  afterEach(() => {
    fs.rmSync(diretorioTemp, { recursive: true, force: true });
  });

  it('respeita a precedência process.env > .env.development.local > .env.local > .env.development > .env', () => {
    fs.writeFileSync(
      path.join(diretorioTemp, '.env.development'),
      [
        'DO_SISTEMA=dev',
        'SOBRESCRITA_DEV_LOCAL=dev',
        'SOBRESCRITA_LOCAL=dev',
        'SO_DEV=valor-dev',
      ].join('\n'),
    );
    fs.writeFileSync(
      path.join(diretorioTemp, '.env.local'),
      ['DO_SISTEMA=local', 'SOBRESCRITA_DEV_LOCAL=local', 'SOBRESCRITA_LOCAL=valor-local'].join(
        '\n',
      ),
    );
    fs.writeFileSync(
      path.join(diretorioTemp, '.env.development.local'),
      ['DO_SISTEMA=dev-local', 'SOBRESCRITA_DEV_LOCAL=valor-dev-local'].join('\n'),
    );
    fs.writeFileSync(
      path.join(diretorioTemp, '.env'),
      ['SO_DEV=base', 'SO_BASE=valor-base'].join('\n'),
    );

    const envAlvo: Record<string, string | undefined> = {
      DO_SISTEMA: 'valor-do-sistema',
    };

    carregarEnvDesenvolvimento({ diretorioBase: diretorioTemp, envAlvo });

    expect(envAlvo).toEqual({
      DO_SISTEMA: 'valor-do-sistema',
      SOBRESCRITA_DEV_LOCAL: 'valor-dev-local',
      SOBRESCRITA_LOCAL: 'valor-local',
      SO_DEV: 'valor-dev',
      SO_BASE: 'valor-base',
    });
  });

  it('funciona normalmente quando existe apenas .env.development (sem arquivos .local)', () => {
    fs.writeFileSync(
      path.join(diretorioTemp, '.env.development'),
      [
        'DATABASE_URL=postgresql://postgres:postgres@localhost:5432/postgres',
        'AUTH_SECRET=dev',
      ].join('\n'),
    );

    const envAlvo: Record<string, string | undefined> = {};

    carregarEnvDesenvolvimento({ diretorioBase: diretorioTemp, envAlvo });

    expect(envAlvo).toEqual({
      DATABASE_URL: 'postgresql://postgres:postgres@localhost:5432/postgres',
      AUTH_SECRET: 'dev',
    });
  });

  it('expande referências entre variáveis', () => {
    fs.writeFileSync(
      path.join(diretorioTemp, '.env.development'),
      ['HOST_LOCAL=localhost', 'URL_MONTADA=http://${HOST_LOCAL}:3000'].join('\n'),
    );

    const envAlvo: Record<string, string | undefined> = {};

    carregarEnvDesenvolvimento({ diretorioBase: diretorioTemp, envAlvo });

    expect(envAlvo.URL_MONTADA).toBe('http://localhost:3000');
  });
});
