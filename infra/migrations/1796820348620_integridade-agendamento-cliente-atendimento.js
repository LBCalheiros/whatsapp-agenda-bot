exports.up = (pgm) => {
  pgm.sql(`
    CREATE UNIQUE INDEX agendamentos_cliente_horario_ativo_unique
    ON agendamentos (cliente_id, data_hora)
    WHERE status IN ('agendado', 'confirmado');
  `);

  pgm.sql(`
    CREATE UNIQUE INDEX conversas_atendimento_cliente_aberto_unique
    ON conversas_atendimento (cliente_id)
    WHERE status IN ('aguardando_humano', 'humano_ativo');
  `);
};

exports.down = (pgm) => {
  pgm.sql(`
    DROP INDEX IF EXISTS conversas_atendimento_cliente_aberto_unique;
  `);

  pgm.sql(`
    DROP INDEX IF EXISTS agendamentos_cliente_horario_ativo_unique;
  `);
};
