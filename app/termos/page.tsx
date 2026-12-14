import type { Metadata } from 'next';
import Link from 'next/link';
import { PaginaLegal, SecaoLegal, type SecaoIndice } from '@/components/legal/PaginaLegal';

export const metadata: Metadata = {
  title: 'Termos de Uso · WhatsApp Agenda Bot',
  description:
    'Termos de uso, regras de agendamento e condições da Licença de Uso Livre Sem Venda v1.2 do WhatsApp Agenda Bot.',
};

const SECOES: SecaoIndice[] = [
  { id: 'objeto', titulo: '1. Objeto e funcionamento' },
  { id: 'regras-agendamento', titulo: '2. Regras de agendamento' },
  { id: 'licenca', titulo: '3. Licenciamento do software' },
  { id: 'servicos-profissionais', titulo: '4. Serviços profissionais' },
  { id: 'terceiros', titulo: '5. Serviços de terceiros e operador' },
  { id: 'garantias', titulo: '6. Ausência de garantia' },
  { id: 'privacidade-lei', titulo: '7. Privacidade e lei aplicável' },
];

export default function TermosPage() {
  return (
    <PaginaLegal
      etiqueta="Termos de Uso"
      titulo="Termos de Uso"
      subtitulo="Condições de utilização do WhatsApp Agenda Bot, regras operacionais de agendamento e resumo jurídico da Licença de Uso Livre Sem Venda (versão 1.2)."
      referencia="Licença v1.2 · Lei brasileira"
      paginaAtual="termos"
      secoes={SECOES}
    >
      <SecaoLegal id="objeto" numero="01" titulo="Objeto e funcionamento do serviço">
        <p>
          O <strong className="font-semibold text-tinta">WhatsApp Agenda Bot</strong> é um sistema
          de agendamento de serviços integrado à{' '}
          <strong className="font-semibold text-tinta">WhatsApp Cloud API (Meta)</strong>, composto
          por atendimento conversacional automatizado pelo WhatsApp e painel administrativo
          protegido para gestão da agenda.
        </p>
        <p>Por meio do atendimento via WhatsApp, clientes podem:</p>
        <ul className="list-disc space-y-1.5 pl-5">
          <li>Consultar serviços disponíveis e verificar horários livres por profissional.</li>
          <li>Criar, confirmar, consultar, remarcar e cancelar agendamentos.</li>
          <li>
            Receber lembretes automáticos de 24 horas antes do atendimento com opções de resposta
            rápida, quando habilitados pelo operador.
          </li>
          <li>
            Solicitar atendimento humano diretamente pela conversa, com vínculo opcional ao
            agendamento em questão.
          </li>
        </ul>
        <p>
          O painel administrativo destina-se exclusivamente a usuários autorizados da equipe do
          estabelecimento operador (<code className="font-mono text-xs text-tinta">gerente</code> e{' '}
          <code className="font-mono text-xs text-tinta">funcionario</code>), com controle de acesso
          por papel para gestão de agenda, disponibilidade, profissionais, serviços, atendimentos e
          configurações.
        </p>
      </SecaoLegal>

      <SecaoLegal id="regras-agendamento" numero="02" titulo="Regras de agendamento e atendimento">
        <p>
          O uso do fluxo de agendamento está sujeito às regras operacionais implementadas no
          sistema:
        </p>
        <ul className="list-disc space-y-1.5 pl-5">
          <li>
            <strong className="font-semibold text-tinta">Antecedência mínima:</strong> novos
            agendamentos pelo WhatsApp respeitam o expediente, intervalos, bloqueios de agenda e a
            antecedência mínima configurada para cada profissional (padrão de 2 horas).
          </li>
          <li>
            <strong className="font-semibold text-tinta">Ocupação de horário:</strong> apenas
            agendamentos nos status <code className="font-mono text-xs text-tinta">agendado</code> e{' '}
            <code className="font-mono text-xs text-tinta">confirmado</code> reservam horário.
            Status <code className="font-mono text-xs text-tinta">completo</code>,{' '}
            <code className="font-mono text-xs text-tinta">cancelado</code> e{' '}
            <code className="font-mono text-xs text-tinta">nao_compareceu</code> liberam o horário.
          </li>
          <li>
            <strong className="font-semibold text-tinta">Cancelamento e remarcação:</strong>{' '}
            clientes podem cancelar ou remarcar pelo WhatsApp com antecedência mínima de{' '}
            <strong className="font-semibold text-tinta">24 horas</strong> em relação ao horário
            marcado. Após esse prazo, alterações dependem de contato direto com o estabelecimento.
          </li>
          <li>
            <strong className="font-semibold text-tinta">Registro de duração e preço:</strong> a
            duração e o preço vigentes do serviço são registrados no momento da criação do
            agendamento, preservando o histórico contra alterações posteriores no catálogo.
          </li>
          <li>
            <strong className="font-semibold text-tinta">Fuso horário:</strong> os horários exibidos
            e validados pelo sistema consideram o fuso horário de Brasília (
            <code className="font-mono text-xs text-tinta">America/Sao_Paulo</code>).
          </li>
        </ul>
      </SecaoLegal>

      <SecaoLegal id="licenca" numero="03" titulo="Licenciamento do software">
        <p>
          O código-fonte, a documentação e os scripts de autoria do titular são distribuídos sob a{' '}
          <strong className="font-semibold text-tinta">
            Licença de Uso Livre Sem Venda, versão 1.2
          </strong>{' '}
          (
          <code className="font-mono text-xs text-tinta">
            Copyright (c) 2026 Lucca Barros Calheiros
          </code>
          , GitHub <code className="font-mono text-xs text-tinta">@LBCalheiros</code>). Em caso de
          divergência, prevalece o texto integral do arquivo{' '}
          <code className="font-mono text-xs text-tinta">LICENSE</code> do repositório.
        </p>
        <div className="rounded-2xl border border-borda bg-subtle/60 p-4 sm:p-5">
          <ul className="list-disc space-y-2 pl-5">
            <li>
              <strong className="font-semibold text-tinta">Uso livre e gratuito:</strong> qualquer
              pessoa pode usar, copiar, estudar, modificar e distribuir o software e obras derivadas
              gratuitamente para qualquer finalidade, inclusive na própria atividade empresarial ou
              comercial (por exemplo, uma empresa utilizando o sistema para agendar atendimentos de
              seus clientes e cobrar por seus próprios serviços).
            </li>
            <li>
              <strong className="font-semibold text-tinta">Proibição de venda:</strong> é proibido
              vender, alugar ou sublicenciar o software ou qualquer obra derivada, cobrar
              assinatura, mensalidade, taxa ou licença pelo direito de uso, oferecê-lo como produto
              SaaS de acesso pago a múltiplos clientes ou incluí-lo em produto ou serviço vendido.
            </li>
            <li>
              <strong className="font-semibold text-tinta">
                Distribuição sob a mesma licença e atribuição:
              </strong>{' '}
              toda cópia ou obra derivada distribuída deve ser fornecida gratuitamente, sob esta
              mesma licença, mantendo o aviso de copyright e o texto integral da licença.
            </li>
            <li>
              <strong className="font-semibold text-tinta">Término automático:</strong> o
              descumprimento das condições de licenciamento encerra automaticamente as permissões
              concedidas, sem prejuízo das medidas legais cabíveis.
            </li>
          </ul>
        </div>
        <p>
          Pagar a provedores de infraestrutura necessários para executar o software (como
          hospedagem, banco de dados, mensageria e domínio) não constitui venda, desde que o
          software em si não seja cobrado de ninguém. O titular dos direitos autorais reserva-se o
          direito de celebrar contratos ou conceder licenças em condições diferentes, sem alterar
          esta licença para os demais usuários.
        </p>
      </SecaoLegal>

      <SecaoLegal id="servicos-profissionais" numero="04" titulo="Serviços profissionais">
        <p>
          A prestação de serviços profissionais relacionados ao software — como instalação,
          configuração, personalização, integração, treinamento, manutenção, suporte e operação ou
          hospedagem de instância dedicada ao contratante — é permitida e incentivada, remunerada ou
          não, desde que:
        </p>
        <ul className="list-disc space-y-1.5 pl-5">
          <li>
            O software continue disponível gratuitamente ao contratante, com acesso ao código-fonte
            e nos termos da Licença de Uso Livre Sem Venda v1.2.
          </li>
          <li>
            O pagamento remunere exclusivamente o trabalho prestado e a infraestrutura utilizada,
            sem ser condição para o contratante usar o software, que pode encerrar o serviço a
            qualquer momento e continuar utilizando o sistema.
          </li>
          <li>
            O prestador não se apresente como titular do software nem cobre pelo direito de usá-lo.
          </li>
        </ul>
      </SecaoLegal>

      <SecaoLegal id="terceiros" numero="05" titulo="Serviços de terceiros e responsabilidades">
        <p>
          O sistema opera integrado a bibliotecas e serviços de terceiros, incluindo a{' '}
          <strong className="font-semibold text-tinta">WhatsApp Cloud API (Meta)</strong>, serviços
          de e-mail transacional (<strong className="font-semibold text-tinta">Resend</strong>),
          PostgreSQL e plataformas de hospedagem e CI/CD, além de eventuais arquivos de apoio sob
          licenças próprias (como Apache 2.0). Cada componente ou serviço terceiro é regido por seus
          próprios termos e políticas.
        </p>
        <p>
          Quem opera esta instância do sistema (estabelecimento ou organização) é integralmente
          responsável por:
        </p>
        <ul className="list-disc space-y-1.5 pl-5">
          <li>
            Cumprir os termos de uso, políticas comerciais e requisitos de templates da Meta e dos
            demais provedores integrados.
          </li>
          <li>
            Manter credenciais, tokens e acessos administrativos em sigilo e devidamente
            configurados.
          </li>
          <li>
            Honrar os serviços agendados, prestar informações corretas aos clientes e tratar dados
            pessoais em conformidade com a Lei Geral de Proteção de Dados (LGPD).
          </li>
        </ul>
      </SecaoLegal>

      <SecaoLegal id="garantias" numero="06" titulo="Ausência de garantia e responsabilidade">
        <p>
          Conforme a seção 8 da Licença de Uso Livre Sem Venda v1.2, o software é fornecido{' '}
          <strong className="font-semibold text-tinta">
            &ldquo;no estado em que se encontra&rdquo;
          </strong>
          , sem garantia de qualquer tipo, expressa ou implícita, incluindo garantias de
          comercialização, adequação a uma finalidade específica, disponibilidade ininterrupta ou
          não violação.
        </p>
        <p>
          Na máxima extensão permitida pela legislação aplicável, o titular dos direitos autorais
          não será responsável por quaisquer danos, perdas, falhas de entrega de mensagens de
          terceiros ou reivindicações decorrentes do software ou de seu uso, nem possui obrigação de
          prestar suporte, manutenção ou atualizações, salvo se assumir tal obrigação em contrato
          escrito próprio. Serviços prestados por terceiros são de responsabilidade exclusiva dos
          respectivos prestadores.
        </p>
      </SecaoLegal>

      <SecaoLegal id="privacidade-lei" numero="07" titulo="Privacidade e legislação aplicável">
        <p>
          O tratamento de dados pessoais realizado durante o uso do atendimento pelo WhatsApp e do
          painel administrativo é detalhado na nossa{' '}
          <Link
            href="/privacidade"
            className="foco-visivel font-semibold text-acento underline decoration-acento/40 underline-offset-4 transition-colors hover:text-acento-hover"
          >
            Política de Privacidade
          </Link>
          .
        </p>
        <p>
          Estes Termos de Uso e a licença do software são regidos pelas leis da República Federativa
          do Brasil.
        </p>
      </SecaoLegal>
    </PaginaLegal>
  );
}
