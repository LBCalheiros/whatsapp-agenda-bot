import type { Metadata } from 'next';
import Link from 'next/link';
import { PaginaLegal, SecaoLegal, type SecaoIndice } from '@/components/legal/PaginaLegal';

export const metadata: Metadata = {
  title: 'Política de Privacidade · WhatsApp Agenda Bot',
  description:
    'Política de privacidade e tratamento de dados pessoais conforme a LGPD no WhatsApp Agenda Bot.',
};

const SECOES: SecaoIndice[] = [
  { id: 'controlador', titulo: '1. Controlador e escopo' },
  { id: 'dados-coletados', titulo: '2. Dados coletados' },
  { id: 'finalidades', titulo: '3. Finalidades do tratamento' },
  { id: 'compartilhamento', titulo: '4. Compartilhamento com terceiros' },
  { id: 'seguranca', titulo: '5. Segurança da informação' },
  { id: 'retencao', titulo: '6. Retenção e exclusão' },
  { id: 'direitos', titulo: '7. Direitos do titular (LGPD)' },
  { id: 'disposicoes', titulo: '8. Atualizações e lei aplicável' },
];

export default function PrivacidadePage() {
  return (
    <PaginaLegal
      etiqueta="Política de Privacidade"
      titulo="Política de Privacidade"
      subtitulo="Como os dados pessoais de clientes, profissionais e usuários administrativos são coletados, utilizados, protegidos e eliminados no WhatsApp Agenda Bot, em conformidade com a LGPD (Lei nº 13.709/2018)."
      referencia="LGPD · Lei nº 13.709/2018"
      paginaAtual="privacidade"
      secoes={SECOES}
    >
      <SecaoLegal id="controlador" numero="01" titulo="Controlador e escopo">
        <p>
          O <strong className="font-semibold text-tinta">WhatsApp Agenda Bot</strong> opera em
          arquitetura dedicada (<code className="font-mono text-xs text-tinta">single-tenant</code>
          ), sendo instalado e mantido por um estabelecimento ou organização específica para
          gerenciar sua própria agenda e atendimento pelo WhatsApp.
        </p>
        <p>
          Nos termos da Lei Geral de Proteção de Dados Pessoais (LGPD — Lei nº 13.709/2018) e da
          seção 9 da Licença de Uso Livre Sem Venda v1.2,{' '}
          <strong className="font-semibold text-tinta">
            quem opera esta instância do sistema é o controlador
          </strong>{' '}
          responsável pelo tratamento dos dados pessoais aqui armazenados. Eventuais prestadores de
          serviços profissionais (instalação, hospedagem, manutenção ou suporte) que tenham acesso
          aos dados atuam conforme a LGPD e o contrato firmado com o controlador.
        </p>
      </SecaoLegal>

      <SecaoLegal id="dados-coletados" numero="02" titulo="Dados pessoais coletados e armazenados">
        <p>
          O sistema coleta e persiste em banco de dados PostgreSQL apenas os dados necessários para
          o agendamento, o atendimento e a segurança da operação:
        </p>
        <ul className="list-disc space-y-2 pl-5">
          <li>
            <strong className="font-semibold text-tinta">Dados de clientes:</strong> nome (quando
            informado ou cadastrado), número de telefone em formato padronizado com DDI, estado da
            conversa com o bot, agendamentos realizados (serviço, profissional, data, horário,
            duração, valor registrado, status e observações), histórico de alterações de status ou
            reagendamentos e mensagens trocadas em atendimentos humanos.
          </li>
          <li>
            <strong className="font-semibold text-tinta">
              Dados de profissionais e usuários administrativos:
            </strong>{' '}
            nome, e-mail de acesso ao painel, telefone de contato ou notificação, papel de permissão
            (<code className="font-mono text-xs text-tinta">gerente</code> ou{' '}
            <code className="font-mono text-xs text-tinta">funcionario</code>), vínculos com
            serviços e regras de disponibilidade, bem como o hash criptográfico da senha (senhas em
            texto puro nunca são armazenadas).
          </li>
          <li>
            <strong className="font-semibold text-tinta">
              Registros de segurança, operação e auditoria:
            </strong>{' '}
            endereços IP e contadores de tentativas de login ou recuperação de senha (para controle
            de rate limit), códigos temporários de recuperação de senha armazenados exclusivamente
            como hash HMAC-SHA256, identificadores técnicos de mensagens recebidas do webhook da
            Meta (para evitar processamento duplicado) e registros de envio de lembretes e resumos
            diários.
          </li>
        </ul>
      </SecaoLegal>

      <SecaoLegal id="finalidades" numero="03" titulo="Finalidades do tratamento">
        <p>Os dados pessoais são tratados estritamente para as seguintes finalidades:</p>
        <ul className="list-disc space-y-1.5 pl-5">
          <li>
            Processar solicitações de agendamento, confirmação, consulta, remarcação e cancelamento
            de serviços pelo WhatsApp ou pelo painel administrativo.
          </li>
          <li>
            Enviar lembretes automáticos de 24 horas para clientes com agendamentos ativos e resumos
            diários de atendimentos para funcionários vinculados a profissionais.
          </li>
          <li>
            Encaminhar e registrar conversas de atendimento humano quando solicitadas pelo cliente.
          </li>
          <li>
            Autenticar usuários do painel administrativo, controlar permissões por papel e realizar
            recuperação de senha mediante código OTP de 6 dígitos por e-mail ou WhatsApp.
          </li>
          <li>
            Garantir a integridade, disponibilidade e segurança da aplicação, prevenindo acessos
            indevidos, conflitos de horário e processamento duplicado de eventos.
          </li>
        </ul>
      </SecaoLegal>

      <SecaoLegal
        id="compartilhamento"
        numero="04"
        titulo="Compartilhamento com serviços de terceiros"
      >
        <p>
          O sistema <strong className="font-semibold text-tinta">não comercializa</strong> dados
          pessoais. Para viabilizar seu funcionamento, informações estritamente necessárias podem
          transitar pelos seguintes provedores de infraestrutura e mensageria, conforme a
          configuração do operador:
        </p>
        <ul className="list-disc space-y-1.5 pl-5">
          <li>
            <strong className="font-semibold text-tinta">Meta / WhatsApp Cloud API:</strong>{' '}
            recebimento e envio de mensagens de texto, botões interativos e templates aprovados
            (lembretes de 24h, resumos diários e código OTP de recuperação de senha).
          </li>
          <li>
            <strong className="font-semibold text-tinta">Resend:</strong> envio de e-mails
            transacionais de recuperação de senha para usuários administrativos, quando configurado.
          </li>
          <li>
            <strong className="font-semibold text-tinta">
              Provedores de hospedagem e banco de dados:
            </strong>{' '}
            execução da aplicação web e armazenamento dos dados em PostgreSQL na infraestrutura
            contratada pelo operador.
          </li>
        </ul>
        <p>
          Cada serviço de terceiro possui sua própria política de privacidade e termos de uso, pelos
          quais o operador desta instância zela ao contratá-los.
        </p>
      </SecaoLegal>

      <SecaoLegal id="seguranca" numero="05" titulo="Medidas técnicas de segurança">
        <p>
          O sistema implementa salvaguardas técnicas voltadas à proteção dos dados contra acessos
          não autorizados, alterações indevidas ou vazamentos:
        </p>
        <ul className="list-disc space-y-1.5 pl-5">
          <li>
            Sessões do painel em cookie{' '}
            <code className="font-mono text-xs text-tinta">HttpOnly</code> assinado com HMAC-SHA256,
            verificação em tempo constante e revogação imediata por versão de token (
            <code className="font-mono text-xs text-tinta">versao_token</code>) em alterações
            sensíveis ou logout.
          </li>
          <li>
            Controle de acesso baseado em papéis, restringindo visualização de preços de
            agendamentos, receita e ações administrativas críticas ao papel{' '}
            <code className="font-mono text-xs text-tinta">gerente</code>.
          </li>
          <li>
            Validação criptográfica de assinatura nos webhooks da Meta (
            <code className="font-mono text-xs text-tinta">x-hub-signature-256</code>) e proteção
            das rotinas agendadas com segredo dedicado.
          </li>
          <li>
            Rate limit persistido em banco de dados para login e recuperação de senha, validação
            estrita de entradas e cabeçalhos HTTP de segurança (incluindo{' '}
            <code className="font-mono text-xs text-tinta">Content-Security-Policy</code>,{' '}
            <code className="font-mono text-xs text-tinta">X-Frame-Options</code> e HSTS em
            produção).
          </li>
          <li>
            Política de logs sem dados sensíveis: o texto livre enviado por clientes, senhas,
            códigos OTP, cookies e tokens não são registrados nos logs da aplicação.
          </li>
        </ul>
      </SecaoLegal>

      <SecaoLegal id="retencao" numero="06" titulo="Retenção e eliminação de dados">
        <p>
          Os dados são mantidos apenas pelo período necessário ao cumprimento das finalidades
          descritas ou de obrigações legais do controlador:
        </p>
        <ul className="list-disc space-y-1.5 pl-5">
          <li>
            <strong className="font-semibold text-tinta">Códigos de recuperação de senha:</strong>{' '}
            expiram automaticamente em{' '}
            <strong className="font-semibold text-tinta">10 minutos</strong> ou após 5 tentativas
            inválidas.
          </li>
          <li>
            <strong className="font-semibold text-tinta">
              Registros de idempotência de mensagens do WhatsApp:
            </strong>{' '}
            removidos automaticamente pela rotina periódica após{' '}
            <strong className="font-semibold text-tinta">30 dias</strong>.
          </li>
          <li>
            <strong className="font-semibold text-tinta">Histórico de agendamentos antigos:</strong>{' '}
            agendamentos com mais de <strong className="font-semibold text-tinta">30 dias</strong>{' '}
            podem ser eliminados pelo gerente diretamente pelo painel administrativo.
          </li>
          <li>
            <strong className="font-semibold text-tinta">
              Demais dados cadastrais e operacionais:
            </strong>{' '}
            mantidos enquanto perdurar o relacionamento com o cliente ou a necessidade operacional
            do estabelecimento, podendo ser atualizados ou excluídos a pedido do titular.
          </li>
        </ul>
      </SecaoLegal>

      <SecaoLegal id="direitos" numero="07" titulo="Direitos dos titulares (LGPD)">
        <p>
          Nos termos do art. 18 da LGPD, o titular dos dados pessoais pode solicitar ao controlador,
          a qualquer momento:
        </p>
        <ul className="list-disc space-y-1.5 pl-5">
          <li>Confirmação da existência de tratamento e acesso aos dados pessoais mantidos.</li>
          <li>Correção de dados incompletos, inexatos ou desatualizados.</li>
          <li>
            Anonimização, bloqueio ou eliminação de dados desnecessários, excessivos ou tratados em
            desconformidade com a legislação.
          </li>
          <li>
            Eliminação de dados pessoais tratados com base no consentimento e revogação desse
            consentimento, observadas as exceções legais.
          </li>
          <li>
            Informação sobre entidades públicas ou privadas com as quais o controlador compartilhou
            dados.
          </li>
        </ul>
        <p>
          Para exercer qualquer um desses direitos — incluindo solicitações de acesso ou exclusão de
          dados — entre em contato diretamente com o estabelecimento operador desta instância pelos
          canais de atendimento disponíveis (incluindo o próprio canal de WhatsApp utilizado no
          agendamento).
        </p>
      </SecaoLegal>

      <SecaoLegal id="disposicoes" numero="08" titulo="Atualizações e legislação aplicável">
        <p>
          Esta Política de Privacidade pode ser atualizada periodicamente para refletir evoluções
          técnicas do sistema ou alterações regulatórias. O uso do serviço também é regido pelos{' '}
          <Link
            href="/termos"
            className="foco-visivel font-semibold text-acento underline decoration-acento/40 underline-offset-4 transition-colors hover:text-acento-hover"
          >
            Termos de Uso
          </Link>
          .
        </p>
        <p>
          Este documento é regido pelas leis da República Federativa do Brasil, em especial pela Lei
          nº 13.709/2018 (LGPD).
        </p>
      </SecaoLegal>
    </PaginaLegal>
  );
}
