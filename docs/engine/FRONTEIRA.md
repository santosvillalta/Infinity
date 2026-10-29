# Fronteira da engine

> Fase 0 da engine modular · 29/10/2026 · commit analisado `c6586131` (`origin/main`, PR #157).
> Rascunho de partida: `RELATORIO_ARQUITETURA.md` §8.1 e `docs/02-arquitetura/CORE_PLATFORM_MAP.md`. Onde o código contradiz o
> relatório, vale o código (seção "Correções ao relatório" no fim).

Este arquivo diz, para cada pasta e arquivo relevante, **quem é dono** dele quando a engine existir. Ele é a base da trava
"módulo de cliente não altera o NÚCLEO" (Fase 5) e do `pnpm engine:verificar-fronteira` (Fase 7).

## As quatro classes

| Classe | Quem edita | Regra |
|---|---|---|
| **NÚCLEO** | só a engine | Nunca se edita dentro de um cliente. Mudança aqui é PR na engine, com versão nova. |
| **MÓDULO** | só a engine | Peça de domínio que liga/desliga por cliente (`MODULES`). O cliente configura, não edita. |
| **CLIENTE** | cada cliente | Cada instalação tem o seu (tema, vitrine, seed de catálogo, `.env`, textos). |
| **INFINITY-ONLY** | só a Infinity | Fica no repositório da Infinity (cliente nº 1); não vai para o template da engine. |

Marcas usadas abaixo: **(misto)** = o arquivo é da classe indicada, mas hoje carrega conteúdo da Infinity que sai na Fase 2;
**(acoplado)** = depende de um módulo opcional e precisa ser desacoplado antes de o módulo poder ser desligado (Fase 3/4).

---

## 1. `src/modules/` (43 módulos)

| Módulo | Classe | Observação |
|---|---|---|
| `auth`, `users` | NÚCLEO | login, papéis, 2FA, sessões do painel |
| `audit` | NÚCLEO | `audit()` em toda mutação |
| `settings`, `store-settings` | NÚCLEO | (misto) `store-settings` valida CNPJ — Brasil, aceitável |
| `storage` | NÚCLEO | ports público e privado |
| `ops` | NÚCLEO | prontidão. (acoplado) `readiness.ts` importa `payments`; entra no ciclo da §8 |
| `backup` | NÚCLEO | **identificadores de formato `infinity-backup*` NÃO podem ser renomeados** (ver Correções, item 3) |
| `privacy` | NÚCLEO | LGPD; base para dado sensível (Fase 4). (misto) textos "Infinity" em `privacy-tombstones`, `privacy-export`, `privacy-account` |
| `security-alerts` | NÚCLEO | (acoplado) importa `quotes` |
| `seo` | NÚCLEO | (misto) JSON-LD de "manutenção de LED"; (acoplado) importa `portfolio` |
| `notifications` | NÚCLEO | (misto) 38 menções a "Infinity" em `notifications.service.ts`, 12 em `templates.ts`; (acoplado) importa `quotes/quote-notice.ts` |
| `customers` | NÚCLEO | conta do cliente final; cookies `infinity_*` vêm de `config/customer-account.ts` |
| `analytics` | NÚCLEO | (misto) cookies `infinity_sid` e `infinity_stats` fixos em `collect.ts` e `stats-choice.ts`; (acoplado) importa `insights` |
| `search` | NÚCLEO | vocabulário de LED só em testes/seed |
| `address` | NÚCLEO | CEP via port; Brasil, aceitável |
| `catalog`, `products`, `categories`, `brands` | MÓDULO `catalogo` | o motor mínimo pode não ter catálogo (vitrine só de conteúdo) — decidir na Fase 3 |
| `pricing`, `costs`, `promotions`, `coupons` | MÓDULO `catalogo` / `vendas` | (acoplado) `promotions` ↔ `insights` (ciclo) |
| `inventory` | MÓDULO `estoque` | modo "sem estoque" a confirmar (Fase 3) |
| `cart`, `checkout`, `orders` | MÓDULO `vendas` | `packQty`/`baseUnits` = limitação conhecida; (misto) cookie `infinity_cart` em `cart.service.ts`; (acoplado) `checkout` ↔ `quotes` (ciclo) |
| `payments` | MÓDULO `pagamento` | inclui estornos e Checkout Pro; (acoplado) ciclo com `ops`/`notifications` (§8) |
| `shipping` | MÓDULO `frete` | lista de provedores vazia = sem envio |
| `returns`, `after-sales` | MÓDULO `pos-venda` | (acoplado) `after-sales` importa `quotes` |
| `support` | MÓDULO `atendimento` | (misto) 14 menções a "Infinity"; (acoplado) importa `quotes` |
| `finance` | MÓDULO `financeiro` | lê as views do banco |
| `fiscal` | MÓDULO `fiscal` | hoje só a declaração "NF à mão" |
| `quotes` | MÓDULO `orcamento` | (misto) contém `maintenance.service.ts` (LED) — separar em `orcamento` genérico + `service-intake` (Fase 3, item 5) |
| `maintenance-plans` | MÓDULO `pacotes-servico` | conteúdo dos pacotes é dado (`settings.maintenance.plans`) |
| `portfolio` | MÓDULO `portfolio` | (acoplado) importa `quotes`; `src/lib/portfolio-upload-route.ts` pertence a ele |
| `marketplace`, `imports` | MÓDULO `marketplace` | Mercado Livre e planilhas; `imports` tem formato das planilhas da Infinity (misto) |
| `insights`, `attention`, `ai` | MÓDULO `insights` (experimental) | ciclo `ai` ↔ `insights` ↔ `attention`; `insights` importa 11 módulos |

## 2. `src/integrations/` (adapters atrás de ports)

| Pasta | Classe | Observação |
|---|---|---|
| `email/{console,outbox,resend}` | NÚCLEO | `outbox-sender.ts` está no ciclo da §8 |
| `storage/{local,s3}` | NÚCLEO | |
| `backup/{dir,gdrive,pg,s3}` | NÚCLEO | (misto) `gdrive` com 3 menções a "Infinity" |
| `identity/{fixture,google}` | NÚCLEO | login Google do cliente (desligado por padrão) |
| `address/{fixture,viacep}` | NÚCLEO | |
| `payments/{fixture,mercadopago}` | MÓDULO `pagamento` | |
| `shipping/{fixture,internal-table,melhorenvio,pickup}` | MÓDULO `frete` | |
| `marketplace/mercadolivre` | MÓDULO `marketplace` | |
| `ai/anthropic` | MÓDULO `insights` | |

Hoje o service de cada módulo importa o adapter concreto (ex.: `modules/ai/provider.ts → integrations/ai/anthropic`,
`modules/marketplace/marketplace.service.ts → integrations/marketplace/mercadolivre`). Na engine, a escolha do adapter vai para
um registro (como já faz `shipping/logistics.registry.ts`).

## 3. `src/lib/`

| Arquivo | Classe | Observação |
|---|---|---|
| `db`, `errors`, `money`, `dates`, `crypto`, `password`, `rate-limit`, `slug`, `text`, `csv`, `qr`, `pt-format`, `safe-back`, `same-origin`, `request-ip`, `client-ip`, `runtime-env`, `media-range`, `private-file-response`, `anonymized-email`, `admin-redirect`, `admin-feedback`, `declarations`, `access-grant` | NÚCLEO | utilitários puros |
| `auth`, `auth.config`, `admin-action` | NÚCLEO | dependem de `modules/auth` (aceitável: ambos núcleo) |
| `runtime-guard` | NÚCLEO | (acoplado) importa `modules/ops/readiness` → raiz do ciclo da §8 |
| `customer-session`, `customer-login-ip`, `customer-messages`, `confirmation-cookie`, `entity-conversation-route` | NÚCLEO | (acoplado) `customer-session.ts` importa `modules/quotes/quote-access.ts` e `modules/orders/order-access.ts` |
| `portfolio-upload-route` | MÓDULO `portfolio` | está em `lib/` mas é do portfólio: mover para dentro do módulo |
| `fiscal-notice` | MÓDULO `fiscal` | |
| `privacy-retention-mode` | NÚCLEO | |

## 4. `src/app/` (rotas Next.js)

| Pasta | Classe | Observação |
|---|---|---|
| `layout.tsx`, `globals.css`, `not-found.tsx`, `favicon.ico` | CLIENTE | `globals.css` tem os tokens `--st-*`/`--ad-*` da Infinity: vira tokens do tema (Fase 2) |
| `robots.ts`, `sitemap.ts`, `uploads/[...path]` | NÚCLEO | |
| `api/health`, `api/auth`, `api/analytics`, `api/busca` | NÚCLEO | (misto) `api/health` com 2 menções |
| `api/webhooks` | MÓDULO `pagamento` | rota com nome do provedor (`mercadopago`) |
| `api/suporte`, `api/pos-venda` | MÓDULO `atendimento` / `pos-venda` | |
| `api/manutencao` | MÓDULO `orcamento` (`service-intake`) | |
| `api/painel` (mídia de trabalhos) | MÓDULO `portfolio` | |
| `(admin)/admin/*` | NÚCLEO (casca) + MÓDULO (telas) | layout, login, segurança, usuários, empresa, políticas, status, integrações = NÚCLEO; cada tela de domínio pertence ao seu módulo (pedidos→`vendas`, orcamentos→`orcamento`, trabalhos→`portfolio`, pacotes→`pacotes-servico`, importacao/canais→`marketplace`, insights/atencao→`insights`, etc.) |
| `(storefront)/carrinho`, `checkout`, `pedido`, `meus-pedidos`, `minha-conta`, `conta`, `entrar`, `criar-conta`, `esqueci-minha-senha`, `redefinir-senha`, `confirmar-email`, `estatistica` | NÚCLEO / MÓDULO (transacional) | ficam na engine; estilizáveis só por tokens e slots (Fase 7). (misto) `minha-conta/suporte/*` com 13 menções |
| `(storefront)/orcamento` | MÓDULO `orcamento` | |
| `(storefront)/page.tsx` (Home), `c/`, `p/`, `buscar/`, `institucional/` | CLIENTE | vitrine: vai para `(vitrine)` na Fase 7. (misto) Home com 5 menções e SEO de LED |
| `(storefront)/manutencao` | INFINITY-ONLY | página de manutenção de painel de LED |
| `(storefront)/layout.tsx` | CLIENTE | rodapé e cabeçalho com marca |
| `(storefront)/dev` | NÚCLEO | caixa de saída de e-mails, só dev/E2E |

## 5. `src/components/`

| Pasta / arquivo | Classe | Observação |
|---|---|---|
| `admin/*` (casca, `ui`, formulários genéricos, `charts`, `confirm-button`, `toast`, `step-up-field`, `mfa-forms`, login) | NÚCLEO | |
| `admin/portfolio-*`, `maintenance-plans-form`, `ai-panel`, `insight-*`, `attention-*`, `analytics-ui`, `finance-*`, `promotion-wizard`, `product-*`, `refund-entry`, `observed-refunds`, `support-forms`, `search-intel`, `shipping-test` | MÓDULO (o do domínio) | |
| `store/cart`, `store/checkout`, `checkout-pro-box`, `payment-box`, `coupon-box`, `store/account`, `fiscal-notice`, `stats-*`, `track-event`, `safe-img`, `focus-aware`, `guided-form`, `ui.tsx` | NÚCLEO / MÓDULO (transacional) | `components/transacional/` na Fase 7 |
| `store/quote`, `quote-card`, `quote-lookup` | MÓDULO `orcamento` | |
| `store/portfolio-*` | MÓDULO `portfolio` | |
| `store/brand.tsx`, `site-header`, `home-content.ts`, `product-tile`, `tile-model`, `store/catalog`, `store/product`, `search-combobox`, `json-ld`, `whatsapp-*` | CLIENTE | `components/vitrine/` (vai para o tema). `brand.tsx` = símbolo ∞ |
| `store/led-panel-art`, `symptom-art`, `home-demo.ts`, `store/maintenance/*` | INFINITY-ONLY | |
| `auto-refresh*` | NÚCLEO | |

## 6. `src/jobs/`

| Arquivo | Classe |
|---|---|
| `runner.ts`, `entrypoint.ts`, `security-alerts.ts`, `privacy-*` | NÚCLEO |
| `expire-reservations.ts` | MÓDULO `estoque`/`vendas` |
| `poll-payments.ts`, `reconcile-refunds.ts`, `checkout-pro.ts`, `payment-reminders.ts` | MÓDULO `pagamento` |
| `expire-quotes.ts` | MÓDULO `orcamento` |

O `runner.ts` registra todos os jobs à mão; na Fase 3 cada job vem do manifesto do seu módulo.

## 7. `config/` (35 arquivos `.ts`)

| Arquivo | Classe | Observação |
|---|---|---|
| `env.ts`, `roles.ts`, `admin-security.ts`, `admin-actions.ts`, `admin-action-impact.ts`, `security-headers.ts`, `security-alerts.ts`, `privacy-account.ts`, `address.ts` | NÚCLEO | (misto) `security-headers.ts` fixa domínios do Mercado Pago na CSP (Fase 2, item 5) |
| `admin-menu.ts`, `labels.ts` | NÚCLEO (estrutura) + CLIENTE (rótulos) | menu filtrado por módulo ativo (Fase 3); rótulos viram dicionário (Fase 2) |
| `customer-account.ts` | NÚCLEO | (misto) 7 cookies `infinity_*` → `COOKIE_PREFIX` |
| `store.ts` | CLIENTE | (misto) `storeDefaults.name = "Infinity Technology"` |
| `storefront.ts` | CLIENTE | categorias da Home, exemplos de busca, atributos de compatibilidade da Infinity |
| `checkout.ts`, `order-status.ts`, `pricing.ts`, `promotions.ts`, `channels.ts` | MÓDULO `vendas` / `catalogo` | (misto) `channels.ts` traz o Mercado Livre |
| `payments.ts`, `checkout-pro.ts` | MÓDULO `pagamento` | (misto) `checkout-pro.ts`: o valor `refundChannel: "infinity"` é um valor de enum no código, não marca (ver Correções, item 4) |
| `shipping.ts`, `logistics.ts` | MÓDULO `frete` | |
| `returns.ts`, `after-sales.ts` | MÓDULO `pos-venda` | |
| `support.ts` | MÓDULO `atendimento` | |
| `quotes.ts` | MÓDULO `orcamento` | (misto) `MATERIAL_CONDITIONS` é do LED |
| `maintenance.ts`, `maintenance-page.ts`, `maintenance-plans.ts` | INFINITY-ONLY (hoje) | viram **dados** do formulário de serviço (Fase 3, item 5) |
| `portfolio.ts` | MÓDULO `portfolio` | |
| `insights.ts`, `attention.ts`, `ai.ts` | MÓDULO `insights` | |
| `search.ts` | NÚCLEO | |
| `__tests__/` | segue o arquivo testado | `deploy-*.test.ts` testam scripts de deploy da Infinity |

## 8. `prisma/`

| Item | Classe | Observação |
|---|---|---|
| `schema.prisma` | NÚCLEO | tabelas de módulo serão listadas em `entities` de cada manifesto; o schema continua um arquivo só (Prisma exige) |
| `migrations/` (51) | NÚCLEO | só aditivas, SQL à mão (`prisma migrate dev` proibido, R-26). (misto) `20261028200000_privacy_anonymize` cita "Infinity" em texto |
| `seed/seed.ts` | NÚCLEO (misto) | papéis, admin, canais, settings + canal "Site Infinity Technology" e canal Mercado Livre → separar em `seed/core.ts` + `seed/modulos/*` (Fase 3) |
| `seed/catalog.ts` | INFINITY-ONLY | catálogo de LED → `seed/clientes/infinity.ts` |

## 9. `scripts/`

| Pasta | Classe | Observação |
|---|---|---|
| `ops/` | NÚCLEO | prontidão, backup, LGPD, 2FA; (misto) `fiscal-declare*` é do módulo `fiscal`; `risk-register.ts`/`risk-summary.ts` leem o registro de riscos da Infinity |
| `e2e/` | NÚCLEO (harness) + CLIENTE (fixtures) | `reset.sh`, `db-guard.sh`, `run.sh` = núcleo; `prepare-*`, `seed-attention`, `search-scenarios` = fixtures com dados da Infinity |
| `ci/`, `ci-runner/` | NÚCLEO | runner no PC do dono |
| `deploy/` | NÚCLEO (misto) | roteiro de VPS genérico + comandos `infinity-*` (`pagamento.sh`, `nginx-fase.sh`, `aop-certificado.sh`) |
| `local/` | NÚCLEO | demonstração local (base do `pnpm demo`, Fase 7) |
| `dev/` | misto | `apply-migrations.sh`, `check-doc-links.py`, `email-previews.ts` = NÚCLEO; `rollback-*.sql`, `sec01-*`, `*-demo.ts`, `import-spreadsheet-demo.ts` = INFINITY-ONLY (história da Infinity) |

## 10. `tests/`

| Pasta | Classe | Observação |
|---|---|---|
| `db/` (181 arquivos) | segue o módulo testado | os testes `r<NN>-*` e `*-review<N>` são de riscos da Infinity, mas protegem regras do núcleo: **ficam na engine**. Testes "golden" de busca com vocabulário de LED = INFINITY-ONLY |
| `e2e/` (25 specs) | NÚCLEO (fluxos transacionais) + MÓDULO + INFINITY-ONLY | `manutencao.spec.ts` = INFINITY-ONLY; `orcamento-*` = `orcamento`; `stage*`, `r37`, `r38` = núcleo/pagamento com dados da Infinity |
| `regression/`, `scripts/` | NÚCLEO | |
| `fixtures/vendas-2026-09.json` | INFINITY-ONLY | |

## 11. Raiz e documentação

| Item | Classe |
|---|---|
| `Dockerfile`, `docker-compose*.yml`, `.env.example`, `.env.demo.example`, `patches/`, `package.json`, `tsconfig.json`, `vitest.config.ts`, `playwright.config.ts`, `eslint.config.mjs`, `.github/` | NÚCLEO (cada cliente recebe cópia; `docker-compose.prod.yml` ganha nomes únicos por cliente na Fase 9) |
| `CLAUDE.md`, `AGENTS.md`, `.agents/skills/` | depende do inventário (`docs/registro/INVENTARIO_SKILLS.md`) — decisão do dono |
| `PROJECT_CONTEXT.md`, `docs/00..08`, `docs/evidence/` | INFINITY-ONLY (história e operação da Infinity) |
| `docs/engine/`, `docs/registro/` | NÚCLEO (nova documentação da engine) |
| `RELATORIO_ARQUITETURA.md` | registro da Fase 0 (entrada do projeto engine) |

---

## Correções ao relatório (o código contradiz ou completa o §6/§8.1)

1. **`storeDefaults` não está só com placeholders.** O relatório diz (§6, item 18) que `storeDefaults` usa `[CONFIGURAR_*]`; os
   campos de empresa usam, mas `name` é `"Infinity Technology"` (`config/store.ts`). O item 1 do próprio relatório já apontava isso.
2. **Há mais cookies `infinity_*` do que os de `config/customer-account.ts`:** `infinity_cart` (`modules/cart/cart.service.ts`),
   `infinity_sid` (`modules/analytics/collect.ts`), `infinity_stats` (`modules/analytics/stats-choice.ts`), além de
   `infinity_orcamentos` e `infinity_orcamentos_sessao`. O `COOKIE_PREFIX` da Fase 2 precisa cobrir todos.
3. **Nem todo "infinity" no código é marca.** `modules/backup/crypto.ts` usa `"infinity-backup v1"` como contexto da derivação de
   chave e `"infinity-backup-private-key"` como tipo do arquivo de chave; `restore.service.ts` grava `"infinity-backup-restore-receipt"`.
   **Trocar esses textos impede abrir os backups já feitos.** Na Fase 2 eles ficam como estão (identificadores de formato, com
   comentário) e entram como exceção no critério de pronto do `git grep -i infinity`.
4. **`refundChannel: "provider_panel" | "infinity"`** (`config/checkout-pro.ts`) é um valor de enum no código. Renomear exige
   decidir se o valor é persistido em algum lugar; até lá, exceção registrada.
5. **Contagem atualizada:** 460 menções a "infinity" em 137 arquivos de `src`, `config` e `prisma` (o relatório contou 442 em 133,
   no commit `e3a04364`).
6. **Ciclos de import (relatório §4.1 e pergunta 11, "não confirmado"):** confirmados e detalhados em
   `docs/registro/fases/FASE-0.md` §4. Os módulos opcionais `quotes`, `portfolio`, `insights`, `ai` e `attention` participam de
   ciclos; `maintenance-plans`, `marketplace` e `imports` não.
7. **`src/lib/` não é só utilitário:** `portfolio-upload-route.ts` e `fiscal-notice.ts` pertencem a módulos, e
   `customer-session.ts` e `runtime-guard.ts` importam módulos (`quotes`, `orders`, `customers`, `ops`).
