exports.up = (pgm) => {
  pgm.sql(`
    ALTER TABLE regras_disponibilidade
    DROP COLUMN IF EXISTS intervalo_minutos;
  `);
};

exports.down = (pgm) => {
  pgm.sql(`
    ALTER TABLE regras_disponibilidade
    ADD COLUMN IF NOT EXISTS intervalo_minutos integer NOT NULL DEFAULT 30;
  `);
};
