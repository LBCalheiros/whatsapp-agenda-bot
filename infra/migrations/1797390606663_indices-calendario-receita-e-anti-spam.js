exports.up = (pgm) => {
  pgm.sql(`
    CREATE INDEX IF NOT EXISTS agendamentos_data_hora_idx
    ON agendamentos (data_hora);
  `);

  pgm.sql(`
    CREATE INDEX IF NOT EXISTS agendamentos_cliente_criado_em_idx
    ON agendamentos (cliente_id, criado_em DESC);
  `);

  pgm.sql(`
    CREATE INDEX IF NOT EXISTS historico_agendamentos_remarcacao_idx
    ON historico_agendamentos (agendamento_id, alterado_em DESC)
    WHERE data_hora_anterior IS NOT NULL;
  `);
};

exports.down = (pgm) => {
  pgm.sql(`DROP INDEX IF EXISTS historico_agendamentos_remarcacao_idx;`);
  pgm.sql(`DROP INDEX IF EXISTS agendamentos_cliente_criado_em_idx;`);
  pgm.sql(`DROP INDEX IF EXISTS agendamentos_data_hora_idx;`);
};
