import pino from 'pino';

export const logger = pino({
  level: process.env.NODE_ENV === 'production' ? 'info' : 'debug',
  redact: {
    paths: [
      'req.headers.authorization',
      'req.headers.cookie',
      'headers.authorization',
      'headers.cookie',
      '*.senha',
      '*.novaSenha',
      '*.senhaAtual',
      '*.senha_hash',
      '*.token',
      '*.codigo',
      '*.otp',
    ],
    censor: '[REDACTED]',
  },
});
