exports.up = (pgm) => {
  pgm.sql(`
    CREATE INDEX IF NOT EXISTS agendamentos_lembretes_pendentes_idx
    ON agendamentos (data_hora)
    WHERE status IN ('agendado', 'confirmado') AND lembrete_enviado = false;
  `);

  pgm.sql(`
    CREATE INDEX IF NOT EXISTS usuarios_admin_lower_email_idx
    ON usuarios_admin (LOWER(email));
  `);

  pgm.sql(`
    CREATE INDEX IF NOT EXISTS agendamentos_profissional_data_hora_idx
    ON agendamentos (profissional_id, data_hora);
  `);
};

exports.down = (pgm) => {
  pgm.sql(`DROP INDEX IF EXISTS agendamentos_profissional_data_hora_idx;`);
  pgm.sql(`DROP INDEX IF EXISTS usuarios_admin_lower_email_idx;`);
  pgm.sql(`DROP INDEX IF EXISTS agendamentos_lembretes_pendentes_idx;`);
};
