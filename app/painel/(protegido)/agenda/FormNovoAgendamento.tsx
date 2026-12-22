'use client';

import { FormEvent, useMemo, useState } from 'react';
import { useApiPolling } from '@/hooks/useApiPolling';
import { apiFetch, ApiError } from '@/lib/apiClient';
import { normalizarTelefone } from '@/infra/telefone';
import {
  filtrarClientesParaSelecao,
  resolverDadosClienteAgendamento,
  type ClienteSelecionavel,
  type ModoClienteAgendamento,
} from '@/lib/selecaoCliente';
import {
  ehDataHoraManualNoPassado,
  montarCaminhoDatasManual,
  montarCaminhoHorariosManual,
  resolverEstadoGradeManual,
} from '@/lib/agendamentoManual';
import {
  extrairDataHoraBRT,
  formatarCabecalhoDia,
  formatarDataCurtaDDMMYYYY,
  gerarGradeMes,
  obterHojeYYYYMMDD,
} from '@/lib/calendario';
import { CalendarioMensal } from '@/components/ui/CalendarioMensal';
import { Skeleton } from '@/components/ui/Skeleton';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { ErrorState } from '@/components/ui/ErrorState';
import { LoadingState } from '@/components/ui/LoadingState';
import { OPCOES_MEIO_PAGAMENTO, type MeioPagamento } from '@/lib/pagamento';

type Servico = { id: number; nome: string; duracao_minutos: number; intervalo_minutos?: number };

type RespostaDatasDisponiveis = { datasDisponiveis: string[] };

type RespostaHorariosDia = { data: string; horarios: string[] };

type ProfissionalComServicos = { id: number; nome: string; servicoIds: number[] };

type RespostaClientes = {
  clientes: ClienteSelecionavel[];
};

export type AgendamentoCriado = {
  id: number;
  data_hora: string;
  observacoes: string | null;
  status: 'agendado' | 'confirmado' | 'cancelado' | 'completo' | 'nao_compareceu';
  meio_pagamento?: MeioPagamento | null;
};

export function FormNovoAgendamento({
  servicos,
  onCriado,
  onCancelar,
}: {
  servicos: Servico[];
  onCriado: (agendamento: AgendamentoCriado) => void;
  onCancelar: () => void;
}) {
  const [modoCliente, setModoCliente] = useState<ModoClienteAgendamento>('cadastrado');
  const [buscaCliente, setBuscaCliente] = useState('');
  const [clienteSelecionadoId, setClienteSelecionadoId] = useState<number | null>(null);
  const [telefone, setTelefone] = useState('');
  const [nome, setNome] = useState('');
  const [servicoId, setServicoId] = useState('');
  const [profissionalEscolhido, setProfissionalEscolhido] = useState('');
  const hoje = useMemo(() => obterHojeYYYYMMDD(), []);
  const [agoraMs, setAgoraMs] = useState(() => Date.now());
  const [mesReferencia, setMesReferencia] = useState(hoje);
  const [diaSelecionado, setDiaSelecionado] = useState<string | null>(null);
  const [hora, setHora] = useState('');
  const [ignorarIntervalo, setIgnorarIntervalo] = useState(false);
  const [meioPagamento, setMeioPagamento] = useState<MeioPagamento | null>(null);
  const [observacoes, setObservacoes] = useState('');
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const clientesEstado = useApiPolling<RespostaClientes>('/api/clientes?ordenar=nome', 60000);
  const profissionaisEstado = useApiPolling<ProfissionalComServicos[]>(
    '/api/profissionais?comServicos=true',
    60000,
  );

  const clientes = useMemo(
    () => (clientesEstado.status === 'sucesso' ? clientesEstado.dados.clientes : []),
    [clientesEstado],
  );
  const clientesFiltrados = useMemo(
    () => filtrarClientesParaSelecao(clientes, buscaCliente),
    [clientes, buscaCliente],
  );
  const clienteSelecionado = useMemo(
    () => clientes.find((c) => c.id === clienteSelecionadoId) ?? null,
    [clientes, clienteSelecionadoId],
  );

  const profissionaisDoServico = useMemo(() => {
    if (!servicoId || profissionaisEstado.status !== 'sucesso') return [];
    return profissionaisEstado.dados.filter((p) => p.servicoIds.includes(Number(servicoId)));
  }, [servicoId, profissionaisEstado]);

  const profissionalId = profissionaisDoServico.some((p) => String(p.id) === profissionalEscolhido)
    ? profissionalEscolhido
    : profissionaisDoServico.length === 1
      ? String(profissionaisDoServico[0].id)
      : '';

  const telefoneNormalizado = telefone.trim() ? normalizarTelefone(telefone) : null;
  const telefoneInvalido = telefone.trim() !== '' && telefoneNormalizado === null;
  const dadosCliente = resolverDadosClienteAgendamento({
    modo: modoCliente,
    clienteSelecionado,
    telefoneNovo: telefone,
    nomeNovo: nome,
  });

  const dataHora = diaSelecionado && hora ? `${diaSelecionado}T${hora}` : '';
  const ehNoPassado = ehDataHoraManualNoPassado(diaSelecionado, hora, hoje, agoraMs);

  const podeSalvar =
    dadosCliente !== null &&
    servicoId !== '' &&
    profissionalId !== '' &&
    dataHora !== '' &&
    (!ehNoPassado || meioPagamento !== null);

  const servicoSelecionado = servicos.find((s) => String(s.id) === servicoId);
  const duracaoMinutos = servicoSelecionado?.duracao_minutos ?? 0;
  const intervaloMinutos = servicoSelecionado?.intervalo_minutos ?? 0;
  const consultaDisponibilidade = profissionalId !== '' && duracaoMinutos > 0;
  const gradeMes = useMemo(() => gerarGradeMes(mesReferencia), [mesReferencia]);

  // A criação manual ignora expediente, bloqueios e antecedência mínima, exibindo a grade de 00:00 a 23:30
  const caminhoDatasMes = useMemo(() => {
    return montarCaminhoDatasManual({
      profissionalId,
      duracaoMinutos,
      intervaloMinutos,
      dataInicio: gradeMes.inicio,
      dataFim: gradeMes.fim,
      ignorarIntervalo,
    });
  }, [profissionalId, duracaoMinutos, intervaloMinutos, gradeMes, ignorarIntervalo]);

  const caminhoHorariosDia = useMemo(() => {
    return montarCaminhoHorariosManual({
      profissionalId,
      duracaoMinutos,
      intervaloMinutos,
      diaSelecionado,
      ignorarIntervalo,
    });
  }, [profissionalId, duracaoMinutos, intervaloMinutos, diaSelecionado, ignorarIntervalo]);

  const datasMesEstado = useApiPolling<RespostaDatasDisponiveis>(caminhoDatasMes, 60000);
  const horariosDiaEstado = useApiPolling<RespostaHorariosDia>(caminhoHorariosDia, 30000);

  const estadoGradeMes = resolverEstadoGradeManual({
    servicoSelecionado: servicoId !== '',
    profissionalSelecionado: profissionalId !== '',
    caminhoConsulta: caminhoDatasMes,
    statusPolling: datasMesEstado.status,
  });

  const estadoGradeDia = resolverEstadoGradeManual({
    servicoSelecionado: servicoId !== '',
    profissionalSelecionado: profissionalId !== '',
    caminhoConsulta: caminhoHorariosDia,
    statusPolling: horariosDiaEstado.status,
  });

  const conjuntoDatasDisponiveis = useMemo(() => {
    if (datasMesEstado.status !== 'sucesso') return new Set<string>();
    return new Set(datasMesEstado.dados.datasDisponiveis);
  }, [datasMesEstado]);

  const horariosDisponiveis =
    horariosDiaEstado.status === 'sucesso' ? horariosDiaEstado.dados.horarios : [];

  function selecionarDia(dataYYYYMMDD: string) {
    setAgoraMs(Date.now());
    setDiaSelecionado(dataYYYYMMDD);
    setHora('');
    if (!dataYYYYMMDD.startsWith(mesReferencia.slice(0, 7))) {
      setMesReferencia(dataYYYYMMDD);
    }
  }

  async function salvar(evento: FormEvent) {
    evento.preventDefault();
    if (!podeSalvar || !dadosCliente) return;

    setErro(null);
    setSalvando(true);
    try {
      const criado = await apiFetch<AgendamentoCriado>('/api/agendamentos/manual', {
        method: 'POST',
        body: JSON.stringify({
          telefone: dadosCliente.telefone,
          nomeCliente: dadosCliente.nomeCliente,
          servicoId: Number(servicoId),
          profissionalId: Number(profissionalId),
          dataHora: `${dataHora}:00-03:00`,
          observacoes: observacoes.trim() || null,
          ignorarIntervalo,
          meioPagamento: ehNoPassado ? meioPagamento : null,
        }),
      });
      onCriado(criado);
    } catch (error) {
      setErro(error instanceof ApiError ? error.message : 'Erro inesperado');
    } finally {
      setSalvando(false);
    }
  }

  function alternarParaNovoCliente(preencherDaBusca = false) {
    setModoCliente('novo');
    if (preencherDaBusca) {
      const termo = buscaCliente.trim();
      if (termo) {
        const apenasDigitos = termo.replace(/\D/g, '');
        if (
          apenasDigitos.length >= 8 &&
          apenasDigitos.length >= termo.replace(/\s/g, '').length / 2
        ) {
          setTelefone(termo);
        } else {
          setNome(termo);
        }
      }
    }
  }

  return (
    <Card className="animate-painel flex flex-col gap-4 overflow-y-auto lg:h-full">
      <div className="flex items-center justify-between gap-2 border-b border-borda pb-3">
        <h2 className="text-base font-semibold text-tinta">Novo agendamento</h2>
        <Button variante="fantasma" tamanho="sm" onClick={onCancelar} className="lg:hidden">
          Voltar
        </Button>
      </div>

      {profissionaisEstado.status === 'carregando' && <LoadingState texto="Carregando equipe…" />}
      {profissionaisEstado.status === 'erro' && (
        <ErrorState mensagem={profissionaisEstado.mensagem} />
      )}

      <form onSubmit={salvar} className="flex max-w-lg flex-col gap-4">
        <div className="flex flex-col gap-3 rounded-xl border border-borda bg-subtle/35 p-3.5">
          <div className="flex flex-col gap-1.5">
            <span className="text-sm font-medium text-tinta-secundaria">Cliente</span>
            <div
              role="radiogroup"
              aria-label="Tipo de cliente"
              className="grid grid-cols-2 rounded-xl border border-borda bg-subtle p-1"
            >
              <button
                type="button"
                role="radio"
                aria-checked={modoCliente === 'cadastrado'}
                onClick={() => setModoCliente('cadastrado')}
                className={`foco-visivel cursor-pointer rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                  modoCliente === 'cadastrado'
                    ? 'bg-elevated text-tinta shadow-2xs'
                    : 'text-tinta-suave hover:text-tinta'
                }`}
              >
                Cliente cadastrado
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={modoCliente === 'novo'}
                onClick={() => setModoCliente('novo')}
                className={`foco-visivel cursor-pointer rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                  modoCliente === 'novo'
                    ? 'bg-elevated text-tinta shadow-2xs'
                    : 'text-tinta-suave hover:text-tinta'
                }`}
              >
                Novo cliente
              </button>
            </div>
          </div>

          {modoCliente === 'cadastrado' ? (
            <div className="flex flex-col gap-2.5">
              <div>
                <label
                  htmlFor="buscar-cliente-cadastrado"
                  className="mb-1.5 block text-xs font-medium text-tinta-secundaria"
                >
                  Buscar cliente
                </label>
                <input
                  id="buscar-cliente-cadastrado"
                  type="search"
                  value={buscaCliente}
                  onChange={(e) => setBuscaCliente(e.target.value)}
                  placeholder="Buscar por nome ou telefone…"
                  className="campo-base w-full"
                />
              </div>

              {clienteSelecionado && (
                <div className="flex items-center justify-between gap-2 rounded-xl border border-acento/40 bg-acento-suave/50 px-3 py-2 text-xs">
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-tinta">
                      {clienteSelecionado.nome?.trim() || 'Cliente sem nome'}
                    </p>
                    <p className="font-mono text-[11px] text-tinta-secundaria tabular-nums">
                      {clienteSelecionado.telefone}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setClienteSelecionadoId(null)}
                    className="foco-visivel shrink-0 cursor-pointer rounded px-2 py-1 text-[11px] font-semibold text-acento-suave-tinta hover:underline"
                  >
                    Trocar
                  </button>
                </div>
              )}

              {clientesEstado.status === 'carregando' && (
                <div
                  role="status"
                  aria-live="polite"
                  aria-label="Carregando clientes cadastrados"
                  className="flex flex-col gap-1.5"
                >
                  <Skeleton className="h-11 w-full rounded-xl" />
                  <Skeleton className="h-11 w-full rounded-xl" />
                  <Skeleton className="h-11 w-full rounded-xl" />
                </div>
              )}

              {clientesEstado.status === 'erro' && (
                <ErrorState mensagem={clientesEstado.mensagem} />
              )}

              {clientesEstado.status === 'sucesso' && clientesFiltrados.length === 0 && (
                <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-borda bg-elevated p-4 text-center">
                  <p className="text-xs text-tinta-suave">
                    {buscaCliente.trim()
                      ? 'Nenhum cliente encontrado para essa busca.'
                      : 'Nenhum cliente cadastrado ainda.'}
                  </p>
                  <Button
                    type="button"
                    variante="secundario"
                    tamanho="sm"
                    onClick={() => alternarParaNovoCliente(true)}
                  >
                    Cadastrar novo cliente
                  </Button>
                </div>
              )}

              {clientesEstado.status === 'sucesso' && clientesFiltrados.length > 0 && (
                <div
                  role="listbox"
                  aria-label="Clientes cadastrados"
                  className="max-h-52 divide-y divide-borda overflow-y-auto rounded-xl border border-borda bg-elevated"
                >
                  {clientesFiltrados.map((cliente) => {
                    const selecionado = cliente.id === clienteSelecionadoId;
                    return (
                      <button
                        key={cliente.id}
                        type="button"
                        role="option"
                        aria-selected={selecionado}
                        onClick={() => setClienteSelecionadoId(selecionado ? null : cliente.id)}
                        className={`foco-visivel flex w-full cursor-pointer items-center justify-between gap-3 px-3 py-2.5 text-left transition-colors ${
                          selecionado
                            ? 'bg-acento-suave/60 text-acento-suave-tinta'
                            : 'hover:bg-subtle/60'
                        }`}
                      >
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-tinta">
                            {cliente.nome?.trim() || 'Cliente sem nome'}
                          </p>
                          <p className="font-mono text-xs text-tinta-suave tabular-nums">
                            {cliente.telefone}
                          </p>
                        </div>
                        {selecionado && (
                          <span className="shrink-0 text-xs font-semibold text-acento">
                            Selecionado
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              <div>
                <label
                  htmlFor="novo-telefone"
                  className="mb-1.5 block text-sm font-medium text-tinta-secundaria"
                >
                  Telefone do cliente
                </label>
                <input
                  id="novo-telefone"
                  name="telefone"
                  type="tel"
                  spellCheck={false}
                  value={telefone}
                  onChange={(e) => setTelefone(e.target.value)}
                  placeholder="(11) 99999-9999…"
                  className="campo-base w-full font-mono tabular-nums"
                />
                {telefoneNormalizado && (
                  <p className="mt-1.5 text-xs text-[var(--status-success-ink)]">
                    Formato salvo:{' '}
                    <span className="font-mono tabular-nums">{telefoneNormalizado}</span>
                  </p>
                )}
                {telefoneInvalido && (
                  <p className="mt-1.5 text-xs text-[var(--status-danger-ink)]">
                    Telefone inválido. Informe DDD e número.
                  </p>
                )}
              </div>

              <div>
                <label
                  htmlFor="novo-nome"
                  className="mb-1.5 block text-sm font-medium text-tinta-secundaria"
                >
                  Nome (opcional)
                </label>
                <input
                  id="novo-nome"
                  name="nomeCliente"
                  value={nome}
                  onChange={(e) => setNome(e.target.value)}
                  maxLength={100}
                  placeholder="Nome do cliente…"
                  className="campo-base w-full"
                />
                <p className="mt-1 text-xs text-tinta-suave">
                  Se o cliente já tiver nome cadastrado, o nome atual é mantido.
                </p>
              </div>
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="min-w-0">
            <label
              htmlFor="novo-servico"
              className="mb-1.5 block text-sm font-medium text-tinta-secundaria"
            >
              Serviço
            </label>
            <select
              id="novo-servico"
              name="servicoId"
              value={servicoId}
              onChange={(e) => {
                setServicoId(e.target.value);
                setHora('');
              }}
              className="campo-base w-full"
            >
              <option value="">Selecione…</option>
              {servicos.map((servico) => (
                <option key={servico.id} value={servico.id}>
                  {servico.nome}
                </option>
              ))}
            </select>
          </div>

          <div className="min-w-0">
            <label
              htmlFor="novo-profissional"
              className="mb-1.5 block text-sm font-medium text-tinta-secundaria"
            >
              Profissional
            </label>
            <select
              id="novo-profissional"
              name="profissionalId"
              value={profissionalId}
              onChange={(e) => {
                setProfissionalEscolhido(e.target.value);
                setHora('');
              }}
              disabled={!servicoId}
              className="campo-base w-full"
            >
              <option value="">{servicoId ? 'Selecione…' : 'Escolha o serviço primeiro'}</option>
              {profissionaisDoServico.map((profissional) => (
                <option key={profissional.id} value={profissional.id}>
                  {profissional.nome}
                </option>
              ))}
            </select>
            {servicoId &&
              profissionaisEstado.status === 'sucesso' &&
              profissionaisDoServico.length === 0 && (
                <p className="mt-1.5 text-xs text-[var(--status-danger-ink)]">
                  Nenhum profissional ativo atende esse serviço.
                </p>
              )}
          </div>
        </div>

        <div className="flex flex-col gap-2.5">
          <span className="block text-sm font-medium text-tinta-secundaria">Data e hora</span>
          <CalendarioMensal
            ariaLabel="Calendário mensal para o novo agendamento"
            mesReferencia={mesReferencia}
            onMudarMesReferencia={setMesReferencia}
            onSelecionarDia={selecionarDia}
            diaSelecionado={diaSelecionado}
            carregando={estadoGradeMes === 'carregando'}
            descreverDia={(dia) => {
              const sufixoPassado = dia.data < hoje ? ' (data passada)' : '';
              if (!servicoId) return `selecione o serviço primeiro${sufixoPassado}`;
              if (!profissionalId) return `selecione o profissional primeiro${sufixoPassado}`;
              return `${
                conjuntoDatasDisponiveis.has(dia.data)
                  ? 'com horários disponíveis'
                  : 'sem horários disponíveis'
              }${sufixoPassado}`;
            }}
            renderConteudoDia={(dia) => {
              if (!consultaDisponibilidade) return null;
              return (
                <span
                  aria-hidden="true"
                  className={`h-1.5 w-1.5 rounded-full ${
                    conjuntoDatasDisponiveis.has(dia.data)
                      ? 'bg-[var(--status-success-ink)]'
                      : 'bg-tinta-suave/30'
                  }`}
                />
              );
            }}
          />

          {estadoGradeMes === 'sem_servico' && (
            <p
              role="status"
              className="rounded-xl border border-dashed border-borda bg-subtle/40 px-3 py-2 text-xs text-tinta-suave"
            >
              Selecione o serviço primeiro para consultar os horários disponíveis.
            </p>
          )}

          {estadoGradeMes === 'sem_profissional' && (
            <p
              role="status"
              className="rounded-xl border border-dashed border-borda bg-subtle/40 px-3 py-2 text-xs text-tinta-suave"
            >
              Selecione o profissional para consultar os horários disponíveis.
            </p>
          )}

          {diaSelecionado && (
            <div className="flex flex-col gap-3 rounded-xl border border-borda bg-elevated p-3">
              <div className="border-b border-borda/80 pb-2">
                <p className="text-xs font-semibold text-tinta">
                  {formatarCabecalhoDia(diaSelecionado)}
                </p>
                <p className="font-mono text-[11px] text-tinta-suave tabular-nums">
                  {formatarDataCurtaDDMMYYYY(diaSelecionado)}
                </p>
              </div>

              {estadoGradeDia === 'carregando' && (
                <div
                  role="status"
                  aria-live="polite"
                  aria-label="Carregando horários disponíveis"
                  className="grid grid-cols-4 gap-1.5"
                >
                  {Array.from({ length: 8 }).map((_, idx) => (
                    <Skeleton key={idx} className="h-8 w-full rounded-lg" />
                  ))}
                </div>
              )}

              {estadoGradeDia === 'erro' && horariosDiaEstado.status === 'erro' && (
                <ErrorState mensagem={horariosDiaEstado.mensagem} />
              )}

              {estadoGradeDia === 'sucesso' && horariosDisponiveis.length > 0 && (
                <div
                  role="group"
                  aria-label={`Horários livres em ${formatarDataCurtaDDMMYYYY(diaSelecionado)}`}
                  className="grid max-h-56 grid-cols-4 gap-1.5 overflow-y-auto pr-0.5"
                >
                  {horariosDisponiveis.map((iso) => {
                    const horaSlot = extrairDataHoraBRT(iso).hora;
                    const selecionado = hora === horaSlot;
                    return (
                      <button
                        key={iso}
                        type="button"
                        aria-pressed={selecionado}
                        onClick={() => {
                          setAgoraMs(Date.now());
                          setHora(horaSlot);
                        }}
                        className={`foco-visivel cursor-pointer rounded-lg border px-2 py-1.5 font-mono text-xs font-semibold tabular-nums transition-colors ${
                          selecionado
                            ? 'border-acento bg-acento text-acento-tinta'
                            : 'border-borda bg-subtle/50 text-tinta hover:border-borda-forte hover:bg-subtle'
                        }`}
                      >
                        {horaSlot}
                      </button>
                    );
                  })}
                </div>
              )}

              {estadoGradeDia === 'sucesso' && horariosDisponiveis.length === 0 && (
                <p className="text-xs text-tinta-suave">
                  Nenhum horário livre disponível nesta data.
                </p>
              )}
              {estadoGradeDia === 'sem_servico' && (
                <p className="text-xs text-tinta-suave">
                  Selecione o serviço primeiro para ver os horários disponíveis.
                </p>
              )}
              {estadoGradeDia === 'sem_profissional' && (
                <p className="text-xs text-tinta-suave">
                  Selecione o profissional para ver os horários disponíveis.
                </p>
              )}

              <div>
                <label
                  htmlFor="novo-hora"
                  className="mb-1 block text-xs font-medium text-tinta-secundaria"
                >
                  Horário
                </label>
                <input
                  id="novo-hora"
                  name="hora"
                  type="time"
                  value={hora}
                  onChange={(e) => {
                    setAgoraMs(Date.now());
                    setHora(e.target.value);
                  }}
                  className="campo-base font-mono tabular-nums"
                />
              </div>
            </div>
          )}

          <label
            htmlFor="novo-ignorar-intervalo"
            className={`mt-1 flex cursor-pointer items-start gap-2.5 rounded-xl border px-3 py-2.5 transition-[background-color,border-color] duration-150 ${
              ignorarIntervalo
                ? 'border-acento/50 bg-acento-suave/40'
                : 'border-borda bg-subtle/35 hover:border-borda-forte'
            }`}
          >
            <input
              id="novo-ignorar-intervalo"
              type="checkbox"
              checked={ignorarIntervalo}
              aria-describedby="novo-ignorar-intervalo-desc"
              onChange={(e) => {
                const marcado = e.target.checked;
                setIgnorarIntervalo(marcado);
                if (!marcado) {
                  setHora('');
                }
              }}
              className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer accent-acento"
            />
            <div className="min-w-0">
              <span className="block text-sm font-medium text-tinta">
                Ignorar proteção de intervalo
              </span>
              <span
                id="novo-ignorar-intervalo-desc"
                className="mt-0.5 block text-xs text-tinta-suave"
              >
                Permite encaixar o agendamento colado a outro atendimento, sem aguardar o intervalo
                entre serviços. A duração dos atendimentos continua sendo respeitada.
              </span>
            </div>
          </label>

          <p className="mt-1 text-xs text-tinta-suave">
            {ignorarIntervalo
              ? 'Expediente, bloqueios, antecedência mínima e proteção de intervalo são ignorados. A duração dos atendimentos do profissional continua sendo respeitada.'
              : 'Expediente, bloqueios e antecedência mínima são ignorados. Conflitos de duração e proteção de intervalo do profissional continuam bloqueados.'}
          </p>

          {ehNoPassado && (
            <div className="flex flex-col gap-2.5 rounded-xl border border-acento/40 bg-acento-suave/40 p-3">
              <p role="status" className="text-xs text-acento-suave-tinta">
                Atendimento no passado: ao confirmar, será registrado automaticamente como concluído
                no histórico e contabilizado nos rendimentos.
              </p>
              <fieldset>
                <legend className="mb-1.5 text-xs font-semibold text-tinta">
                  Meio de pagamento *
                </legend>
                <div
                  role="radiogroup"
                  aria-label="Meio de pagamento"
                  className="grid grid-cols-3 gap-1.5"
                >
                  {OPCOES_MEIO_PAGAMENTO.map((opcao) => {
                    const ativo = meioPagamento === opcao.valor;
                    return (
                      <button
                        key={opcao.valor}
                        type="button"
                        role="radio"
                        aria-checked={ativo}
                        onClick={() => setMeioPagamento(opcao.valor)}
                        className={`foco-visivel cursor-pointer rounded-lg border px-2.5 py-2 text-xs font-semibold transition-colors ${
                          ativo
                            ? 'border-acento bg-acento text-acento-tinta shadow-2xs'
                            : 'border-borda bg-elevated text-tinta-secundaria hover:border-borda-forte hover:bg-subtle hover:text-tinta'
                        }`}
                      >
                        {opcao.rotulo}
                      </button>
                    );
                  })}
                </div>
              </fieldset>
            </div>
          )}
        </div>

        <div>
          <label
            htmlFor="novo-observacoes"
            className="mb-1.5 block text-sm font-medium text-tinta-secundaria"
          >
            Observações (opcional)
          </label>
          <textarea
            id="novo-observacoes"
            name="observacoes"
            value={observacoes}
            onChange={(e) => setObservacoes(e.target.value)}
            rows={3}
            maxLength={1000}
            placeholder="Notas internas sobre o atendimento…"
            className="campo-base w-full resize-y"
          />
        </div>

        {erro && <ErrorState mensagem={erro} />}

        <div className="flex flex-wrap gap-2 pt-1">
          <Button type="submit" disabled={salvando || !podeSalvar}>
            {salvando
              ? ehNoPassado
                ? 'Registrando…'
                : 'Criando…'
              : ehNoPassado
                ? 'Registrar como concluído'
                : 'Criar agendamento'}
          </Button>
          <Button variante="secundario" onClick={onCancelar} disabled={salvando}>
            Cancelar
          </Button>
        </div>

        <p className="text-xs text-tinta-suave">
          {ehNoPassado
            ? 'Atendimentos no passado são salvos diretamente como concluídos, sem envio de mensagens ou lembretes, e entram no histórico e nos rendimentos.'
            : 'O cliente não recebe mensagem imediata. Se o horário for para amanhã, o lembrete de 24h segue normalmente.'}
        </p>
      </form>
    </Card>
  );
}
