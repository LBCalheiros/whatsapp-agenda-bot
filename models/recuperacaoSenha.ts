import { createHmac, randomInt } from 'crypto';
import { pool, withTransaction } from '@/infra/database';
import { AppError } from '@/infra/errors';
import { logger } from '@/infra/logger';
import { compararSegredoSeguro } from '@/infra/seguranca';
import { gerarHashSenhaAsync } from '@/infra/senha';
import { normalizarTelefone } from '@/infra/telefone';
import { enviarMensagemTemplateAutenticacao } from '@/infra/whatsapp';
import { enviarEmailRecuperacaoSenha } from '@/infra/email';

export type CanalRecuperacao = 'email' | 'whatsapp';

export const VALIDADE_CODIGO_MINUTOS = 10;
export const MAX_TENTATIVAS_CODIGO = 5;
export const TEMPLATE_PADRAO_RECUPERACAO = 'recuperacao_senha_codigo';
export const IDIOMA_TEMPLATE_RECUPERACAO = 'pt_BR';

function obterSegredoRecuperacao(): string {
  const secret = process.env.AUTH_SECRET?.trim();
  if (!secret) {
    throw new AppError('AUTH_SECRET não configurado', 500);
  }
  return secret;
}

function gerarHashCodigo(usuarioId: number, codigo: string): string {
  return createHmac('sha256', obterSegredoRecuperacao())
    .update(`recuperacao-senha:${usuarioId}:${codigo}`)
    .digest('hex');
}

export async function solicitarRecuperacaoSenha(
  email: string,
  canal: CanalRecuperacao = 'email',
): Promise<void> {
  const emailNormalizado = email.trim().toLowerCase();

  const { rows } = await pool.query(
    `SELECT id, email, telefone_notificacao, ativo
     FROM usuarios_admin
     WHERE LOWER(email) = $1`,
    [emailNormalizado],
  );

  const usuario = rows[0];
  if (!usuario || !usuario.ativo) {
    return;
  }

  let telefoneNormalizado: string | null = null;
  if (canal === 'whatsapp') {
    if (!usuario.telefone_notificacao) {
      return;
    }

    telefoneNormalizado = normalizarTelefone(usuario.telefone_notificacao);
    if (!telefoneNormalizado) {
      logger.warn(
        { usuarioId: usuario.id },
        'Recuperação ignorada: telefone_notificacao do funcionário em formato inválido',
      );
      return;
    }
  }

  const codigo = String(randomInt(100_000, 1_000_000));
  const tokenHash = gerarHashCodigo(usuario.id, codigo);

  const tokenId = await withTransaction(async (client) => {
    await client.query(
      `UPDATE tokens_recuperacao_senha
       SET usado_em = now()
       WHERE usuario_id = $1 AND usado_em IS NULL`,
      [usuario.id],
    );

    const inserido = await client.query(
      `INSERT INTO tokens_recuperacao_senha (usuario_id, canal, token_hash, expira_em)
       VALUES ($1, $2, $3, now() + make_interval(mins => $4))
       RETURNING id`,
      [usuario.id, canal, tokenHash, VALIDADE_CODIGO_MINUTOS],
    );

    return inserido.rows[0].id as number;
  });

  try {
    if (canal === 'email') {
      await enviarEmailRecuperacaoSenha({
        para: usuario.email,
        codigo,
        validadeMinutos: VALIDADE_CODIGO_MINUTOS,
        idempotencyKey: `recuperacao-senha/${tokenId}`,
      });
    } else {
      const nomeTemplate =
        process.env.WHATSAPP_TEMPLATE_RECUPERACAO_SENHA?.trim() || TEMPLATE_PADRAO_RECUPERACAO;

      await enviarMensagemTemplateAutenticacao({
        telefone: telefoneNormalizado!,
        nomeTemplate,
        idiomaCodigo: IDIOMA_TEMPLATE_RECUPERACAO,
        codigo,
      });
    }

    logger.info({ usuarioId: usuario.id, canal }, 'Código de recuperação enviado');
  } catch (error) {
    try {
      await pool.query(`UPDATE tokens_recuperacao_senha SET usado_em = now() WHERE id = $1`, [
        tokenId,
      ]);
    } catch (compensacaoError) {
      logger.error(
        { compensacaoError, usuarioId: usuario.id, tokenId },
        'Falha ao invalidar token de recuperação após erro de envio',
      );
    }
    logger.error({ error, usuarioId: usuario.id, canal }, 'Falha ao enviar código de recuperação');
  }
}

export async function limparTokensRecuperacaoExpirados(): Promise<number> {
  const { rowCount } = await pool.query(
    `DELETE FROM tokens_recuperacao_senha
     WHERE expira_em < now() - interval '24 hours'`,
  );
  return rowCount ?? 0;
}

export async function solicitarRecuperacaoPorWhatsapp(email: string): Promise<void> {
  return solicitarRecuperacaoSenha(email, 'whatsapp');
}

export async function redefinirSenhaComCodigo(input: {
  email: string;
  codigo: string;
  novaSenha: string;
}): Promise<void> {
  const emailNormalizado = input.email.trim().toLowerCase();
  const codigoLimpo = input.codigo.trim();

  const resultado = await withTransaction(async (client) => {
    const { rows: usuarios } = await client.query(
      `SELECT id, ativo
       FROM usuarios_admin
       WHERE LOWER(email) = $1
       FOR UPDATE`,
      [emailNormalizado],
    );

    const usuario = usuarios[0];
    if (!usuario || !usuario.ativo) {
      return { ok: false as const };
    }

    const { rows: tokens } = await client.query(
      `SELECT id, canal, token_hash, tentativas
       FROM tokens_recuperacao_senha
       WHERE usuario_id = $1
         AND usado_em IS NULL
         AND expira_em > now()
       ORDER BY criado_em DESC
       LIMIT 1
       FOR UPDATE`,
      [usuario.id],
    );

    const token = tokens[0];
    if (!token || token.tentativas >= MAX_TENTATIVAS_CODIGO) {
      return { ok: false as const };
    }

    const hashRecebido = gerarHashCodigo(usuario.id, codigoLimpo);
    if (!compararSegredoSeguro(hashRecebido, token.token_hash)) {
      const novasTentativas = token.tentativas + 1;
      if (novasTentativas >= MAX_TENTATIVAS_CODIGO) {
        await client.query(
          `UPDATE tokens_recuperacao_senha
           SET tentativas = $1, usado_em = now()
           WHERE id = $2`,
          [novasTentativas, token.id],
        );
      } else {
        await client.query(
          `UPDATE tokens_recuperacao_senha
           SET tentativas = $1
           WHERE id = $2`,
          [novasTentativas, token.id],
        );
      }
      return { ok: false as const };
    }

    const senhaHash = await gerarHashSenhaAsync(input.novaSenha);
    await client.query(
      `UPDATE usuarios_admin
       SET senha_hash = $1, versao_token = versao_token + 1
       WHERE id = $2`,
      [senhaHash, usuario.id],
    );

    await client.query(
      `UPDATE tokens_recuperacao_senha
       SET usado_em = now()
       WHERE usuario_id = $1 AND usado_em IS NULL`,
      [usuario.id],
    );

    return {
      ok: true as const,
      usuarioId: usuario.id as number,
      canal: token.canal as CanalRecuperacao,
    };
  });

  if (!resultado.ok) {
    throw new AppError('Código inválido ou expirado', 400);
  }

  logger.info(
    { usuarioId: resultado.usuarioId, canal: resultado.canal },
    'Senha redefinida por código de recuperação',
  );
}
