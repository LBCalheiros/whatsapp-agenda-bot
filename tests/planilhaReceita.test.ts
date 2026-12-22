import { inflateRawSync } from 'node:zlib';
import { gerarXlsx } from '@/infra/xlsx';
import { gerarPlanilhaReceita } from '@/models/planilhaReceita';
import type { AgendamentoParaPlanilha } from '@/models/agendamento/consultas';

function extrairEntradasZip(buffer: Buffer): Map<string, string> {
  const entradas = new Map<string, string>();
  let offset = 0;

  while (offset + 30 <= buffer.length) {
    const assinatura = buffer.readUInt32LE(offset);
    if (assinatura !== 0x04034b50) break;

    const metodo = buffer.readUInt16LE(offset + 8);
    const tamanhoComprimido = buffer.readUInt32LE(offset + 18);
    const tamanhoNome = buffer.readUInt16LE(offset + 26);
    const tamanhoExtra = buffer.readUInt16LE(offset + 28);

    const inicioNome = offset + 30;
    const nome = buffer.subarray(inicioNome, inicioNome + tamanhoNome).toString('utf8');
    const inicioDados = inicioNome + tamanhoNome + tamanhoExtra;
    const dadosComprimidos = buffer.subarray(inicioDados, inicioDados + tamanhoComprimido);

    const dados = metodo === 8 ? inflateRawSync(dadosComprimidos) : dadosComprimidos;
    entradas.set(nome, dados.toString('utf8'));

    offset = inicioDados + tamanhoComprimido;
  }

  return entradas;
}

function extrairLinhasXml(sheetXml: string): string[][] {
  const linhas: string[][] = [];
  const regexLinha = /<row r="\d+">([\s\S]*?)<\/row>/g;
  let matchLinha: RegExpExecArray | null;

  while ((matchLinha = regexLinha.exec(sheetXml)) !== null) {
    const conteudoLinha = matchLinha[1];
    const celulas: string[] = [];
    const regexCelula = /<c r="[A-Z]+\d+"[^>]*?(?:\/>|>([\s\S]*?)<\/c>)/g;
    let matchCelula: RegExpExecArray | null;

    while ((matchCelula = regexCelula.exec(conteudoLinha)) !== null) {
      const miolo = matchCelula[1] ?? '';
      const matchTexto = miolo.match(/<t[^>]*>([\s\S]*?)<\/t>/);
      if (matchTexto) {
        celulas.push(matchTexto[1]);
        continue;
      }
      const matchValor = miolo.match(/<v>([\s\S]*?)<\/v>/);
      celulas.push(matchValor ? matchValor[1] : '');
    }

    linhas.push(celulas);
  }

  return linhas;
}

const agendamentosExemplo: AgendamentoParaPlanilha[] = [
  {
    id: 1,
    data_hora: '2026-05-10T01:30:00.000Z', // 09/05/2026 22:30 BRT (sábado)
    status: 'completo',
    duracao_minutos: 45,
    intervalo_minutos: 15,
    preco: '120.50',
    meio_pagamento: 'pix',
    lembrete_enviado: true,
    observacoes: 'Cliente pediu café <especial> & "silêncio" \'ok\'\x00',
    criado_em: '2026-05-08T15:00:00.000Z', // 08/05/2026 12:00 BRT
    cliente_nome: 'Ana & Silva',
    cliente_telefone: '5511999998888',
    profissional_id: 10,
    profissional_nome: 'Bruno',
    servico_id: 100,
    servico_nome: 'Corte',
  },
  {
    id: 2,
    data_hora: '2026-05-10T13:00:00.000Z', // 10/05/2026 10:00 BRT (domingo)
    status: 'completo',
    duracao_minutos: 30,
    intervalo_minutos: 0,
    preco: null,
    meio_pagamento: null,
    lembrete_enviado: false,
    observacoes: null,
    criado_em: '2026-05-09T14:00:00.000Z',
    cliente_nome: null,
    cliente_telefone: '551133334444',
    profissional_id: 10,
    profissional_nome: 'Bruno',
    servico_id: 101,
    servico_nome: 'Barba',
  },
  {
    id: 3,
    data_hora: '2026-05-11T15:00:00.000Z',
    status: 'confirmado',
    duracao_minutos: 60,
    intervalo_minutos: 10,
    preco: '200.00',
    meio_pagamento: null,
    lembrete_enviado: true,
    observacoes: '=SUM(A1:A2)',
    criado_em: '2026-05-09T16:00:00.000Z',
    cliente_nome: 'Carlos',
    cliente_telefone: '14155550199',
    profissional_id: 20,
    profissional_nome: 'Carla',
    servico_id: 100,
    servico_nome: 'Corte',
  },
  {
    id: 4,
    data_hora: '2026-05-12T18:00:00.000Z',
    status: 'agendado',
    duracao_minutos: 30,
    intervalo_minutos: 0,
    preco: '80.00',
    meio_pagamento: null,
    lembrete_enviado: false,
    observacoes: '',
    criado_em: '2026-05-10T12:00:00.000Z',
    cliente_nome: 'Daniela',
    cliente_telefone: '5521988887777',
    profissional_id: 20,
    profissional_nome: 'Carla',
    servico_id: 101,
    servico_nome: 'Barba',
  },
  {
    id: 5,
    data_hora: '2026-05-12T20:00:00.000Z',
    status: 'cancelado',
    duracao_minutos: 30,
    intervalo_minutos: 0,
    preco: '80.00',
    meio_pagamento: null,
    lembrete_enviado: false,
    observacoes: null,
    criado_em: '2026-05-10T13:00:00.000Z',
    cliente_nome: 'Eduardo',
    cliente_telefone: '5511977776666',
    profissional_id: 10,
    profissional_nome: 'Bruno',
    servico_id: 101,
    servico_nome: 'Barba',
  },
  {
    id: 6,
    data_hora: '2026-05-13T14:00:00.000Z',
    status: 'nao_compareceu',
    duracao_minutos: 45,
    intervalo_minutos: 0,
    preco: '120.50',
    meio_pagamento: null,
    lembrete_enviado: true,
    observacoes: null,
    criado_em: '2026-05-11T10:00:00.000Z',
    cliente_nome: 'Fernanda',
    cliente_telefone: '5511966665555',
    profissional_id: 20,
    profissional_nome: 'Carla',
    servico_id: 100,
    servico_nome: 'Corte',
  },
];

describe('infra/xlsx', () => {
  it('gera ZIP OOXML válido com nomes de aba sanitizados e únicos', () => {
    const buffer = gerarXlsx([
      {
        nome: 'Aba: Inválida / Teste * [1] 123456789',
        largurasColunas: [20],
        linhas: [[{ tipo: 'texto', valor: 'ok' }]],
      },
      {
        nome: 'Aba: Inválida / Teste * [1] 123456789',
        largurasColunas: [20],
        linhas: [[{ tipo: 'texto', valor: 'ok2' }]],
      },
    ]);

    expect(buffer.readUInt32LE(0)).toBe(0x04034b50);
    const entradas = extrairEntradasZip(buffer);
    const workbook = entradas.get('xl/workbook.xml') ?? '';
    const nomes = Array.from(workbook.matchAll(/name="([^"]+)"/g)).map((m) => m[1]);
    expect(nomes).toHaveLength(2);
    expect(nomes[0].length).toBeLessThanOrEqual(31);
    expect(nomes[1].length).toBeLessThanOrEqual(31);
    expect(nomes[0]).not.toBe(nomes[1]);
    expect(nomes[0]).not.toMatch(/[\\/?*[\]:]/);
  });
});

describe('models/planilhaReceita', () => {
  it('gera workbook com abas Resumo e Agendamentos e estrutura ZIP esperada', () => {
    const buffer = gerarPlanilhaReceita({
      agendamentos: agendamentosExemplo,
      rotuloPeriodo: '01/05/2026 até 31/05/2026',
      geradoEm: new Date('2026-05-15T15:00:00.000Z'),
    });

    expect(buffer.readUInt32LE(0)).toBe(0x04034b50);
    const entradas = extrairEntradasZip(buffer);

    expect(Array.from(entradas.keys())).toEqual([
      '[Content_Types].xml',
      '_rels/.rels',
      'xl/workbook.xml',
      'xl/_rels/workbook.xml.rels',
      'xl/styles.xml',
      'xl/worksheets/sheet1.xml',
      'xl/worksheets/sheet2.xml',
    ]);

    const workbookXml = entradas.get('xl/workbook.xml')!;
    expect(workbookXml).toContain('name="Resumo"');
    expect(workbookXml).toContain('name="Agendamentos"');

    const sheetResumo = entradas.get('xl/worksheets/sheet1.xml')!;
    const linhasResumo = extrairLinhasXml(sheetResumo);
    const mapaKpis = new Map(linhasResumo.filter((l) => l.length >= 2).map((l) => [l[0], l[1]]));

    expect(mapaKpis.get('Período analisado:')).toBe('01/05/2026 até 31/05/2026');
    expect(mapaKpis.get('Gerado em:')).toBe('15/05/2026 12:00 (BRT)');
    expect(mapaKpis.get('Total de agendamentos')).toBe('6');
    expect(mapaKpis.get('Concluídos')).toBe('2');
    expect(mapaKpis.get('Confirmados')).toBe('1');
    expect(mapaKpis.get('Agendados')).toBe('1');
    expect(mapaKpis.get('Cancelados')).toBe('1');
    expect(mapaKpis.get('Não compareceu')).toBe('1');
    expect(Number(mapaKpis.get('Taxa de comparecimento'))).toBeCloseTo(2 / 3, 5);
    expect(Number(mapaKpis.get('Receita concluída'))).toBeCloseTo(120.5, 2);
    expect(Number(mapaKpis.get('Receita prevista (agendados + confirmados)'))).toBeCloseTo(280, 2);
    expect(Number(mapaKpis.get('Ticket médio'))).toBeCloseTo(120.5, 2);
    expect(mapaKpis.get('Concluídos sem preço definido')).toBe('1');

    // Seção Por serviço: Corte (120.5) antes de Barba (0)
    const idxPorServico = linhasResumo.findIndex((l) => l[0] === 'Por serviço');
    expect(linhasResumo[idxPorServico + 2]).toEqual(['Corte', '3', '1', '0', '1', '120.5', '1']);
    expect(linhasResumo[idxPorServico + 3]).toEqual(['Barba', '3', '1', '1', '0', '0', '0']);
    expect(linhasResumo[idxPorServico + 4]).toEqual(['Total', '6', '2', '1', '1', '120.5', '1']);

    // Seção Por profissional: Bruno (120.5) antes de Carla (0)
    const idxPorProf = linhasResumo.findIndex((l) => l[0] === 'Por profissional');
    expect(linhasResumo[idxPorProf + 2]).toEqual(['Bruno', '3', '2', '1', '0', '120.5', '1']);
    expect(linhasResumo[idxPorProf + 3]).toEqual(['Carla', '3', '0', '0', '1', '0', '0']);
    expect(linhasResumo[idxPorProf + 4]).toEqual(['Total', '6', '2', '1', '1', '120.5', '1']);

    // Seção Por meio de pagamento: Pix (120.5) antes de Não informado (0)
    const idxPorPagamento = linhasResumo.findIndex((l) => l[0] === 'Por meio de pagamento');
    expect(linhasResumo[idxPorPagamento + 1]).toEqual([
      'Meio de pagamento',
      'Concluídos',
      'Receita concluída',
      '% da receita',
    ]);
    expect(linhasResumo[idxPorPagamento + 2]).toEqual(['Pix', '1', '120.5', '1']);
    expect(linhasResumo[idxPorPagamento + 3]).toEqual(['Não informado', '1', '0', '0']);
    expect(linhasResumo[idxPorPagamento + 4]).toEqual(['Total', '2', '120.5', '1']);

    // Aba Agendamentos
    const sheetAgendamentos = entradas.get('xl/worksheets/sheet2.xml')!;
    expect(sheetAgendamentos).toContain('state="frozen"');
    expect(sheetAgendamentos).toContain('<autoFilter ref="A1:P7"/>');
    // Texto iniciado por '=' deve ser inlineStr, nunca <f>
    expect(sheetAgendamentos).not.toContain('<f>');
    expect(sheetAgendamentos).toContain(
      'Cliente pediu café &lt;especial&gt; &amp; &quot;silêncio&quot; &apos;ok&apos;',
    );
    expect(sheetAgendamentos).not.toContain('\x00');

    const linhasAgendamentos = extrairLinhasXml(sheetAgendamentos);
    expect(linhasAgendamentos).toHaveLength(7); // cabeçalho + 6 registros

    // Virada de dia UTC -> BRT
    expect(linhasAgendamentos[1]).toEqual([
      '1',
      '09/05/2026',
      '22:30',
      'Sábado',
      'Concluído',
      'Ana &amp; Silva',
      '+55 (11) 99999-8888',
      'Bruno',
      'Corte',
      '45',
      '15',
      '120.5',
      'Pix',
      'Sim',
      'Cliente pediu café &lt;especial&gt; &amp; &quot;silêncio&quot; &apos;ok&apos;',
      '08/05/2026 12:00',
    ]);

    // Preço nulo fica vazio, meio de pagamento nulo concluído vira 'Não informado' e nome nulo vira 'Sem nome'
    expect(linhasAgendamentos[2][5]).toBe('Sem nome');
    expect(linhasAgendamentos[2][6]).toBe('+55 (11) 3333-4444');
    expect(linhasAgendamentos[2][11]).toBe('');
    expect(linhasAgendamentos[2][12]).toBe('Não informado');
    expect(linhasAgendamentos[2][13]).toBe('Não');

    // Não concluídos deixam meio de pagamento vazio; telefone internacional e fórmula neutralizada como texto
    expect(linhasAgendamentos[3][6]).toBe('+14155550199');
    expect(linhasAgendamentos[3][12]).toBe('');
    expect(linhasAgendamentos[3][14]).toBe('=SUM(A1:A2)');
  });

  it('trata lista vazia sem erros e mostra "—" na taxa de comparecimento', () => {
    const buffer = gerarPlanilhaReceita({
      agendamentos: [],
      rotuloPeriodo: 'Todo o histórico',
      geradoEm: new Date('2026-05-15T15:00:00.000Z'),
    });

    const entradas = extrairEntradasZip(buffer);
    const linhasResumo = extrairLinhasXml(entradas.get('xl/worksheets/sheet1.xml')!);
    const mapaKpis = new Map(linhasResumo.filter((l) => l.length >= 2).map((l) => [l[0], l[1]]));

    expect(mapaKpis.get('Total de agendamentos')).toBe('0');
    expect(mapaKpis.get('Taxa de comparecimento')).toBe('—');
    expect(mapaKpis.get('Ticket médio')).toBe('0');
    expect(entradas.get('xl/worksheets/sheet1.xml')).toContain('Nenhum agendamento no período.');
    expect(entradas.get('xl/worksheets/sheet1.xml')).toContain(
      'Nenhum agendamento concluído no período.',
    );

    const linhasAgendamentos = extrairLinhasXml(entradas.get('xl/worksheets/sheet2.xml')!);
    expect(linhasAgendamentos).toHaveLength(1);
    expect(entradas.get('xl/worksheets/sheet2.xml')).toContain('<autoFilter ref="A1:P1"/>');
  });
});
