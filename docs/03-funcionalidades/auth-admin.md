# Guia — Autenticação e painel (Etapa 6)

> [Índice da documentação](../README.md) › **Funcionalidades**

## Como funciona
| Peça | Arquivo | Papel |
|---|---|---|
| Config edge-safe | `src/lib/auth.config.ts` | sessão JWT (8 h), página de login, callbacks que copiam `id/roles/permissions` para o token e a sessão, `trustHost` |
| Config completa | `src/lib/auth.ts` | provedor `Credentials` → `loginWithCredentials`; `currentUser()` para Server Components/Actions |
| Middleware | `src/middleware.ts` | `/admin/*` sem sessão → 307 para `/admin/login?callbackUrl=…` (só autenticação) |
| Serviço de login | `src/modules/auth/auth.service.ts` | Zod, rate limit (10/15 min por ip+e-mail), Argon2id (`@node-rs/argon2`), tempo constante para e-mail inexistente, `audit_logs` de sucesso/falha/rate-limit, `last_login_at` |
| RBAC | `src/modules/auth/rbac.ts` + `config/roles.ts` | `hasPermission` / `requirePermission` — **todo serviço administrativo chama `requirePermission` no início**; a UI só esconde |
| Auditoria | `src/modules/audit/audit.service.ts` | `audit(input, tx?)` — passe `tx` para gravar na mesma transação da mutação |
| Painel | `src/app/(admin)/admin/{layout,page,actions}.tsx`, `login/page.tsx`, `src/components/admin/login-form.tsx` | menu de `config/admin-menu.ts` filtrado por permissão; Server Actions (CSRF do Next + do Auth.js) |

## Variáveis
`AUTH_SECRET` (obrigatória em produção; `openssl rand -base64 32`), `AUTH_URL` (fixe em produção, ex.: `https://loja.exemplo.com.br`), `SEED_ADMIN_EMAIL`/`SEED_ADMIN_PASSWORD` (seed).

## Verificado (17/09/2026)
- Unitários: rate limit (janela fixa), RBAC (financeiro sem `products.write`; estoque/atendimento sem `finance.read`/`costs.read`).
- Integração (`tests/db/auth.test.ts`): login ok com papéis/permissões + audit + last_login; senha errada e e-mail inexistente → `invalid` (auditados); entrada malformada; usuário inativo; 11ª tentativa bloqueada e liberada após reset.
- HTTP real (`next build` + `next start` + curl): `/admin` sem sessão → 307 `/admin/login?callbackUrl=/admin`; POST sem CSRF → `MissingCSRF`; senha errada → `CredentialsSignin`; senha certa → cookie de sessão, `/api/auth/session` com 15 permissões, `/admin` renderiza menu com 16 itens; `/admin/login` logado → 307 `/admin`.

## Como adicionar um papel/permissão
1. `config/roles.ts` (permissão atômica + papel). 2. `pnpm db:seed` (re-sincroniza `role_permissions`). 3. Use `requirePermission(user, "x.y")` no serviço e, se houver menu, em `config/admin-menu.ts`.

## Cuidados
- Testes de banco **truncam** as tabelas: rode `pnpm db:seed` antes de usar o painel localmente depois de `pnpm test`.
- O rate limit é em memória (uma instância). Para múltiplas instâncias, trocar a implementação em `src/lib/rate-limit.ts` mantendo a interface.
- Nunca importar `src/lib/auth.ts` (argon2/Prisma) em código Edge; o middleware usa só `auth.config.ts`.
