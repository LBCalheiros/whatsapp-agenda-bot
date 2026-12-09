'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useApiPolling } from '@/hooks/useApiPolling';
import { Card } from '@/components/ui/Card';
import { LoadingState } from '@/components/ui/LoadingState';
import { ErrorState } from '@/components/ui/ErrorState';
import { formatarDataYYYYMMDD } from '@/infra/data';

type PeriodoReceita = 'mes' | 'hoje' | 'tudo' | 'personalizado';

type Receita = {
  totalGeral: number;
  quantidadeSemPreco: number;
  porServico: {
    servicoId: number;
    servicoNome: string;
    quantidade: number;
    total: number;
  }[];
};

function formatarMoeda(valor: number): string {
  return valor.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

export function SecaoReceita() {
  const [periodo, setPeriodo] = useState<PeriodoReceita>('mes');
  const [dataInicioCustom, setDataInicioCustom] = useState(() => formatarDataYYYYMMDD(new Date()));
  const [dataFimCustom, setDataFimCustom] = useState(() => formatarDataYYYYMMDD(new Date()));

  const { dataInicio, dataFim } = useMemo(() => {
    if (periodo === 'tudo') return { dataInicio: '', dataFim: '' };
    if (periodo === 'personalizado')
      return { dataInicio: dataInicioCustom, dataFim: dataFimCustom };
    if (periodo === 'hoje') {
      const hojeStr = formatarDataYYYYMMDD(new Date());
      return { dataInicio: hojeStr, dataFim: hojeStr };
    }
    const hojeStr = formatarDataYYYYMMDD(new Date());
    const inicioMesStr = `${hojeStr.slice(0, 8)}01`;
    return { dataInicio: inicioMesStr, dataFim: hojeStr };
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

  return (
    <div className="animate-painel flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-2.5">
        <select
          aria-label="Período da receita"
          value={periodo}
          onChange={(e) => setPeriodo(e.target.value as PeriodoReceita)}
          className="campo-base"
        >
          <option value="mes">Este mês</option>
          <option value="hoje">Hoje</option>
          <option value="tudo">Desde sempre</option>
          <option value="personalizado">Personalizado</option>
        </select>
        {periodo === 'personalizado' && (
          <div className="flex flex-wrap items-center gap-2">
            <input
              aria-label="Data inicial"
              type="date"
              value={dataInicioCustom}
              onChange={(e) => setDataInicioCustom(e.target.value)}
              className="campo-base font-mono tabular-nums"
            />
            <span className="text-xs text-tinta-suave">até</span>
            <input
              aria-label="Data final"
              type="date"
              value={dataFimCustom}
              onChange={(e) => setDataFimCustom(e.target.value)}
              className="campo-base font-mono tabular-nums"
            />
          </div>
        )}
      </div>

      {receitaEstado.status === 'carregando' && <LoadingState texto="Calculando receita…" />}
      {receitaEstado.status === 'erro' && <ErrorState mensagem={receitaEstado.mensagem} />}

      {receitaEstado.status === 'sucesso' && (
        <>
          <Card className="relative overflow-hidden">
            <div aria-hidden="true" className="absolute inset-x-0 top-0 h-1 bg-acento" />
            <p className="text-xs font-medium text-tinta-suave">Total no período</p>
            <p className="mt-2 font-mono text-3xl font-bold tracking-tight text-tinta tabular-nums">
              {formatarMoeda(receitaEstado.dados.totalGeral)}
            </p>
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
                    {receitaEstado.dados.porServico.map((linha) => (
                      <tr key={linha.servicoId}>
                        <td className="py-2.5 font-medium text-tinta">{linha.servicoNome}</td>
                        <td className="py-2.5 font-mono text-tinta-secundaria tabular-nums">
                          {linha.quantidade}
                        </td>
                        <td className="py-2.5 text-right font-mono font-semibold text-tinta tabular-nums">
                          {formatarMoeda(linha.total)}
                        </td>
                      </tr>
                    ))}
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
