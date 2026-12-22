'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useApiPolling } from '@/hooks/useApiPolling';
import { limparCacheApi } from '@/lib/cacheApi';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { LoadingState } from '@/components/ui/LoadingState';
import { ErrorState } from '@/components/ui/ErrorState';
import { CalendarioMensal } from '@/components/ui/CalendarioMensal';
import {
  adicionarDiasYYYYMMDD,
  adicionarMesesYYYYMMDD,
  formatarDataCurtaDDMMYYYY,
  normalizarIntervaloDatas,
  obterHojeYYYYMMDD,
} from '@/lib/calendario';

import { formatarMeioPagamento, type MeioPagamento } from '@/lib/pagamento';

type PeriodoReceita = 'mes' | 'hoje' | 'semana' | 'personalizado' | 'tudo';

type Receita = {
  totalGeral: number;
  quantidadeSemPreco: number;
  porServico: {
    servicoId: number;
    servicoNome: string;
    quantidade: number;
    total: number;
  }[];
  porMeioPagamento: {
    meioPagamento: MeioPagamento | null;
    quantidade: number;
    total: number;
  }[];
};

const OPCOES_PERIODO: { id: PeriodoReceita; label: string }[] = [
  { id: 'mes', label: 'Este mês' },
  { id: 'hoje', label: 'Hoje' },
  { id: 'semana', label: 'Últimos 7 dias' },
  { id: 'personalizado', label: 'Personalizado' },
  { id: 'tudo', label: 'Desde sempre' },
];

function formatarMoeda(valor: number): string {
  return valor.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

export function SecaoReceita() {
  const hojeInicial = useMemo(() => obterHojeYYYYMMDD(), []);
  const [periodo, setPeriodo] = useState<PeriodoReceita>('mes');
  const [dataInicioCustom, setDataInicioCustom] = useState(() => `${hojeInicial.slice(0, 8)}01`);
  const [dataFimCustom, setDataFimCustom] = useState(() => hojeInicial);
  const [mesCalendario, setMesCalendario] = useState(() => hojeInicial);
  const [ancoraSelecao, setAncoraSelecao] = useState<string | null>(null);
  const [exportando, setExportando] = useState(false);
  const [erroExportacao, setErroExportacao] = useState<string | null>(null);

  const { dataInicio, dataFim } = useMemo(() => {
    const hojeStr = obterHojeYYYYMMDD();
    if (periodo === 'tudo') return { dataInicio: '', dataFim: '' };
    if (periodo === 'personalizado') {
      const normalizado = normalizarIntervaloDatas(dataInicioCustom, dataFimCustom);
      return { dataInicio: normalizado.inicio, dataFim: normalizado.fim };
    }
    if (periodo === 'hoje') {
      return { dataInicio: hojeStr, dataFim: hojeStr };
    }
    if (periodo === 'semana') {
      return { dataInicio: adicionarDiasYYYYMMDD(hojeStr, -6), dataFim: hojeStr };
    }
    return { dataInicio: `${hojeStr.slice(0, 8)}01`, dataFim: hojeStr };
  }, [periodo, dataInicioCustom, dataFimCustom]);

  const caminho = useMemo(() => {
    const params = new URLSearchParams();
    if (dataInicio && dataFim) {
      params.set('dataInicio', dataInicio);
      params.set('dataFim', dataFim);
    }
    return `/api/agendamentos/receita?${params.toString()}`;
  }, [dataInicio, dataFim]);

  const receitaEstado = useApiPolling<Receita>(caminho, 30000);

  function selecionarDiaNoCalendario(diaYYYYMMDD: string) {
    if (!ancoraSelecao) {
      setAncoraSelecao(diaYYYYMMDD);
      setDataInicioCustom(diaYYYYMMDD);
      setDataFimCustom(diaYYYYMMDD);
      return;
    }

    const normalizado = normalizarIntervaloDatas(ancoraSelecao, diaYYYYMMDD);
    setDataInicioCustom(normalizado.inicio);
    setDataFimCustom(normalizado.fim);
    setAncoraSelecao(null);
  }

  function aplicarAtalhoPersonalizado(tipo: '7dias' | 'mesAtual' | 'mesAnterior') {
    const hojeStr = obterHojeYYYYMMDD();
    setAncoraSelecao(null);
    if (tipo === '7dias') {
      const ini = adicionarDiasYYYYMMDD(hojeStr, -6);
      setDataInicioCustom(ini);
      setDataFimCustom(hojeStr);
      setMesCalendario(hojeStr);
      return;
    }
    if (tipo === 'mesAtual') {
      const ini = `${hojeStr.slice(0, 8)}01`;
      setDataInicioCustom(ini);
      setDataFimCustom(hojeStr);
      setMesCalendario(hojeStr);
      return;
    }
    const primeiroMesAtual = `${hojeStr.slice(0, 8)}01`;
    const primeiroMesAnterior = adicionarMesesYYYYMMDD(primeiroMesAtual, -1);
    const ultimoMesAnterior = adicionarDiasYYYYMMDD(primeiroMesAtual, -1);
    setDataInicioCustom(primeiroMesAnterior);
    setDataFimCustom(ultimoMesAnterior);
    setMesCalendario(primeiroMesAnterior);
  }

  async function exportarPlanilha() {
    setErroExportacao(null);
    setExportando(true);
    try {
      const params = new URLSearchParams();
      if (dataInicio && dataFim) {
        params.set('dataInicio', dataInicio);
        params.set('dataFim', dataFim);
      }
      const query = params.toString();
      const url = query
        ? `/api/agendamentos/receita/exportar?${query}`
        : '/api/agendamentos/receita/exportar';

      const response = await fetch(url, {
        credentials: 'include',
        cache: 'no-store',
      });

      if (response.status === 401) {
        limparCacheApi();
        // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- redirecionamento imediato após 401 fora do ciclo React
        window.location.assign('/painel/login');
        return;
      }

      if (!response.ok) {
        const corpo = await response.json().catch(() => null);
        setErroExportacao(corpo?.error ?? 'Não foi possível exportar a planilha.');
        return;
      }

      const contentDisposition = response.headers.get('Content-Disposition') ?? '';
      const matchNome = contentDisposition.match(/filename="([^"]+)"/);
      const nomeFallback =
        dataInicio && dataFim
          ? dataInicio === dataFim
            ? `receita-agendamentos-${dataInicio}.xlsx`
            : `receita-agendamentos-${dataInicio}_a_${dataFim}.xlsx`
          : 'receita-agendamentos-completo.xlsx';
      const nomeArquivo = matchNome?.[1] ?? nomeFallback;

      const blob = await response.blob();
      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = objectUrl;
      link.download = nomeArquivo;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(objectUrl);
    } catch {
      setErroExportacao('Erro ao baixar a planilha. Tente novamente.');
    } finally {
      setExportando(false);
    }
  }

  const rotuloPeriodo =
    periodo === 'tudo'
      ? 'Todo o histórico concluído'
      : dataInicio === dataFim
        ? formatarDataCurtaDDMMYYYY(dataInicio)
        : `${formatarDataCurtaDDMMYYYY(dataInicio)} até ${formatarDataCurtaDDMMYYYY(dataFim)}`;

  const totalServicos =
    receitaEstado.status === 'sucesso'
      ? receitaEstado.dados.porServico.reduce((acc, s) => acc + s.quantidade, 0)
      : 0;

  return (
    <div className="animate-painel flex flex-col gap-5">
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div
            role="group"
            aria-label="Período da receita"
            className="flex flex-wrap items-center gap-1.5"
          >
            {OPCOES_PERIODO.map((opcao) => {
              const ativo = periodo === opcao.id;
              return (
                <button
                  key={opcao.id}
                  type="button"
                  aria-pressed={ativo}
                  onClick={() => {
                    setPeriodo(opcao.id);
                    setErroExportacao(null);
                    if (opcao.id === 'personalizado') {
                      setAncoraSelecao(null);
                      setMesCalendario(dataFim || obterHojeYYYYMMDD());
                    }
                  }}
                  className={`foco-visivel cursor-pointer rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors ${
                    ativo
                      ? 'border-acento bg-acento text-acento-tinta shadow-2xs'
                      : 'border-borda bg-elevated text-tinta-secundaria hover:border-borda-forte hover:bg-subtle hover:text-tinta'
                  }`}
                >
                  {opcao.label}
                </button>
              );
            })}
          </div>

          <Button
            type="button"
            variante="secundario"
            tamanho="sm"
            onClick={exportarPlanilha}
            disabled={exportando}
            aria-busy={exportando}
          >
            <svg
              aria-hidden="true"
              className="h-4 w-4"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
              <polyline points="7 10 12 15 17 10" />
              <line x1="12" x2="12" y1="15" y2="3" />
            </svg>
            {exportando ? 'Exportando…' : 'Exportar planilha (.xlsx)'}
          </Button>
        </div>

        {erroExportacao && (
          <p
            role="alert"
            className="rounded-lg border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-3 py-2 text-xs text-[var(--status-danger-ink)]"
          >
            {erroExportacao}
          </p>
        )}

        <p className="text-xs text-tinta-suave">
          Período analisado:{' '}
          <span className="font-mono font-semibold text-tinta tabular-nums">{rotuloPeriodo}</span>
        </p>

        {periodo === 'personalizado' && (
          <Card className="animate-painel flex flex-col gap-4 p-4 sm:p-5">
            <div className="flex flex-col gap-2 border-b border-borda pb-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="text-sm font-semibold text-tinta">
                  Selecionar intervalo personalizado
                </h2>
                <p className="text-xs text-tinta-suave">
                  {ancoraSelecao
                    ? `Início em ${formatarDataCurtaDDMMYYYY(ancoraSelecao)}. Clique na data final para fechar o intervalo.`
                    : 'Clique no dia inicial e depois no dia final, ou ajuste pelas datas abaixo.'}
                </p>
              </div>
              <div className="flex flex-wrap gap-1.5">
                <Button
                  type="button"
                  variante="secundario"
                  tamanho="sm"
                  onClick={() => aplicarAtalhoPersonalizado('7dias')}
                >
                  7 dias
                </Button>
                <Button
                  type="button"
                  variante="secundario"
                  tamanho="sm"
                  onClick={() => aplicarAtalhoPersonalizado('mesAtual')}
                >
                  Este mês
                </Button>
                <Button
                  type="button"
                  variante="secundario"
                  tamanho="sm"
                  onClick={() => aplicarAtalhoPersonalizado('mesAnterior')}
                >
                  Mês anterior
                </Button>
              </div>
            </div>

            <CalendarioMensal
              ariaLabel="Calendário para selecionar período da receita"
              mesReferencia={mesCalendario}
              onMudarMesReferencia={setMesCalendario}
              onSelecionarDia={selecionarDiaNoCalendario}
              intervaloInicio={dataInicio}
              intervaloFim={dataFim}
              carregando={receitaEstado.status === 'carregando'}
              onIrParaHoje={() => {
                const hojeStr = obterHojeYYYYMMDD();
                setAncoraSelecao(null);
                setDataInicioCustom(hojeStr);
                setDataFimCustom(hojeStr);
              }}
              descreverDia={(dia) => {
                if (dia.data === dataInicio && dia.data === dataFim) return 'data selecionada';
                if (dia.data === dataInicio) return 'início do período';
                if (dia.data === dataFim) return 'fim do período';
                if (dia.data > dataInicio && dia.data < dataFim) return 'dentro do período';
                return '';
              }}
            />

            <div className="flex flex-wrap items-center gap-2 border-t border-borda pt-3">
              <label className="flex items-center gap-2 text-xs font-medium text-tinta-suave">
                <span>De</span>
                <input
                  aria-label="Data inicial"
                  type="date"
                  value={dataInicioCustom}
                  onChange={(e) => {
                    setAncoraSelecao(null);
                    setDataInicioCustom(e.target.value);
                    if (e.target.value) setMesCalendario(e.target.value);
                  }}
                  className="campo-base font-mono tabular-nums"
                />
              </label>
              <label className="flex items-center gap-2 text-xs font-medium text-tinta-suave">
                <span>Até</span>
                <input
                  aria-label="Data final"
                  type="date"
                  value={dataFimCustom}
                  onChange={(e) => {
                    setAncoraSelecao(null);
                    setDataFimCustom(e.target.value);
                  }}
                  className="campo-base font-mono tabular-nums"
                />
              </label>
            </div>
          </Card>
        )}
      </div>

      {receitaEstado.status === 'carregando' && <LoadingState texto="Calculando receita…" />}
      {receitaEstado.status === 'erro' && <ErrorState mensagem={receitaEstado.mensagem} />}

      {receitaEstado.status === 'sucesso' && (
        <>
          <Card className="relative overflow-hidden">
            <div aria-hidden="true" className="absolute inset-x-0 top-0 h-1 bg-acento" />
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div>
                <p className="text-xs font-medium text-tinta-suave">Total no período</p>
                <p className="mt-2 font-mono text-3xl font-bold tracking-tight text-tinta tabular-nums">
                  {formatarMoeda(receitaEstado.dados.totalGeral)}
                </p>
              </div>
              <div className="text-right">
                <p className="text-xs font-medium text-tinta-suave">Atendimentos concluídos</p>
                <p className="mt-1 font-mono text-xl font-bold text-tinta-secundaria tabular-nums">
                  {totalServicos}
                </p>
              </div>
            </div>
            {receitaEstado.dados.quantidadeSemPreco > 0 && (
              <p className="mt-2 text-xs text-tinta-suave">
                {receitaEstado.dados.quantidadeSemPreco} agendamento(s) concluído(s) sem preço
                definido (somam R$ 0,00). Ajuste os valores em{' '}
                <Link href="/painel/servicos" className="font-medium text-acento hover:underline">
                  Serviços
                </Link>
                .
              </p>
            )}
          </Card>

          <Card>
            <h2 className="mb-3 border-b border-borda pb-3 text-base font-semibold text-tinta">
              Por serviço
            </h2>
            {receitaEstado.dados.porServico.length === 0 ? (
              <p className="py-4 text-center text-xs text-tinta-suave">
                Nenhum agendamento concluído nesse período.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[320px] text-sm">
                  <thead>
                    <tr className="border-b border-borda text-left text-xs text-tinta-suave">
                      <th className="pb-2.5 font-semibold">Serviço</th>
                      <th className="pb-2.5 font-semibold">Qtd.</th>
                      <th className="pb-2.5 text-right font-semibold">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-borda">
                    {receitaEstado.dados.porServico.map((linha) => {
                      const percentual =
                        receitaEstado.dados.totalGeral > 0
                          ? Math.round((linha.total / receitaEstado.dados.totalGeral) * 100)
                          : 0;
                      return (
                        <tr key={linha.servicoId}>
                          <td className="py-2.5 pr-3">
                            <div className="font-medium text-tinta">{linha.servicoNome}</div>
                            <div className="mt-1 h-1.5 w-full max-w-[180px] overflow-hidden rounded-full bg-subtle">
                              <div
                                className="h-full rounded-full bg-acento transition-[width] duration-300"
                                style={{
                                  width: `${Math.max(percentual, linha.total > 0 ? 4 : 0)}%`,
                                }}
                              />
                            </div>
                          </td>
                          <td className="py-2.5 font-mono text-tinta-secundaria tabular-nums">
                            {linha.quantidade}
                          </td>
                          <td className="py-2.5 text-right font-mono font-semibold text-tinta tabular-nums">
                            {formatarMoeda(linha.total)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          <Card>
            <h2 className="mb-3 border-b border-borda pb-3 text-base font-semibold text-tinta">
              Por meio de pagamento
            </h2>
            {receitaEstado.dados.porMeioPagamento.length === 0 ? (
              <p className="py-4 text-center text-xs text-tinta-suave">
                Nenhum agendamento concluído nesse período.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[320px] text-sm">
                  <thead>
                    <tr className="border-b border-borda text-left text-xs text-tinta-suave">
                      <th className="pb-2.5 font-semibold">Meio de pagamento</th>
                      <th className="pb-2.5 font-semibold">Qtd.</th>
                      <th className="pb-2.5 text-right font-semibold">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-borda">
                    {receitaEstado.dados.porMeioPagamento.map((linha) => {
                      const percentual =
                        receitaEstado.dados.totalGeral > 0
                          ? Math.round((linha.total / receitaEstado.dados.totalGeral) * 100)
                          : 0;
                      const chave = linha.meioPagamento ?? 'nao_informado';
                      return (
                        <tr key={chave}>
                          <td className="py-2.5 pr-3">
                            <div className="font-medium text-tinta">
                              {formatarMeioPagamento(linha.meioPagamento)}
                            </div>
                            <div className="mt-1 h-1.5 w-full max-w-[180px] overflow-hidden rounded-full bg-subtle">
                              <div
                                className="h-full rounded-full bg-acento transition-[width] duration-300"
                                style={{
                                  width: `${Math.max(percentual, linha.total > 0 ? 4 : 0)}%`,
                                }}
                              />
                            </div>
                          </td>
                          <td className="py-2.5 font-mono text-tinta-secundaria tabular-nums">
                            {linha.quantidade}
                          </td>
                          <td className="py-2.5 text-right font-mono font-semibold text-tinta tabular-nums">
                            {formatarMoeda(linha.total)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </>
      )}
    </div>
  );
}
