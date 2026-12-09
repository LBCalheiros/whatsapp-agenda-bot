'use client';

import { useState, FormEvent } from 'react';
import { useApiPolling } from '@/hooks/useApiPolling';
import { apiFetch, ApiError } from '@/lib/apiClient';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { LoadingState } from '@/components/ui/LoadingState';
import { ErrorState } from '@/components/ui/ErrorState';

type Papel = 'gerente' | 'funcionario';

type Funcionario = {
  id: number;
  email: string;
  role: Papel;
  telefone_notificacao: string | null;
  profissional_id: number | null;
  ativo: boolean;
  criado_em: string;
};

type EuMesmo = {
  id: number;
  email: string;
  role: Papel;
};

type Profissional = {
  id: number;
  nome: string;
  telefone_contato: string | null;
};

const ROTULOS_PAPEL: Record<Papel, string> = {
  gerente: 'Gerente',
  funcionario: 'Funcionário',
};

function FormularioPerfil({
  funcionario,
  souGerente,
  ehVoceMesmo,
  profissionais,
  onSalvo,
  onVoltar,
}: {
  funcionario: Funcionario;
  souGerente: boolean;
  ehVoceMesmo: boolean;
  profissionais: Profissional[];
  onSalvo: () => void;
  onVoltar?: () => void;
}) {
  const [email, setEmail] = useState(funcionario.email);
  const [telefoneNotificacao, setTelefoneNotificacao] = useState(
    funcionario.telefone_notificacao ?? '',
  );
  const [novaSenha, setNovaSenha] = useState('');
  const [role, setRole] = useState<Papel>(funcionario.role);
  const [profissionalId, setProfissionalId] = useState(
    funcionario.profissional_id ? String(funcionario.profissional_id) : '',
  );
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  function selecionarProfissional(novoId: string) {
    setProfissionalId(novoId);
    if (!telefoneNotificacao.trim()) {
      const escolhido = profissionais.find((p) => String(p.id) === novoId);
      if (escolhido?.telefone_contato) {
        setTelefoneNotificacao(escolhido.telefone_contato);
      }
    }
  }

  async function salvar(evento: FormEvent) {
    evento.preventDefault();
    setErro(null);
    setSalvando(true);
    try {
      const corpo: Record<string, unknown> = {
        email,
        telefoneNotificacao: telefoneNotificacao.trim() || null,
      };
      if (novaSenha.trim()) corpo.novaSenha = novaSenha.trim();
      if (souGerente) {
        corpo.role = role;
        corpo.profissionalId = profissionalId ? Number(profissionalId) : null;
      }

      await apiFetch(`/api/funcionarios/${funcionario.id}`, {
        method: 'PATCH',
        body: JSON.stringify(corpo),
      });
      setNovaSenha('');
      onSalvo();
    } catch (error) {
      setErro(error instanceof ApiError ? error.message : 'Erro inesperado');
    } finally {
      setSalvando(false);
    }
  }

  async function alternarAtivo() {
    const acao = funcionario.ativo ? 'desativar' : 'reativar';
    if (!confirm(`Tem certeza que quer ${acao} ${funcionario.email}?`)) return;

    setErro(null);
    setSalvando(true);
    try {
      await apiFetch(`/api/funcionarios/${funcionario.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ ativo: !funcionario.ativo }),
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
      !confirm(`Excluir ${funcionario.email} permanentemente? Essa ação não pode ser desfeita.`)
    ) {
      return;
    }

    setErro(null);
    setSalvando(true);
    try {
      await apiFetch(`/api/funcionarios/${funcionario.id}`, { method: 'DELETE' });
      onSalvo();
    } catch (error) {
      setErro(error instanceof ApiError ? error.message : 'Erro inesperado');
      setSalvando(false);
    }
  }

  return (
    <Card className="animate-painel">
      {onVoltar && (
        <div className="mb-3 md:hidden">
          <Button variante="fantasma" tamanho="sm" onClick={onVoltar} className="-ml-2">
            Voltar para funcionários
          </Button>
        </div>
      )}

      <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-borda pb-3">
        <h2 className="truncate text-base font-semibold text-tinta">{funcionario.email}</h2>
        <div className="flex items-center gap-2">
          <Badge tom={funcionario.role === 'gerente' ? 'acento' : 'info'}>
            {ROTULOS_PAPEL[funcionario.role]}
          </Badge>
          {!funcionario.ativo && <Badge tom="neutro">Desativado</Badge>}
        </div>
      </div>

      <form onSubmit={salvar} className="flex flex-col gap-4">
        <label className="flex flex-col gap-1.5 text-sm font-medium text-tinta-secundaria">
          E-mail
          <input
            name="email"
            type="email"
            spellCheck={false}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            className="campo-base w-full"
          />
        </label>

        <label className="flex flex-col gap-1.5 text-sm font-medium text-tinta-secundaria">
          Telefone de notificação
          <input
            name="telefoneNotificacao"
            type="tel"
            spellCheck={false}
            value={telefoneNotificacao}
            onChange={(e) => setTelefoneNotificacao(e.target.value)}
            placeholder="5511999999999…"
            className="campo-base w-full font-mono tabular-nums"
          />
        </label>

        <label className="flex flex-col gap-1.5 text-sm font-medium text-tinta-secundaria">
          Nova senha (opcional)
          <input
            name="novaSenha"
            type="password"
            autoComplete="new-password"
            value={novaSenha}
            onChange={(e) => setNovaSenha(e.target.value)}
            minLength={8}
            placeholder="Deixe em branco para manter a atual…"
            className="campo-base w-full"
          />
        </label>

        {souGerente && (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label className="flex flex-col gap-1.5 text-sm font-medium text-tinta-secundaria">
              Papel
              <select
                name="role"
                value={role}
                onChange={(e) => setRole(e.target.value as Papel)}
                disabled={ehVoceMesmo}
                className="campo-base w-full"
              >
                <option value="funcionario">Funcionário</option>
                <option value="gerente">Gerente</option>
              </select>
              {ehVoceMesmo && (
                <span className="text-xs font-normal text-tinta-suave">
                  Você não pode alterar seu próprio papel.
                </span>
              )}
            </label>

            <label className="flex flex-col gap-1.5 text-sm font-medium text-tinta-secundaria">
              Profissional vinculado
              <select
                name="profissionalId"
                value={profissionalId}
                onChange={(e) => selecionarProfissional(e.target.value)}
                className="campo-base w-full"
              >
                <option value="">Nenhum</option>
                {profissionais.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.nome}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}

        {erro && <ErrorState mensagem={erro} />}

        <div className="mt-1 flex flex-wrap items-center justify-between gap-3 border-t border-borda pt-4">
          <Button type="submit" disabled={salvando}>
            {salvando ? 'Salvando…' : 'Salvar alterações'}
          </Button>

          {souGerente && !ehVoceMesmo && (
            <div className="flex items-center gap-2">
              <Button
                variante="secundario"
                tamanho="sm"
                onClick={alternarAtivo}
                disabled={salvando}
              >
                {funcionario.ativo ? 'Desativar' : 'Reativar'}
              </Button>
              <Button variante="perigo" tamanho="sm" onClick={excluir} disabled={salvando}>
                Excluir
              </Button>
            </div>
          )}
        </div>
      </form>
    </Card>
  );
}

function FormularioNovoFuncionario({
  profissionais,
  onCriado,
}: {
  profissionais: Profissional[];
  onCriado: () => void;
}) {
  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [telefoneNotificacao, setTelefoneNotificacao] = useState('');
  const [role, setRole] = useState<Papel>('funcionario');
  const [profissionalId, setProfissionalId] = useState('');
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  function selecionarProfissional(novoId: string) {
    setProfissionalId(novoId);
    if (!telefoneNotificacao.trim()) {
      const escolhido = profissionais.find((p) => String(p.id) === novoId);
      if (escolhido?.telefone_contato) {
        setTelefoneNotificacao(escolhido.telefone_contato);
      }
    }
  }

  async function criar(evento: FormEvent) {
    evento.preventDefault();
    setErro(null);
    setSalvando(true);
    try {
      await apiFetch('/api/funcionarios', {
        method: 'POST',
        body: JSON.stringify({
          email,
          senha,
          telefoneNotificacao: telefoneNotificacao.trim() || null,
          role,
          profissionalId: profissionalId ? Number(profissionalId) : null,
        }),
      });
      setEmail('');
      setSenha('');
      setTelefoneNotificacao('');
      setRole('funcionario');
      setProfissionalId('');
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
        Novo funcionário
      </h2>
      <form onSubmit={criar} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <label className="flex flex-col gap-1.5 text-sm font-medium text-tinta-secundaria">
          E-mail
          <input
            name="email"
            type="email"
            spellCheck={false}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="nome@empresa.com…"
            required
            className="campo-base w-full"
          />
        </label>
        <label className="flex flex-col gap-1.5 text-sm font-medium text-tinta-secundaria">
          Senha inicial
          <input
            name="senha"
            type="password"
            autoComplete="new-password"
            value={senha}
            onChange={(e) => setSenha(e.target.value)}
            placeholder="Mínimo 8 caracteres…"
            minLength={8}
            required
            className="campo-base w-full"
          />
        </label>
        <label className="flex flex-col gap-1.5 text-sm font-medium text-tinta-secundaria">
          Telefone de notificação (opcional)
          <input
            name="telefoneNotificacao"
            type="tel"
            spellCheck={false}
            value={telefoneNotificacao}
            onChange={(e) => setTelefoneNotificacao(e.target.value)}
            placeholder="5511999999999…"
            className="campo-base w-full font-mono tabular-nums"
          />
        </label>
        <label className="flex flex-col gap-1.5 text-sm font-medium text-tinta-secundaria">
          Papel
          <select
            name="role"
            value={role}
            onChange={(e) => setRole(e.target.value as Papel)}
            className="campo-base w-full"
          >
            <option value="funcionario">Funcionário</option>
            <option value="gerente">Gerente</option>
          </select>
        </label>
        <label className="flex flex-col gap-1.5 text-sm font-medium text-tinta-secundaria sm:col-span-2">
          Profissional vinculado (opcional)
          <select
            name="profissionalId"
            value={profissionalId}
            onChange={(e) => selecionarProfissional(e.target.value)}
            className="campo-base w-full"
          >
            <option value="">Sem profissional vinculado</option>
            {profissionais.map((p) => (
              <option key={p.id} value={p.id}>
                {p.nome}
              </option>
            ))}
          </select>
        </label>

        {erro && (
          <div className="sm:col-span-2">
            <ErrorState mensagem={erro} />
          </div>
        )}

        <div className="sm:col-span-2">
          <Button type="submit" disabled={salvando}>
            {salvando ? 'Criando…' : 'Criar funcionário'}
          </Button>
        </div>
      </form>
    </Card>
  );
}

export default function FuncionariosPage() {
  const [selecionadoId, setSelecionadoId] = useState<number | null>(null);
  const [mostrarFormNovo, setMostrarFormNovo] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);

  const euEstado = useApiPolling<EuMesmo>('/api/auth/me', 60000);
  const profissionaisEstado = useApiPolling<Profissional[]>('/api/profissionais', 60000);

  const souGerente = euEstado.status === 'sucesso' && euEstado.dados.role === 'gerente';

  const caminhoLista = souGerente ? `/api/funcionarios?_r=${refreshKey}` : null;
  const listaEstado = useApiPolling<Funcionario[]>(caminhoLista, 10000);

  function forcarAtualizacao() {
    setRefreshKey((k) => k + 1);
    setMostrarFormNovo(false);
  }

  if (euEstado.status === 'carregando') {
    return <LoadingState texto="Carregando perfil…" />;
  }
  if (euEstado.status === 'erro') {
    return <ErrorState mensagem={euEstado.mensagem} />;
  }

  const profissionais = profissionaisEstado.status === 'sucesso' ? profissionaisEstado.dados : [];

  if (!souGerente) {
    return (
      <div className="animate-entrar flex max-w-xl flex-col gap-5">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-tinta sm:text-3xl">Meu perfil</h1>
          <p className="mt-1 text-sm text-tinta-suave">
            Atualize seu e-mail, telefone de notificação ou senha.
          </p>
        </div>
        <PerfilProprioFuncionario euId={euEstado.dados.id} />
      </div>
    );
  }

  const lista = listaEstado.status === 'sucesso' ? listaEstado.dados : [];
  const selecionado = lista.find((f) => f.id === selecionadoId) ?? null;

  return (
    <div className="animate-entrar flex max-w-5xl flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-tinta sm:text-3xl">Funcionários</h1>
          <p className="mt-1 text-sm text-tinta-suave">
            Gerencie contas, papéis de acesso e vínculos com profissionais.
          </p>
        </div>
        <Button
          variante={mostrarFormNovo ? 'secundario' : 'primario'}
          onClick={() => setMostrarFormNovo((v) => !v)}
        >
          {mostrarFormNovo ? 'Cancelar' : 'Novo funcionário'}
        </Button>
      </div>

      {mostrarFormNovo && (
        <FormularioNovoFuncionario profissionais={profissionais} onCriado={forcarAtualizacao} />
      )}

      {listaEstado.status === 'carregando' && <LoadingState texto="Carregando equipe…" />}
      {listaEstado.status === 'erro' && <ErrorState mensagem={listaEstado.mensagem} />}

      {listaEstado.status === 'sucesso' && (
        <div className="flex flex-col gap-6 md:flex-row">
          <div className={`w-full shrink-0 md:w-72 ${selecionado ? 'hidden md:block' : 'block'}`}>
            <ul className="flex flex-col gap-1.5">
              {lista.map((funcionario) => {
                const ativo = selecionadoId === funcionario.id;
                return (
                  <li key={funcionario.id}>
                    <button
                      type="button"
                      onClick={() => setSelecionadoId(funcionario.id)}
                      className={`foco-visivel w-full cursor-pointer rounded-xl border px-3.5 py-3 text-left text-sm transition-[background-color,border-color,color,transform] duration-150 active:scale-[0.99] ${
                        ativo
                          ? 'border-acento bg-acento-suave text-acento-suave-tinta'
                          : 'border-borda bg-elevated text-tinta hover:border-borda-forte hover:bg-subtle'
                      }`}
                    >
                      <div className="truncate font-semibold">{funcionario.email}</div>
                      <div className="mt-1 flex items-center gap-2 text-xs opacity-80">
                        <span>{ROTULOS_PAPEL[funcionario.role]}</span>
                        {!funcionario.ativo && <Badge tom="neutro">Desativado</Badge>}
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>

          <div className={`min-w-0 flex-1 ${selecionado ? 'block' : 'hidden md:block'}`}>
            {!selecionado && (
              <Card className="flex min-h-[240px] flex-col items-center justify-center gap-1 text-center">
                <p className="text-sm font-medium text-tinta-secundaria">
                  Nenhum funcionário selecionado
                </p>
                <p className="text-xs text-tinta-suave">
                  Selecione uma conta na lista para editar permissões ou senha.
                </p>
              </Card>
            )}
            {selecionado && (
              <FormularioPerfil
                key={selecionado.id}
                funcionario={selecionado}
                souGerente
                ehVoceMesmo={selecionado.id === euEstado.dados.id}
                profissionais={profissionais}
                onSalvo={forcarAtualizacao}
                onVoltar={() => setSelecionadoId(null)}
              />
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function PerfilProprioFuncionario({ euId }: { euId: number }) {
  const [refreshKey, setRefreshKey] = useState(0);
  const funcionarioEstado = useApiPolling<Funcionario>(
    `/api/funcionarios/${euId}?_r=${refreshKey}`,
    30000,
  );

  if (funcionarioEstado.status === 'carregando') {
    return <LoadingState texto="Carregando seus dados…" />;
  }
  if (funcionarioEstado.status === 'erro') {
    return <ErrorState mensagem={funcionarioEstado.mensagem} />;
  }

  return (
    <FormularioPerfil
      funcionario={funcionarioEstado.dados}
      souGerente={false}
      ehVoceMesmo
      profissionais={[]}
      onSalvo={() => setRefreshKey((k) => k + 1)}
    />
  );
}
