exports.up = (pgm) => {
  pgm.createTable('tentativas_login', {
    chave: { type: 'text', primaryKey: true },
    tentativas: { type: 'integer', notNull: true, default: 1 },
    janela_inicio: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });

  pgm.createIndex('tentativas_login', 'janela_inicio');
};

exports.down = (pgm) => {
  pgm.dropTable('tentativas_login');
};
