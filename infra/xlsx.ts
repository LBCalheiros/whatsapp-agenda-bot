import { deflateRawSync } from 'node:zlib';

export type EstiloCelula =
  | 'padrao'
  | 'titulo'
  | 'subtitulo'
  | 'cabecalho'
  | 'texto'
  | 'textoZebra'
  | 'inteiro'
  | 'inteiroZebra'
  | 'moeda'
  | 'moedaZebra'
  | 'percentual'
  | 'percentualZebra'
  | 'totalTexto'
  | 'totalInteiro'
  | 'totalMoeda'
  | 'totalPercentual'
  | 'kpiRotulo';

export type CelulaXlsx =
  | { tipo: 'texto'; valor: string; estilo?: EstiloCelula }
  | { tipo: 'inteiro' | 'moeda' | 'percentual'; valor: number; estilo?: EstiloCelula }
  | { tipo: 'vazio'; estilo?: EstiloCelula };

export type AbaXlsx = {
  nome: string;
  largurasColunas: number[];
  linhas: CelulaXlsx[][];
  congelarCabecalho?: boolean;
  autoFiltroColunas?: number;
};

const MAPA_ESTILO: Record<EstiloCelula, number> = {
  padrao: 0,
  titulo: 1,
  subtitulo: 2,
  cabecalho: 3,
  texto: 4,
  textoZebra: 5,
  inteiro: 6,
  inteiroZebra: 7,
  moeda: 8,
  moedaZebra: 9,
  percentual: 10,
  percentualZebra: 11,
  totalTexto: 12,
  totalInteiro: 13,
  totalMoeda: 14,
  totalPercentual: 15,
  kpiRotulo: 16,
};

const TABELA_CRC32 = (() => {
  const tabela = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let crc = i;
    for (let j = 0; j < 8; j++) {
      crc = (crc & 1) !== 0 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
    }
    tabela[i] = crc >>> 0;
  }
  return tabela;
})();

function calcularCrc32(dados: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < dados.length; i++) {
    crc = (crc >>> 8) ^ TABELA_CRC32[(crc ^ dados[i]) & 0xff];
  }
  return (crc ^ 0xffffffff) >>> 0;
}

type EntradaZip = {
  nome: string;
  conteudo: Buffer;
};

function montarZip(entradas: EntradaZip[]): Buffer {
  const partesLocais: Buffer[] = [];
  const partesCentral: Buffer[] = [];
  let offset = 0;

  for (const entrada of entradas) {
    const nomeBytes = Buffer.from(entrada.nome, 'utf8');
    const naoComprimido = entrada.conteudo;
    const comprimido = deflateRawSync(naoComprimido);
    const crc = calcularCrc32(naoComprimido);

    const headerLocal = Buffer.alloc(30);
    headerLocal.writeUInt32LE(0x04034b50, 0); // assinatura Local File Header
    headerLocal.writeUInt16LE(20, 4); // version needed to extract
    headerLocal.writeUInt16LE(0x0800, 6); // flag UTF-8
    headerLocal.writeUInt16LE(8, 8); // método DEFLATE
    headerLocal.writeUInt16LE(0, 10); // mod time
    headerLocal.writeUInt16LE(0, 12); // mod date
    headerLocal.writeUInt32LE(crc, 14);
    headerLocal.writeUInt32LE(comprimido.length, 18);
    headerLocal.writeUInt32LE(naoComprimido.length, 22);
    headerLocal.writeUInt16LE(nomeBytes.length, 26);
    headerLocal.writeUInt16LE(0, 28); // extra length

    partesLocais.push(headerLocal, nomeBytes, comprimido);

    const headerCentral = Buffer.alloc(46);
    headerCentral.writeUInt32LE(0x02014b50, 0); // assinatura Central Directory Header
    headerCentral.writeUInt16LE(20, 4); // version made by
    headerCentral.writeUInt16LE(20, 6); // version needed
    headerCentral.writeUInt16LE(0x0800, 8); // flag UTF-8
    headerCentral.writeUInt16LE(8, 10); // método DEFLATE
    headerCentral.writeUInt16LE(0, 12); // mod time
    headerCentral.writeUInt16LE(0, 14); // mod date
    headerCentral.writeUInt32LE(crc, 16);
    headerCentral.writeUInt32LE(comprimido.length, 20);
    headerCentral.writeUInt32LE(naoComprimido.length, 24);
    headerCentral.writeUInt16LE(nomeBytes.length, 28);
    headerCentral.writeUInt16LE(0, 30); // extra length
    headerCentral.writeUInt16LE(0, 32); // file comment length
    headerCentral.writeUInt16LE(0, 34); // disk number start
    headerCentral.writeUInt16LE(0, 36); // internal file attrs
    headerCentral.writeUInt32LE(0, 38); // external file attrs
    headerCentral.writeUInt32LE(offset, 42); // offset relative to start

    partesCentral.push(headerCentral, nomeBytes);

    offset += headerLocal.length + nomeBytes.length + comprimido.length;
  }

  const tamanhoCentral = partesCentral.reduce((soma, b) => soma + b.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0); // assinatura End of Central Directory
  eocd.writeUInt16LE(0, 4); // disk number
  eocd.writeUInt16LE(0, 6); // disk with central dir
  eocd.writeUInt16LE(entradas.length, 8); // total entries on this disk
  eocd.writeUInt16LE(entradas.length, 10); // total entries
  eocd.writeUInt32LE(tamanhoCentral, 12); // size of central dir
  eocd.writeUInt32LE(offset, 16); // offset of central dir
  eocd.writeUInt16LE(0, 20); // comment length

  return Buffer.concat([...partesLocais, ...partesCentral, eocd]);
}

export function escaparXml(texto: string): string {
  return texto
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function sanitizarNomeAba(nome: string): string {
  const limpo = nome.replace(/[\\/?*[\]:]/g, ' ').trim();
  const base = limpo.length > 0 ? limpo : 'Planilha';
  return base.slice(0, 31);
}

function letraColuna(indiceZero: number): string {
  let n = indiceZero + 1;
  let resultado = '';
  while (n > 0) {
    const resto = (n - 1) % 26;
    resultado = String.fromCharCode(65 + resto) + resultado;
    n = Math.floor((n - 1) / 26);
  }
  return resultado;
}

function estiloPadraoDaCelula(celula: CelulaXlsx): EstiloCelula {
  if (celula.estilo) return celula.estilo;
  switch (celula.tipo) {
    case 'inteiro':
      return 'inteiro';
    case 'moeda':
      return 'moeda';
    case 'percentual':
      return 'percentual';
    case 'texto':
      return 'texto';
    default:
      return 'padrao';
  }
}

function serializarCelula(celula: CelulaXlsx, ref: string): string {
  const estiloId = MAPA_ESTILO[estiloPadraoDaCelula(celula)];

  if (celula.tipo === 'vazio') {
    return `<c r="${ref}" s="${estiloId}"/>`;
  }

  if (celula.tipo === 'texto') {
    const valorSeguro = escaparXml(celula.valor);
    return `<c r="${ref}" s="${estiloId}" t="inlineStr"><is><t xml:space="preserve">${valorSeguro}</t></is></c>`;
  }

  const numero = Number.isFinite(celula.valor) ? celula.valor : 0;
  return `<c r="${ref}" s="${estiloId}"><v>${numero}</v></c>`;
}

function gerarXmlPlanilha(aba: AbaXlsx): string {
  const colsXml = aba.largurasColunas
    .map((largura, i) => `<col min="${i + 1}" max="${i + 1}" width="${largura}" customWidth="1"/>`)
    .join('');

  const sheetViewsXml = aba.congelarCabecalho
    ? `<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>`
    : `<sheetViews><sheetView workbookViewId="0"/></sheetViews>`;

  const rowsXml = aba.linhas
    .map((linha, idxLinha) => {
      const numLinha = idxLinha + 1;
      const celulasXml = linha
        .map((celula, idxCol) => serializarCelula(celula, `${letraColuna(idxCol)}${numLinha}`))
        .join('');
      return `<row r="${numLinha}">${celulasXml}</row>`;
    })
    .join('');

  const autoFiltroXml =
    aba.autoFiltroColunas && aba.autoFiltroColunas > 0 && aba.linhas.length > 0
      ? `<autoFilter ref="A1:${letraColuna(aba.autoFiltroColunas - 1)}${aba.linhas.length}"/>`
      : '';

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  ${sheetViewsXml}
  <cols>${colsXml}</cols>
  <sheetData>${rowsXml}</sheetData>
  ${autoFiltroXml}
</worksheet>`;
}

function gerarXmlEstilos(): string {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <numFmts count="3">
    <numFmt numFmtId="164" formatCode="#,##0"/>
    <numFmt numFmtId="165" formatCode="&quot;R$ &quot;#,##0.00"/>
    <numFmt numFmtId="166" formatCode="0.0%"/>
  </numFmts>
  <fonts count="5">
    <font><sz val="10"/><color rgb="FF1E293B"/><name val="Calibri"/></font>
    <font><b/><sz val="13"/><color rgb="FF1E293B"/><name val="Calibri"/></font>
    <font><sz val="10"/><color rgb="FF475569"/><name val="Calibri"/></font>
    <font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>
    <font><b/><sz val="10"/><color rgb="FF1E293B"/><name val="Calibri"/></font>
  </fonts>
  <fills count="5">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF1E293B"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFF8FAFC"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFF1F5F9"/></patternFill></fill>
  </fills>
  <borders count="4">
    <border><left/><right/><top/><bottom/><diagonal/></border>
    <border>
      <left style="thin"><color rgb="FF1E293B"/></left>
      <right style="thin"><color rgb="FF1E293B"/></right>
      <top style="thin"><color rgb="FF1E293B"/></top>
      <bottom style="thin"><color rgb="FF1E293B"/></bottom>
      <diagonal/>
    </border>
    <border>
      <left style="thin"><color rgb="FFE2E8F0"/></left>
      <right style="thin"><color rgb="FFE2E8F0"/></right>
      <top style="thin"><color rgb="FFE2E8F0"/></top>
      <bottom style="thin"><color rgb="FFE2E8F0"/></bottom>
      <diagonal/>
    </border>
    <border>
      <left style="thin"><color rgb="FFE2E8F0"/></left>
      <right style="thin"><color rgb="FFE2E8F0"/></right>
      <top style="medium"><color rgb="FF94A3B8"/></top>
      <bottom style="thin"><color rgb="FF94A3B8"/></bottom>
      <diagonal/>
    </border>
  </borders>
  <cellStyleXfs count="1">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0"/>
  </cellStyleXfs>
  <cellXfs count="17">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment vertical="center"/></xf>
    <xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment vertical="center"/></xf>
    <xf numFmtId="0" fontId="3" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>
    <xf numFmtId="0" fontId="0" fillId="0" borderId="2" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>
    <xf numFmtId="0" fontId="0" fillId="3" borderId="2" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>
    <xf numFmtId="164" fontId="0" fillId="0" borderId="2" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="164" fontId="0" fillId="3" borderId="2" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="165" fontId="0" fillId="0" borderId="2" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="165" fontId="0" fillId="3" borderId="2" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="166" fontId="0" fillId="0" borderId="2" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="166" fontId="0" fillId="3" borderId="2" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="0" fontId="4" fillId="4" borderId="3" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>
    <xf numFmtId="164" fontId="4" fillId="4" borderId="3" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="165" fontId="4" fillId="4" borderId="3" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="166" fontId="4" fillId="4" borderId="3" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="0" fontId="4" fillId="3" borderId="2" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>
  </cellXfs>
  <cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;
}

export function gerarXlsx(abas: AbaXlsx[]): Buffer {
  const nomesUnicos = new Set<string>();
  const abasSanitizadas = abas.map((aba, idx) => {
    const base = sanitizarNomeAba(aba.nome);
    let nomeFinal = base;
    let sufixo = 2;
    while (nomesUnicos.has(nomeFinal)) {
      const tag = ` ${sufixo}`;
      nomeFinal = `${base.slice(0, 31 - tag.length)}${tag}`;
      sufixo++;
    }
    nomesUnicos.add(nomeFinal);
    return { ...aba, nome: nomeFinal, numero: idx + 1 };
  });

  const overridesPlanilhas = abasSanitizadas
    .map(
      (a) =>
        `<Override PartName="/xl/worksheets/sheet${a.numero}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
    )
    .join('');

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
  ${overridesPlanilhas}
</Types>`;

  const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

  const sheetsXml = abasSanitizadas
    .map((a) => `<sheet name="${escaparXml(a.nome)}" sheetId="${a.numero}" r:id="rId${a.numero}"/>`)
    .join('');

  const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>${sheetsXml}</sheets>
</workbook>`;

  const relsPlanilhas = abasSanitizadas
    .map(
      (a) =>
        `<Relationship Id="rId${a.numero}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${a.numero}.xml"/>`,
    )
    .join('');

  const idEstilos = abasSanitizadas.length + 1;
  const workbookRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  ${relsPlanilhas}
  <Relationship Id="rId${idEstilos}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

  const entradas: EntradaZip[] = [
    { nome: '[Content_Types].xml', conteudo: Buffer.from(contentTypesXml, 'utf8') },
    { nome: '_rels/.rels', conteudo: Buffer.from(rootRelsXml, 'utf8') },
    { nome: 'xl/workbook.xml', conteudo: Buffer.from(workbookXml, 'utf8') },
    { nome: 'xl/_rels/workbook.xml.rels', conteudo: Buffer.from(workbookRelsXml, 'utf8') },
    { nome: 'xl/styles.xml', conteudo: Buffer.from(gerarXmlEstilos(), 'utf8') },
    ...abasSanitizadas.map((a) => ({
      nome: `xl/worksheets/sheet${a.numero}.xml`,
      conteudo: Buffer.from(gerarXmlPlanilha(a), 'utf8'),
    })),
  ];

  return montarZip(entradas);
}
