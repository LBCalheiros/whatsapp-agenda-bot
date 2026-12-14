// Build executado pela Vercel (`vercel.json -> buildCommand`).
// Em produção (`VERCEL_ENV === 'production'`), aplica migrations pendentes antes do
// `next build` usando preferencialmente a URL direta (unpooled) da Neon, garantindo que
// o schema do banco esteja pronto antes da nova versão ir ao ar. Em preview ou local,
// pula as migrations para nunca alterar o banco de produção durante testes de PR.
const { spawnSync } = require('node:child_process');
const { normalizarUrlBanco } = require('./normalizar-url-banco');

/**
 * @param {Record<string, string | undefined>} env
 * @returns {{ executarMigrations: boolean; databaseUrl: string | null; ambiente: string }}
 */
function decidirBuildVercel(env) {
  const ambiente = env.VERCEL_ENV || 'local';
  const executarMigrations = ambiente === 'production';

  if (!executarMigrations) {
    return { executarMigrations: false, databaseUrl: null, ambiente };
  }

  const databaseUrlBruta =
    env.DATABASE_URL_UNPOOLED || env.POSTGRES_URL_NON_POOLING || env.DATABASE_URL || null;

  if (!databaseUrlBruta) {
    throw new Error(
      'Nenhuma variável de banco configurada em produção (DATABASE_URL_UNPOOLED, POSTGRES_URL_NON_POOLING ou DATABASE_URL)',
    );
  }

  return {
    executarMigrations: true,
    databaseUrl: normalizarUrlBanco(databaseUrlBruta),
    ambiente,
  };
}

function executarComando(comando, args, env) {
  const resultado = spawnSync(comando, args, {
    stdio: 'inherit',
    env,
    shell: process.platform === 'win32',
  });

  if (resultado.error) {
    console.error(`Falha ao iniciar "${comando} ${args.join(' ')}":`, resultado.error);
    process.exit(1);
  }

  if (resultado.status !== 0) {
    process.exit(resultado.status ?? 1);
  }
}

function main() {
  const decisao = decidirBuildVercel(process.env);

  if (decisao.executarMigrations) {
    console.log('🚀 Ambiente production: aplicando migrations pendentes antes do build...');
    executarComando('npx', ['node-pg-migrate', '-m', 'infra/migrations', 'up'], {
      ...process.env,
      DATABASE_URL: decisao.databaseUrl,
    });
  } else {
    console.log(
      `ℹ️ Ambiente ${decisao.ambiente}: pulando migrations automáticas (executam apenas em production).`,
    );
  }

  executarComando('npx', ['next', 'build'], process.env);
}

if (require.main === module) {
  main();
}

module.exports = { decidirBuildVercel };
