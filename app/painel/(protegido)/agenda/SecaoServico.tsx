'use client';

import { FormEvent, useState } from 'react';
import { apiFetch, ApiError } from '@/lib/apiClient';
import { Button } from '@/components/ui/Button';
import { ErrorState } from '@/components/ui/ErrorState';

export function SecaoServico({
  agendamento,
  servicos,
  onAlterado,
}: {
  agendamento: { id: number; servico_id: number; servico_nome: string };
  servicos: { id: number; nome: string }[];
  onAlterado: () => void;
}) {
  const [servicoId, setServicoId] = useState(agendamento.servico_id);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const opcoes = servicos.some((servico) => servico.id === agendamento.servico_id)
    ? servicos
    : [{ id: agendamento.servico_id, nome: agendamento.servico_nome }, ...servicos];

  async function salvar(evento: FormEvent) {
    evento.preventDefault();
    setErro(null);
    setSalvando(true);
    try {
      await apiFetch(`/api/agendamentos/${agendamento.id}/servico`, {
        method: 'PATCH',
        body: JSON.stringify({ servicoId }),
      });
      onAlterado();
    } catch (error) {
      setErro(error instanceof ApiError ? error.message : 'Erro inesperado');
    } finally {
      setSalvando(false);
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <h3 className="text-sm font-semibold text-tinta">Alterar serviço</h3>
      <form onSubmit={salvar} className="flex flex-wrap items-center gap-2">
        <select
          aria-label="Serviço do agendamento"
          value={servicoId}
          onChange={(e) => setServicoId(Number(e.target.value))}
          className="campo-base min-w-0 flex-1 sm:max-w-xs"
        >
          {opcoes.map((servico) => (
            <option key={servico.id} value={servico.id}>
              {servico.nome}
            </option>
          ))}
        </select>
        <Button
          type="submit"
          tamanho="sm"
          disabled={salvando || servicoId === agendamento.servico_id}
        >
          {salvando ? 'Salvando…' : 'Salvar serviço'}
        </Button>
      </form>
      {erro && <ErrorState mensagem={erro} />}
      <p className="text-xs text-tinta-suave">
        Disponível até a confirmação. Duração e preço passam a refletir o novo serviço.
      </p>
    </div>
  );
}
