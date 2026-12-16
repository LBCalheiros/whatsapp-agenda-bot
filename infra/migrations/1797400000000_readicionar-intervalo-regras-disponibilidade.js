exports.up = (pgm) => {
  pgm.sql(`
    ALTER TABLE regras_disponibilidade
    ADD COLUMN IF NOT EXISTS intervalo_minutos integer NOT NULL DEFAULT 0;
  `);
};

exports.down = (pgm) => {
  pgm.sql(`
    ALTER TABLE regras_disponibilidade
    DROP COLUMN IF EXISTS intervalo_minutos;
  `);
};
