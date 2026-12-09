<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# Guia do Repositório (`whatsapp-agenda-bot`)

> `CLAUDE.md` referencia este arquivo via `@AGENTS.md`. Mantenha o bloco `nextjs-agent-rules` acima intacto para que `next dev` não gere diffs recorrentes.

Sistema de agendamento de serviços integrado à WhatsApp Cloud API (Meta), composto por bot conversacional persistido em PostgreSQL e painel administrativo protegido.

## Stack

- **Framework / UI**: Next.js 16 (App Router), React 19, TypeScript 5 (`strict: true`), Tailwind CSS 4.
- **Banco de dados**: PostgreSQL 16 acessado diretamente com `pg` (sem ORM). Migrations em CommonJS via `node-pg-migrate`.
- **Validação e logs**: Zod 4 (`infra/validacao.ts`) e Pino (`infra/logger.ts`).
- **Testes**: Jest 30 + `ts-jest` (testes unitários e de integração real contra o PostgreSQL local).
- **Alias de importação**: `@/*` aponta para a raiz do repositório (`tsconfig.json` e `jest.config.js`).

## Arquitetura e Fronteiras de Camadas

Fluxo principal: `app/api/` → `models/` → `infra/` → PostgreSQL / WhatsApp Cloud API.

- `app/api/`: Route Handlers HTTP. Responsáveis por autenticação (`obterSessaoAtual`), checagem de papel/escopo, validação de entrada com Zod (`validar`), chamada aos `models/` e tradução de `AppError` / erro interno para JSON. Não colocar regras de negócio nem SQL complexo aqui (exceção atual: `app/api/cron/lembretes/route.ts` e `app/api/auth/me/route.ts`).
- `app/painel/`: interface administrativa. O layout `app/painel/(protegido)/layout.tsx` valida a sessão no servidor e redireciona para `/painel/login`; as páginas internas são Client Components (`'use client'`) que consomem `app/api/` via `apiFetch` (`lib/apiClient.ts`), `useApi` (`hooks/useApi.ts`) e `useApiPolling` (`hooks/useApiPolling.ts`).
- `models/`: regras de domínio e queries SQL parametrizadas (`$1`, `$2`, ...). Módulos principais: `agendamento.ts`, `conversa.ts`, `disponibilidade.ts`, `profissional.ts`, `servico.ts`, `atendimento.ts`, `cliente.ts`, `usuarioAdmin.ts`, `configuracaoEmpresa.ts`.
- `infra/`: infraestrutura transversal (pool/transação, erros, validação, sessão, senha, auth/autorização/visibilidade, advisory locks, fuso horário, normalização de telefone, cliente WhatsApp, idempotência/assinatura de webhook, logger, migrations e `compose.yaml`).
- `components/`: componentes de UI (`components/ui/`) e layout do painel (`components/painel/`).
- `lib/`: utilitários compartilhados com o frontend (`apiClient.ts`, `mensagensPadrao.ts`).
- `scripts/`: utilitários CLI operacionais (`admin:*`, `agendamentos:listar`).
- `tests/`: testes Jest (`tests/**/*.test.ts`).

## Invariantes e Regras Críticas de Domínio

Ao alterar qualquer funcionalidade, preserve estas invariantes:

### Concorrência e Integridade de Dados

- **Advisory locks no PostgreSQL**:
  - `comLockDeProfissional(profissionalId, fn)` (`infra/lockProfissional.ts`) serializa operações que verificam/ocupam a agenda do profissional.
  - `comLockDeAgendamento(agendamentoId, fn)` (`infra/lockAgendamento.ts`) serializa alterações concorrentes no mesmo agendamento (incluindo envio de lembrete no cron).
  - `comLockDeConversa(telefone, fn)` (`infra/lockConversa.ts`) serializa mensagens recebidas do mesmo telefone no bot.
- **Transações**: use `withTransaction` (`infra/database.ts`) quando várias queries precisarem ser atômicas.
- **Unicidade de horários ativos**: existe índice único parcial `agendamentos_profissional_horario_unique` em `(profissional_id, data_hora) WHERE status IN ('agendado', 'confirmado')`. Trate violações (`error.code === '23505'`) como conflito de horário (`AppError`).
- **Snapshot histórico**: `duracao_minutos` e `preco` são copiados para `agendamentos` na criação; editar um serviço não altera agendamentos já criados.
- **Idempotência do webhook**: toda mensagem com `message.id` passa por `reivindicarMensagem(messageId)` antes do processamento e `liberarMensagem(messageId)` em caso de falha (`infra/idempotenciaWebhook.ts`).

### Regras de Agendamento e Serviços

- Apenas `agendado` e `confirmado` ocupam horário; `completo`, `cancelado` e `nao_compareceu` liberam o horário.
- **Antecedência mínima**: configurável por profissional (`profissionais.antecedencia_minima_horas`, padrão `2`).
- **Cancelamento/remarcação**: cliente precisa de pelo menos `24h` (`HORAS_MINIMAS_ALTERACAO_CLIENTE`); reagendamento administrativo (`reagendarComoAdmin`) ignora esse prazo e é restrito a `gerente`.
- **Agendamento manual** (`criarAgendamentoManual`): ignora regras de expediente/disponibilidade e antecedência mínima do bot, mas mantém checagem de conflito, serviço ativo e vínculo `profissional_servicos`.
- **Conclusão manual**: não existe conclusão automática; marcar `completo` ou `nao_compareceu` só é permitido após o horário do agendamento, e um pode corrigir o outro no histórico.
- **Exclusão de serviços**: serviços com agendamentos nunca são apagados (erro `409` / FK `23503`); devem ser desativados (`ativo = false`).

### Fuso Horário e Telefones

- **Fuso horário**: toda lógica de data/dia usa `America/Sao_Paulo` via `infra/data.ts` (`inicioDoDiaBRT`, `fimDoDiaBRT`, `criarDataBRT`, `paraHorarioLocal`, `paraInstanteReal`, `formatarDataHora`, `formatarDataYYYYMMDD`). Nunca assuma o fuso local do servidor.
- **Telefones**: formato canônico é só dígitos com DDI (ex.: `5511999999999`), igual ao `from` da Meta. Sempre normalize via `normalizarTelefone` e considere `variantesDoTelefone` (celular brasileiro com/sem 9º dígito) em `infra/telefone.ts`. **Mantenha `infra/telefone.ts` sem imports de servidor**, pois o frontend também o importa.

### Segurança, Papéis e Privacidade

- **Sessão e revogação**: cookie `sessao_admin` assinado com HMAC-SHA256 (`AUTH_SECRET`). `obterSessaoAtual()` valida o `versao_token` no banco. Alterações sensíveis (senha, papel, desativação, logout) devem incrementar `versao_token`.
- **Papéis**: `gerente` (acesso total) e `funcionario` (acesso limitado ao próprio usuário e ao `profissional_id` vinculado).
  - Para recursos escopados por profissional (ex.: disponibilidade), sempre resolva com `resolverProfissionalAutorizado` (`infra/autorizacaoProfissional.ts`).
  - **Visibilidade de preço/receita**: somente `gerente` pode ver `preco` de agendamentos e `/api/agendamentos/receita`. Sempre passe agendamentos por `ocultarPrecoParaNaoGerente` / `ocultarPrecosParaNaoGerente` (`infra/visibilidade.ts`) nas respostas da API.
  - Nunca retorne `senha_hash` em respostas ou queries públicas de `usuarios_admin`.
- **Webhook e Cron**: `POST /api/webhook` exige `WHATSAPP_APP_SECRET` e validação `x-hub-signature-256` (`verificarAssinaturaWebhook`); `/api/cron/lembretes` exige `Authorization: Bearer <CRON_SECRET>`.
- **Logs sem dados sensíveis**: nunca logue o texto livre do cliente (`message.text.body`), senhas, cookies ou tokens.

### Limites da WhatsApp Cloud API

- Mensagens interativas aceitam no máximo **3 botões** (`MAX_HORARIOS_EXIBIDOS = 3`, `MAX_AGENDAMENTOS_LISTADOS = 2` + `Voltar`).
- Textos configuráveis respeitam `LIMITES_CONFIGURACAO` (`models/configuracaoEmpresa.ts`). No bot, leia configurações sempre via `obterConfiguracaoEmpresaSegura()` para fazer fallback seguro aos textos padrão (`lib/mensagensPadrao.ts`).

## Convenções de Código

- **Idioma**: código de domínio (nomes de funções, tipos, rotas, tabelas, colunas, mensagens de erro e comentários) em **português (PT-BR)**.
- **Erros e validação**: lance `AppError(mensagem, statusCode)` (`statusCode` padrão `400`) nos `models/` e valide entradas nas rotas com `validar(schema, dado)` (`infra/validacao.ts`). Em rotas HTTP, capture `AppError` → `statusCode` e demais erros → `logger.error` + `500` (`{ error: 'Erro interno' }`).
- **Next.js 16**: em rotas dinâmicas, `params` é assíncrono (`{ params }: { params: Promise<{ id: string }> }`) e `cookies()` precisa de `await`.
- **Banco e migrations**: crie novas migrations com `npm run migration:create -- <nome>`, em CommonJS (`exports.up` e `exports.down`), e lembre que valores `numeric` do `pg` (como `preco`) retornam como `string`.
- **Frontend**: Tailwind CSS 4 com dark mode baseado na classe `.dark` (`@custom-variant dark` em `app/globals.css`). Use `apiFetch` (que envia `credentials: 'include'` e `cache: 'no-store'`).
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
| `npm run build`                                           | Build de produção do Next.js                                                                                 |
| `npm run admin:criar -- <email> <senha> [telefone]`       | Cria usuário administrativo (outros: `admin:listar`, `admin:resetar-senha`, `admin:excluir`, `admin:numero`) |

## Testes e Validação

- **Atenção com `npm test`**: ele sobe `next dev` junto com o Jest via `concurrently`, então **não rode com `npm run dev` já aberto** (ambos disputam `.next`). Além disso, argumentos passados em `npm test -- ...` vão para o `concurrently`, não para o Jest.
- **Rodar uma suíte específica** (com o Postgres já ativo e migrations aplicadas):
  ```bash
  npx jest --runInBand tests/agendamento.test.ts
  ```
- **Regras para novos testes de integração**:
  - Os testes usam o banco definido em `.env.development` (com sobrescrita opcional por `.env.development.local` ou `process.env`, carregado em `jest.config.js`) e rodam em série (`--runInBand`).
  - Crie dados próprios com nomes/telefones distintos, limpe apenas seus registros em `afterEach`/`afterAll` (não faça `TRUNCATE` global em dados que não criou) e encerre com `await pool.end()` no `afterAll`.
- **Checklist antes de concluir uma alteração**:
  ```bash
  npm run lint:check
  npx tsc --noEmit
  npm test
  npm run build
  ```
