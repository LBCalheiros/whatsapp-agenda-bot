exports.up = (pgm) => {
  pgm.sql(`
    ALTER TABLE clientes
    ADD COLUMN IF NOT EXISTS nome_editado_manualmente boolean NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS aceita_lembretes boolean NOT NULL DEFAULT true;
  `);

  pgm.sql(`
    UPDATE clientes
    SET nome_editado_manualmente = true
    WHERE nome IS NOT NULL AND btrim(nome) <> '';
  `);

  pgm.sql(`
    ALTER TABLE conversas_atendimento
    ADD COLUMN IF NOT EXISTS escalado_humano boolean NOT NULL DEFAULT false;
  `);

  pgm.sql(`
    UPDATE conversas_atendimento ca
    SET escalado_humano = true
    WHERE ca.status IN ('aguardando_humano', 'humano_ativo')
       OR ca.funcionario_id IS NOT NULL
       OR EXISTS (
         SELECT 1
         FROM mensagens_atendimento m
         WHERE m.conversa_atendimento_id = ca.id
           AND m.remetente = 'funcionario'
       );
  `);

  pgm.sql(`
    CREATE INDEX IF NOT EXISTS conversas_atendimento_escalado_atualizado_idx
    ON conversas_atendimento (atualizado_em DESC, id DESC)
    WHERE escalado_humano = true;
  `);

  pgm.sql(`
    ALTER TABLE conversas
    ADD COLUMN IF NOT EXISTS ultima_entrada_hash text,
    ADD COLUMN IF NOT EXISTS ultima_entrada_em timestamptz;
  `);

  pgm.sql(`
    CREATE TABLE IF NOT EXISTS lembretes_enviados (
      id serial PRIMARY KEY,
      agendamento_id integer NOT NULL REFERENCES agendamentos(id) ON DELETE CASCADE,
      tipo text NOT NULL DEFAULT 'lembrete_24h',
      wamid text,
      criado_em timestamptz NOT NULL DEFAULT now(),
      UNIQUE (agendamento_id, tipo)
    );
  `);

  pgm.sql(`
    CREATE INDEX IF NOT EXISTS lembretes_enviados_criado_em_idx
    ON lembretes_enviados (criado_em DESC);
  `);
};

exports.down = (pgm) => {
  pgm.sql(`DROP INDEX IF EXISTS lembretes_enviados_criado_em_idx;`);
  pgm.sql(`DROP TABLE IF EXISTS lembretes_enviados;`);

  pgm.sql(`
    ALTER TABLE conversas
    DROP COLUMN IF EXISTS ultima_entrada_em,
    DROP COLUMN IF EXISTS ultima_entrada_hash;
  `);

  pgm.sql(`DROP INDEX IF EXISTS conversas_atendimento_escalado_atualizado_idx;`);
  pgm.sql(`
    ALTER TABLE conversas_atendimento
    DROP COLUMN IF EXISTS escalado_humano;
  `);

  pgm.sql(`
    ALTER TABLE clientes
    DROP COLUMN IF EXISTS aceita_lembretes,
    DROP COLUMN IF EXISTS nome_editado_manualmente;
  `);
};
