exports.up = (pgm) => {
  pgm.sql(`
    ALTER TABLE servicos
    ADD COLUMN IF NOT EXISTS intervalo_minutos integer NOT NULL DEFAULT 0
    CHECK (intervalo_minutos >= 0);

    ALTER TABLE agendamentos
    ADD COLUMN IF NOT EXISTS intervalo_minutos integer NOT NULL DEFAULT 0
    CHECK (intervalo_minutos >= 0);

    ALTER TABLE regras_disponibilidade
    DROP COLUMN IF EXISTS intervalo_minutos;
  `);
};

exports.down = (pgm) => {
  pgm.sql(`
    ALTER TABLE regras_disponibilidade
    ADD COLUMN IF NOT EXISTS intervalo_minutos integer NOT NULL DEFAULT 0;

    ALTER TABLE agendamentos
    DROP COLUMN IF EXISTS intervalo_minutos;

    ALTER TABLE servicos
    DROP COLUMN IF EXISTS intervalo_minutos;
  `);
};
