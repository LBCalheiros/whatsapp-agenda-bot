<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# Guia do Repositório (`whatsapp-agenda-bot`)

> `CLAUDE.md` referencia este arquivo via `@AGENTS.md`. Mantenha o bloco `nextjs-agent-rules` acima intacto para que `next dev` não gere diffs recorrentes.

Sistema de agendamento de serviços integrado à WhatsApp Cloud API (Meta), composto por bot conversacional persistido em PostgreSQL e painel administrativo protegido.

## Stack

- **Framework / UI**: Next.js 16 (App Router), React 19, TypeScript 5 (`strict: true`), Tailwind CSS 4.
- **Banco de dados**: PostgreSQL 16 acessado diretamente com `pg` (sem ORM). Migrations em CommonJS via `node-pg-migrate`.
- **Integrações externas**: WhatsApp Cloud API (`infra/whatsapp.ts`) e Resend para e-mail transacional (`infra/email.ts`).
- **Validação e logs**: Zod 4 (`infra/validacao.ts`) e Pino (`infra/logger.ts`).
- **Testes e CI**: Jest 30 + `ts-jest` (testes unitários e de integração real contra PostgreSQL 16 local e no GitHub Actions em `.github/workflows/pr-checks.yml`).
- **Alias de importação**: `@/*` aponta para a raiz do repositório (`tsconfig.json` e `jest.config.js`).

## Arquitetura e Fronteiras de Camadas

Fluxo principal: `app/api/` -> `models/` -> `infra/` -> PostgreSQL / WhatsApp Cloud API / Resend.

- `app/api/`: Route Handlers HTTP. Responsáveis por autenticação e autorização (`exigirSessao` em `infra/http.ts` / `obterSessaoAtual`), validação de entrada com Zod (`validar`), chamada aos `models/` e tradução de `AppError` / erro interno para JSON (`tratarErroApi` em `infra/http.ts`). Não colocar regras de negócio nem SQL complexo aqui.
- `app/painel/`: interface administrativa. O layout `app/painel/(protegido)/layout.tsx` valida a sessão no servidor e redireciona para `/painel/login`; `/painel/login` e `/painel/esqueci-senha` são rotas públicas de autenticação/recuperação; a Agenda abre `/painel/atendimentos?cliente=<telefone>` (atalho "Filtrar atendimentos deste cliente"), filtrado por `variantesDoTelefone`; as páginas internas são Client Components (`'use client'`) que consomem `app/api/` via `apiFetch` (`lib/apiClient.ts`), `cacheApi` (`lib/cacheApi.ts`), `useApi` (`hooks/useApi.ts`) e `useApiPolling` (`hooks/useApiPolling.ts`).
- `app/termos`, `app/privacidade`, `app/exclusao-de-dados`: páginas públicas legais compartilhando `components/legal/PaginaLegal.tsx`.
- `models/`: regras de domínio e queries SQL parametrizadas (`$1`, `$2`, ...). Módulos principais: `agendamento.ts` (com submódulos `agendamento/consultas.ts` e `agendamento/retencao.ts`), `conversa.ts` (com `conversa/repositorio.ts`), `disponibilidade.ts`, `profissional.ts`, `servico.ts`, `atendimento.ts`, `lembrete.ts`, `cliente.ts`, `usuarioAdmin.ts`, `recuperacaoSenha.ts`, `configuracaoEmpresa.ts`.
- `infra/`: infraestrutura transversal (pool/transação/advisory locks transacionais, `http.ts`, erros, validação, sessão, senha, auth/autorização/visibilidade, `rateLimitLogin.ts`, `seguranca.ts`, `email.ts`, advisory locks, fuso horário, normalização de telefone, cliente WhatsApp, idempotência/assinatura de webhook, logger, `scripts/` de env/normalização de URL do banco/migrations/Vercel build, migrations e `compose.yaml`).
- `components/`: componentes de UI (`components/ui/`), layout do painel (`components/painel/`) e páginas legais (`components/legal/`).
- `lib/`: utilitários compartilhados com o frontend (`apiClient.ts`, `cacheApi.ts`, `calendario.ts`, `formatacao.ts`, `mensagensPadrao.ts`).
- `scripts/`: utilitários CLI operacionais (`admin:*`, `agendamentos:listar`).
- `tests/`: testes Jest (`tests/**/*.test.ts`).

## Invariantes e Regras Críticas de Domínio

Ao alterar qualquer funcionalidade, preserve estas invariantes:

### Concorrência e Integridade de Dados

- **Advisory locks no PostgreSQL** (via `comAdvisoryLockTransacional` em `infra/database.ts`, usando `pg_advisory_xact_lock` + `AsyncLocalStorage`, compatível com transaction pooling Neon/PgBouncer):
  - `comLockDeProfissional(profissionalId, fn)` (`infra/lockProfissional.ts`) serializa operações que verificam/ocupam a agenda do profissional.
  - `comLockDeAgendamento(agendamentoId, fn)` (`infra/lockAgendamento.ts`) serializa alterações concorrentes no mesmo agendamento (incluindo envio de lembrete no cron).
  - `comLockDeConversa(telefone, fn)` (`infra/lockConversa.ts`) serializa mensagens recebidas do mesmo telefone no bot.
- **Conexão e transações**: use `withTransaction` (`infra/database.ts`) quando várias queries precisarem ser atômicas. A URL de conexão PostgreSQL passa por `normalizarUrlBanco` (`infra/scripts/normalizar-url-banco.js`) no pool, em `migrate-up.js` e em `vercel-build.js`, promovendo `sslmode` (`prefer`, `require`, `verify-ca`) para `verify-full` sem warnings do `pg` v8+.
- **Índices únicos e integridade**:
  - `agendamentos_profissional_horario_unique` em `(profissional_id, data_hora) WHERE status IN ('agendado', 'confirmado')` e `agendamentos_cliente_horario_ativo_unique` em `(cliente_id, data_hora) WHERE status IN ('agendado', 'confirmado')`. Trate violações (`error.code === '23505'`) como conflito de horário (`AppError`).
  - Índices adicionais de agenda, disponibilidade e anti-spam (migrations `1797389378154` e `1797390606663`): `agendamentos_data_hora_idx`, `agendamentos_cliente_criado_em_idx`, `historico_agendamentos_remarcacao_idx`.
  - `conversas_atendimento_cliente_aberto_unique`: em `(cliente_id) WHERE status IN ('bot_ativo', 'aguardando_humano', 'humano_ativo')` (impede mais de uma conversa ou atendimento aberto simultaneamente para o mesmo cliente), além do índice parcial para `escalado_humano = true`.
  - `profissionais_padrao_unique`: em `(padrao) WHERE padrao = true` (garante no máximo um profissional padrão).
  - `lembretes_enviados`: restrição única em `(agendamento_id, tipo)` com `claim`/conclusão/liberação atômica por agendamento e tipo no cron, mais índice em `criado_em`.
  - `resumos_diarios_funcionarios`: restrição única em `(usuario_admin_id, data_referencia)` evita envio duplicado do resumo diário ao funcionário.
- **Snapshot histórico**: `duracao_minutos` e `preco` são copiados para `agendamentos` na criação; editar um serviço não altera agendamentos já criados (exceto troca explícita de serviço pré-conclusão em `PATCH /api/agendamentos/[id]/servico`).
- **Idempotência do webhook, duplo clique e _lease_**: toda mensagem com `message.id` passa por `reivindicarMensagem(messageId)` (`status = 'processando'`, com recuperação de _lease_ expirado após 5 min), `concluirMensagem(messageId)` (`status = 'concluida'`) ao finalizar e `liberarMensagem(messageId)` em caso de falha (`infra/idempotenciaWebhook.ts`). Registros com mais de 30 dias são removidos por `limparMensagensAntigas(30)` no cron. Em `conversas`, os campos `ultima_entrada_hash` e `ultima_entrada_em` protegem contra rajadas idênticas na janela configurável por `BOT_JANELA_DUPLO_CLIQUE_SEGUNDOS` (padrão `3`).
- **Disponibilidade em lote e calendários**: `consultarDatasDisponiveisParaServico` e `consultarDatasDisponiveisParaProfissional` (`models/disponibilidade.ts`) consolidam expediente, bloqueios e conflitos em lote para evitar N+1 por dia e profissional. A geração de horários percorre uma grade fixa de 30 em 30 minutos dentro do expediente e exibe cada horário inicial em que o serviço inteiro (`duracao_minutos`) caiba até o fim do expediente sem conflitos com agendamentos ativos ou bloqueios (`regras_disponibilidade.intervalo_minutos` (inteiro, padrão `0`, migration `1797400000000`) não altera o passo da grade: funciona apenas como margem de folga antes e depois de agendamentos ativos, tanto no bot quanto no reagendamento da Agenda). No frontend, `components/ui/CalendarioMensal.tsx` centraliza os calendários mensais de disponibilidade, receita, agenda e reagendamento (via `GET /api/disponibilidade/horarios`).

### Regras de Agendamento e Serviços

- Apenas `agendado` e `confirmado` ocupam horário; `completo`, `cancelado` e `nao_compareceu` liberam o horário.
- **Antecedência mínima**: configurável por profissional (`profissionais.antecedencia_minima_horas`, padrão `2`).
- **Cancelamento/remarcação**: cliente precisa de pelo menos `24h` (`HORAS_MINIMAS_ALTERACAO_CLIENTE`); ao tentar cancelar fora do prazo pelo WhatsApp, o bot envia 3 botões (`menu_atendente`, `cancelamento_outros_agendamentos`, `cancelamento_encerrar_bot`, constante `BOTOES_CANCELAMENTO_FORA_DO_PRAZO`) tratados em `processarMenu`; reagendamento administrativo (`reagendarComoAdmin`) ignora esse prazo e é restrito a `gerente`.
- **Agendamento manual** (`criarAgendamentoManual`): ignora regras de expediente/disponibilidade e antecedência mínima do bot, mas mantém checagem de conflito, serviço ativo e vínculo `profissional_servicos`.
- **Conclusão manual**: não existe conclusão automática; marcar `completo` ou `nao_compareceu` só é permitido após o horário do agendamento, e um pode corrigir o outro no histórico.
- **Lembretes de 24h, resumo diário e manutenção** (`/api/cron/lembretes`, queries em `models/lembrete.ts`): envia o template `lembrete_agendamento_24h` com botões interativos (`lembrete_confirmar_*`, `lembrete_nao_comparecer_*`, além dos atalhos `lembrete_cancelar_*` e `lembrete_remarcar_*` tratados em `models/conversa.ts`) usando registro atômico em `lembretes_enviados`, respeitando `clientes.aceita_lembretes = true` (opt-out/opt-in no bot), `LEMBRETE_ANTECEDENCIA_MINIMA_HORAS` (padrão `6`) e `LIMITE_DIARIO_LEMBRETES` (padrão `200`). Também envia `resumo_agendamentos_dia` para funcionários ativos com `telefone_notificacao` e agendamentos no dia, limpa mensagens antigas de idempotência (`30` dias), tentativas de login e tokens de recuperação expirados, e encerra conversas de bot (`bot_ativo`) expiradas.
- **Anti-spam e nome do cliente**: `validarLimitesAntiSpamCliente` (`models/agendamento.ts`) aplica limites configuráveis por telefone considerando `variantesDoTelefone`: `LIMITE_AGENDAMENTOS_ATIVOS_CLIENTE` (padrão `3`) e `LIMITE_OPERACOES_AGENDAMENTO_24H` (padrão `5`). No webhook, `value.contacts[].profile.name` preenche automaticamente `clientes.nome` enquanto `clientes.nome_editado_manualmente` for `false`; edições manuais na Agenda marcam `nome_editado_manualmente = true` e nunca são sobrescritas.
- **Acompanhamento de conversas com o bot**: interações no bot criam/reutilizam `conversas_atendimento` com status `bot_ativo` e `escalado_humano = false` (expiração por inatividade após `TIMEOUT_CONVERSA_BOT_MINUTOS = 10` em `models/atendimento.ts`), gravando mensagens com `remetente IN ('cliente', 'funcionario', 'bot')`; conversas com `status = 'bot_ativo'` ficam visíveis na aba `Atendimentos` enquanto ativas e são ocultadas ao encerrar sem contato humano (`status = 'encerrado' AND escalado_humano = false`), enquanto ao acionar atendente ou assumir pelo painel `escalado_humano` passa a `true` preservando histórico e `agendamento_id`.
- **Profissionais**: não possuem `telefone_contato` (removido da tabela `profissionais`; o telefone de notificação fica em `usuarios_admin.telefone_notificacao`). O profissional padrão (`padrao = true`) e profissionais com agendamentos não podem ser excluídos (`409`), apenas desativados (preservando sempre ao menos um profissional ativo).
- **Exclusão de serviços e limpeza**: serviços com agendamentos nunca são apagados (erro `409` / FK `23503`); devem ser desativados (`ativo = false`). Agendamentos com mais de 30 dias podem ser limpos via `DELETE /api/agendamentos/antigos`.

### Fuso Horário e Telefones

- **Fuso horário**: toda lógica de data/dia usa `America/Sao_Paulo` via `infra/data.ts` (`inicioDoDiaBRT`, `fimDoDiaBRT`, `criarDataBRT`, `paraHorarioLocal`, `paraInstanteReal`, `formatarDataHora`, `formatarDataYYYYMMDD`). Nunca assuma o fuso local do servidor.
- **Telefones**: formato canônico é só dígitos com DDI (ex.: `5511999999999`), igual ao `from` da Meta. Sempre normalize via `normalizarTelefone` e considere `variantesDoTelefone` (celular brasileiro com/sem 9º dígito) em `infra/telefone.ts`. **Mantenha `infra/telefone.ts` sem imports de servidor**, pois o frontend também o importa.

### Segurança, Papéis e Privacidade

- **Sessão e revogação**: cookie `sessao_admin` assinado com HMAC-SHA256 (`AUTH_SECRET`), verificação em tempo constante (`timingSafeEqual`) e proteção contra maleabilidade. `obterSessaoAtual()` valida o `versao_token` no banco. Alterações sensíveis (senha, papel, desativação, logout e redefinição de senha) devem incrementar `versao_token`.
- **Rate limit persistido** (`infra/rateLimitLogin.ts`, tabela `tentativas_login`): aplicado no login (`/api/auth/login`) e nas rotas de recuperação de senha (`/api/auth/recuperacao/solicitar` e `/api/auth/recuperacao/redefinir`), com `extrairIpRequisicao` priorizando `x-vercel-forwarded-for` e `x-real-ip` para evitar spoofing de IP.
- **Recuperação de senha** (`models/recuperacaoSenha.ts`, tabela `tokens_recuperacao_senha`): código OTP de 6 dígitos salvo como hash HMAC-SHA256 (`AUTH_SECRET`), validade de 10 minutos, máximo de 5 tentativas, envio por e-mail via Resend (`infra/email.ts`) ou WhatsApp via template de autenticação (`WHATSAPP_TEMPLATE_RECUPERACAO_SENHA`, padrão `recuperacao_senha_codigo`), e incremento de `versao_token` ao redefinir.
- **Comparação de segredos e headers HTTP**: use `compararSegredoSeguro` (`infra/seguranca.ts`) para comparação em tempo constante de segredos/hashes (ex.: `CRON_SECRET`, OTP). Headers HTTP de segurança (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, HSTS em produção) são configurados em `next.config.ts`.
- **Papéis**: `gerente` (acesso total) e `funcionario` (acesso operacional compartilhado à agenda, atendimentos e catálogo de serviços, e acesso restrito ao próprio usuário e ao `profissional_id` vinculado em perfil e disponibilidade).
  - Para recursos escopados por profissional (ex.: disponibilidade), sempre resolva com `resolverProfissionalAutorizado` (`infra/autorizacaoProfissional.ts`).
  - Agendamentos (`/api/agendamentos`, `/api/agendamentos/manual`, `/api/dashboard`, ações de confirmar/concluir/cancelar/falta/observações/serviço) e atendimentos são intencionalmente compartilhados entre `gerente` e `funcionario` (modelo recepção); reagendamento administrativo (`/api/agendamentos/[id]/reagendar`), limpeza de antigos (`/api/agendamentos/antigos`) e gestão de equipe/serviços/profissionais/configurações são exclusivos de `gerente`.
  - **Visibilidade de preço/receita**: o catálogo de serviços (`GET /api/servicos`) exibe `preco` para consulta operacional, mas somente `gerente` pode ver `preco` em agendamentos/dashboard e acessar a aba/API de rendimentos (`/api/agendamentos/receita`). Sempre passe agendamentos por `ocultarPrecoParaNaoGerente` / `ocultarPrecosParaNaoGerente` (`infra/visibilidade.ts`) nas respostas da API.
  - Nunca retorne `senha_hash` em respostas ou queries públicas de `usuarios_admin`.
- **Webhook e Cron**: `POST /api/webhook` exige `WHATSAPP_APP_SECRET` e validação `x-hub-signature-256` (`verificarAssinaturaWebhook`); `/api/cron/lembretes` exige `Authorization: Bearer <CRON_SECRET>`.
- **Logs sem dados sensíveis**: nunca logue o texto livre do cliente (`message.text.body`), senhas, códigos OTP, cookies ou tokens.

### Limites da WhatsApp Cloud API e Resiliência

- Mensagens com botões interativos aceitam no máximo **3 botões** (`MAX_AGENDAMENTOS_LISTADOS = 3`: até 2 agendamentos + `Voltar`, ou 3 agendamentos selecionáveis sem `Voltar`; ao clicar em `Voltar` após selecionar um agendamento sem restarem horários futuros, faz fallback ao menu principal). Já a escolha de datas e horários usa **listas interativas** do WhatsApp (até 10 linhas por envio, com `MAX_HORARIOS_EXIBIDOS = 7`, paginação via `deslocamentoDatas` e `deslocamento`, e navegação de retorno via `Voltar` e `Escolher outra data`).
- Textos configuráveis respeitam `LIMITES_CONFIGURACAO` (`models/configuracaoEmpresa.ts`, incluindo `mensagem_inicial`, `mensagem_retorno`, `mensagem_confirmacao` e `mensagem_encerramento` na tabela `configuracoes_empresa`). No bot, leia configurações sempre via `obterConfiguracaoEmpresaSegura()` para fazer fallback seguro aos textos padrão (`lib/mensagensPadrao.ts`, onde `mensagem_retorno` faz fallback para `RETORNO_MENU_PADRAO` / `'Como posso te ajudar?'`).
- Templates Meta usados pelo sistema: `lembrete_agendamento_24h` (Utility, com botões rápidos), `resumo_agendamentos_dia` (Utility) e `recuperacao_senha_codigo` / `WHATSAPP_TEMPLATE_RECUPERACAO_SENHA` (Authentication).
- Tanto `infra/whatsapp.ts` quanto `infra/email.ts` (Resend) fazem retry automático para falhas transitórias e falham imediatamente em erros permanentes.

## Convenções de Código

- **Idioma**: código de domínio (nomes de funções, tipos, rotas, tabelas, colunas, mensagens de erro e comentários) em **português (PT-BR)**.
- **Erros e validação**: lance `AppError(mensagem, statusCode)` (`statusCode` padrão `400`) nos `models/` e valide entradas nas rotas com `validar(schema, dado)` (`infra/validacao.ts`). Em rotas HTTP, use `exigirSessao` e `tratarErroApi` (`infra/http.ts`) para padronizar autenticação/autorização, `AppError` -> `statusCode` e demais erros -> `logger.error` + `500` (`{ error: 'Erro interno' }`).
- **Next.js 16**: em rotas dinâmicas, `params` é assíncrono (`{ params }: { params: Promise<{ id: string }> }`) e `cookies()` precisa de `await`.
- **Banco e migrations**: crie novas migrations com `npm run migration:create -- <nome>`, em CommonJS (`exports.up` e `exports.down`), e lembre que valores `numeric` do `pg` (como `preco`) retornam como `string`.
- **Frontend e skills do projeto**: Tailwind CSS 4 com temas claro (**Neutro Suave**) e escuro (**Grafite Neutro**) baseado na classe `.dark` (`@custom-variant dark` em `app/globals.css`). Use `apiFetch` (que envia `credentials: 'include'`, `cache: 'no-store'` e invalida o cache SWR em mutações) e `lib/cacheApi.ts` (escopado por sessão, limpo em login/logout/401). Para tarefas especializadas, siga as 4 skills em `.agents/skills/`: `frontend-ui-engineering` (UI, calendários e acessibilidade), `browser-testing-with-devtools` (inspeção via Chrome DevTools MCP), `security-and-hardening` (autenticação, entrada e privacidade) e `supabase-postgres-best-practices` (queries, índices e migrations).
- **Estilo**: Prettier (`.prettierrc`: `semi: true`, `singleQuote: true`, `trailingComma: 'all'`, `printWidth: 100`, `tabWidth: 2`) e ESLint (`eslint-config-next` + `eslint-config-prettier`).

## Comandos Principais

| Comando                                                   | Uso                                                                                                          |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `npm run dev`                                             | Sobe Postgres, aguarda conexão, roda migrations e inicia `next dev`                                          |
| `npm run services:up` / `services:stop` / `services:down` | Gerencia o container PostgreSQL 16 (`infra/compose.yaml`)                                                    |
| `npm run wait-for-postgres`                               | Aguarda o Postgres aceitar conexões                                                                          |
| `npm run migration:up`                                    | Aplica migrations pendentes usando `.env.development.local` / `.env.development`                             |
| `npm run migration:create -- <nome>`                      | Cria nova migration em `infra/migrations/`                                                                   |
| `npm run lint:check` / `npm run lint:fix`                 | Executa ESLint + Prettier (`--check` / `--write`)                                                            |
| `npx tsc --noEmit`                                        | Verificação de tipos TypeScript                                                                              |
| `npm test`                                                | Sobe Postgres, roda migrations e executa `next dev` + Jest                                                   |
| `npm run test:watch`                                      | Executa o Jest em modo watch (`--runInBand`)                                                                 |
| `npm run build`                                           | Build de produção do Next.js                                                                                 |
| `npm run build:vercel`                                    | Em produção na Vercel (`VERCEL_ENV === 'production'`), aplica migrations antes do `next build`               |
| `npm run postgres`                                        | Abre o `psql` no PostgreSQL local                                                                            |
| `npm run admin:criar -- <email> <senha> [telefone]`       | Cria usuário administrativo (outros: `admin:listar`, `admin:resetar-senha`, `admin:excluir`, `admin:numero`) |
| `npm run agendamentos:listar`                             | Consulta o próximo horário disponível de um serviço                                                          |

## Testes e Validação

- **Atenção com `npm test`**: ele sobe `next dev` junto com o Jest via `concurrently`, então **não rode com `npm run dev` já aberto** (ambos disputam `.next`). Além disso, argumentos passados em `npm test -- ...` vão para o `concurrently`, não para o Jest.
- **Rodar uma suíte específica** (com o Postgres já ativo e migrations aplicadas):
  ```bash
  npx jest --runInBand tests/agendamento.test.ts
  ```

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
