# WhatsApp Agenda Bot

Sistema de agendamento de serviços integrado à WhatsApp Cloud API, com atendimento conversacional pelo WhatsApp e painel administrativo para gestão da agenda.

O projeto foi desenvolvido como estudo prático de backend, banco de dados, integração com API externa, concorrência, segurança e construção de uma interface administrativa.

> **Licença:** uso livre para qualquer pessoa, **venda proibida**. Veja o arquivo [LICENSE](LICENSE).

## Funcionalidades

### Atendimento pelo WhatsApp

- Recebimento e validação de webhooks da WhatsApp Cloud API (`x-hub-signature-256`).
- Menu conversacional com estado persistido no PostgreSQL.
- Agendamento de serviços com escolha de horário.
- Confirmação de agendamento por mensagem interativa.
- Lembrete automático de 24h via template com botões de resposta rápida (`Confirmar` e `Não posso comparecer`, que abre atalhos para reagendar, cancelar ou voltar), respeitando a preferência de lembretes do cliente (`aceita_lembretes`) com registro atômico em `lembretes_enviados`.
- Resumo diário automático para funcionários vinculados a profissionais com agendamentos ativos no dia (`resumo_agendamentos_dia`).
- Consulta, cancelamento e remarcação de agendamentos pelo cliente, respeitando o prazo de 24 horas; ao tentar cancelar fora do prazo, o bot oferece 3 opções interativas (falar com atendente, ver outros agendamentos ou encerrar atendimento). Em `Ver agendamentos`, utiliza lista interativa paginada quando há mais de 3 agendamentos futuros, com submenu de ações (`Alterar ou Encerrar` -> `Cancelar`, `Reagendar` ou `Encerrar atendimento`, além de `Falar com atendente` e `Voltar`).
- Fluxo para falar com um atendente, com o agendamento associado quando o pedido parte de uma tela de agendamento, cancelamento ou menu com agendamento ativo.
- Acompanhamento das conversas com o bot em tempo real no painel (`bot_ativo`), registrando mensagens do cliente e do bot com opção de um funcionário assumir a conversa diretamente (conversas encerradas sem contato humano são ocultadas da lista).
- Mensagem inicial, mensagem de retorno ao menu, confirmação e encerramento personalizáveis pela empresa.
- Mensagens de texto, botões interativos, listas interativas (_List Messages_ para seleção de serviços, datas, horários e listagem de agendamentos futuros com paginação) e templates.
- Preenchimento automático do nome do cliente via perfil do WhatsApp enquanto não houver edição manual no painel.
- Limites anti-spam configuráveis por telefone (agendamentos ativos e operações em 24h) e proteção contra duplo clique em rajadas idênticas.
- Idempotência endurecida com _lease_ (`processando` / `concluida`) para evitar processamento duplicado ou travado de mensagens da Meta.
- Retry automático com tratamento diferenciado para falhas temporárias e permanentes da API do WhatsApp.

### Painel administrativo

O painel protegido permite gerenciar:

- Dashboard com resumo operacional, estatísticas e alerta visual quando há agendamentos ativos em conflito com dias bloqueados (com atalhos para o calendário e para comunicar o cliente).
- Agenda com visualização em lista e subpágina de calendário (zoom mensal e semanal, painel lateral de agendamentos do dia alinhado à esquerda no desktop seguindo o padrão das demais abas, filtros de status persistidos em cookie, destaque visual de dias bloqueados com legenda, resumo de bloqueios do dia e badge de conflito nos agendamentos afetados), reagendamento assistido por calendário de disponibilidade, atalho para filtrar atendimentos do cliente (`/painel/atendimentos?cliente=<telefone>`) e criação de agendamentos manuais com calendário mensal de disponibilidade e seletor de cliente em dois modos (`Cliente cadastrado` com busca por nome/telefone ou `Novo cliente`).
- Edição de serviço pré-conclusão e observações dos agendamentos.
- Profissionais e vínculo com serviços (com proteção contra exclusão do profissional padrão, que só pode ser desativado).
- Serviços (com duração, preço e pausa/intervalo por serviço via `intervalo_minutos`).
- Clientes (`/painel/clientes`): listagem com busca, filtros (`aceita_lembretes`) e ordenação, estatísticas por cliente (comparecimento, histórico e receita visível apenas para `gerente`), edição de nome e exclusão completa de dados do cliente (LGPD Art. 18) em transação atômica (restrita a `gerente`).
- Funcionários e permissões.
- Regras de disponibilidade e bloqueios via calendário mensal interativo (seleção de dia único ou período diretamente no calendário, painel lateral com opção de dia inteiro ou horários personalizados, motivo opcional e lista de bloqueios futuros abaixo do calendário).
- Configurações de antecedência mínima por profissional.
- Atendimentos humanos e acompanhamento em tempo real de conversas ativas com o bot, com botão de assumir no rodapé.
- Receita por período e visualização de preços (restritas a `gerente`).
- Dados da empresa e mensagens do WhatsApp (inicial, retorno, confirmação e encerramento), com simulador interativo editável direto no balão e prévia interativa do lembrete de 24h (incluindo simulação do tipo de serviço e respostas dos botões).
- Recuperação de senha (`/painel/esqueci-senha`) com código OTP de 6 dígitos por e-mail (Resend) ou WhatsApp.
- Limpeza de agendamentos com mais de 30 dias.
- Páginas públicas de conformidade legal (`/termos`, `/privacidade` e `/exclusao-de-dados`), acessíveis também a partir da tela de login.

A interface do painel conta com:

- Temas claro (**Neutro Suave**) e escuro (**Grafite Neutro**) com contraste acessível (WCAG AA) e conjunto de ícones repaginado.
- Navegação estilo aplicativo: dock flutuante no desktop, barra de abas inferior e _bottom sheet_ no mobile, enquadramento mobile ajustado (viewport e prevenção de auto-zoom em campos), transições de rota e _skeletons_ com _shimmer_.
- Cache em memória no padrão **SWR** com escopo isolado por sessão (`usuário:papel:versão_token`), deduplicação de requisições `GET`, prefetch de rotas/dados, invalidação automática em mutações, limpeza em login/logout/401 e polling inteligente que pausa com a aba oculta e revalida ao retornar.

O sistema suporta múltiplos profissionais e permite definir quais serviços cada profissional atende.

### Regras de agendamento

- Antecedência mínima configurável por profissional (padrão de 2 horas).
- Controle de expediente e geração de horários em grade fixa de 30 em 30 minutos com encaixe pela duração do serviço e pausa/intervalo configurada por serviço (`intervalo_minutos`) atuando como margem de folga antes e depois de agendamentos vizinhos (sem alterar o passo da grade).
- Bloqueios de disponibilidade (não cancelam agendamentos já marcados automaticamente, sendo destacados visualmente na Agenda e alertados no Dashboard).
- Agendamento manual pelo painel: ignora expediente/disponibilidade e antecedência mínima do bot, mas mantém checagem de conflito, serviço ativo e vínculo `profissional_servicos`.
- Prevenção de conflitos por sobreposição de horários.
- Apenas agendamentos `agendado` e `confirmado` ocupam horários.
- Agendamentos `completo`, `cancelado` e `nao_compareceu` liberam o horário.
- Cancelamento e remarcação pelo cliente com antecedência mínima de 24 horas, com opções interativas (falar com atendente, ver outros agendamentos ou encerrar) quando fora do prazo.
- Reagendamento administrativo (restrito a `gerente`) sem aplicar a antecedência mínima do cliente.
- Edição do serviço vinculado a um agendamento antes da conclusão.
- Conclusão manual: concluir e marcar não comparecimento só ficam disponíveis depois do horário do atendimento, e um status pode ser corrigido pelo outro no histórico.
- Serviços só podem ser excluídos se nunca foram agendados; caso contrário, são desativados.
- O profissional padrão (`padrao = true`) e profissionais que possuem agendamentos não podem ser excluídos, apenas desativados (mantendo sempre pelo menos um profissional ativo).
- Histórico das alterações de status e reagendamentos.

### Consistência, concorrência e resiliência

O projeto utiliza recursos do PostgreSQL para lidar com concorrência e falhas externas de forma segura:

- Advisory locks por profissional para serializar operações de agenda.
- Advisory locks por agendamento para operações concorrentes sobre o mesmo registro (incluindo envio de lembretes no cron).
- Advisory locks por conversa para evitar processamento simultâneo de mensagens do mesmo telefone.
- Índices únicos parciais para impedir:
  - duplicidade de horário ativo para o mesmo profissional (`agendamentos_profissional_horario_unique`);
  - duplicidade de horário ativo para o mesmo cliente (`agendamentos_cliente_horario_ativo_unique`);
  - mais de uma conversa/atendimento aberto simultaneamente (`bot_ativo`, `aguardando_humano` ou `humano_ativo`) para o mesmo cliente (`conversas_atendimento_cliente_aberto_unique`);
  - mais de um profissional padrão (`profissionais_padrao_unique`).
- Consultas de disponibilidade em lote (`consultarDatasDisponiveisParaServico` e `consultarDatasDisponiveisParaProfissional`) evitando consultas N+1, além de controle atômico de envio de lembretes (`lembretes_enviados`) e resumos diários (`resumos_diarios_funcionarios`).
- Normalização automática de `sslmode` para `verify-full` na URL de conexão PostgreSQL (`infra/scripts/normalizar-url-banco.js`) em runtime, migrations e build.
- Idempotência com _lease_ (`processando` / `concluida`) e recuperação de _leases_ expirados para mensagens recebidas da Meta.
- Snapshot de duração, preço e intervalo (`intervalo_minutos`) no momento da criação do agendamento, evitando que alterações posteriores no serviço modifiquem o histórico.
- Exclusão LGPD de dados do cliente (`excluirDadosClienteLGPD`) executada em transação atômica serializada por `comLockDeConversa`.

## Stack

- Next.js 16 com App Router
- React 19
- TypeScript 5 (`strict: true`)
- Tailwind CSS 4
- PostgreSQL 16
- `pg`
- `node-pg-migrate`
- WhatsApp Cloud API
- Resend (e-mail transacional)
- Zod 4
- Pino
- Jest 30 e `ts-jest`
- Docker Compose
- GitHub Actions e Vercel

## Arquitetura

```text
WhatsApp / Painel
       |
       v
   app/api/
   Camada HTTP
       |
       v
     models/
  Regras de domínio
       |
       v
     infra/
Banco, autenticação,
locks, integração WhatsApp
       |
       v
   PostgreSQL
```

Principais diretórios e responsabilidades:

```text
app/api/       Rotas HTTP, autenticação, validação e adaptação das requisições
app/painel/    Interface administrativa (Client Components e layout protegido)
app/           Páginas públicas legais (/termos, /privacidade, /exclusao-de-dados) e layout raiz
components/    Componentes de UI reutilizáveis, shell do painel e layout legal
models/        Regras de negócio e queries SQL parametrizadas do domínio (com submódulos)
infra/         Banco, migrations, HTTP helpers, sessões, rate limit, locks, logs e WhatsApp
lib/           Utilitários compartilhados com o frontend (API client, cache SWR, calendário, seleção de cliente, formatação e mensagens)
hooks/         Hooks para consumo, cache e polling das APIs
scripts/       Utilitários CLI operacionais (gestão de admins e agenda)
tests/         Testes unitários e de integração automatizados
```

O webhook recebe o evento da Meta e delega o processamento para a camada de domínio. O estado da conversa é persistido no PostgreSQL, evitando dependência da memória de uma instância específica do Next.js.

## Fluxo de agendamento

```text
Cliente
  |
  v
WhatsApp
  |
  v
Webhook
  |
  v
Conversa persistida
  |
  +--> Agendar
  |      |
  |      +--> Escolher serviço
  |      +--> Consultar horários
  |      +--> Escolher horário
  |      +--> Confirmar
  |      +--> Criar agendamento
  |
  +--> Ver agendamentos
  |
  +--> Falar com atendente
```

## Banco de dados

O PostgreSQL armazena, entre outros dados:

- clientes
- profissionais
- serviços
- relação entre profissionais e serviços
- regras de disponibilidade
- indisponibilidades
- agendamentos
- histórico de agendamentos
- conversas
- atendimentos humanos
- configurações da empresa
- mensagens de atendimento
- usuários administrativos
- tokens de recuperação de senha (e-mail e WhatsApp)
- resumos diários enviados aos funcionários
- tentativas de login (rate limit)
- mensagens do WhatsApp já processadas (com _lease_ de idempotência)

A relação `profissional_servicos` permite que um serviço seja oferecido por vários profissionais e que cada profissional tenha seu próprio conjunto de serviços.

## Segurança, autenticação e autorização

- **Sessão assinada**: cookie `HttpOnly` assinado com HMAC-SHA256 (`AUTH_SECRET`), verificação em tempo constante (`timingSafeEqual`) e proteção contra maleabilidade de sessão.
- **Revogação imediata**: a sessão carrega a `versao_token` do usuário; alterações sensíveis (senha, papel, desativação ou logout) incrementam essa versão e invalidam sessões anteriores.
- **Rate limit persistido**: controle de tentativas no PostgreSQL (`tentativas_login`) aplicado ao login e às rotas de recuperação de senha, com proteção contra spoofing de IP.
- **Recuperação de senha**: fluxo em `/painel/esqueci-senha` (`/api/auth/recuperacao/solicitar` e `/api/auth/recuperacao/redefinir`) com código OTP de 6 dígitos armazenado como hash HMAC-SHA256 (`AUTH_SECRET`), validade de 10 minutos, limite de 5 tentativas, envio por e-mail (Resend) ou WhatsApp (template de autenticação) e revogação automática de sessões anteriores (`versao_token`).
- **Headers HTTP de segurança**: configurados no `next.config.ts` (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy` e `Strict-Transport-Security` em produção).
- **Validação de entrada**: validação estrita com Zod nas rotas HTTP, incluindo limites contra overflow de `INT4` e payloads malformados do bot.
- **Controle de acesso por papel**:
  - `gerente`: acesso administrativo completo, incluindo preços de agendamentos, receita, reagendamento administrativo e exclusão completa de dados de clientes (LGPD).
  - `funcionario`: acesso limitado ao próprio perfil e ao profissional ao qual está vinculado, com ocultação de preços e receita nas respostas da API.
- **Proteção de integrações**: webhook validado com `WHATSAPP_APP_SECRET` (`x-hub-signature-256`) e cron protegido por `CRON_SECRET` com comparação em tempo constante.

## Jobs automáticos, CI/CD e deploy

### Cron de lembretes, resumo diário e limpeza

A rota protegida por `CRON_SECRET` executa as rotinas diárias programadas:

```text
/api/cron/lembretes
```

Em cada execução (configurada em produção no `vercel.json` via Vercel Cron às `0 11 * * *`, equivalente às 08h BRT), a rota realiza três tarefas:

1. **Lembretes de 24h para clientes**: busca agendamentos ativos do dia seguinte ainda não lembrados, usa advisory lock por agendamento (`comLockDeAgendamento`) para evitar duplicidade e envia o template `lembrete_agendamento_24h` com botões rápidos (`Confirmar` e `Não posso comparecer`).
2. **Resumo diário para funcionários**: envia o template `resumo_agendamentos_dia` com o total de atendimentos do dia para cada funcionário ativo vinculado a um profissional ativo que possua `telefone_notificacao` e agendamentos no dia, usando advisory lock por profissional (`comLockDeProfissional`) e controle de deduplicação em `resumos_diarios_funcionarios`.
3. **Limpeza e manutenção**: remove registros de mensagens processadas do WhatsApp com mais de 30 dias (`limparMensagensAntigas(30)`), limpa tentativas de login e tokens de recuperação expirados e encerra conversas de bot (`bot_ativo`) inativas.

Não há conclusão automática: agendamentos ativos cujo horário passou continuam na aba Próximos até serem marcados manualmente como concluídos ou como não compareceu.

### Proteção de PR (GitHub Actions)

O workflow `.github/workflows/pr-checks.yml` executa automaticamente dois jobs em pull requests e pushes na branch `main`:

- **Qualidade de código**:
  - `npx eslint --max-warnings 0`
  - `npx prettier --check .`
  - `npx next typegen`
  - `npx tsc --noEmit`
- **Testes automatizados**: sobe um container `postgres:16`, aplica as migrations (`npm run migration:up`) e executa `npx jest --runInBand --ci`.

### Build e migrations automáticas (Vercel)

O `vercel.json` usa `npm run build:vercel` (`infra/scripts/vercel-build.js`), que em ambiente de produção (`VERCEL_ENV === 'production'`) aplica automaticamente as migrations pendentes antes do `next build` (priorizando `DATABASE_URL_UNPOOLED`, depois `POSTGRES_URL_NON_POOLING` e `DATABASE_URL`). Em ambientes de preview ou locais, as migrations automáticas são puladas para não alterar o banco de produção.

## Configuração local

### Pré-requisitos

- Node.js (v22 recomendada)
- Docker
- Conta/configuração da WhatsApp Cloud API para uso da integração real

### Instalação

```bash
npm install
```

O repositório já inclui um `.env.development` versionado apenas com configurações seguras para desenvolvimento local (PostgreSQL do Docker e segredos fictícios de dev). Você **não** precisa copiar nada para subir o banco, rodar os testes ou usar o painel administrativo:

```bash
npm run dev
```

_(O `npm run dev` sobe o PostgreSQL via Docker, aguarda a conexão, executa as migrations pendentes e inicia o Next.js.)_

#### Credenciais reais locais (opcional — WhatsApp Cloud API)

Se quiser testar o envio real de mensagens pela WhatsApp Cloud API no ambiente local, **não** edite `.env.development` com tokens reais. Crie um arquivo `.env.development.local` (ignorado pelo Git) ou configure GitHub Codespaces Secrets / `vercel env pull`:

```env
WHATSAPP_TOKEN=
WHATSAPP_PHONE_NUMBER_ID=
WHATSAPP_BUSINESS_ACCOUNT_ID=
WHATSAPP_VERIFY_TOKEN=
WHATSAPP_APP_SECRET=
# Opcional: template OTP da Meta (padrão: recuperacao_senha_codigo)
WHATSAPP_TEMPLATE_RECUPERACAO_SENHA=

# E-mail transacional (Resend)
RESEND_API_KEY=
# Opcional: remetente verificado (padrão: Agenda Bot <onboarding@resend.dev>)
EMAIL_FROM=
```

A precedência seguida por `next dev`, migrations, Jest e scripts CLI é:
`variáveis do sistema (ex.: Codespaces Secrets)` > `.env.development.local` > `.env.local` > `.env.development`.

Por padrão, a aplicação local fica disponível em:

```text
http://localhost:3000
```

O painel administrativo fica em:

```text
/painel/login
```

### Desenvolvimento com GitHub Codespaces

Para receber requisições externas durante testes de webhook, a porta `3000` precisa estar pública no Codespaces. A porta do PostgreSQL deve permanecer privada.

## Comandos

| Comando                                              | Descrição                                                                       |
| ---------------------------------------------------- | ------------------------------------------------------------------------------- |
| `npm run dev`                                        | Sobe o PostgreSQL, espera ficar pronto, roda as migrations e inicia a aplicação |
| `npm run services:up`                                | Sobe os serviços locais                                                         |
| `npm run services:stop`                              | Para os serviços locais sem remover os containers                               |
| `npm run services:down`                              | Para e remove os serviços locais                                                |
| `npm run wait-for-postgres`                          | Espera o PostgreSQL aceitar conexões                                            |
| `npm run migration:up`                               | Executa migrations pendentes                                                    |
| `npm run migration:create -- <nome>`                 | Cria uma nova migration                                                         |
| `npm test`                                           | Sobe o banco, roda as migrations e executa a suíte junto com `next dev`         |
| `npm run test:watch`                                 | Executa o Jest em modo watch (`--runInBand`)                                    |
| `npm run lint:check`                                 | Executa ESLint (`--max-warnings 0`) e verifica formatação com Prettier          |
| `npm run lint:fix`                                   | Corrige lint e formatação                                                       |
| `npx tsc --noEmit`                                   | Verifica os tipos TypeScript                                                    |
| `npm run build`                                      | Gera o build de produção                                                        |
| `npm run build:vercel`                               | Executa migrations em produção (Vercel) e gera o build                          |
| `npm run postgres`                                   | Abre o `psql` no PostgreSQL local                                               |
| `npm run admin:criar -- <email> <senha> [telefone]`  | Cria um usuário administrativo                                                  |
| `npm run admin:resetar-senha -- <email> <novaSenha>` | Redefine a senha de um usuário                                                  |
| `npm run admin:listar`                               | Lista usuários administrativos                                                  |
| `npm run admin:excluir -- <email>`                   | Apaga um usuário                                                                |
| `npm run admin:numero -- <email> [telefone]`         | Edita ou adiciona um número de telefone ao usuário                              |
| `npm run agendamentos:listar`                        | Consulta o próximo horário disponível de um serviço                             |

## Testes

Os testes ficam em `tests/` e cobrem regras de domínio, infraestrutura e rotas HTTP, incluindo:

- Regras de agendamento, agendamento manual, concorrência e conflitos de horário.
- Snapshot de duração e preço, conclusão manual, não comparecimento e limpeza de agendamentos antigos.
- CRUD de profissionais, serviços (incluindo pausa por serviço), clientes (gestão, estatísticas e exclusão LGPD), disponibilidade e configurações da empresa.
- Autorização por profissional e visibilidade de preços/receita por papel.
- Sessões, middleware de autenticação, hash/verificação de senhas, rate limit de login, recuperação de senha (e-mail via Resend e WhatsApp) e hardening de segurança.
- Validação de entradas com Zod, helpers HTTP (`exigirSessao` / `tratarErroApi`), normalização de telefones, formatação, lógica de calendário, seletor de cliente, estatísticas e alerta de bloqueios no dashboard e utilitários de data/fuso horário.
- Assinatura do webhook, idempotência com _lease_, retry e resiliência da integração com a WhatsApp Cloud API e envio de e-mails via Resend.
- Conversas concorrentes, repositório de conversas, acompanhamento de conversas do bot em tempo real, atendimentos humanos, cron de lembretes 24h e resumo diário de funcionários.
- Cache SWR do painel administrativo, carregamento de variáveis de ambiente, normalização de `sslmode` da URL do banco e script de build da Vercel.
- Rotas de API (`tests/api/`), incluindo clientes, webhook, cron de lembretes, consulta de horários disponíveis (`GET /api/disponibilidade/horarios`), autorização e visibilidade de preços/receita.

A suíte atual conta com **42 arquivos de teste** em `tests/`.

`npm test` inicia o `next dev` ao lado do Jest e encerra os dois quando o Jest termina, então não funciona com `npm run dev` já aberto (as duas instâncias disputam a mesma pasta `.next`). Os argumentos de `npm test -- ...` vão para o `concurrently`, não para o Jest.

Para executar apenas uma suíte (banco já no ar, sem subir o Next):

```bash
npx jest --runInBand tests/agendamento.test.ts
```

## Validação do projeto

Antes de considerar uma alteração pronta, a validação completa pode ser executada com:

```bash
npm run lint:check
npx tsc --noEmit
npm test
npm run build
```

## Fluxo de desenvolvimento com IA

A partir da introdução do CI de proteção de PR no GitHub Actions (PR #41), o projeto passou a adotar **inteligência artificial integrada aos fluxos de desenvolvimento**, utilizada de forma contínua em todas as implementações desde então.

### Como trabalhamos atualmente

- **Contexto e regras versionadas no repositório**: o arquivo [AGENTS.md](AGENTS.md) (referenciado por `CLAUDE.md`) documenta a arquitetura, fronteiras de camadas, invariantes críticas de domínio (concorrência, fuso horário, segurança e limites da Meta), convenções de código e checklist de validação. As _skills_ em `.agents/skills/` (`frontend-ui-engineering`, `browser-testing-with-devtools`, `security-and-hardening` e `supabase-postgres-best-practices`) complementam o fluxo com diretrizes reutilizáveis de UI/UX, acessibilidade, testes no navegador, segurança e PostgreSQL.
- **Escopo coberto desde a adoção**: o fluxo assistido por IA vem sendo aplicado ponta a ponta nas entregas — desde a configuração do CI no GitHub Actions até a expansão da suíte de testes, endurecimento de segurança (rate limit, headers HTTP, validação e correções de sessão), redesign da interface e cache SWR do painel, migrations automáticas no deploy da Vercel, padronização do `.env.development`, resiliência/idempotência na integração com o WhatsApp e atualização da documentação.
- **Controle de qualidade e revisão humana**: nenhuma mudança vai direto para a `main`. Cada tarefa segue o fluxo de branch dedicada, Pull Request, validação automática no GitHub Actions (`eslint --max-warnings 0`, `prettier --check .`, `next typegen`, `tsc --noEmit` e suíte Jest contra PostgreSQL 16) e revisão humana antes do merge.

## Limitações técnicas atuais

Os pontos abaixo são limitações conhecidas da versão atual do projeto e estão mapeados para evolução futura:

- **Cron de lembretes 24h e resumo diário (`/api/cron/lembretes`)**:
  - Dispara lembretes de clientes e resumos diários para funcionários fora da janela gratuita de 24h da Meta, exigindo templates **Utility** (`lembrete_agendamento_24h` e `resumo_agendamentos_dia`) aprovados no WhatsApp Manager e forma de pagamento cadastrada na Meta.
  - Executa uma vez ao dia via Vercel Cron (`0 11 * * *`, 08h BRT), enviando em lote para todos os agendamentos do dia seguinte (e o resumo do dia atual para funcionários) em vez de exatamente 24h antes de cada horário.
  - No plano gratuito (Hobby) da Vercel, há limite de frequência e precisão do cron.
- **Recuperação de senha por e-mail (Resend)**:
  - Sem um **domínio próprio verificado** (SPF, DKIM e DMARC) no Resend, o remetente padrão (`Agenda Bot <onboarding@resend.dev>`) só entrega e-mails para o endereço dono da conta Resend, impedindo o envio para outros funcionários até a configuração de `EMAIL_FROM` com domínio próprio.
- **Recuperação de senha por WhatsApp**:
  - Exige template da categoria **Authentication** (`recuperacao_senha_codigo`, ou `WHATSAPP_TEMPLATE_RECUPERACAO_SENHA`) aprovado na Meta e cobrança ativa por disparo.
  - Funcionários sem `telefone_notificacao` cadastrado não conseguem utilizar esse canal.
- **Notificações de atendimento humano para funcionários**:
  - O alerta de novo atendimento (`models/atendimento.ts`) usa mensagem de texto livre (`enviarMensagemTexto`), que falha com erro `131047` caso o funcionário não tenha interagido com o número do bot nas últimas 24 horas. Ainda não há fallback por template aprovado ou e-mail.
- **Limite de 3 botões da WhatsApp Cloud API**:
  - Embora serviços, datas, horários e listagens com mais de 3 agendamentos futuros já utilizem _List Messages_ (listas interativas com até 10 linhas e paginação), os menus com botões de resposta rápida (menu principal, confirmação, listagem de até 3 agendamentos e submenus de ações) continuam limitados a 3 botões por mensagem (`MAX_AGENDAMENTOS_LISTADOS = 3`: até 2 agendamentos + `Voltar`, ou 3 agendamentos sem `Voltar`).
- **Formatação e padronização de telefones**:
  - `normalizarTelefone` já padroniza telefones de clientes e `usuarios_admin.telefone_notificacao`, mas o painel ainda não conta com máscara visual nos inputs/exibições.
- **Fuso horário fixo e arquitetura single-tenant**:
  - A lógica de datas e disponibilidade assume `America/Sao_Paulo` (`infra/data.ts`) e uma única empresa/número de WhatsApp por instância.
- **Atualização do painel sem tempo real (polling)**:
  - A interface atualiza dados e mensagens de atendimento via polling (SWR em memória da aba), sem WebSockets/SSE ou notificações push.

## Status

O projeto está em desenvolvimento e foi construído como projeto pessoal de estudo.

A implementação atual está validada com testes automatizados, TypeScript, ESLint, Prettier e verificações automáticas em PR via GitHub Actions.

A integração real com a WhatsApp Cloud API depende da configuração das credenciais, webhook e recursos correspondentes na plataforma da Meta.

## Licença

Este projeto usa a **Licença de Uso Livre Sem Venda (versão 1.2)**. O texto completo e válido está no arquivo [LICENSE](LICENSE). O resumo abaixo não o substitui.

- Qualquer pessoa pode usar, copiar, estudar, modificar e distribuir o código, gratuitamente e para qualquer finalidade, inclusive na própria atividade empresarial. Exemplo: uma empresa usar o sistema para agendar os atendimentos dos seus clientes.
- É **proibido vender** o software, suas cópias, versões modificadas ou o acesso a eles. Isso inclui licenças, assinaturas e a oferta do acesso ao software como produto pago.
- **Prestar serviços** (instalação, configuração, personalização, treinamento, manutenção, suporte, operação e hospedagem para o próprio contratante) é **permitido e incentivado**, pago ou não, desde que o software continue disponível gratuitamente ao contratante e o pagamento não seja condição para usá-lo.
- Versões modificadas só podem ser distribuídas gratuitamente, sob esta mesma licença e com o aviso de copyright.
- Pagar a provedores de infraestrutura (hospedagem, banco de dados, mensageria, domínio) para executar o software não é venda.
- O software é fornecido sem garantia.

Esta licença **não é open source** segundo a definição da OSI, porque proíbe a venda. O código está aberto para uso e estudo, mas a licença é personalizada, e o GitHub a exibirá como licença não reconhecida.

O sistema depende de serviços e bibliotecas de terceiros (como a WhatsApp Cloud API da Meta, hospedagem, CI/CD e banco de dados), e o repositório pode conter arquivos de apoio ou skills de terceiros sob licenças próprias (como Apache 2.0 em `.agents/skills/`), cada um regido por seus próprios termos. Quem opera o sistema é responsável por cumpri-los e pelo tratamento de dados pessoais conforme a LGPD.

Este projeto não aceita contribuições externas.
