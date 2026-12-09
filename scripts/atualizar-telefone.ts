import { carregarEnvDesenvolvimento } from '../infra/scripts/carregar-env';
carregarEnvDesenvolvimento();

import { pool } from '../infra/database';
import { atualizarTelefoneNotificacao } from '../models/usuarioAdmin';

async function main() {
  const [, , email, telefone] = process.argv;

  if (!email) {
    console.error('Uso: npm run admin:numero -- <email> [telefone]');
    console.error('Sem telefone: remove a notificação (seta null)');
    process.exit(1);
  }

  try {
    const usuario = await atualizarTelefoneNotificacao(email, telefone ?? null);
    console.log('Telefone de notificação atualizado:', usuario);
  } finally {
    await pool.end();
  }
}

main().catch((error) => {
  console.error('Erro ao atualizar telefone:', error);
  process.exit(1);
});
