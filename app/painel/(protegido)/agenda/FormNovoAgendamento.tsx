'use client';

import { FormEvent, useMemo, useState } from 'react';
import { useApiPolling } from '@/hooks/useApiPolling';
import { apiFetch, ApiError } from '@/lib/apiClient';
import { normalizarTelefone } from '@/infra/telefone';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { ErrorState } from '@/components/ui/ErrorState';
import { LoadingState } from '@/components/ui/LoadingState';

type Servico = { id: number; nome: string };

type ProfissionalComServicos = { id: number; nome: string; servicoIds: number[] };

export type AgendamentoCriado = {
  id: number;
  data_hora: string;
  observacoes: string | null;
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
  const [telefone, setTelefone] = useState('');
  const [nome, setNome] = useState('');
  const [servicoId, setServicoId] = useState('');
  const [profissionalEscolhido, setProfissionalEscolhido] = useState('');
  const [dataHora, setDataHora] = useState('');
  const [observacoes, setObservacoes] = useState('');
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const profissionaisEstado = useApiPolling<ProfissionalComServicos[]>(
    '/api/profissionais?comServicos=true',
    60000,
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

  const podeSalvar =
    telefoneNormalizado !== null && servicoId !== '' && profissionalId !== '' && dataHora !== '';

  async function salvar(evento: FormEvent) {
    evento.preventDefault();
    if (!podeSalvar) return;

    setErro(null);
    setSalvando(true);
    try {
      const criado = await apiFetch<AgendamentoCriado>('/api/agendamentos/manual', {
        method: 'POST',
        body: JSON.stringify({
          telefone,
          nomeCliente: nome.trim() || null,
          servicoId: Number(servicoId),
          profissionalId: Number(profissionalId),
          dataHora: `${dataHora}:00-03:00`,
          observacoes: observacoes.trim() || null,
        }),
      });
      onCriado(criado);
    } catch (error) {
      setErro(error instanceof ApiError ? error.message : 'Erro inesperado');
    } finally {
      setSalvando(false);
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
              Formato salvo: <span className="font-mono tabular-nums">{telefoneNormalizado}</span>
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

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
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
              onChange={(e) => setServicoId(e.target.value)}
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

          <div>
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
              onChange={(e) => setProfissionalEscolhido(e.target.value)}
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

        <div>
          <label
            htmlFor="novo-data-hora"
            className="mb-1.5 block text-sm font-medium text-tinta-secundaria"
          >
            Data e hora
          </label>
          <input
            id="novo-data-hora"
            name="dataHora"
            type="datetime-local"
            value={dataHora}
            onChange={(e) => setDataHora(e.target.value)}
            className="campo-base w-full font-mono tabular-nums sm:w-auto"
          />
          <p className="mt-1 text-xs text-tinta-suave">
            Expediente, bloqueios e antecedência mínima são ignorados. Apenas conflitos de horário
            do mesmo profissional são bloqueados.
          </p>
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
            {salvando ? 'Criando…' : 'Criar agendamento'}
          </Button>
          <Button variante="secundario" onClick={onCancelar} disabled={salvando}>
            Cancelar
          </Button>
        </div>

        <p className="text-xs text-tinta-suave">
          O cliente não recebe mensagem imediata. Se o horário for para amanhã, o lembrete de 24h
          segue normalmente.
        </p>
      </form>
    </Card>
  );
}
