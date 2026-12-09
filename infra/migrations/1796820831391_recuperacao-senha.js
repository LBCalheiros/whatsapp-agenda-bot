exports.up = (pgm) => {
  pgm.createTable('tokens_recuperacao_senha', {
    id: 'id',
    usuario_id: {
      type: 'integer',
      notNull: true,
      references: 'usuarios_admin',
      onDelete: 'cascade',
    },
    canal: {
      type: 'text',
      notNull: true,
      default: 'whatsapp',
      check: "canal IN ('whatsapp', 'email')",
    },
    token_hash: { type: 'text', notNull: true },
    tentativas: { type: 'integer', notNull: true, default: 0 },
    expira_em: { type: 'timestamptz', notNull: true },
    usado_em: { type: 'timestamptz' },
    criado_em: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });

  pgm.createIndex('tokens_recuperacao_senha', ['usuario_id', 'criado_em']);
  pgm.createIndex('tokens_recuperacao_senha', ['expira_em']);
};

exports.down = (pgm) => {
  pgm.dropTable('tokens_recuperacao_senha');
};
