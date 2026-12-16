import {
  filtrarClientesParaSelecao,
  resolverDadosClienteAgendamento,
  type ClienteSelecionavel,
} from '@/lib/selecaoCliente';

describe('lib/selecaoCliente', () => {
  const clientes: ClienteSelecionavel[] = [
    { id: 1, nome: 'João da Silva', telefone: '5511999991111' },
    { id: 2, nome: 'Maria Oliveira', telefone: '5511988882222' },
    { id: 3, nome: null, telefone: '5521977773333' },
  ];

  describe('filtrarClientesParaSelecao', () => {
    it('retorna todos os clientes quando a busca está vazia ou só com espaços', () => {
      expect(filtrarClientesParaSelecao(clientes, '')).toEqual(clientes);
      expect(filtrarClientesParaSelecao(clientes, '   ')).toEqual(clientes);
    });

    it('filtra por nome ignorando maiúsculas, minúsculas e acentos', () => {
      expect(filtrarClientesParaSelecao(clientes, 'joao')).toEqual([clientes[0]]);
      expect(filtrarClientesParaSelecao(clientes, 'OLIVEIRA')).toEqual([clientes[1]]);
    });

    it('filtra por telefone parcial ou formatado com máscara', () => {
      expect(filtrarClientesParaSelecao(clientes, '98888')).toEqual([clientes[1]]);
      expect(filtrarClientesParaSelecao(clientes, '(11) 99999-1111')).toEqual([clientes[0]]);
      expect(filtrarClientesParaSelecao(clientes, '2197777')).toEqual([clientes[2]]);
    });

    it('retorna lista vazia quando nenhum cliente corresponde', () => {
      expect(filtrarClientesParaSelecao(clientes, 'Carlos')).toEqual([]);
      expect(filtrarClientesParaSelecao(clientes, '999990000')).toEqual([]);
    });
  });

  describe('resolverDadosClienteAgendamento', () => {
    it('exige cliente selecionado no modo cadastrado mesmo que telefoneNovo esteja preenchido', () => {
      expect(
        resolverDadosClienteAgendamento({
          modo: 'cadastrado',
          clienteSelecionado: null,
          telefoneNovo: '(11) 99999-1111',
          nomeNovo: 'Teste',
        }),
      ).toBeNull();
    });

    it('retorna telefone e nome do cliente selecionado no modo cadastrado', () => {
      expect(
        resolverDadosClienteAgendamento({
          modo: 'cadastrado',
          clienteSelecionado: clientes[0],
          telefoneNovo: '',
          nomeNovo: '',
        }),
      ).toEqual({
        telefone: '5511999991111',
        nomeCliente: 'João da Silva',
      });

      expect(
        resolverDadosClienteAgendamento({
          modo: 'cadastrado',
          clienteSelecionado: clientes[2],
          telefoneNovo: '',
          nomeNovo: 'Nome ignorado',
        }),
      ).toEqual({
        telefone: '5521977773333',
        nomeCliente: null,
      });
    });

    it('valida telefone e normaliza nome no modo novo', () => {
      expect(
        resolverDadosClienteAgendamento({
          modo: 'novo',
          clienteSelecionado: clientes[0],
          telefoneNovo: '123',
          nomeNovo: 'Ana',
        }),
      ).toBeNull();

      expect(
        resolverDadosClienteAgendamento({
          modo: 'novo',
          clienteSelecionado: clientes[0],
          telefoneNovo: '(11) 91234-5678',
          nomeNovo: '  Ana Clara  ',
        }),
      ).toEqual({
        telefone: '(11) 91234-5678',
        nomeCliente: 'Ana Clara',
      });

      expect(
        resolverDadosClienteAgendamento({
          modo: 'novo',
          clienteSelecionado: null,
          telefoneNovo: '(11) 91234-5678',
          nomeNovo: '   ',
        }),
      ).toEqual({
        telefone: '(11) 91234-5678',
        nomeCliente: null,
      });
    });
  });
});
