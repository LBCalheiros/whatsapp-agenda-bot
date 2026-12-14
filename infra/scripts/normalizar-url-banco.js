// Normaliza o query param `sslmode` em URLs PostgreSQL para evitar o
// `SECURITY WARNING` do `pg-connection-string` (pg v8+) quando integrações
// como a da Neon na Vercel injetam `sslmode=require` (ou `prefer`/`verify-ca`).
// No pg v8 esses modos já atuavam como aliases de `verify-full`, portanto
// promovê-los explicitamente para `verify-full` mantém validação completa de
// certificado e hostname TLS sem emitir avisos em runtime ou build.

const SSLMODES_ALIAS_VERIFY_FULL = new Set(['prefer', 'require', 'verify-ca']);

/**
 * Normaliza uma connection string PostgreSQL substituindo modos SSL legados
 * (`prefer`, `require`, `verify-ca`) por `verify-full`, preservando
 * `uselibpqcompat=true`, `disable`, `no-verify` e URLs sem `sslmode`.
 *
 * @template {string | undefined} T
 * @param {T} connectionString
 * @returns {T}
 */
function normalizarUrlBanco(connectionString) {
  if (typeof connectionString !== 'string') {
    return connectionString;
  }

  const limpa = connectionString.trim();
  if (!limpa || limpa.startsWith('/')) {
    return /** @type {T} */ (limpa || connectionString);
  }

  let url;
  try {
    url = new URL(limpa);
  } catch {
    return /** @type {T} */ (limpa);
  }

  if (url.searchParams.get('uselibpqcompat') === 'true') {
    return /** @type {T} */ (limpa);
  }

  const sslModes = url.searchParams.getAll('sslmode');
  if (sslModes.length === 0) {
    return /** @type {T} */ (limpa);
  }

  const ultimoSslMode = sslModes[sslModes.length - 1];
  const sslModeNormalizado = ultimoSslMode.trim();

  if (SSLMODES_ALIAS_VERIFY_FULL.has(sslModeNormalizado)) {
    url.searchParams.set('sslmode', 'verify-full');
    return /** @type {T} */ (url.toString());
  }

  if (
    sslModeNormalizado === 'verify-full' &&
    (sslModes.length > 1 || ultimoSslMode !== 'verify-full')
  ) {
    url.searchParams.set('sslmode', 'verify-full');
    return /** @type {T} */ (url.toString());
  }

  return /** @type {T} */ (limpa);
}

module.exports = { normalizarUrlBanco };
