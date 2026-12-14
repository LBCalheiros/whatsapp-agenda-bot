import { decidirBuildVercel } from '@/infra/scripts/vercel-build';

describe('infra/scripts/vercel-build', () => {
  it('pula migrations em preview, development e local', () => {
    expect(decidirBuildVercel({ VERCEL_ENV: 'preview', DATABASE_URL: 'postgres://x' })).toEqual({
      executarMigrations: false,
      databaseUrl: null,
      ambiente: 'preview',
    });

    expect(decidirBuildVercel({ VERCEL_ENV: 'development', DATABASE_URL: 'postgres://x' })).toEqual(
      {
        executarMigrations: false,
        databaseUrl: null,
        ambiente: 'development',
      },
    );

    expect(decidirBuildVercel({ DATABASE_URL: 'postgres://x' })).toEqual({
      executarMigrations: false,
      databaseUrl: null,
      ambiente: 'local',
    });
  });

  it('executa migrations em production priorizando URL unpooled da Neon sobre DATABASE_URL', () => {
    expect(
      decidirBuildVercel({
        VERCEL_ENV: 'production',
        DATABASE_URL: 'postgres://pooled',
        POSTGRES_URL_NON_POOLING: 'postgres://non-pooling',
        DATABASE_URL_UNPOOLED: 'postgres://unpooled',
      }),
    ).toEqual({
      executarMigrations: true,
      databaseUrl: 'postgres://unpooled',
      ambiente: 'production',
    });

    expect(
      decidirBuildVercel({
        VERCEL_ENV: 'production',
        DATABASE_URL: 'postgres://pooled',
        POSTGRES_URL_NON_POOLING: 'postgres://non-pooling',
      }),
    ).toEqual({
      executarMigrations: true,
      databaseUrl: 'postgres://non-pooling',
      ambiente: 'production',
    });

    expect(
      decidirBuildVercel({
        VERCEL_ENV: 'production',
        DATABASE_URL: 'postgres://fallback',
      }),
    ).toEqual({
      executarMigrations: true,
      databaseUrl: 'postgres://fallback',
      ambiente: 'production',
    });
  });

  it('normaliza sslmode=require para verify-full na URL de migrations em produção', () => {
    expect(
      decidirBuildVercel({
        VERCEL_ENV: 'production',
        DATABASE_URL_UNPOOLED:
          'postgresql://user:pass@ep-demo.us-east-2.aws.neon.tech/neondb?sslmode=require&channel_binding=require',
      }),
    ).toEqual({
      executarMigrations: true,
      databaseUrl:
        'postgresql://user:pass@ep-demo.us-east-2.aws.neon.tech/neondb?sslmode=verify-full&channel_binding=require',
      ambiente: 'production',
    });
  });

  it('lança erro claro em production se nenhuma variável de banco estiver configurada', () => {
    expect(() => decidirBuildVercel({ VERCEL_ENV: 'production' })).toThrow(
      /Nenhuma variável de banco configurada em produção/,
    );
  });
});
