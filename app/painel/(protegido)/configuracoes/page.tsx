'use client';

import { useState, FormEvent } from 'react';
import { useApi } from '@/hooks/useApi';
import { apiFetch, ApiError } from '@/lib/apiClient';
import { ENCERRAMENTO_PADRAO, SAUDACAO_PADRAO } from '@/lib/mensagensPadrao';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { LoadingState } from '@/components/ui/LoadingState';
import { ErrorState } from '@/components/ui/ErrorState';

type Configuracao = {
  nome: string | null;
  telefone: string | null;
  endereco: string | null;
  mensagem_inicial: string | null;
  mensagem_confirmacao: string | null;
  mensagem_encerramento: string | null;
};

type EuMesmo = {
  id: number;
  email: string;
  role: 'gerente' | 'funcionario';
};

function Campo({
  name,
  rotulo,
  ajuda,
  valor,
  onChange,
  limite,
  placeholder,
  multilinha = false,
  desabilitado,
}: {
  name: string;
  rotulo: string;
  ajuda?: string;
  valor: string;
  onChange: (valor: string) => void;
  limite: number;
  placeholder?: string;
  multilinha?: boolean;
  desabilitado: boolean;
}) {
  return (
    <label className="flex flex-col gap-1.5 text-sm font-medium text-tinta-secundaria">
      {rotulo}
      {multilinha ? (
        <textarea
          name={name}
          value={valor}
          onChange={(e) => onChange(e.target.value)}
          maxLength={limite}
          rows={3}
          placeholder={placeholder}
          disabled={desabilitado}
          className="campo-base w-full resize-y"
        />
      ) : (
        <input
          name={name}
          type="text"
          value={valor}
          onChange={(e) => onChange(e.target.value)}
          maxLength={limite}
          placeholder={placeholder}
          disabled={desabilitado}
          className="campo-base w-full"
        />
      )}
      <span className="flex items-start justify-between gap-3 text-xs font-normal text-tinta-suave">
        <span className="min-w-0 flex-1">{ajuda}</span>
        <span className="shrink-0 font-mono tabular-nums">
          {valor.length}/{limite}
        </span>
      </span>
    </label>
  );
}

function FormularioConfiguracoes({
  inicial,
  somenteLeitura,
}: {
  inicial: Configuracao;
  somenteLeitura: boolean;
}) {
  const [nome, setNome] = useState(inicial.nome ?? '');
  const [telefone, setTelefone] = useState(inicial.telefone ?? '');
  const [endereco, setEndereco] = useState(inicial.endereco ?? '');
  const [mensagemInicial, setMensagemInicial] = useState(inicial.mensagem_inicial ?? '');
  const [mensagemConfirmacao, setMensagemConfirmacao] = useState(
    inicial.mensagem_confirmacao ?? '',
  );
  const [mensagemEncerramento, setMensagemEncerramento] = useState(
    inicial.mensagem_encerramento ?? '',
  );
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [sucesso, setSucesso] = useState(false);

  async function salvar(evento: FormEvent) {
    evento.preventDefault();
    setErro(null);
    setSucesso(false);
    setSalvando(true);
    try {
      await apiFetch('/api/configuracoes', {
        method: 'PUT',
        body: JSON.stringify({
          nome,
          telefone,
          endereco,
          mensagem_inicial: mensagemInicial,
          mensagem_confirmacao: mensagemConfirmacao,
          mensagem_encerramento: mensagemEncerramento,
        }),
      });
      setSucesso(true);
    } catch (error) {
      setErro(error instanceof ApiError ? error.message : 'Erro inesperado');
    } finally {
      setSalvando(false);
    }
  }

  return (
    <form onSubmit={salvar} className="flex flex-col gap-5">
      <Card className="flex flex-col gap-4">
        <h2 className="border-b border-borda pb-3 text-base font-semibold text-tinta">
          Dados da empresa
        </h2>
        <Campo
          name="nome"
          rotulo="Nome"
          valor={nome}
          onChange={setNome}
          limite={100}
          placeholder="Ex: Studio Ana Souza…"
          desabilitado={somenteLeitura}
        />
        <Campo
          name="telefone"
          rotulo="Telefone"
          valor={telefone}
          onChange={setTelefone}
          limite={30}
          placeholder="Ex: (11) 99999-9999…"
          desabilitado={somenteLeitura}
        />
        <Campo
          name="endereco"
          rotulo="Endereço"
          valor={endereco}
          onChange={setEndereco}
          limite={200}
          placeholder="Ex: Rua Exemplo, 123…"
          desabilitado={somenteLeitura}
        />
      </Card>

      <Card className="flex flex-col gap-4">
        <div className="border-b border-borda pb-3">
          <h2 className="text-base font-semibold text-tinta">Mensagens do WhatsApp</h2>
          <p className="mt-1 text-xs text-tinta-suave">
            Deixe em branco para usar o texto padrão. O lembrete de 24h usa um template aprovado na
            Meta e não é editado aqui.
          </p>
        </div>
        <Campo
          name="mensagem_inicial"
          rotulo="Mensagem inicial"
          ajuda="Substitui o cumprimento no primeiro contato do cliente, antes das opções do menu."
          valor={mensagemInicial}
          onChange={setMensagemInicial}
          limite={500}
          placeholder={SAUDACAO_PADRAO}
          multilinha
          desabilitado={somenteLeitura}
        />
        <Campo
          name="mensagem_confirmacao"
          rotulo="Mensagem de confirmação"
          ajuda="Enviada junto da confirmação de um novo agendamento, após data, horário e regras de cancelamento."
          valor={mensagemConfirmacao}
          onChange={setMensagemConfirmacao}
          limite={500}
          placeholder="Ex: Estamos na Rua X, 123. Chegue 5 minutos antes…"
          multilinha
          desabilitado={somenteLeitura}
        />
        <Campo
          name="mensagem_encerramento"
          rotulo="Mensagem de encerramento"
          ajuda="Enviada ao cliente quando um atendente encerra o atendimento humano."
          valor={mensagemEncerramento}
          onChange={setMensagemEncerramento}
          limite={500}
          placeholder={ENCERRAMENTO_PADRAO}
          multilinha
          desabilitado={somenteLeitura}
        />
      </Card>

      {erro && <ErrorState mensagem={erro} />}
      {sucesso && (
        <div
          role="status"
          aria-live="polite"
          className="animate-painel rounded-xl border border-[var(--status-success-border)] bg-[var(--status-success-bg)] px-4 py-3 text-sm font-medium text-[var(--status-success-ink)]"
        >
          Configurações salvas.
        </div>
      )}

      {somenteLeitura ? (
        <p className="text-xs text-tinta-suave">Só gerentes podem alterar as configurações.</p>
      ) : (
        <div>
          <Button type="submit" disabled={salvando}>
            {salvando ? 'Salvando…' : 'Salvar configurações'}
          </Button>
        </div>
      )}
    </form>
  );
}

export default function ConfiguracoesPage() {
  const configuracaoEstado = useApi<Configuracao>('/api/configuracoes');
  const euEstado = useApi<EuMesmo>('/api/auth/me');

  return (
    <div className="animate-entrar flex max-w-2xl flex-col gap-5">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-tinta sm:text-3xl">Configurações</h1>
        <p className="mt-1 text-sm text-tinta-suave">
          Identidade da empresa e textos personalizados do bot.
        </p>
      </div>

      {(configuracaoEstado.status === 'carregando' || euEstado.status === 'carregando') && (
        <LoadingState texto="Carregando configurações…" />
      )}
      {configuracaoEstado.status === 'erro' && (
        <ErrorState mensagem={configuracaoEstado.mensagem} />
      )}
      {euEstado.status === 'erro' && <ErrorState mensagem={euEstado.mensagem} />}

      {configuracaoEstado.status === 'sucesso' && euEstado.status === 'sucesso' && (
        <FormularioConfiguracoes
          inicial={configuracaoEstado.dados}
          somenteLeitura={euEstado.dados.role !== 'gerente'}
        />
      )}
    </div>
  );
}
