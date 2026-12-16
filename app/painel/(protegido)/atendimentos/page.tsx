'use client';

import { Suspense, useEffect, useMemo, useRef, useState, FormEvent } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useApiPolling } from '@/hooks/useApiPolling';
import { apiFetch, ApiError } from '@/lib/apiClient';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Badge, TomBadge } from '@/components/ui/Badge';
import { LoadingState } from '@/components/ui/LoadingState';
import { ErrorState } from '@/components/ui/ErrorState';
import { normalizarTelefone, variantesDoTelefone } from '@/infra/telefone';

type StatusAtendimento = 'bot_ativo' | 'aguardando_humano' | 'humano_ativo' | 'encerrado';

type Atendimento = {
  id: number;
  cliente_id: number;
  cliente_nome: string | null;
  cliente_telefone: string;
  funcionario_email: string | null;
  status: StatusAtendimento;
  criado_em: string;
  atualizado_em: string;
  agendamento_data_hora: string | null;
  agendamento_servico_nome: string | null;
};

type Mensagem = {
  id: number;
  remetente: 'cliente' | 'funcionario' | 'bot';
  texto: string;
  criado_em: string;
};

const ROTULOS_STATUS: Record<StatusAtendimento, string> = {
  bot_ativo: 'Com o bot',
  aguardando_humano: 'Aguardando',
  humano_ativo: 'Em atendimento',
  encerrado: 'Encerrado',
};

const TONS_STATUS: Record<StatusAtendimento, TomBadge> = {
  bot_ativo: 'info',
  aguardando_humano: 'aviso',
  humano_ativo: 'sucesso',
  encerrado: 'neutro',
};

const INTERVALO_LISTA_MS = 5000;
const INTERVALO_MENSAGENS_MS = 3000;

function formatarHora(iso: string): string {
  return new Date(iso).toLocaleString('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function AtendimentosConteudo() {
  const searchParams = useSearchParams();
  const filtroClienteParam = (searchParams.get('cliente') ?? '').trim();
  const filtroStatusParam = (searchParams.get('status') ?? '').trim() as StatusAtendimento | '';
  const [selecionadoId, setSelecionadoId] = useState<number | null>(null);
  const [rascunho, setRascunho] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [assumindo, setAssumindo] = useState(false);
  const [erroAcao, setErroAcao] = useState<string | null>(null);
  const [editandoNome, setEditandoNome] = useState(false);
  const [nomeRascunho, setNomeRascunho] = useState('');
  const [salvandoNome, setSalvandoNome] = useState(false);
  const [excluindo, setExcluindo] = useState(false);
  const containerMensagensRef = useRef<HTMLDivElement | null>(null);

  const listaEstado = useApiPolling<Atendimento[]>('/api/atendimentos', INTERVALO_LISTA_MS);
  const mensagensEstado = useApiPolling<Mensagem[]>(
    selecionadoId ? `/api/atendimentos/${selecionadoId}/mensagens` : null,
    INTERVALO_MENSAGENS_MS,
  );

  const lista = listaEstado.status === 'sucesso' ? listaEstado.dados : [];
  const selecionado = lista.find((a) => a.id === selecionadoId) ?? null;
  const telefonesFiltro = useMemo(() => {
    if (!filtroClienteParam) return null;
    const normalizado = normalizarTelefone(filtroClienteParam) ?? filtroClienteParam;
    return new Set(variantesDoTelefone(normalizado));
  }, [filtroClienteParam]);
  const listaFiltrada = telefonesFiltro
    ? lista.filter((a) => telefonesFiltro.has(a.cliente_telefone))
    : lista;
  const totalMensagens = mensagensEstado.status === 'sucesso' ? mensagensEstado.dados.length : 0;

  useEffect(() => {
    const el = containerMensagensRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [selecionadoId, totalMensagens]);

  const grupos: { titulo: string; status: StatusAtendimento }[] = [
    { titulo: 'Com o bot', status: 'bot_ativo' },
    { titulo: 'Aguardando', status: 'aguardando_humano' },
    { titulo: 'Em atendimento', status: 'humano_ativo' },
    { titulo: 'Encerradas', status: 'encerrado' },
  ];
  const gruposVisiveis =
    filtroStatusParam && grupos.some((g) => g.status === filtroStatusParam)
      ? grupos.filter((g) => g.status === filtroStatusParam)
      : grupos;

  function iniciarEdicaoNome() {
    if (!selecionado) return;
    setNomeRascunho(selecionado.cliente_nome ?? '');
    setEditandoNome(true);
  }

  async function salvarNome(evento: FormEvent) {
    evento.preventDefault();
    if (!selecionado || !nomeRascunho.trim()) return;

    setErroAcao(null);
    setSalvandoNome(true);
    try {
      await apiFetch(`/api/clientes/${selecionado.cliente_id}`, {
        method: 'PATCH',
        body: JSON.stringify({ nome: nomeRascunho.trim() }),
      });
      setEditandoNome(false);
    } catch (error) {
      setErroAcao(error instanceof ApiError ? error.message : 'Erro inesperado');
    } finally {
      setSalvandoNome(false);
    }
  }

  async function assumir() {
    if (!selecionadoId) return;
    setErroAcao(null);
    setAssumindo(true);
    try {
      await apiFetch(`/api/atendimentos/${selecionadoId}/assumir`, { method: 'POST' });
    } catch (error) {
      setErroAcao(error instanceof ApiError ? error.message : 'Erro inesperado');
    } finally {
      setAssumindo(false);
    }
  }

  async function encerrar() {
    if (!selecionadoId) return;
    setErroAcao(null);
    try {
      await apiFetch(`/api/atendimentos/${selecionadoId}/encerrar`, { method: 'POST' });
    } catch (error) {
      setErroAcao(error instanceof ApiError ? error.message : 'Erro inesperado');
    }
  }

  async function excluir() {
    if (!selecionado) return;
    const confirmado = confirm(
      `Excluir definitivamente o atendimento de ${selecionado.cliente_nome ?? selecionado.cliente_telefone} e todas as mensagens dele?\n\nEssa ação não pode ser desfeita.`,
    );
    if (!confirmado) return;

    setErroAcao(null);
    setExcluindo(true);
    try {
      await apiFetch(`/api/atendimentos/${selecionado.id}`, { method: 'DELETE' });
      setSelecionadoId(null);
    } catch (error) {
      setErroAcao(error instanceof ApiError ? error.message : 'Erro inesperado');
    } finally {
      setExcluindo(false);
    }
  }

  async function enviarMensagem(evento: FormEvent) {
    evento.preventDefault();
    if (!selecionadoId || !rascunho.trim()) return;

    setErroAcao(null);
    setEnviando(true);
    try {
      await apiFetch(`/api/atendimentos/${selecionadoId}/mensagens`, {
        method: 'POST',
        body: JSON.stringify({ texto: rascunho }),
      });
      setRascunho('');
    } catch (error) {
      setErroAcao(error instanceof ApiError ? error.message : 'Erro inesperado');
    } finally {
      setEnviando(false);
    }
  }

  return (
    <div className="flex flex-col gap-5 lg:h-[calc(100vh-3.5rem)] lg:flex-row">
      <section
        aria-label="Lista de atendimentos"
        className={`w-full shrink-0 flex-col overflow-y-auto lg:flex lg:w-80 ${
          selecionado ? 'hidden' : 'flex'
        }`}
      >
        <div className="mb-4">
          <h1 className="text-2xl font-bold tracking-tight text-tinta">Atendimentos</h1>
          <p className="mt-0.5 text-xs text-tinta-suave">
            Conversas ativas com o bot e atendimentos humanos via WhatsApp.
          </p>
          {(telefonesFiltro || (filtroStatusParam && gruposVisiveis.length === 1)) && (
            <p className="mt-2 flex flex-wrap items-center gap-x-2 text-xs text-tinta-secundaria">
              <span>
                {telefonesFiltro ? (
                  <>
                    Filtrando pelo cliente{' '}
                    <span className="font-mono tabular-nums">{filtroClienteParam}</span>
                  </>
                ) : (
                  <>Filtrando por {gruposVisiveis[0].titulo.toLowerCase()}</>
                )}
              </span>
              <Link
                href="/painel/atendimentos"
                className="foco-visivel rounded font-medium text-acento hover:underline"
              >
                Limpar filtro
              </Link>
            </p>
          )}
        </div>

        {listaEstado.status === 'carregando' && <LoadingState texto="Carregando atendimentos…" />}
        {listaEstado.status === 'erro' && <ErrorState mensagem={listaEstado.mensagem} />}

        {listaEstado.status === 'sucesso' &&
          gruposVisiveis.map((grupo) => {
            const itens = listaFiltrada.filter((a) => a.status === grupo.status);
            return (
              <div key={grupo.status} className="mb-5">
                <div className="mb-2 flex items-center justify-between px-1">
                  <h2 className="text-xs font-semibold text-tinta-suave">{grupo.titulo}</h2>
                  <span className="rounded-full bg-subtle px-2 py-0.5 font-mono text-[11px] font-medium text-tinta-secundaria tabular-nums">
                    {itens.length}
                  </span>
                </div>
                {itens.length === 0 ? (
                  <p className="px-2 py-1.5 text-xs text-tinta-suave">Nenhum atendimento.</p>
                ) : (
                  <ul className="flex flex-col gap-1.5">
                    {itens.map((atendimento) => {
                      const ativo = selecionadoId === atendimento.id;
                      return (
                        <li key={atendimento.id}>
                          <button
                            type="button"
                            onClick={() => {
                              setSelecionadoId(atendimento.id);
                              setEditandoNome(false);
                              setErroAcao(null);
                            }}
                            className={`foco-visivel w-full cursor-pointer rounded-xl border px-3.5 py-2.5 text-left text-sm transition-[background-color,border-color,color,transform] duration-150 active:scale-[0.99] ${
                              ativo
                                ? 'border-acento bg-acento-suave text-acento-suave-tinta'
                                : 'border-transparent bg-elevated text-tinta hover:border-borda hover:bg-subtle'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="truncate font-semibold">
                                {atendimento.cliente_nome ?? atendimento.cliente_telefone}
                              </span>
                              {atendimento.status === 'aguardando_humano' && (
                                <span
                                  aria-hidden="true"
                                  className="animate-ponto-vivo h-2 w-2 shrink-0 rounded-full bg-[var(--status-warning-ink)]"
                                />
                              )}
                              {atendimento.status === 'bot_ativo' && (
                                <span
                                  aria-hidden="true"
                                  className="animate-ponto-vivo h-2 w-2 shrink-0 rounded-full bg-[var(--status-info-ink)]"
                                />
                              )}
                            </div>
                            <div className="mt-0.5 flex items-center justify-between gap-2 font-mono text-[11px] opacity-80 tabular-nums">
                              <span className="truncate">{atendimento.cliente_telefone}</span>
                              <span className="shrink-0">
                                {formatarHora(atendimento.atualizado_em ?? atendimento.criado_em)}
                              </span>
                            </div>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            );
          })}
      </section>

      <section
        aria-label="Detalhes da conversa"
        className={`min-w-0 flex-1 ${selecionado ? 'block' : 'hidden lg:block'}`}
      >
        {!selecionado && (
          <Card className="flex h-full min-h-[320px] flex-col items-center justify-center gap-2 text-center">
            <p className="text-sm font-medium text-tinta-secundaria">Nenhuma conversa aberta</p>
            <p className="text-xs text-tinta-suave">
              Selecione um atendimento na lista para acompanhar ou responder mensagens.
            </p>
          </Card>
        )}

        {selecionado && (
          <Card
            key={selecionado.id}
            className="animate-painel flex min-h-[70vh] flex-col lg:h-full lg:min-h-0"
          >
            <div className="mb-3 lg:hidden">
              <Button
                variante="fantasma"
                tamanho="sm"
                onClick={() => setSelecionadoId(null)}
                className="-ml-2"
              >
                Voltar para conversas
              </Button>
            </div>

            <div className="flex flex-col gap-3 border-b border-borda pb-4 sm:flex-row sm:items-start sm:justify-between">
              <div className="min-w-0 flex-1">
                {editandoNome ? (
                  <form onSubmit={salvarNome} className="flex flex-wrap items-center gap-2">
                    <input
                      aria-label="Nome do cliente"
                      name="nomeCliente"
                      value={nomeRascunho}
                      onChange={(evento) => setNomeRascunho(evento.target.value)}
                      className="campo-base min-w-0 flex-1 sm:max-w-xs"
                    />
                    <Button
                      type="submit"
                      tamanho="sm"
                      disabled={salvandoNome || !nomeRascunho.trim()}
                    >
                      Salvar
                    </Button>
                    <Button variante="fantasma" tamanho="sm" onClick={() => setEditandoNome(false)}>
                      Cancelar
                    </Button>
                  </form>
                ) : (
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="truncate text-base font-semibold text-tinta">
                      {selecionado.cliente_nome ?? 'Cliente sem nome'}
                    </h2>
                    <button
                      type="button"
                      onClick={iniciarEdicaoNome}
                      className="foco-visivel cursor-pointer rounded text-xs font-medium text-acento hover:underline"
                    >
                      Editar nome
                    </button>
                  </div>
                )}

                <div className="mt-1.5 flex flex-wrap items-center gap-2">
                  <Badge
                    tom={TONS_STATUS[selecionado.status]}
                    pulsante={
                      selecionado.status === 'aguardando_humano' ||
                      selecionado.status === 'bot_ativo'
                    }
                  >
                    {ROTULOS_STATUS[selecionado.status]}
                  </Badge>
                  <span className="font-mono text-xs text-tinta-suave tabular-nums">
                    {selecionado.cliente_telefone}
                  </span>
                  {selecionado.funcionario_email && (
                    <span className="truncate text-xs text-tinta-suave">
                      Atendente: {selecionado.funcionario_email}
                    </span>
                  )}
                </div>

                {selecionado.agendamento_data_hora && (
                  <p className="mt-2 text-xs text-tinta-secundaria">
                    Agendamento associado: {selecionado.agendamento_servico_nome} em{' '}
                    <span className="font-mono tabular-nums">
                      {formatarHora(selecionado.agendamento_data_hora)}
                    </span>
                  </p>
                )}

                <Link
                  href={`/painel/agenda?cliente=${encodeURIComponent(selecionado.cliente_telefone)}`}
                  className="foco-visivel mt-2 inline-block rounded text-xs font-medium text-acento hover:underline"
                >
                  Ver agendamentos deste cliente
                </Link>
              </div>

              <div className="flex shrink-0 flex-wrap gap-2">
                {selecionado.status === 'humano_ativo' && (
                  <Button variante="secundario" onClick={encerrar}>
                    Encerrar atendimento
                  </Button>
                )}
              </div>
            </div>

            {erroAcao && (
              <div className="mt-3">
                <ErrorState mensagem={erroAcao} />
              </div>
            )}

            <div ref={containerMensagensRef} className="flex-1 overflow-y-auto py-4">
              {mensagensEstado.status === 'carregando' && (
                <LoadingState texto="Carregando mensagens…" />
              )}
              {mensagensEstado.status === 'erro' && (
                <ErrorState mensagem={mensagensEstado.mensagem} />
              )}
              {mensagensEstado.status === 'sucesso' && mensagensEstado.dados.length === 0 && (
                <p className="py-8 text-center text-sm text-tinta-suave">
                  Nenhuma mensagem registrada ainda neste atendimento.
                </p>
              )}
              {mensagensEstado.status === 'sucesso' && mensagensEstado.dados.length > 0 && (
                <ul className="flex flex-col gap-2.5">
                  {mensagensEstado.dados.map((mensagem) => {
                    const ehFuncionario = mensagem.remetente === 'funcionario';
                    const ehBot = mensagem.remetente === 'bot';
                    return (
                      <li
                        key={mensagem.id}
                        className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-sm break-words sm:max-w-[75%] ${
                          ehFuncionario
                            ? 'ml-auto rounded-br-md bg-acento text-acento-tinta'
                            : ehBot
                              ? 'ml-auto rounded-br-md border border-acento/25 bg-acento-suave text-acento-suave-tinta'
                              : 'rounded-bl-md border border-borda bg-subtle text-tinta'
                        }`}
                      >
                        <p className="whitespace-pre-wrap">{mensagem.texto}</p>
                        <div className="mt-1 flex items-center justify-end gap-1.5 font-mono text-[10px] opacity-70 tabular-nums">
                          {ehBot && (
                            <span className="font-sans font-semibold uppercase">Bot ·</span>
                          )}
                          <span>{formatarHora(mensagem.criado_em)}</span>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            {selecionado.status === 'humano_ativo' && (
              <form
                onSubmit={enviarMensagem}
                className="flex flex-col gap-2 border-t border-borda pt-3 sm:flex-row"
              >
                <input
                  aria-label="Mensagem para o cliente"
                  name="mensagem"
                  value={rascunho}
                  onChange={(evento) => setRascunho(evento.target.value)}
                  placeholder="Escreva sua resposta…"
                  className="campo-base min-w-0 flex-1"
                />
                <Button type="submit" disabled={enviando || !rascunho.trim()} className="shrink-0">
                  {enviando ? 'Enviando…' : 'Enviar'}
                </Button>
              </form>
            )}

            {(selecionado.status === 'bot_ativo' || selecionado.status === 'aguardando_humano') && (
              <div className="flex flex-col items-center justify-between gap-2.5 border-t border-borda pt-3 sm:flex-row">
                <p className="text-xs text-tinta-suave">
                  {selecionado.status === 'bot_ativo'
                    ? 'O bot está conduzindo esta conversa em tempo real.'
                    : 'Cliente aguardando um atendente para responder.'}
                </p>
                <Button
                  onClick={assumir}
                  disabled={assumindo}
                  className="w-full shrink-0 sm:w-auto"
                >
                  {assumindo ? 'Assumindo…' : 'Assumir atendimento'}
                </Button>
              </div>
            )}

            {selecionado.status === 'encerrado' && (
              <div className="flex flex-col items-center justify-between gap-2.5 border-t border-borda pt-3 sm:flex-row">
                <p className="text-xs text-tinta-suave">Atendimento encerrado.</p>
                <Button
                  variante="perigo"
                  onClick={excluir}
                  disabled={excluindo}
                  className="w-full shrink-0 sm:w-auto"
                >
                  {excluindo ? 'Excluindo…' : 'Excluir atendimento'}
                </Button>
              </div>
            )}
          </Card>
        )}
      </section>
    </div>
  );
}

export default function AtendimentosPage() {
  return (
    <Suspense fallback={<LoadingState texto="Carregando atendimentos…" />}>
      <AtendimentosConteudo />
    </Suspense>
  );
}
