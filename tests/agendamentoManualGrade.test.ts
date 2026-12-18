import {
  montarCaminhoDatasManual,
  montarCaminhoHorariosManual,
  resolverEstadoGradeManual,
} from '@/lib/agendamentoManual';

describe('lib/agendamentoManual', () => {
  describe('montarCaminhoDatasManual', () => {
    it('retorna null quando profissionalId está vazio, duração inválida ou intervalo invertido', () => {
      expect(
        montarCaminhoDatasManual({
          profissionalId: '',
          duracaoMinutos: 60,
          intervaloMinutos: 0,
          dataInicio: '2026-12-20',
          dataFim: '2026-12-31',
        }),
      ).toBeNull();

      expect(
        montarCaminhoDatasManual({
          profissionalId: '1',
          duracaoMinutos: 0,
          intervaloMinutos: 0,
          dataInicio: '2026-12-20',
          dataFim: '2026-12-31',
        }),
      ).toBeNull();

      expect(
        montarCaminhoDatasManual({
          profissionalId: '1',
          duracaoMinutos: 60,
          intervaloMinutos: 0,
          dataInicio: '2026-12-31',
          dataFim: '2026-12-20',
        }),
      ).toBeNull();
    });

    it('monta URL com modoManual=true quando serviço e profissional estão definidos', () => {
      const url = montarCaminhoDatasManual({
        profissionalId: '7',
        duracaoMinutos: 60,
        intervaloMinutos: 15,
        dataInicio: '2026-12-20',
        dataFim: '2026-12-31',
      });

      expect(url).toBe(
        '/api/disponibilidade/horarios?profissionalId=7&duracaoMinutos=60&intervaloMinutos=15&dataInicio=2026-12-20&dataFim=2026-12-31&modoManual=true',
      );
    });

    it('inclui ignorarIntervalo=true apenas quando solicitado', () => {
      const urlComIgnorar = montarCaminhoDatasManual({
        profissionalId: '7',
        duracaoMinutos: 60,
        intervaloMinutos: 15,
        dataInicio: '2026-12-20',
        dataFim: '2026-12-31',
        ignorarIntervalo: true,
      });
      expect(urlComIgnorar).toBe(
        '/api/disponibilidade/horarios?profissionalId=7&duracaoMinutos=60&intervaloMinutos=15&dataInicio=2026-12-20&dataFim=2026-12-31&modoManual=true&ignorarIntervalo=true',
      );

      const urlSemIgnorar = montarCaminhoDatasManual({
        profissionalId: '7',
        duracaoMinutos: 60,
        intervaloMinutos: 15,
        dataInicio: '2026-12-20',
        dataFim: '2026-12-31',
        ignorarIntervalo: false,
      });
      expect(urlSemIgnorar).not.toContain('ignorarIntervalo');
    });
  });

  describe('montarCaminhoHorariosManual', () => {
    it('retorna null quando falta diaSelecionado, data é passada ou parâmetros estão incompletos', () => {
      expect(
        montarCaminhoHorariosManual({
          profissionalId: '7',
          duracaoMinutos: 60,
          intervaloMinutos: 0,
          diaSelecionado: null,
          hoje: '2026-12-20',
        }),
      ).toBeNull();

      expect(
        montarCaminhoHorariosManual({
          profissionalId: '7',
          duracaoMinutos: 60,
          intervaloMinutos: 0,
          diaSelecionado: '2026-12-19',
          hoje: '2026-12-20',
        }),
      ).toBeNull();
    });

    it('monta URL do dia com modoManual=true', () => {
      const url = montarCaminhoHorariosManual({
        profissionalId: '7',
        duracaoMinutos: 45,
        intervaloMinutos: 10,
        diaSelecionado: '2026-12-22',
        hoje: '2026-12-20',
      });

      expect(url).toBe(
        '/api/disponibilidade/horarios?profissionalId=7&duracaoMinutos=45&intervaloMinutos=10&data=2026-12-22&modoManual=true',
      );
    });

    it('inclui ignorarIntervalo=true apenas quando solicitado', () => {
      const urlComIgnorar = montarCaminhoHorariosManual({
        profissionalId: '7',
        duracaoMinutos: 45,
        intervaloMinutos: 10,
        diaSelecionado: '2026-12-22',
        hoje: '2026-12-20',
        ignorarIntervalo: true,
      });
      expect(urlComIgnorar).toBe(
        '/api/disponibilidade/horarios?profissionalId=7&duracaoMinutos=45&intervaloMinutos=10&data=2026-12-22&modoManual=true&ignorarIntervalo=true',
      );

      const urlSemIgnorar = montarCaminhoHorariosManual({
        profissionalId: '7',
        duracaoMinutos: 45,
        intervaloMinutos: 10,
        diaSelecionado: '2026-12-22',
        hoje: '2026-12-20',
        ignorarIntervalo: false,
      });
      expect(urlSemIgnorar).not.toContain('ignorarIntervalo');
    });
  });

  describe('resolverEstadoGradeManual', () => {
    it('nunca retorna carregando quando não há serviço selecionado', () => {
      expect(
        resolverEstadoGradeManual({
          servicoSelecionado: false,
          profissionalSelecionado: false,
          caminhoConsulta: null,
          statusPolling: 'carregando',
        }),
      ).toBe('sem_servico');
    });

    it('retorna sem_profissional quando serviço foi selecionado mas profissional ainda não', () => {
      expect(
        resolverEstadoGradeManual({
          servicoSelecionado: true,
          profissionalSelecionado: false,
          caminhoConsulta: null,
          statusPolling: 'carregando',
        }),
      ).toBe('sem_profissional');
    });

    it('retorna inativo quando não há caminho de consulta ativo (ex.: mês/dia passado)', () => {
      expect(
        resolverEstadoGradeManual({
          servicoSelecionado: true,
          profissionalSelecionado: true,
          caminhoConsulta: null,
          statusPolling: 'carregando',
        }),
      ).toBe('inativo');
    });

    it('repassa o status do polling apenas quando há consulta ativa', () => {
      const caminho =
        '/api/disponibilidade/horarios?profissionalId=1&duracaoMinutos=30&modoManual=true';
      expect(
        resolverEstadoGradeManual({
          servicoSelecionado: true,
          profissionalSelecionado: true,
          caminhoConsulta: caminho,
          statusPolling: 'carregando',
        }),
      ).toBe('carregando');

      expect(
        resolverEstadoGradeManual({
          servicoSelecionado: true,
          profissionalSelecionado: true,
          caminhoConsulta: caminho,
          statusPolling: 'sucesso',
        }),
      ).toBe('sucesso');

      expect(
        resolverEstadoGradeManual({
          servicoSelecionado: true,
          profissionalSelecionado: true,
          caminhoConsulta: caminho,
          statusPolling: 'erro',
        }),
      ).toBe('erro');
    });
  });
});
