import {
  conversaExpirou,
  EstadoConversa,
  MAX_CHARS_TITULO_BOTAO,
  MAX_CHARS_TITULO_LISTA,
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

    it('nunca quebra emojis compostos (ZWJ, modificador de tom, bandeira) nem gera surrogates isolados ao truncar', () => {
      const casos = [
        'Corte Feminino 💇🏻‍♀️',
        'Corte + Escova 💇🏻‍♀️',
        'Corte Especial  💇🏻‍♀️',
        'Tintura de Cabelo 💇🏻‍♀️',
        'Tintura de Cabelo Especial 💇🏻‍♀️',
        'Hidratação Capilar 💇🏻‍♀️',
        'Família Completa 👨‍👩‍👧‍👦',
        'Pacote Brasil 🇧🇷 VIP',
      ];

      for (const titulo of casos) {
        const resultadoBotao = truncarTituloBotao(titulo, MAX_CHARS_TITULO_BOTAO);
        expect(Array.from(resultadoBotao).length).toBeLessThanOrEqual(MAX_CHARS_TITULO_BOTAO);
        expect(resultadoBotao.isWellFormed()).toBe(true);
        expect(resultadoBotao).not.toMatch(
          /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/,
        );
        expect(
          resultadoBotao.includes('\u200D')
            ? resultadoBotao.includes('💇🏻‍♀️') || resultadoBotao.includes('👨‍👩‍👧‍👦')
            : true,
        ).toBe(true);

        const resultadoLista = truncarTituloBotao(titulo, MAX_CHARS_TITULO_LISTA);
        expect(Array.from(resultadoLista).length).toBeLessThanOrEqual(MAX_CHARS_TITULO_LISTA);
        expect(resultadoLista.isWellFormed()).toBe(true);
        expect(
          resultadoLista.includes('\u200D')
            ? resultadoLista.includes('💇🏻‍♀️') || resultadoLista.includes('👨‍👩‍👧‍👦')
            : true,
        ).toBe(true);
      }

      // Na lista (24 code points), "Tintura de Cabelo 💇🏻‍♀️" (23 code points, 25 UTF-16) cabe inteiro sem corte
      expect(truncarTituloBotao('Tintura de Cabelo 💇🏻‍♀️', MAX_CHARS_TITULO_LISTA)).toBe(
        'Tintura de Cabelo 💇🏻‍♀️',
      );
      expect(truncarTituloBotao('Hidratação Capilar 💇🏻‍♀️', MAX_CHARS_TITULO_LISTA)).toBe(
        'Hidratação Capilar 💇🏻‍♀️',
      );
      expect(truncarTituloBotao('Corte Feminino 💇🏻‍♀️', MAX_CHARS_TITULO_BOTAO)).toBe(
        'Corte Feminino 💇🏻‍♀️',
      );
      // Quando excede o limite de code points, o emoji é omitido por inteiro sem sobrar "💇🏻" ou "?"
      expect(truncarTituloBotao('Hidratação Capilar 💇🏻‍♀️', MAX_CHARS_TITULO_BOTAO)).toBe(
        'Hidratação Capilar…',
      );
      expect(truncarTituloBotao('Tintura de Cabelo X 💇🏻‍♀️', MAX_CHARS_TITULO_LISTA)).toBe(
        'Tintura de Cabelo X…',
      );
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
