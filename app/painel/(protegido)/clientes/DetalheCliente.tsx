'use client';

import { FormEvent, useState } from 'react';
import Link from 'next/link';
import { useApiPolling } from '@/hooks/useApiPolling';
import { apiFetch, ApiError } from '@/lib/apiClient';
import { useSessao } from '@/components/painel/SessaoProvider';
import { formatarDataHoraBRT } from '@/lib/formatacao';
import { Badge, TomBadge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { ErrorState } from '@/components/ui/ErrorState';
import { SkeletonLinhas } from '@/components/ui/Skeleton';

export type DetalheClienteDados = {
  id: number;
  telefone: string;
  nome: string | null;
  nome_editado_manualmente: boolean;
  aceita_lembretes: boolean;
  criado_em: string;
  totalAgendamentos: number;
  agendamentosAtivos: number;
  concluidos: number;
  naoCompareceu: number;
  cancelados: number;
  taxaComparecimento: number | null;
  servicoMaisEscolhido: { nome: string; total: number } | null;
  horarioPreferido: string | null;
  ultimoAgendamento: string | null;
  proximoAgendamento: string | null;
  totalGasto?: number;
  agendamentosRecentes: {
    id: number;
    data_hora: string;
    status: string;
    duracao_minutos: number;
    observacoes: string | null;
    servico_nome: string;
    profissional_nome: string;
    preco?: string | null;
  }[];
};

const ROTULOS_STATUS: Record<string, string> = {
  agendado: 'Agendado',
  confirmado: 'Confirmado',
  cancelado: 'Cancelado',
  completo: 'Concluído',
  nao_compareceu: 'Não compareceu',
};

const TONS_STATUS: Record<string, TomBadge> = {
  agendado: 'info',
  confirmado: 'sucesso',
  cancelado: 'neutro',
  completo: 'acento',
  nao_compareceu: 'perigo',
};

function formatarMoeda(valor: number): string {
  return valor.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function formatarDataCadastro(iso: string): string {
  return new Date(iso).toLocaleDateString('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

function linkWhatsapp(telefone: string): string {
  return `https://wa.me/${telefone.replace(/\D/g, '')}`;
}

export type ResultadoExclusaoClienteLGPD = {
  clienteId: number;
  agendamentosRemovidos: number;
  atendimentosRemovidos: number;
  conversasBotRemovidas: number;
};

export function DetalheCliente({
  clienteId,
  onVoltarMobile,
  onAtualizado,
  onExcluido,
}: {
  clienteId: number;
  onVoltarMobile: () => void;
  onAtualizado: () => void;
  onExcluido?: (resultado: ResultadoExclusaoClienteLGPD) => void;
}) {
  const { role } = useSessao();
  const souGerente = role === 'gerente';

  const estado = useApiPolling<DetalheClienteDados>(`/api/clientes/${clienteId}`, 30000);

  const [editandoNome, setEditandoNome] = useState(false);
  const [nomeRascunho, setNomeRascunho] = useState('');
  const [salvandoNome, setSalvandoNome] = useState(false);
  const [erroNome, setErroNome] = useState<string | null>(null);
  const [excluindo, setExcluindo] = useState(false);
  const [erroExclusao, setErroExclusao] = useState<string | null>(null);

  if (estado.status === 'carregando') {
    return (
      <Card className="flex flex-col gap-4 lg:h-full">
        <div className="lg:hidden">
          <Button variante="fantasma" tamanho="sm" onClick={onVoltarMobile} className="-ml-2">
            Voltar para clientes
          </Button>
        </div>
        <SkeletonLinhas linhas={5} alturaLinha="h-[64px]" rotulo="Carregando dados do cliente…" />
      </Card>
    );
  }

  if (estado.status === 'erro') {
    return (
      <Card className="flex flex-col gap-4 lg:h-full">
        <div className="lg:hidden">
          <Button variante="fantasma" tamanho="sm" onClick={onVoltarMobile} className="-ml-2">
            Voltar para clientes
          </Button>
        </div>
        <ErrorState mensagem={estado.mensagem} />
      </Card>
    );
  }

  const cliente = estado.dados;

  function iniciarEdicao() {
    setNomeRascunho(cliente.nome ?? '');
    setErroNome(null);
    setEditandoNome(true);
  }

  async function salvarNome(evento: FormEvent) {
    evento.preventDefault();
    if (!nomeRascunho.trim()) return;

    setErroNome(null);
    setSalvandoNome(true);
    try {
      await apiFetch(`/api/clientes/${cliente.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ nome: nomeRascunho.trim() }),
      });
      setEditandoNome(false);
      onAtualizado();
    } catch (error) {
      setErroNome(error instanceof ApiError ? error.message : 'Erro inesperado');
    } finally {
      setSalvandoNome(false);
    }
  }

  async function excluirDadosLGPD() {
    const identificacao = cliente.nome ? `${cliente.nome} (${cliente.telefone})` : cliente.telefone;
    const confirmado = confirm(
      `Excluir definitivamente TODOS os dados de ${identificacao}?\n\nSerão apagados o cadastro, agendamentos, histórico, lembretes e conversas de atendimento. Essa ação atende à LGPD e não pode ser desfeita.`,
    );
    if (!confirmado) return;

    setErroExclusao(null);
    setExcluindo(true);
    try {
      const resultado = await apiFetch<ResultadoExclusaoClienteLGPD>(
        `/api/clientes/${cliente.id}`,
        {
          method: 'DELETE',
        },
      );
      onExcluido?.(resultado);
    } catch (error) {
      setErroExclusao(error instanceof ApiError ? error.message : 'Erro inesperado');
    } finally {
      setExcluindo(false);
    }
  }

  return (
    <Card className="animate-painel flex flex-col gap-5 overflow-y-auto lg:h-full">
      <div className="lg:hidden">
        <Button variante="fantasma" tamanho="sm" onClick={onVoltarMobile} className="-ml-2">
          Voltar para clientes
        </Button>
      </div>

      {/* Cabeçalho do cliente */}
      <div className="border-b border-borda pb-4">
        {editandoNome ? (
          <form onSubmit={salvarNome} className="flex flex-wrap items-center gap-2">
            <input
              aria-label="Nome do cliente"
              name="nomeCliente"
              value={nomeRascunho}
              onChange={(e) => setNomeRascunho(e.target.value)}
              maxLength={100}
              className="campo-base min-w-0 flex-1 sm:max-w-xs"
            />
            <Button type="submit" tamanho="sm" disabled={salvandoNome || !nomeRascunho.trim()}>
              {salvandoNome ? 'Salvando…' : 'Salvar'}
            </Button>
            <Button variante="fantasma" tamanho="sm" onClick={() => setEditandoNome(false)}>
              Cancelar
            </Button>
          </form>
        ) : (
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="truncate text-lg font-bold text-tinta">
                  {cliente.nome ?? 'Cliente sem nome'}
                </h2>
                <button
                  type="button"
                  onClick={iniciarEdicao}
                  className="foco-visivel cursor-pointer rounded text-xs font-medium text-acento hover:underline"
                >
                  Editar nome
                </button>
              </div>
              <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-tinta-secundaria">
                <a
                  href={linkWhatsapp(cliente.telefone)}
                  target="_blank"
                  rel="noreferrer"
                  className="foco-visivel rounded font-mono text-acento hover:underline tabular-nums"
                >
                  {cliente.telefone}
                </a>
                <span className="text-tinta-suave">
                  Cadastro: {formatarDataCadastro(cliente.criado_em)}
                </span>
              </div>
            </div>

            <Badge tom={cliente.aceita_lembretes ? 'sucesso' : 'neutro'}>
              {cliente.aceita_lembretes ? 'Aceita lembretes' : 'Sem lembretes'}
            </Badge>
          </div>
        )}

        {erroNome && (
          <div className="mt-2">
            <ErrorState mensagem={erroNome} />
          </div>
        )}

        <div className="mt-3 flex flex-wrap gap-2">
          <Link
            href={`/painel/agenda?cliente=${encodeURIComponent(cliente.telefone)}`}
            className="foco-visivel inline-flex items-center rounded-xl border border-borda bg-subtle px-3 py-1.5 text-xs font-semibold text-tinta-secundaria transition-colors hover:border-borda-forte hover:text-tinta"
          >
            Ver na Agenda
          </Link>
          <Link
            href={`/painel/atendimentos?cliente=${encodeURIComponent(cliente.telefone)}`}
            className="foco-visivel inline-flex items-center rounded-xl border border-borda bg-subtle px-3 py-1.5 text-xs font-semibold text-tinta-secundaria transition-colors hover:border-borda-forte hover:text-tinta"
          >
            Ver atendimentos
          </Link>
        </div>
      </div>

      {/* Estatísticas individuais */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="rounded-2xl border border-borda bg-subtle/50 p-3.5">
          <p className="text-xs font-medium text-tinta-suave">Taxa de comparecimento</p>
          <p className="mt-1 font-mono text-xl font-bold text-tinta tabular-nums">
            {cliente.taxaComparecimento !== null ? `${cliente.taxaComparecimento}%` : '—'}
          </p>
          {cliente.taxaComparecimento !== null ? (
            <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-borda/60">
              <div
                className="h-full rounded-full bg-acento transition-[width] duration-300"
                style={{ width: `${Math.max(cliente.taxaComparecimento, 4)}%` }}
              />
            </div>
          ) : (
            <p className="mt-1 text-[11px] text-tinta-suave">Sem atendimentos finalizados</p>
          )}
        </div>

        <div className="rounded-2xl border border-borda bg-subtle/50 p-3.5">
          <p className="text-xs font-medium text-tinta-suave">Serviço mais escolhido</p>
          <p className="mt-1 truncate text-base font-bold text-tinta">
            {cliente.servicoMaisEscolhido ? cliente.servicoMaisEscolhido.nome : '—'}
          </p>
          <p className="mt-0.5 text-[11px] text-tinta-suave">
            {cliente.servicoMaisEscolhido
              ? `${cliente.servicoMaisEscolhido.total} ${
                  cliente.servicoMaisEscolhido.total === 1 ? 'agendamento' : 'agendamentos'
                }`
              : 'Nenhum serviço registrado'}
          </p>
        </div>

        <div className="rounded-2xl border border-borda bg-subtle/50 p-3.5">
          <p className="text-xs font-medium text-tinta-suave">Horário preferido</p>
          <p className="mt-1 font-mono text-xl font-bold text-tinta tabular-nums">
            {cliente.horarioPreferido ?? '—'}
          </p>
          <p className="mt-0.5 text-[11px] text-tinta-suave">Faixa de maior recorrência</p>
        </div>

        {souGerente && cliente.totalGasto !== undefined ? (
          <div className="rounded-2xl border border-borda bg-subtle/50 p-3.5">
            <p className="text-xs font-medium text-tinta-suave">Total em serviços concluídos</p>
            <p className="mt-1 font-mono text-xl font-bold text-tinta tabular-nums">
              {formatarMoeda(cliente.totalGasto)}
            </p>
            <p className="mt-0.5 text-[11px] text-tinta-suave">
              {cliente.concluidos}{' '}
              {cliente.concluidos === 1 ? 'atendimento concluído' : 'atendimentos concluídos'}
            </p>
          </div>
        ) : (
          <div className="rounded-2xl border border-borda bg-subtle/50 p-3.5">
            <p className="text-xs font-medium text-tinta-suave">Total de agendamentos</p>
            <p className="mt-1 font-mono text-xl font-bold text-tinta tabular-nums">
              {cliente.totalAgendamentos}
            </p>
            <p className="mt-0.5 text-[11px] text-tinta-suave">
              {cliente.agendamentosAtivos} ativo(s) no momento
            </p>
          </div>
        )}
      </div>

      {/* Resumo de contagens e datas */}
      <div className="grid grid-cols-2 gap-2 rounded-2xl border border-borda bg-elevated p-3 text-center sm:grid-cols-4">
        <div>
          <p className="font-mono text-base font-bold text-tinta tabular-nums">
            {cliente.concluidos}
          </p>
          <p className="text-[11px] text-tinta-suave">Concluídos</p>
        </div>
        <div>
          <p className="font-mono text-base font-bold text-[var(--status-danger-ink)] tabular-nums">
            {cliente.naoCompareceu}
          </p>
          <p className="text-[11px] text-tinta-suave">Faltas</p>
        </div>
        <div>
          <p className="font-mono text-base font-bold text-tinta-secundaria tabular-nums">
            {cliente.cancelados}
          </p>
          <p className="text-[11px] text-tinta-suave">Cancelados</p>
        </div>
        <div>
          <p className="font-mono text-base font-bold text-acento tabular-nums">
            {cliente.agendamentosAtivos}
          </p>
          <p className="text-[11px] text-tinta-suave">Ativos</p>
        </div>
      </div>

      {(cliente.proximoAgendamento || cliente.ultimoAgendamento) && (
        <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-tinta-secundaria">
          {cliente.proximoAgendamento && (
            <span>
              Próximo:{' '}
              <strong className="font-mono text-tinta tabular-nums">
                {formatarDataHoraBRT(cliente.proximoAgendamento)}
              </strong>
            </span>
          )}
          {cliente.ultimoAgendamento && (
            <span>
              Último registro:{' '}
              <strong className="font-mono text-tinta tabular-nums">
                {formatarDataHoraBRT(cliente.ultimoAgendamento)}
              </strong>
            </span>
          )}
        </div>
      )}

      {/* Histórico recente do cliente */}
      <div className="flex flex-col gap-2.5">
        <h3 className="text-sm font-semibold text-tinta">
          Agendamentos recentes ({cliente.agendamentosRecentes.length})
        </h3>

        {cliente.agendamentosRecentes.length === 0 ? (
          <p className="rounded-xl border border-dashed border-borda p-5 text-center text-xs text-tinta-suave">
            Este cliente ainda não possui agendamentos registrados.
          </p>
        ) : (
          <ul className="flex flex-col gap-2">
            {cliente.agendamentosRecentes.map((ag) => (
              <li
                key={ag.id}
                className="flex flex-col gap-1 rounded-xl border border-borda bg-subtle/40 px-3.5 py-2.5 text-sm"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate font-semibold text-tinta">{ag.servico_nome}</span>
                  <Badge tom={TONS_STATUS[ag.status] ?? 'neutro'} className="shrink-0 text-[10px]">
                    {ROTULOS_STATUS[ag.status] ?? ag.status}
                  </Badge>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-tinta-secundaria">
                  <span className="truncate">
                    {ag.profissional_nome} · {ag.duracao_minutos} min
                    {souGerente && ag.preco !== undefined && ag.preco !== null
                      ? ` · ${formatarMoeda(Number(ag.preco))}`
                      : ''}
                  </span>
                  <span className="shrink-0 font-mono text-tinta-suave tabular-nums">
                    {formatarDataHoraBRT(ag.data_hora)}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      {souGerente && (
        <div className="mt-2 flex flex-col gap-2.5 border-t border-borda pt-4">
          <div className="flex flex-col gap-1">
            <h3 className="text-sm font-semibold text-tinta">Privacidade e LGPD</h3>
            <p className="text-xs text-tinta-suave">
              Remove definitivamente o cadastro, agendamentos, histórico, lembretes e conversas
              vinculadas a este cliente.
            </p>
          </div>
          {erroExclusao && <ErrorState mensagem={erroExclusao} />}
          <div>
            <Button variante="perigo" tamanho="sm" onClick={excluirDadosLGPD} disabled={excluindo}>
              {excluindo ? 'Apagando dados…' : 'Apagar todos os dados do cliente (LGPD)'}
            </Button>
          </div>
        </div>
      )}
    </Card>
  );
}
