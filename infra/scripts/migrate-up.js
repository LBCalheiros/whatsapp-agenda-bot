// Executa migrations pendentes em desenvolvimento carregando as variáveis
// com a mesma precedência do Next.js (.env.development.local > .env.local > .env.development).
const { spawnSync } = require('node:child_process');
const { carregarEnvDesenvolvimento } = require('./carregar-env');
const { normalizarUrlBanco } = require('./normalizar-url-banco');

carregarEnvDesenvolvimento();

const envMigracao = {
  ...process.env,
  ...(process.env.DATABASE_URL
    ? { DATABASE_URL: normalizarUrlBanco(process.env.DATABASE_URL) }
    : {}),
};

const resultado = spawnSync('npx', ['node-pg-migrate', '-m', 'infra/migrations', 'up'], {
  stdio: 'inherit',
  env: envMigracao,
  shell: process.platform === 'win32',
});

if (resultado.error) {
  console.error('Falha ao executar migrations:', resultado.error);
  process.exit(1);
}

process.exit(resultado.status ?? 0);
