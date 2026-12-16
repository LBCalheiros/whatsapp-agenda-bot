'use client';

import { useState, FormEvent } from 'react';
import { useApiPolling } from '@/hooks/useApiPolling';
import { apiFetch, ApiError } from '@/lib/apiClient';
import { useSessao } from '@/components/painel/SessaoProvider';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { LoadingState } from '@/components/ui/LoadingState';
import { ErrorState } from '@/components/ui/ErrorState';

type Servico = {
  id: number;
  nome: string;
  duracao_minutos: number;
  intervalo_minutos: number;
  preco: string | null;
  ativo: boolean;
};

function formatarPreco(preco: string | null): string {
  if (preco === null) return 'Sem preço';
  return Number(preco).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function FormularioServico({
  servico,
  onSalvo,
  onVoltar,
}: {
  servico: Servico;
  onSalvo: () => void;
  onVoltar: () => void;
}) {
  const [nome, setNome] = useState(servico.nome);
  const [duracaoMinutos, setDuracaoMinutos] = useState(servico.duracao_minutos);
  const [intervaloMinutos, setIntervaloMinutos] = useState(servico.intervalo_minutos ?? 0);
  const [preco, setPreco] = useState(servico.preco ?? '');
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  async function salvar(evento: FormEvent) {
    evento.preventDefault();
    setErro(null);
    setSalvando(true);
    try {
      await apiFetch(`/api/servicos/${servico.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          nome,
          duracaoMinutos,
          intervaloMinutos,
          preco: preco === '' ? null : Number(preco),
        }),
      });
      onSalvo();
    } catch (error) {
      setErro(error instanceof ApiError ? error.message : 'Erro inesperado');
    } finally {
      setSalvando(false);
    }
  }

  async function alternarAtivo() {
    const acao = servico.ativo ? 'desativar' : 'reativar';
    if (!confirm(`Tem certeza que quer ${acao} "${servico.nome}"?`)) return;

    setErro(null);
    setSalvando(true);
    try {
      await apiFetch(`/api/servicos/${servico.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ ativo: !servico.ativo }),
      });
      onSalvo();
    } catch (error) {
      setErro(error instanceof ApiError ? error.message : 'Erro inesperado');
    } finally {
      setSalvando(false);
    }
  }

  async function excluir() {
    if (
      !confirm(
        `Excluir "${servico.nome}" definitivamente? Essa ação só é permitida quando o serviço não possui agendamentos e não pode ser desfeita.`,
      )
    ) {
      return;
    }

    setErro(null);
    setSalvando(true);
    try {
      await apiFetch(`/api/servicos/${servico.id}`, { method: 'DELETE' });
      onSalvo();
    } catch (error) {
      setErro(error instanceof ApiError ? error.message : 'Erro inesperado');
    } finally {
      setSalvando(false);
    }
  }

  return (
    <Card className="animate-painel">
      <div className="mb-3 md:hidden">
        <Button variante="fantasma" tamanho="sm" onClick={onVoltar} className="-ml-2">
          Voltar para serviços
        </Button>
      </div>

      <div className="mb-4 flex items-center justify-between gap-2 border-b border-borda pb-3">
        <h2 className="truncate text-base font-semibold text-tinta">{servico.nome}</h2>
        <Badge tom={servico.ativo ? 'sucesso' : 'neutro'}>
          {servico.ativo ? 'Ativo' : 'Desativado'}
        </Badge>
      </div>

      <form onSubmit={salvar} className="flex flex-col gap-4">
        <label className="flex flex-col gap-1.5 text-sm font-medium text-tinta-secundaria">
          Nome
          <input
            name="nome"
            type="text"
            value={nome}
            onChange={(e) => setNome(e.target.value)}
            required
            className="campo-base w-full"
          />
        </label>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <label className="flex flex-col gap-1.5 text-sm font-medium text-tinta-secundaria">
            Duração (min)
            <input
              name="duracaoMinutos"
              type="number"
              min={5}
              step={5}
              value={duracaoMinutos}
              onChange={(e) => setDuracaoMinutos(Number(e.target.value))}
              required
              className="campo-base w-full font-mono tabular-nums"
            />
          </label>

          <label className="flex flex-col gap-1.5 text-sm font-medium text-tinta-secundaria">
            Pausa pós-serviço (min)
            <input
              name="intervaloMinutos"
              type="number"
              min={0}
              max={720}
              step={5}
              value={intervaloMinutos}
              onChange={(e) => setIntervaloMinutos(Number(e.target.value))}
              className="campo-base w-full font-mono tabular-nums"
            />
          </label>

          <label className="flex flex-col gap-1.5 text-sm font-medium text-tinta-secundaria">
            Preço (opcional)
            <input
              name="preco"
              type="number"
              min={0}
              step={0.01}
              value={preco}
              onChange={(e) => setPreco(e.target.value)}
              placeholder="Sem preço definido…"
              className="campo-base w-full font-mono tabular-nums"
            />
          </label>
        </div>

        {!servico.ativo && (
          <p className="rounded-xl border border-borda bg-subtle px-3.5 py-2.5 text-xs text-tinta-suave">
            Serviço desativado. Ele não aparece para novos agendamentos, mas agendamentos já criados
            continuam intactos.
          </p>
        )}

        {erro && <ErrorState mensagem={erro} />}

        <div className="mt-1 flex flex-wrap items-center justify-between gap-3 border-t border-borda pt-4">
          <Button type="submit" disabled={salvando}>
            {salvando ? 'Salvando…' : 'Salvar alterações'}
          </Button>
          <div className="flex items-center gap-2">
            <Button variante="secundario" tamanho="sm" onClick={alternarAtivo} disabled={salvando}>
              {servico.ativo ? 'Desativar' : 'Reativar'}
            </Button>
            <Button variante="perigo" tamanho="sm" onClick={excluir} disabled={salvando}>
              Excluir
            </Button>
          </div>
        </div>
      </form>
    </Card>
  );
}

function FormularioNovoServico({ onCriado }: { onCriado: () => void }) {
  const [nome, setNome] = useState('');
  const [duracaoMinutos, setDuracaoMinutos] = useState(30);
  const [intervaloMinutos, setIntervaloMinutos] = useState(0);
  const [preco, setPreco] = useState('');
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  async function criar(evento: FormEvent) {
    evento.preventDefault();
    setErro(null);
    setSalvando(true);
    try {
      await apiFetch('/api/servicos', {
        method: 'POST',
        body: JSON.stringify({
          nome,
          duracaoMinutos,
          intervaloMinutos,
          preco: preco === '' ? null : Number(preco),
        }),
      });
      setNome('');
      setDuracaoMinutos(30);
      setIntervaloMinutos(0);
      setPreco('');
      onCriado();
    } catch (error) {
      setErro(error instanceof ApiError ? error.message : 'Erro inesperado');
    } finally {
      setSalvando(false);
    }
  }

  return (
    <Card className="animate-painel">
      <h2 className="mb-4 border-b border-borda pb-3 text-base font-semibold text-tinta">
        Novo serviço
      </h2>
      <form onSubmit={criar} className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <label className="flex flex-col gap-1.5 text-sm font-medium text-tinta-secundaria sm:col-span-3">
          Nome do serviço
          <input
            name="nome"
            type="text"
            value={nome}
            onChange={(e) => setNome(e.target.value)}
            placeholder="Ex: Corte de cabelo…"
            required
            className="campo-base w-full"
          />
        </label>
        <label className="flex flex-col gap-1.5 text-sm font-medium text-tinta-secundaria">
          Duração (min)
          <input
            name="duracaoMinutos"
            type="number"
            min={5}
            step={5}
            value={duracaoMinutos}
            onChange={(e) => setDuracaoMinutos(Number(e.target.value))}
            required
            className="campo-base w-full font-mono tabular-nums"
          />
        </label>
        <label className="flex flex-col gap-1.5 text-sm font-medium text-tinta-secundaria">
          Pausa pós-serviço (min)
          <input
            name="intervaloMinutos"
            type="number"
            min={0}
            max={720}
            step={5}
            value={intervaloMinutos}
            onChange={(e) => setIntervaloMinutos(Number(e.target.value))}
            className="campo-base w-full font-mono tabular-nums"
          />
        </label>
        <label className="flex flex-col gap-1.5 text-sm font-medium text-tinta-secundaria">
          Preço (opcional)
          <input
            name="preco"
            type="number"
            min={0}
            step={0.01}
            value={preco}
            onChange={(e) => setPreco(e.target.value)}
            placeholder="Ex: 60.00…"
            className="campo-base w-full font-mono tabular-nums"
          />
        </label>

        {erro && (
          <div className="sm:col-span-3">
            <ErrorState mensagem={erro} />
          </div>
        )}

        <div className="sm:col-span-3">
          <Button type="submit" disabled={salvando}>
            {salvando ? 'Criando…' : 'Criar serviço'}
          </Button>
        </div>
      </form>
    </Card>
  );
}

export default function ServicosPage() {
  const [selecionadoId, setSelecionadoId] = useState<number | null>(null);
  const [mostrarFormNovo, setMostrarFormNovo] = useState(false);

  const { role } = useSessao();
  const listaEstado = useApiPolling<Servico[]>('/api/servicos?incluirInativos=true', 30000);

  function forcarAtualizacao() {
    setMostrarFormNovo(false);
  }

  const souGerente = role === 'gerente';
  const lista = listaEstado.status === 'sucesso' ? listaEstado.dados : [];
  const selecionado = lista.find((s) => s.id === selecionadoId) ?? null;

  return (
    <div className="flex max-w-5xl flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-tinta sm:text-3xl">Serviços</h1>
          <p className="mt-1 text-sm text-tinta-suave">
            Catálogo de atendimentos, durações e valores.
          </p>
        </div>
        {souGerente && (
          <Button
            variante={mostrarFormNovo ? 'secundario' : 'primario'}
            onClick={() => setMostrarFormNovo((v) => !v)}
          >
            {mostrarFormNovo ? 'Cancelar' : 'Novo serviço'}
          </Button>
        )}
      </div>

      {mostrarFormNovo && <FormularioNovoServico onCriado={forcarAtualizacao} />}

      {listaEstado.status === 'carregando' && <LoadingState texto="Carregando catálogo…" />}
      {listaEstado.status === 'erro' && <ErrorState mensagem={listaEstado.mensagem} />}

      {listaEstado.status === 'sucesso' && (
        <div className="flex flex-col gap-6 md:flex-row">
          <div
            className={`w-full shrink-0 md:w-72 ${
              souGerente && selecionado ? 'hidden md:block' : 'block'
            }`}
          >
            <ul className="flex flex-col gap-1.5">
              {lista.map((servico) => {
                const ativo = selecionadoId === servico.id;
                return (
                  <li key={servico.id}>
                    <button
                      type="button"
                      onClick={() => souGerente && setSelecionadoId(servico.id)}
                      disabled={!souGerente}
                      className={`foco-visivel w-full rounded-xl border px-3.5 py-3 text-left text-sm transition-[background-color,border-color,color,transform] duration-150 disabled:cursor-default ${
                        ativo
                          ? 'border-acento bg-acento-suave text-acento-suave-tinta'
                          : 'border-borda bg-elevated text-tinta hover:border-borda-forte hover:bg-subtle'
                      } ${souGerente ? 'cursor-pointer active:scale-[0.99]' : 'hover:border-borda hover:bg-elevated'}`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate font-semibold">{servico.nome}</span>
                        {!servico.ativo && <Badge tom="neutro">Inativo</Badge>}
                      </div>
                      <div className="mt-1 flex items-center justify-between font-mono text-xs opacity-80 tabular-nums">
                        <span>
                          {servico.duracao_minutos} min
                          {servico.intervalo_minutos > 0 && ` (+${servico.intervalo_minutos} min)`}
                        </span>
                        <span>{formatarPreco(servico.preco)}</span>
                      </div>
                    </button>
                  </li>
                );
              })}
              {lista.length === 0 && (
                <li className="rounded-xl border border-dashed border-borda p-6 text-center text-xs text-tinta-suave">
                  Nenhum serviço cadastrado ainda.
                </li>
              )}
            </ul>
          </div>

          {souGerente && (
            <div className={`min-w-0 flex-1 ${selecionado ? 'block' : 'hidden md:block'}`}>
              {!selecionado && (
                <Card className="flex min-h-[240px] flex-col items-center justify-center gap-1 text-center">
                  <p className="text-sm font-medium text-tinta-secundaria">
                    Nenhum serviço selecionado
                  </p>
                  <p className="text-xs text-tinta-suave">
                    Escolha um item da lista para editar duração, preço ou status.
                  </p>
                </Card>
              )}
              {selecionado && (
                <FormularioServico
                  key={selecionado.id}
                  servico={selecionado}
                  onSalvo={forcarAtualizacao}
                  onVoltar={() => setSelecionadoId(null)}
                />
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
