exports.up = (pgm) => {
  pgm.sql(`
    ALTER TABLE profissionais
    DROP COLUMN IF EXISTS telefone_contato;
  `);

  pgm.sql(`
    ALTER TABLE profissionais
    ADD COLUMN IF NOT EXISTS padrao BOOLEAN NOT NULL DEFAULT false;
  `);

  pgm.sql(`
    CREATE UNIQUE INDEX IF NOT EXISTS profissionais_padrao_unique
    ON profissionais (padrao)
    WHERE padrao = true;
  `);

  pgm.sql(`
    UPDATE profissionais
    SET padrao = true
    WHERE id = COALESCE(
      (SELECT id FROM profissionais WHERE nome = 'Profissional padrão' ORDER BY id ASC LIMIT 1),
      (SELECT id FROM profissionais ORDER BY id ASC LIMIT 1)
    )
    AND NOT EXISTS (SELECT 1 FROM profissionais WHERE padrao = true);
  `);
};

exports.down = (pgm) => {
  pgm.sql(`
    DROP INDEX IF EXISTS profissionais_padrao_unique;
  `);

  pgm.sql(`
    ALTER TABLE profissionais
    DROP COLUMN IF EXISTS padrao;
  `);

  pgm.sql(`
    ALTER TABLE profissionais
    ADD COLUMN IF NOT EXISTS telefone_contato TEXT;
  `);
};
