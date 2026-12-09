exports.up = (pgm) => {
  pgm.sql(`COMMENT ON TABLE tentativas_login IS NULL;`);
};

exports.down = (pgm) => {
  pgm.sql(
    `COMMENT ON TABLE tentativas_login IS 'Controle de tentativas de login para rate limit';`,
  );
};
