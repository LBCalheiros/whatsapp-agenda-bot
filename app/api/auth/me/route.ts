import { NextResponse } from 'next/server';
import { obterSessaoAtual } from '@/infra/autenticacaoMiddleware';
import { pool } from '@/infra/database';
import { logger } from '@/infra/logger';

export async function GET() {
  try {
    const sessao = await obterSessaoAtual();
    if (!sessao) {
      return NextResponse.json({ error: 'Não autenticado' }, { status: 401 });
    }

    const { rows } = await pool.query(
      `SELECT id, email, role FROM usuarios_admin WHERE id = $1 AND ativo = true`,
      [sessao.usuarioId],
    );

    if (rows.length === 0) {
      return NextResponse.json({ error: 'Não autenticado' }, { status: 401 });
    }

    return NextResponse.json({ id: rows[0].id, email: rows[0].email, role: rows[0].role });
  } catch (error) {
    logger.error({ error }, 'Erro inesperado ao consultar sessão atual');
    return NextResponse.json({ error: 'Erro interno' }, { status: 500 });
  }
}
