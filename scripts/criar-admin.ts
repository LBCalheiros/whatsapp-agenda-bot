import { carregarEnvDesenvolvimento } from '../infra/scripts/carregar-env';
carregarEnvDesenvolvimento();

import { pool } from '../infra/database';
import { criarUsuarioAdmin } from '../models/usuarioAdmin';

async function main() {
  const [, , email, senha, telefone] = process.argv;

  if (!email || !senha) {
    console.error('Uso: npm run admin:criar -- <email> <senha> [telefone_notificacao]');
    process.exit(1);
  }

  try {
    const usuario = await criarUsuarioAdmin(email, senha, telefone ?? null);
    console.log('Usuário admin criado:', usuario);
  } finally {
    await pool.end();
  }
}

main().catch((error) => {
  console.error('Erro ao criar usuário admin:', error);
  process.exit(1);
});
