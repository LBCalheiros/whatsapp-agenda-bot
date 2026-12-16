exports.up = (pgm) => {
  pgm.sql(`
    ALTER TABLE configuracoes_empresa
    ADD COLUMN IF NOT EXISTS mensagem_retorno text;
  `);
};

exports.down = (pgm) => {
  pgm.sql(`
    ALTER TABLE configuracoes_empresa
    DROP COLUMN IF EXISTS mensagem_retorno;
  `);
};
