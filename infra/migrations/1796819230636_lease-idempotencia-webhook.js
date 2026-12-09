exports.up = (pgm) => {
  pgm.addColumns('mensagens_whatsapp_processadas', {
    status: { type: 'text', notNull: true, default: 'concluida' },
    reivindicado_em: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });

  pgm.addConstraint(
    'mensagens_whatsapp_processadas',
    'mensagens_whatsapp_processadas_status_check',
    {
      check: "status IN ('processando', 'concluida')",
    },
  );

  pgm.createIndex('mensagens_whatsapp_processadas', 'criado_em');
};

exports.down = (pgm) => {
  pgm.dropIndex('mensagens_whatsapp_processadas', 'criado_em');
  pgm.dropConstraint(
    'mensagens_whatsapp_processadas',
    'mensagens_whatsapp_processadas_status_check',
  );
  pgm.dropColumns('mensagens_whatsapp_processadas', ['status', 'reivindicado_em']);
};
