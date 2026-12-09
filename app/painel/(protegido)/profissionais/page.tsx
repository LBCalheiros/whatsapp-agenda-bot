'use client';

import { useState, FormEvent } from 'react';
import Link from 'next/link';
import { useApiPolling } from '@/hooks/useApiPolling';
import { apiFetch, ApiError } from '@/lib/apiClient';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { LoadingState } from '@/components/ui/LoadingState';
import { ErrorState } from '@/components/ui/ErrorState';

type Profissional = {
  id: number;
  nome: string;
  telefone_contato: string | null;
  ativo: boolean;
  antecedencia_minima_horas: number;
};

type ProfissionalComServicos = Profissional & { servicoIds: number[] };

type Servico = {
  id: number;
  nome: string;
};

type EuMesmo = {
  id: number;
  email: string;
  role: 'gerente' | 'funcionario';
};

function ListaServicosCheckbox({
  servicos,
  selecionados,
  onMudar,
}: {
  servicos: Servico[];
  selecionados: number[];
  onMudar: (servicoIds: number[]) => void;
}) {
  function alternar(servicoId: number) {
    if (selecionados.includes(servicoId)) {
      onMudar(selecionados.filter((id) => id !== servicoId));
    } else {
      onMudar([...selecionados, servicoId]);
    }
  }

  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="text-sm font-medium text-tinta-secundaria">Serviços que atende</legend>
      {servicos.length === 0 ? (
        <p className="text-xs text-tinta-suave">Nenhum serviço cadastrado ainda.</p>
      ) : (
        <div className="grid grid-cols-1 gap-1.5 rounded-xl border border-borda bg-subtle/50 p-2.5 sm:grid-cols-2">
          {servicos.map((servico) => {
            const marcado = selecionados.includes(servico.id);
            return (
              <label
                key={servico.id}
                className={`flex cursor-pointer items-center gap-2.5 rounded-lg border px-3 py-2 text-sm transition-[background-color,border-color] duration-150 ${
                  marcado
                    ? 'border-acento/50 bg-acento-suave/70 text-tinta'
                    : 'border-transparent bg-elevated text-tinta-secundaria hover:border-borda'
                }`}
              >
                <input
                  type="checkbox"
                  checked={marcado}
                  onChange={() => alternar(servico.id)}
                  className="h-4 w-4 accent-[var(--accent-primary)]"
                />
                <span className="min-w-0 truncate">{servico.nome}</span>
              </label>
            );
          })}
        </div>
      )}
    </fieldset>
  );
}

function FormularioProfissional({
  profissional,
  servicos,
  onSalvo,
  onExcluido,
  onVoltar,
}: {
  profissional: ProfissionalComServicos;
  servicos: Servico[];
  onSalvo: () => void;
  onExcluido: () => void;
  onVoltar: () => void;
}) {
  const [nome, setNome] = useState(profissional.nome);
  const [telefoneContato, setTelefoneContato] = useState(profissional.telefone_contato ?? '');
  const [servicoIds, setServicoIds] = useState<number[]>(profissional.servicoIds);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  async function salvar(evento: FormEvent) {
    evento.preventDefault();
    setErro(null);
    setSalvando(true);
    try {
      await apiFetch(`/api/profissionais/${profissional.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          nome,
          telefoneContato: telefoneContato.trim() || null,
          servicoIds,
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
    const acao = profissional.ativo ? 'desativar' : 'reativar';
    if (!confirm(`Tem certeza que quer ${acao} "${profissional.nome}"?`)) return;

    setErro(null);
    setSalvando(true);
    try {
      await apiFetch(`/api/profissionais/${profissional.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ ativo: !profissional.ativo }),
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
        `Excluir "${profissional.nome}" definitivamente? Essa ação só é permitida quando o profissional não possui agendamentos e não pode ser desfeita.`,
      )
    ) {
      return;
    }

    setErro(null);
    setSalvando(true);
    try {
      await apiFetch(`/api/profissionais/${profissional.id}`, {
        method: 'DELETE',
      });
      onExcluido();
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
          Voltar para profissionais
        </Button>
      </div>

      <div className="mb-4 flex items-center justify-between gap-2 border-b border-borda pb-3">
        <h2 className="truncate text-base font-semibold text-tinta">{profissional.nome}</h2>
        <Badge tom={profissional.ativo ? 'sucesso' : 'neutro'}>
          {profissional.ativo ? 'Ativo' : 'Desativado'}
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

        <label className="flex flex-col gap-1.5 text-sm font-medium text-tinta-secundaria">
          Telefone de contato (opcional)
          <input
            name="telefoneContato"
            type="tel"
            spellCheck={false}
            value={telefoneContato}
            onChange={(e) => setTelefoneContato(e.target.value)}
            placeholder="5511999999999…"
            className="campo-base w-full font-mono tabular-nums"
          />
        </label>

        <ListaServicosCheckbox
          servicos={servicos}
          selecionados={servicoIds}
          onMudar={setServicoIds}
        />

        <p className="text-xs text-tinta-suave">
          Dias de atendimento, horários, bloqueios e antecedência mínima ficam em{' '}
          <Link href="/painel/disponibilidade" className="font-medium text-acento hover:underline">
            Disponibilidade
          </Link>
          .
        </p>

        {!profissional.ativo && (
          <p className="rounded-xl border border-borda bg-subtle px-3.5 py-2.5 text-xs text-tinta-suave">
            Profissional desativado. Não aparece para novos agendamentos nem para vincular
            funcionários, mas agendamentos já existentes seguem normais.
          </p>
        )}

        {erro && <ErrorState mensagem={erro} />}

        <div className="mt-1 flex flex-wrap items-center justify-between gap-3 border-t border-borda pt-4">
          <Button type="submit" disabled={salvando}>
            {salvando ? 'Salvando…' : 'Salvar alterações'}
          </Button>
          <div className="flex items-center gap-2">
            <Button variante="secundario" tamanho="sm" onClick={alternarAtivo} disabled={salvando}>
              {profissional.ativo ? 'Desativar' : 'Reativar'}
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

function DetalheProfissional({
  profissionalId,
  servicos,
  onSalvo,
  onExcluido,
  onVoltar,
}: {
  profissionalId: number;
  servicos: Servico[];
  onSalvo: () => void;
  onExcluido: () => void;
  onVoltar: () => void;
}) {
  const detalheEstado = useApiPolling<ProfissionalComServicos>(
    `/api/profissionais/${profissionalId}`,
    30000,
  );

  if (detalheEstado.status === 'carregando') {
    return <LoadingState texto="Carregando profissional…" />;
  }
  if (detalheEstado.status === 'erro') {
    return <ErrorState mensagem={detalheEstado.mensagem} />;
  }

  return (
    <FormularioProfissional
      key={detalheEstado.dados.id}
      profissional={detalheEstado.dados}
      servicos={servicos}
      onSalvo={onSalvo}
      onExcluido={onExcluido}
      onVoltar={onVoltar}
    />
  );
}

function FormularioNovoProfissional({
  servicos,
  onCriado,
}: {
  servicos: Servico[];
  onCriado: () => void;
}) {
  const [nome, setNome] = useState('');
  const [telefoneContato, setTelefoneContato] = useState('');
  const [servicoIds, setServicoIds] = useState<number[]>([]);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  async function criar(evento: FormEvent) {
    evento.preventDefault();
    setErro(null);
    setSalvando(true);
    try {
      await apiFetch('/api/profissionais', {
        method: 'POST',
        body: JSON.stringify({
          nome,
          telefoneContato: telefoneContato.trim() || null,
          servicoIds,
        }),
      });
      setNome('');
      setTelefoneContato('');
      setServicoIds([]);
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
        Novo profissional
      </h2>
      <form onSubmit={criar} className="flex flex-col gap-4">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <label className="flex flex-col gap-1.5 text-sm font-medium text-tinta-secundaria">
            Nome
            <input
              name="nome"
              type="text"
              value={nome}
              onChange={(e) => setNome(e.target.value)}
              placeholder="Ex: Ana Souza…"
              required
              className="campo-base w-full"
            />
          </label>
          <label className="flex flex-col gap-1.5 text-sm font-medium text-tinta-secundaria">
            Telefone de contato (opcional)
            <input
              name="telefoneContato"
              type="tel"
              spellCheck={false}
              value={telefoneContato}
              onChange={(e) => setTelefoneContato(e.target.value)}
              placeholder="5511999999999…"
              className="campo-base w-full font-mono tabular-nums"
            />
          </label>
        </div>

        <ListaServicosCheckbox
          servicos={servicos}
          selecionados={servicoIds}
          onMudar={setServicoIds}
        />

        {erro && <ErrorState mensagem={erro} />}

        <div>
          <Button type="submit" disabled={salvando}>
            {salvando ? 'Criando…' : 'Criar profissional'}
          </Button>
        </div>
      </form>
    </Card>
  );
}

export default function ProfissionaisPage() {
  const [selecionadoId, setSelecionadoId] = useState<number | null>(null);
  const [mostrarFormNovo, setMostrarFormNovo] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);

  const euEstado = useApiPolling<EuMesmo>('/api/auth/me', 60000);
  const listaEstado = useApiPolling<Profissional[]>(
    `/api/profissionais?incluirInativos=true&_r=${refreshKey}`,
    30000,
  );
  const servicosEstado = useApiPolling<Servico[]>('/api/servicos', 60000);

  function forcarAtualizacao() {
    setRefreshKey((k) => k + 1);
    setMostrarFormNovo(false);
  }

  if (euEstado.status === 'carregando') {
    return <LoadingState texto="Carregando profissionais…" />;
  }
  if (euEstado.status === 'erro') {
    return <ErrorState mensagem={euEstado.mensagem} />;
  }

  const souGerente = euEstado.dados.role === 'gerente';
  const lista = listaEstado.status === 'sucesso' ? listaEstado.dados : [];
  const servicos = servicosEstado.status === 'sucesso' ? servicosEstado.dados : [];

  return (
    <div className="animate-entrar flex max-w-5xl flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-tinta sm:text-3xl">
            Profissionais
          </h1>
          <p className="mt-1 text-sm text-tinta-suave">
            Profissionais cadastrados e serviços vinculados a cada um.
          </p>
        </div>
        {souGerente && (
          <Button
            variante={mostrarFormNovo ? 'secundario' : 'primario'}
            onClick={() => setMostrarFormNovo((v) => !v)}
          >
            {mostrarFormNovo ? 'Cancelar' : 'Novo profissional'}
          </Button>
        )}
      </div>

      {mostrarFormNovo && (
        <FormularioNovoProfissional servicos={servicos} onCriado={forcarAtualizacao} />
      )}

      {listaEstado.status === 'carregando' && <LoadingState texto="Carregando equipe…" />}
      {listaEstado.status === 'erro' && <ErrorState mensagem={listaEstado.mensagem} />}

      {listaEstado.status === 'sucesso' && (
        <div className="flex flex-col gap-6 md:flex-row">
          <div
            className={`w-full shrink-0 md:w-72 ${
              souGerente && selecionadoId ? 'hidden md:block' : 'block'
            }`}
          >
            <ul className="flex flex-col gap-1.5">
              {lista.map((profissional) => {
                const ativo = selecionadoId === profissional.id;
                return (
                  <li key={profissional.id}>
                    <button
                      type="button"
                      onClick={() => souGerente && setSelecionadoId(profissional.id)}
                      disabled={!souGerente}
                      className={`foco-visivel w-full rounded-xl border px-3.5 py-3 text-left text-sm transition-[background-color,border-color,color,transform] duration-150 disabled:cursor-default ${
                        ativo
                          ? 'border-acento bg-acento-suave text-acento-suave-tinta'
                          : 'border-borda bg-elevated text-tinta hover:border-borda-forte hover:bg-subtle'
                      } ${souGerente ? 'cursor-pointer active:scale-[0.99]' : 'hover:border-borda hover:bg-elevated'}`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate font-semibold">{profissional.nome}</span>
                        {!profissional.ativo && <Badge tom="neutro">Inativo</Badge>}
                      </div>
                      <div className="mt-1 truncate font-mono text-xs opacity-80 tabular-nums">
                        {profissional.telefone_contato ?? 'Sem telefone'}
                      </div>
                    </button>
                  </li>
                );
              })}
              {lista.length === 0 && (
                <li className="rounded-xl border border-dashed border-borda p-6 text-center text-xs text-tinta-suave">
                  Nenhum profissional cadastrado ainda.
                </li>
              )}
            </ul>
          </div>

          {souGerente && (
            <div className={`min-w-0 flex-1 ${selecionadoId ? 'block' : 'hidden md:block'}`}>
              {!selecionadoId && (
                <Card className="flex min-h-[240px] flex-col items-center justify-center gap-1 text-center">
                  <p className="text-sm font-medium text-tinta-secundaria">
                    Nenhum profissional selecionado
                  </p>
                  <p className="text-xs text-tinta-suave">
                    Selecione um profissional na lista para editar dados e serviços.
                  </p>
                </Card>
              )}
              {selecionadoId && (
                <DetalheProfissional
                  profissionalId={selecionadoId}
                  servicos={servicos}
                  onSalvo={forcarAtualizacao}
                  onExcluido={() => {
                    setSelecionadoId(null);
                    forcarAtualizacao();
                  }}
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
