exports.up = (pgm) => {
  pgm.createTable('resumos_diarios_funcionarios', {
    id: 'id',
    usuario_admin_id: {
      type: 'integer',
      notNull: true,
      references: 'usuarios_admin',
      onDelete: 'cascade',
    },
    profissional_id: {
      type: 'integer',
      notNull: true,
      references: 'profissionais',
      onDelete: 'cascade',
    },
    data_referencia: { type: 'date', notNull: true },
    total_agendamentos: { type: 'integer', notNull: true },
    enviado_em: { type: 'timestamptz', notNull: true, default: pgm.func('now()') },
  });

  pgm.addConstraint(
    'resumos_diarios_funcionarios',
    'resumos_diarios_funcionarios_usuario_data_unique',
    {
      unique: ['usuario_admin_id', 'data_referencia'],
    },
  );
};

exports.down = (pgm) => {
  pgm.dropTable('resumos_diarios_funcionarios');
};
