'use client';

import { useState, FormEvent } from 'react';
import { useApi } from '@/hooks/useApi';
import { apiFetch, ApiError } from '@/lib/apiClient';
import { useSessao } from '@/components/painel/SessaoProvider';
import { ENCERRAMENTO_PADRAO, RETORNO_MENU_PADRAO, SAUDACAO_PADRAO } from '@/lib/mensagensPadrao';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { ErrorState } from '@/components/ui/ErrorState';
import { Skeleton } from '@/components/ui/Skeleton';
import { CampoMensagemWhatsApp } from './CampoMensagemWhatsApp';
import { PreviaLembrete24h } from './PreviaLembrete24h';

type Configuracao = {
  nome: string | null;
  telefone: string | null;
  endereco: string | null;
  mensagem_inicial: string | null;
  mensagem_retorno: string | null;
  mensagem_confirmacao: string | null;
  mensagem_encerramento: string | null;
};

const BOTOES_MENU_SIMULADOS = ['Agendar horário', 'Ver agendamentos', 'Falar com atendente'];

const TEXTO_CONFIRMACAO_BOT =
  'Agendamento confirmado para 15/12 às 14:00. ✅\n\nLembrando: cancelamentos e remarcações só podem ser feitos até 24h antes do horário marcado.';

function ConfiguracoesSkeleton() {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-label="Carregando configurações…"
      className="flex flex-col gap-6"
    >
      <Card className="flex flex-col gap-4">
        <Skeleton className="h-5 w-40" />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-16 w-full sm:col-span-2" />
        </div>
      </Card>
      <Card className="flex flex-col gap-5">
        <Skeleton className="h-5 w-48" />
        <Skeleton className="h-56 w-full rounded-2xl" />
        <Skeleton className="h-44 w-full rounded-2xl" />
      </Card>
    </div>
  );
}

function CampoTexto({
  name,
  rotulo,
  valor,
  onChange,
  limite,
  placeholder,
  tipo = 'text',
  monoespacado = false,
  desabilitado,
  className = '',
}: {
  name: string;
  rotulo: string;
  valor: string;
  onChange: (valor: string) => void;
  limite: number;
  placeholder?: string;
  tipo?: 'text' | 'tel';
  monoespacado?: boolean;
  desabilitado: boolean;
  className?: string;
}) {
  return (
    <label
      className={`flex flex-col gap-1.5 text-sm font-medium text-tinta-secundaria ${className}`}
    >
      <span className="flex items-center justify-between gap-2">
        <span>{rotulo}</span>
        <span className="font-mono text-xs font-normal text-tinta-suave tabular-nums">
          {valor.length}/{limite}
        </span>
      </span>
      <input
        name={name}
        type={tipo}
        spellCheck={tipo === 'tel' ? false : undefined}
        value={valor}
        onChange={(e) => onChange(e.target.value)}
        maxLength={limite}
        placeholder={placeholder}
        disabled={desabilitado}
        className={`campo-base w-full ${monoespacado ? 'font-mono tabular-nums' : ''}`}
      />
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
  const [salvo, setSalvo] = useState({
    nome: inicial.nome ?? '',
    telefone: inicial.telefone ?? '',
    endereco: inicial.endereco ?? '',
    mensagemInicial: inicial.mensagem_inicial ?? '',
    mensagemRetorno: inicial.mensagem_retorno ?? '',
    mensagemConfirmacao: inicial.mensagem_confirmacao ?? '',
    mensagemEncerramento: inicial.mensagem_encerramento ?? '',
  });

  const [nome, setNome] = useState(salvo.nome);
  const [telefone, setTelefone] = useState(salvo.telefone);
  const [endereco, setEndereco] = useState(salvo.endereco);
  const [mensagemInicial, setMensagemInicial] = useState(salvo.mensagemInicial);
  const [mensagemRetorno, setMensagemRetorno] = useState(salvo.mensagemRetorno);
  const [mensagemConfirmacao, setMensagemConfirmacao] = useState(salvo.mensagemConfirmacao);
  const [mensagemEncerramento, setMensagemEncerramento] = useState(salvo.mensagemEncerramento);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [sucesso, setSucesso] = useState(false);

  const temAlteracoes =
    nome !== salvo.nome ||
    telefone !== salvo.telefone ||
    endereco !== salvo.endereco ||
    mensagemInicial !== salvo.mensagemInicial ||
    mensagemRetorno !== salvo.mensagemRetorno ||
    mensagemConfirmacao !== salvo.mensagemConfirmacao ||
    mensagemEncerramento !== salvo.mensagemEncerramento;

  function atualizar(setter: (valor: string) => void) {
    return (valor: string) => {
      setter(valor);
      if (sucesso) setSucesso(false);
      if (erro) setErro(null);
    };
  }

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
          mensagem_retorno: mensagemRetorno,
          mensagem_confirmacao: mensagemConfirmacao,
          mensagem_encerramento: mensagemEncerramento,
        }),
      });
      setSalvo({
        nome,
        telefone,
        endereco,
        mensagemInicial,
        mensagemRetorno,
        mensagemConfirmacao,
        mensagemEncerramento,
      });
      setSucesso(true);
    } catch (error) {
      setErro(error instanceof ApiError ? error.message : 'Erro inesperado');
    } finally {
      setSalvando(false);
    }
  }

  return (
    <form onSubmit={salvar} className="flex flex-col gap-6">
      <Card className="animate-painel flex flex-col gap-4">
        <div className="border-b border-borda pb-3">
          <h2 className="text-base font-semibold text-tinta">Dados da empresa</h2>
          <p className="mt-1 text-xs text-tinta-suave">
            Identificação usada no painel e na prévia das mensagens abaixo.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <CampoTexto
            name="nome"
            rotulo="Nome"
            valor={nome}
            onChange={atualizar(setNome)}
            limite={100}
            placeholder="Ex: Studio Ana Souza…"
            desabilitado={somenteLeitura}
          />
          <CampoTexto
            name="telefone"
            rotulo="Telefone"
            tipo="tel"
            monoespacado
            valor={telefone}
            onChange={atualizar(setTelefone)}
            limite={30}
            placeholder="Ex: (11) 99999-9999…"
            desabilitado={somenteLeitura}
          />
          <CampoTexto
            name="endereco"
            rotulo="Endereço"
            valor={endereco}
            onChange={atualizar(setEndereco)}
            limite={200}
            placeholder="Ex: Rua Exemplo, 123…"
            desabilitado={somenteLeitura}
            className="sm:col-span-2"
          />
        </div>
      </Card>

      <Card className="animate-painel flex flex-col gap-6">
        <div className="border-b border-borda pb-3">
          <h2 className="text-base font-semibold text-tinta">Mensagens do WhatsApp</h2>
          <p className="mt-1 text-xs text-tinta-suave">
            Escreva diretamente nos balões abaixo para visualizar como o cliente recebe cada
            mensagem. Deixe em branco para usar o texto padrão. O lembrete de 24h usa um template
            aprovado na Meta e não é editado aqui.
          </p>
        </div>

        <div className="flex flex-col gap-7 divide-y divide-borda">
          <CampoMensagemWhatsApp
            id="mensagem_inicial"
            name="mensagem_inicial"
            titulo="Mensagem inicial"
            ajuda="Substitui o cumprimento no primeiro contato do cliente, antes dos botões do menu."
            valor={mensagemInicial}
            onChange={atualizar(setMensagemInicial)}
            limite={500}
            placeholder={SAUDACAO_PADRAO}
            nomeRemetente={nome}
            horarioSimulado="09:41"
            botoesInterativos={BOTOES_MENU_SIMULADOS}
            desabilitado={somenteLeitura}
          />

          <div className="pt-6">
            <CampoMensagemWhatsApp
              id="mensagem_retorno"
              name="mensagem_retorno"
              titulo="Mensagem de retorno ao menu"
              ajuda="Substitui o texto exibido quando o cliente volta ao menu principal durante a conversa."
              valor={mensagemRetorno}
              onChange={atualizar(setMensagemRetorno)}
              limite={500}
              placeholder={RETORNO_MENU_PADRAO}
              nomeRemetente={nome}
              horarioSimulado="09:44"
              botoesInterativos={BOTOES_MENU_SIMULADOS}
              desabilitado={somenteLeitura}
            />
          </div>

          <div className="flex flex-col gap-6 pt-6">
            <CampoMensagemWhatsApp
              id="mensagem_confirmacao"
              name="mensagem_confirmacao"
              titulo="Mensagem de confirmação"
              ajuda="Enviada ao confirmar um novo agendamento, logo abaixo da data, horário e regra de cancelamento."
              valor={mensagemConfirmacao}
              onChange={atualizar(setMensagemConfirmacao)}
              limite={500}
              placeholder="Opcional: adicione endereço, instruções de chegada ou recados importantes…"
              nomeRemetente={nome}
              horarioSimulado="14:02"
              textoFixoAntes={TEXTO_CONFIRMACAO_BOT}
              rotuloPadrao="Somente aviso padrão"
              rotuloPersonalizado="Com recado extra"
              desabilitado={somenteLeitura}
            />

            <PreviaLembrete24h nomeRemetente={nome} />
          </div>

          <div className="pt-6">
            <CampoMensagemWhatsApp
              id="mensagem_encerramento"
              name="mensagem_encerramento"
              titulo="Mensagem de encerramento"
              ajuda="Enviada ao cliente quando um atendente encerra o atendimento humano."
              valor={mensagemEncerramento}
              onChange={atualizar(setMensagemEncerramento)}
              limite={500}
              placeholder={ENCERRAMENTO_PADRAO}
              nomeRemetente={nome}
              horarioSimulado="15:20"
              desabilitado={somenteLeitura}
            />
          </div>
        </div>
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
        <p className="rounded-xl border border-borda bg-subtle px-4 py-3 text-xs text-tinta-suave">
          Somente gerentes podem alterar as configurações da empresa e as mensagens do bot.
        </p>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-borda pt-4">
          <div className="flex items-center gap-2">
            <Button type="submit" disabled={salvando}>
              {salvando ? 'Salvando…' : 'Salvar configurações'}
            </Button>
            {temAlteracoes && !salvando && (
              <span className="text-xs font-medium text-[var(--status-warning-ink)]">
                Alterações não salvas
              </span>
            )}
          </div>
        </div>
      )}
    </form>
  );
}

export default function ConfiguracoesPage() {
  const configuracaoEstado = useApi<Configuracao>('/api/configuracoes');
  const { role } = useSessao();

  const somenteLeitura = role !== 'gerente';

  return (
    <div className="flex max-w-5xl flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-tinta sm:text-3xl">
            Configurações
          </h1>
          <p className="mt-1 text-sm text-tinta-suave">
            Identidade da empresa e textos personalizados do bot no WhatsApp.
          </p>
        </div>
        {somenteLeitura && <Badge tom="neutro">Somente leitura</Badge>}
      </div>

      {configuracaoEstado.status === 'carregando' && <ConfiguracoesSkeleton />}
      {configuracaoEstado.status === 'erro' && (
        <ErrorState mensagem={configuracaoEstado.mensagem} />
      )}

      {configuracaoEstado.status === 'sucesso' && (
        <FormularioConfiguracoes
          inicial={configuracaoEstado.dados}
          somenteLeitura={somenteLeitura}
        />
      )}
    </div>
  );
}
