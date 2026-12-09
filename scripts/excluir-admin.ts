import { carregarEnvDesenvolvimento } from '../infra/scripts/carregar-env';
carregarEnvDesenvolvimento();

import { pool } from '../infra/database';
import { excluirUsuarioAdmin } from '../models/usuarioAdmin';

async function main() {
  const [, , email] = process.argv;
  if (!email) {
    console.error('Uso: npm run admin:excluir -- <email>');
    process.exit(1);
  }
  try {
    await excluirUsuarioAdmin(email);
    console.log('Usuário excluído:', email);
  } finally {
    await pool.end();
  }
}

main().catch((error) => {
  console.error('Erro ao excluir usuário:', error);
  process.exit(1);
});
