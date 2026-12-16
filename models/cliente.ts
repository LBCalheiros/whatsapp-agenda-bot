import { pool } from '@/infra/database';
import { AppError } from '@/infra/errors';
import { normalizarTelefone, variantesDoTelefone } from '@/infra/telefone';

export type Cliente = {
  id: number;
  telefone: string;
  nome: string | null;
  nome_editado_manualmente: boolean;
  aceita_lembretes: boolean;
  criado_em: string;
};

const TAMANHO_MAXIMO_NOME_CLIENTE = 100;

export function sanitizarNomePerfilWhatsapp(nomePerfil?: string | null): string | null {
  if (typeof nomePerfil !== 'string') return null;
  const limpo = nomePerfil.trim();
  if (!limpo) return null;
  return limpo.slice(0, TAMANHO_MAXIMO_NOME_CLIENTE);
}

export async function sincronizarNomePerfilWhatsapp(
  clienteId: number,
  nomePerfil?: string | null,
): Promise<Cliente | null> {
  const nomeLimpo = sanitizarNomePerfilWhatsapp(nomePerfil);
  if (!nomeLimpo) return null;

  const { rows } = await pool.query(
    `UPDATE clientes
     SET nome = $1
     WHERE id = $2
       AND nome_editado_manualmente = false
       AND nome IS DISTINCT FROM $1
     RETURNING *`,
    [nomeLimpo, clienteId],
  );
  return (rows[0] as Cliente) ?? null;
}

// Procura pelo número exato primeiro e, se não achar, pela outra grafia do celular
// brasileiro (com/sem o 9º dígito); só cria se nenhuma existir.
export async function buscarOuCriarClientePorTelefone(
  telefone: string,
  nomePerfil?: string | null,
): Promise<Cliente> {
  const variantes = variantesDoTelefone(telefone);

  const { rows } = await pool.query(
    `SELECT * FROM clientes
     WHERE telefone = ANY($1::text[])
     ORDER BY (telefone = $2) DESC, id
     LIMIT 1`,
    [variantes, telefone],
  );

  let cliente: Cliente;
  if (rows.length > 0) {
    cliente = rows[0] as Cliente;
  } else {
    const { rows: criados } = await pool.query(
      `INSERT INTO clientes (telefone) VALUES ($1)
       ON CONFLICT (telefone) DO NOTHING
       RETURNING *`,
      [telefone],
    );

    if (criados.length > 0) {
      cliente = criados[0] as Cliente;
    } else {
      // outra requisição criou o mesmo telefone entre o SELECT e o INSERT
      const { rows: existentes } = await pool.query(`SELECT * FROM clientes WHERE telefone = $1`, [
        telefone,
      ]);
      cliente = existentes[0] as Cliente;
    }
  }

  const atualizado = await sincronizarNomePerfilWhatsapp(cliente.id, nomePerfil);
  return atualizado ?? cliente;
}

// Cliente informado no painel: o telefone é normalizado para o formato do WhatsApp e o
// nome só é gravado se o cliente ainda não tiver um (nunca sobrescreve).
export async function buscarOuCriarClienteManual(
  telefoneDigitado: string,
  nome?: string | null,
): Promise<Cliente> {
  const telefone = normalizarTelefone(telefoneDigitado);

  if (!telefone) {
    throw new AppError('Telefone inválido. Use DDD + número, por exemplo (11) 99999-9999');
  }

  const cliente = await buscarOuCriarClientePorTelefone(telefone);
  const nomeLimpo = nome?.trim();

  if (nomeLimpo && !cliente.nome) {
    return atualizarNomeCliente(cliente.id, nomeLimpo.slice(0, TAMANHO_MAXIMO_NOME_CLIENTE));
  }

  return cliente;
}

export async function atualizarNomeCliente(id: number, nome: string): Promise<Cliente> {
  const { rows } = await pool.query(
    `UPDATE clientes
     SET nome = $1, nome_editado_manualmente = true
     WHERE id = $2
     RETURNING *`,
    [nome, id],
  );
  if (rows.length === 0) {
    throw new AppError('Cliente não encontrado', 404);
  }
  return rows[0] as Cliente;
}

export async function atualizarPreferenciaLembretes(
  telefone: string,
  aceita: boolean,
): Promise<void> {
  const variantes = variantesDoTelefone(telefone);
  await buscarOuCriarClientePorTelefone(telefone);
  await pool.query(
    `UPDATE clientes
     SET aceita_lembretes = $1
     WHERE telefone = ANY($2::text[])`,
    [aceita, variantes],
  );
}
