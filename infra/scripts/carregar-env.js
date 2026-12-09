// Carrega variáveis de ambiente de desenvolvimento seguindo a mesma precedência do Next.js:
// 1. Variáveis já definidas em process.env (ex.: shell, GitHub Codespaces Secrets)
// 2. .env.development.local (ignorado pelo Git — ideal para credenciais reais locais)
// 3. .env.local (ignorado pelo Git)
// 4. .env.development (versionado no Git — apenas defaults seguros de desenvolvimento)
// 5. .env (ignorado pelo Git)
const fs = require('node:fs');
const path = require('node:path');
const dotenv = require('dotenv');
const dotenvExpand = require('dotenv-expand');

const ARQUIVOS_ENV_DESENVOLVIMENTO = [
  '.env.development.local',
  '.env.local',
  '.env.development',
  '.env',
];

/**
 * Carrega os arquivos de ambiente na ordem de prioridade do Next.js para desenvolvimento,
 * sem sobrescrever variáveis já presentes em `envAlvo`.
 *
 * @param {{ diretorioBase?: string; envAlvo?: Record<string, string | undefined> }} [opcoes]
 * @returns {void}
 */
function carregarEnvDesenvolvimento(opcoes = {}) {
  const diretorioBase = opcoes.diretorioBase ?? process.cwd();
  const envAlvo = opcoes.envAlvo ?? process.env;

  for (const nomeArquivo of ARQUIVOS_ENV_DESENVOLVIMENTO) {
    const caminhoCompleto = path.join(diretorioBase, nomeArquivo);

    if (!fs.existsSync(caminhoCompleto)) {
      continue;
    }

    const resultado = dotenv.config({
      path: caminhoCompleto,
      processEnv: envAlvo,
      quiet: true,
    });

    if (!resultado.error) {
      dotenvExpand.expand({ ...resultado, processEnv: envAlvo });
    }
  }
}

module.exports = {
  ARQUIVOS_ENV_DESENVOLVIMENTO,
  carregarEnvDesenvolvimento,
};
