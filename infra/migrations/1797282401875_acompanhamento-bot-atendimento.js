exports.up = (pgm) => {
  pgm.sql(`
    ALTER TABLE mensagens_atendimento
    DROP CONSTRAINT IF EXISTS mensagens_atendimento_remetente_check;
  `);
  pgm.sql(`
    ALTER TABLE mensagens_atendimento
    ADD CONSTRAINT mensagens_atendimento_remetente_check
    CHECK (remetente IN ('cliente', 'funcionario', 'bot'));
  `);

  pgm.sql(`
    DROP INDEX IF EXISTS conversas_atendimento_cliente_aberto_unique;
  `);
  pgm.sql(`
    CREATE UNIQUE INDEX conversas_atendimento_cliente_aberto_unique
    ON conversas_atendimento (cliente_id)
    WHERE status IN ('bot_ativo', 'aguardando_humano', 'humano_ativo');
  `);
};

exports.down = (pgm) => {
  pgm.sql(`
    DROP INDEX IF EXISTS conversas_atendimento_cliente_aberto_unique;
  `);
  pgm.sql(`
    CREATE UNIQUE INDEX conversas_atendimento_cliente_aberto_unique
    ON conversas_atendimento (cliente_id)
    WHERE status IN ('aguardando_humano', 'humano_ativo');
  `);

  pgm.sql(`
    DELETE FROM mensagens_atendimento WHERE remetente = 'bot';
  `);
  pgm.sql(`
    ALTER TABLE mensagens_atendimento
    DROP CONSTRAINT IF EXISTS mensagens_atendimento_remetente_check;
  `);
  pgm.sql(`
    ALTER TABLE mensagens_atendimento
    ADD CONSTRAINT mensagens_atendimento_remetente_check
    CHECK (remetente IN ('cliente', 'funcionario'));
  `);
};
