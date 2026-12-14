import type { Metadata } from 'next';
import Link from 'next/link';
import { PaginaLegal, SecaoLegal, type SecaoIndice } from '@/components/legal/PaginaLegal';

export const metadata: Metadata = {
  title: 'Exclusão de Dados · WhatsApp Agenda Bot',
  description:
    'Instruções para solicitar a exclusão dos seus dados pessoais tratados pelo WhatsApp Agenda Bot.',
};

const SECOES: SecaoIndice[] = [
  { id: 'como-solicitar', titulo: '1. Como solicitar a exclusão' },
  { id: 'dados-abrangidos', titulo: '2. Dados abrangidos pela exclusão' },
  { id: 'processamento', titulo: '3. Prazo e confirmação' },
  { id: 'base-legal', titulo: '4. Mais informações' },
];

export default function ExclusaoDeDadosPage() {
  return (
    <PaginaLegal
      etiqueta="Exclusão de Dados"
      titulo="Instruções para Exclusão de Dados"
      subtitulo="Saiba como solicitar a eliminação dos seus dados pessoais armazenados pelo WhatsApp Agenda Bot, em conformidade com a LGPD (Lei nº 13.709/2018)."
      referencia="LGPD · Art. 18"
      paginaAtual="exclusao-de-dados"
      secoes={SECOES}
    >
      <SecaoLegal id="como-solicitar" numero="01" titulo="Como solicitar a exclusão dos seus dados">
        <p>
          Para solicitar a exclusão dos seus dados pessoais, entre em contato diretamente com o{' '}
          <strong className="font-semibold text-tinta">número de atendimento no WhatsApp</strong> do
          estabelecimento onde você realizou seus agendamentos e{' '}
          <strong className="font-semibold text-tinta">
            solicite ao atendente a exclusão dos seus dados
          </strong>
          .
        </p>

        <div className="rounded-2xl border border-borda bg-subtle/60 p-4 sm:p-5">
          <p className="text-xs font-semibold uppercase tracking-wider text-tinta-suave">
            Passo a passo
          </p>
          <ol className="mt-3 list-decimal space-y-2 pl-5">
            <li>
              Envie uma mensagem para o{' '}
              <strong className="font-semibold text-tinta">
                mesmo número de WhatsApp de atendimento
              </strong>{' '}
              utilizado para agendar seus serviços.
            </li>
            <li>
              No menu inicial do atendimento automatizado, selecione a opção{' '}
              <strong className="font-semibold text-tinta">Falar com atendente</strong> (ou aguarde
              o direcionamento para o atendimento humano).
            </li>
            <li>
              Informe ao atendente que deseja a{' '}
              <strong className="font-semibold text-tinta">exclusão dos seus dados pessoais</strong>{' '}
              do sistema.
            </li>
            <li>
              Caso necessário, confirme os dados básicos solicitados pelo atendente para validar a
              titularidade do número antes da remoção.
            </li>
          </ol>
        </div>
      </SecaoLegal>

      <SecaoLegal id="dados-abrangidos" numero="02" titulo="Dados abrangidos pela solicitação">
        <p>
          Ao confirmar a solicitação de exclusão com o atendente, o estabelecimento operador desta
          instância providenciará a eliminação dos dados pessoais vinculados ao seu número de
          telefone no sistema, incluindo:
        </p>
        <ul className="list-disc space-y-1.5 pl-5">
          <li>Cadastro de cliente (nome e número de telefone).</li>
          <li>Histórico de agendamentos, observações e alterações de status.</li>
          <li>Estado de conversas com o bot e mensagens registradas em atendimentos humanos.</li>
        </ul>
        <p>
          Registros técnicos temporários de idempotência do webhook da Meta já são eliminados
          automaticamente após 30 dias. Eventuais informações cuja conservação seja exigida por
          obrigação legal ou regulatória do estabelecimento poderão ser mantidas pelo prazo
          estritamente necessário, conforme previsto na LGPD.
        </p>
      </SecaoLegal>

      <SecaoLegal id="processamento" numero="03" titulo="Processamento e confirmação">
        <p>
          Como o WhatsApp Agenda Bot é operado de forma dedicada por cada estabelecimento (
          <code className="font-mono text-xs text-tinta">single-tenant</code>), o atendimento e a
          execução da exclusão são de responsabilidade direta do estabelecimento controlador dos
          dados.
        </p>
        <p>
          Após receber o seu pedido pelo canal de atendimento, a equipe responsável analisará a
          solicitação, realizará a exclusão dos registros aplicáveis e confirmará a conclusão pelo
          próprio canal de atendimento.
        </p>
      </SecaoLegal>

      <SecaoLegal id="base-legal" numero="04" titulo="Mais informações">
        <p>
          Para conhecer em detalhes quais dados são coletados, como são protegidos e todos os seus
          direitos como titular, consulte nossa{' '}
          <Link
            href="/privacidade"
            className="foco-visivel font-semibold text-acento underline decoration-acento/40 underline-offset-4 transition-colors hover:text-acento-hover"
          >
            Política de Privacidade
          </Link>{' '}
          e os{' '}
          <Link
            href="/termos"
            className="foco-visivel font-semibold text-acento underline decoration-acento/40 underline-offset-4 transition-colors hover:text-acento-hover"
          >
            Termos de Uso
          </Link>
          .
        </p>
      </SecaoLegal>
    </PaginaLegal>
  );
}
