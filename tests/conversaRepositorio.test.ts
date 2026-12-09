import {
  conversaExpirou,
  EstadoConversa,
  TIMEOUT_MINUTOS,
  truncarTituloBotao,
} from '@/models/conversa/repositorio';

describe('models/conversa/repositorio', () => {
  describe('truncarTituloBotao', () => {
    it('mantém títulos com até 20 caracteres intactos após trim', () => {
      expect(truncarTituloBotao('  Corte masculino  ')).toBe('Corte masculino');
      expect(truncarTituloBotao('12345678901234567890')).toBe('12345678901234567890');
    });

    it('trunca títulos maiores que 20 caracteres com reticências respeitando o limite da Meta', () => {
      const resultado = truncarTituloBotao('Corte + Barba + Sobrancelha Completa');
      expect(resultado.length).toBeLessThanOrEqual(20);
      expect(resultado.endsWith('…')).toBe(true);
    });
  });

  describe('conversaExpirou', () => {
    function criarEstado(estado: string, minutosAtras: number): EstadoConversa {
      return {
        id: 1,
        telefone: '5511999999999',
        estado,
        contexto: null,
        atualizado_em: new Date(Date.now() - minutosAtras * 60_000).toISOString(),
      };
    }

    it('nunca expira estados sem contexto temporal (menu e aguardando_atendente)', () => {
      expect(conversaExpirou(criarEstado('menu', TIMEOUT_MINUTOS + 60))).toBe(false);
      expect(conversaExpirou(criarEstado('aguardando_atendente', TIMEOUT_MINUTOS + 60))).toBe(
        false,
      );
    });

    it('expira estados temporais somente após exceder TIMEOUT_MINUTOS', () => {
      expect(
        conversaExpirou(criarEstado('fluxo_agendamento_escolhendo_horario', TIMEOUT_MINUTOS - 1)),
      ).toBe(false);
      expect(
        conversaExpirou(criarEstado('fluxo_agendamento_escolhendo_horario', TIMEOUT_MINUTOS + 1)),
      ).toBe(true);
    });
  });
});
