import { carregarEnvDesenvolvimento } from '../infra/scripts/carregar-env';
carregarEnvDesenvolvimento();

import { pool } from '../infra/database';
import { listarFuncionarios } from '../models/usuarioAdmin';

async function main() {
  try {
    const rows = await listarFuncionarios();

    if (rows.length === 0) {
      console.log('Nenhum admin cadastrado.');
    } else {
      console.table(rows);
    }
  } finally {
    await pool.end();
  }
}

main().catch((error) => {
  console.error('Erro ao listar admins:', error);
  process.exit(1);
});
