exports.up = (pgm) => {
  pgm.sql(`
    ALTER TABLE agendamentos
    ADD COLUMN IF NOT EXISTS meio_pagamento text
    CHECK (meio_pagamento IS NULL OR meio_pagamento IN ('pix', 'dinheiro', 'cartao'));
  `);
};

exports.down = (pgm) => {
  pgm.sql(`
    ALTER TABLE agendamentos
    DROP COLUMN IF EXISTS meio_pagamento;
  `);
};
