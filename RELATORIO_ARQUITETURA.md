# RELATÓRIO DE ARQUITETURA — Infinity Technology Store

**Objetivo:** avaliar quanto do back-end da loja pode virar um motor reutilizável para vários sites de clientes diferentes (cada um com servidor, banco e front-end próprios).

**Base analisada:** repositório `santosvillalta/Infinity`, branch `origin/main`, commit `e3a04364` (25/10/2026, merge do PR #139). Leitura feita só por commit (`git show`/`git ls-tree`/`git grep` em `origin/main`), sem tocar na pasta de trabalho, sem rodar build, testes, banco ou Docker. Apoio: `graphify-out/GRAPH_REPORT.md` (gerado do mesmo commit), `PROJECT_CONTEXT.md`, `CLAUDE.md`, `AGENTS.md`, `docs/README.md`, `docs/02-arquitetura/CORE_PLATFORM_MAP.md`, `docs/06-riscos-e-bugs/RISK_REGISTER.md`, `docs/07-lancamento/LAUNCH_READINESS.md`, `docs/00-comece-aqui/CURRENT_STATE.md`.

**Convenções deste relatório:** tudo que não pôde ser confirmado no código está marcado como **NÃO CONFIRMADO**, com o que faltou. Nenhum valor de variável de ambiente, senha, chave ou token aparece aqui — só nomes de variáveis.

---

## Resumo executivo (para o dono)

A loja foi construída como um **sistema único (single-tenant)**, mas com disciplina rara: regras de negócio em `src/modules/*`, integrações externas atrás de interfaces (`ports/` + `src/integrations/*`), constantes em `config/`, textos editáveis em `settings` no banco, auditoria em toda mutação, e ~52 mil linhas de teste para ~53 mil linhas de código. Isso faz dela uma base **boa para extrair um motor de e-commerce/serviços**, mas **não** um produto multi-cliente pronto.

Em linguagem simples:

- **Dá para reaproveitar como está (ou quase):** autenticação e papéis do painel, catálogo/produtos/categorias, preços e custos, estoque, carrinho, checkout, pedidos, pagamento (Mercado Pago), frete, estornos e pós-venda, atendimento, notificações por e-mail, armazenamento de arquivos, auditoria, backup cifrado, LGPD (exportar/anonimizar/excluir), SEO técnico, analytics sem dados pessoais, fila de jobs em Postgres. Isso é a maior parte do back-end.
- **Reaproveitável com ajustes:** tudo que tem "Infinity" ou "painel de LED" escrito no código (textos de e-mail, cookies `infinity_*`, categorias da Home, página de manutenção, vocabulário de busca), tudo que supõe Brasil (BRL, CEP, CPF/CNPJ, fuso de São Paulo) e tudo que supõe uma instância só (rate limit em memória, uploads em disco local).
- **Precisa ser refeito para outros nichos:** o módulo de **orçamento + manutenção de painel de LED** (`quotes`, `maintenance-plans`, `portfolio`, `config/maintenance*.ts`) — é bom, mas é a Infinity; o **front-end público** (identidade visual, Home, página de manutenção) deve nascer novo por cliente; e **não existe nenhuma camada de "tenant"/white-label** — cada cliente teria mesmo de ter servidor + banco + deploy próprios, que é exatamente o modelo que você pediu (e o que o código suporta hoje).

O caminho mais curto: **não** transformar em SaaS multi-tenant agora. Tirar o núcleo para um pacote/template ("motor"), mover tudo que é Infinity para configuração ou para "módulos opcionais" (orçamento/manutenção, Mercado Livre, portfólio), e instalar uma cópia por cliente — mesmo Docker Compose, banco separado, `.env` separado, tema separado.

---

## 1. Visão geral e stack

### 1.1 O que o sistema é

E-commerce próprio da Infinity Technology (peças e manutenção de painéis de LED), com painel administrativo completo, orçamentos de manutenção, importação de vendas do Mercado Livre, pós-venda (cancelamento/devolução/estorno), atendimento conversacional, LGPD e backup. Estado declarado em `docs/07-lancamento/LAUNCH_READINESS.md` (24/10/2026): **NÃO PRONTO PARA PRODUÇÃO** por pendências de configuração/homologação (não por falhas de código conhecidas de nível CRITICAL). Existe um servidor de produção em "fase 0" (fechado por senha, pagamento desligado), segundo `CURRENT_STATE.md`.

### 1.2 Stack (versões de `package.json` em `origin/main`)

| Camada | Tecnologia | Versão | Observação |
|---|---|---|---|
| Runtime | Node.js | `>=22.12 <23` (`.nvmrc` = 22) | Dockerfile fixa `22.12.0` |
| Gerenciador | pnpm | `9.15.9` (`packageManager`) | lockfile congelado no Docker |
| Framework full-stack | Next.js (App Router) | `15.5.25` **com patch local** (`patches/next@15.5.25.patch`, bug de hidratação React #35494 / R-21, R-41) | Server Components + Server Actions + Route Handlers |
| UI | React / React DOM | `19.1.0` | |
| Linguagem | TypeScript | `^5` | `tsc --noEmit` no CI |
| Estilo | Tailwind CSS | `^4` (`@tailwindcss/postcss`) | tokens em `src/app/globals.css` (prefixos `--st-*` loja, `--ad-*` painel); utilitários estilo shadcn (`class-variance-authority`, `clsx`, `tailwind-merge`) — **não há a biblioteca shadcn/ui instalada como pacote**; componentes próprios em `src/components/store/ui.tsx` e `src/components/admin/*` |
| Ícones | lucide-react | `^1.47.0` | |
| Banco | PostgreSQL | 16 (`docker-compose*.yml`, `postgresql-client-16` na imagem `tools`) | |
| ORM | Prisma | `6` (`@prisma/client` 6, `prisma` 6, `@prisma/adapter-pg` 6.19.3, driver `pg ^8.23`) | engine "client" + adapter pg; `prisma generate` no `postinstall` |
| Validação | Zod | `^3.24.0` | `config/env.ts` valida o ambiente na inicialização |
| Autenticação | Auth.js (`next-auth`) | `5.0.0-beta.32` (**beta**, risco R-18) | só o painel; clientes têm sessão própria em banco |
| Hash de senha | `@node-rs/argon2` | `^2.2.1` | Argon2id |
| Armazenamento | `@aws-sdk/client-s3` | `^3.1135` | S3/R2 compatível; local em disco por padrão |
| Testes | Vitest `^2.1`, Playwright `1.51.1` | | E2E contra o build de produção |
| Lint | ESLint 9 + `eslint-config-next` | | |

Não há Redis, fila externa, Sentry/OTel, nem framework de API separado. Tudo roda num único processo Next.js + um worker (`src/jobs/runner.ts`) sobre a mesma base.

### 1.3 Como roda

**Local (desenvolvimento):** `docker compose up -d` (Postgres 16) → `pnpm install` → `pnpm db:migrate` / `pnpm db:seed` → `pnpm dev`. Scripts principais: `dev`, `build`, `start`, `lint`, `typecheck`, `test` (Vitest), `test:e2e` (Playwright via `scripts/e2e/run.sh`), `db:*` (migrate/seed/studio/verify), `jobs:run`/`jobs:once` (worker), `ops:*` (prontidão, backup, privacidade, 2FA, auditoria de segurança). Demonstração local isolada: `docker-compose.demo.yml` + `.env.demo.example` + `scripts/local/` (`docs/00-comece-aqui/RODAR_LOCAL.md`).

**Produção:** `Dockerfile` multi-stage (`app` = Next standalone sem fonte, usuário sem privilégio, healthcheck em `/api/health`; `tools` = fonte + deps para migrations, worker, backup e seed, com `pg_dump` 16). `docker-compose.prod.yml` com serviços `db`, `migrate` (roda antes), `app` (porta só em `127.0.0.1:3000`, atrás de proxy HTTPS), `worker` (`pnpm jobs:run`) e `backup` (`ops:backup-offsite --agendado`). Volumes `pgdata`, `uploads` (imagens públicas), `private` (anexos privados). Roteiro de VPS em `docs/07-lancamento/IMPLANTACAO_SERVIDOR.md` e `scripts/deploy/*.sh` (endurecer SO, SSH por chave, Docker, certificado/CSR, proxy, env, Cloudflare IPs, senha de porta, criar admin, atualizar). Infra real citada em docs/memória: domínio `infinityled.com.br`, Hostinger VPS, Cloudflare na frente — **NÃO CONFIRMADO no código** (o Dockerfile diz explicitamente que a imagem é portátil e o provedor não está fixo).

**CI (`.github/workflows/ci.yml`):** três jobs paralelos — `verify-static` (typecheck, lint, Vitest unitário sem banco), `verify-db` (migrations + Vitest `tests/` contra banco `_test` efêmero), `verify-e2e` (build de produção + Playwright suítes `main`, `endereco`, `checkout-pro`) — e um job agregador `verify`. Há também runner local no PC do dono (`scripts/ci-runner/`, `docs/00-comece-aqui/CI_LOCAL.md`).

**Variáveis de ambiente (só nomes; `.env.example`):** `DATABASE_URL`, `AUTH_SECRET`, `AUTH_URL`, `APP_ENCRYPTION_KEY`, `APP_ENV`, `NODE_ENV`, `NEXT_PUBLIC_SITE_URL`, `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD`, `CLIENT_IP_SOURCE`, `TRUSTED_PROXY_HOPS`, `CUSTOMER_LOGIN_IP_LOG`, `CUSTOMER_GOOGLE_SIGNIN`, `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET`, `QUOTE_PUBLIC_ACCESS`, `SEARCH_INDEXING`, `PRIVACY_RETENTION`, `UPLOAD_DIR`, `PRIVATE_UPLOAD_DIR`, `S3_ENDPOINT`, `S3_BUCKET`, `S3_ACCESS_KEY`, `S3_SECRET_KEY`, `S3_PUBLIC_URL`, `EMAIL_TRANSPORT`, `EMAIL_FROM`, `RESEND_API_KEY`, `PAYMENT_REMINDER_EMAIL`, `MP_PUBLIC_KEY`, `MP_ACCESS_TOKEN`, `MP_WEBHOOK_SECRET`, `MP_EXPECTED_ACCOUNT_ID`, `MP_EXPECTED_ENVIRONMENT`, `MP_HOMOLOGATED_AT`, `CHECKOUT_PRO_ENABLED`, `CHECKOUT_PRO_GATEWAY_MODE`, `PAYMENT_DIRECT_CHARGE_ENABLED`, `PAYMENT_GATEWAY_TIMEOUT_MS`, `ME_CLIENT_ID`, `ME_CLIENT_SECRET`, `ME_SANDBOX`, `ML_CLIENT_ID`, `ML_CLIENT_SECRET`, `ADDRESS_LOOKUP_PROVIDER`, `AI_PROVIDER`, `AI_MODEL`, `ANTHROPIC_API_KEY`, `ALERTS_CONFIGURED_AT`, `FISCAL_MANUAL_INVOICE_DECLARED_AT`/`_BY`, `BACKUP_TARGET`, `BACKUP_DIR_PATH`, `BACKUP_S3_*` (ENDPOINT, BUCKET, REGION, ACCESS_KEY, SECRET_KEY), `BACKUP_GDRIVE_*` (CLIENT_ID, CLIENT_SECRET, REFRESH_TOKEN, FOLDER_ID), `BACKUP_PUBLIC_KEY`, `BACKUP_HOUR`, `BACKUP_RETENTION`, `BACKUP_KEEP_DAILY/WEEKLY/MONTHLY`, `BACKUP_MIN_FREE_MB`, `BACKUP_RESTORE_PROVEN_AT`, `BACKUP_PROTECTION_DECLARED_AT/_BY`, `BACKUP_LIFECYCLE_DECLARED_AT/_BY`. Modos de teste em `config/env.ts`: `LOGISTICS_PROVIDER_MODE`, `PAYMENT_GATEWAY_MODE`, `GOOGLE_OAUTH_MODE` (`real`|`fixture`).

**Serviços externos:** Mercado Pago (pagamento: Checkout Pro e cobrança direta PIX/boleto/cartão), Melhor Envio (frete), Resend (e-mail), S3/R2 (imagens), Google OAuth (login do cliente, desligado por padrão), ViaCEP (endereço), Mercado Livre (canal, só leitura), Anthropic (IA de insights, `AI_PROVIDER=none` por padrão), destinos de backup S3/Google Drive. Memória do projeto cita decisão de usar Gemini para a IA — **NÃO CONFIRMADO no código** (`config/env.ts` só aceita `none`|`anthropic`; único adapter em `src/integrations/ai/anthropic/`).

### 1.4 Árvore de pastas (até dois níveis)

```
infinity-store/
├── .agents/            skills e regras do Codex (revisor read-only)
├── .github/            CI (ci.yml), action de setup, template de PR
├── config/             constantes de negócio e mapeamento de env (34 arquivos .ts + 28 testes)
│   └── __tests__/      testes das configs (menu, papéis, env, compose, deploy)
├── docs/               170 arquivos .md
│   ├── 00-comece-aqui/ START_HERE, CURRENT_STATE, NEXT_STEPS, RODAR_LOCAL, CI_LOCAL
│   ├── 01-negocio-e-dados/  reconciliação das planilhas, dados pendentes, princípios de UX
│   ├── 02-arquitetura/ arquitetura, modelo de dados, CORE_PLATFORM_MAP, banco, seed
│   ├── 03-funcionalidades/  um doc por funcionalidade (admin, carrinho, loja, UX)
│   ├── 04-pagamentos/  Checkout Pro, homologação, riscos de pagamento
│   ├── 05-seguranca/   2FA, LGPD, baseline, threat model, políticas
│   ├── 06-riscos-e-bugs/  RISK_REGISTER, BUG_TRIAGE, reservas de ID
│   ├── 07-lancamento/  prontidão, rollout, implantação VPS, manual do dono, emergência
│   ├── 08-historico/   handoffs por etapa e da coordenação
│   └── evidence/       logs antes/depois e ensaios de rollback por PR
├── patches/            patch do Next 15.5.25 (bug de hidratação)
├── prisma/
│   ├── migrations/     50 migrations SQL (init + domain_rules + incrementais)
│   └── seed/           seed idempotente (papéis, admin, canais, settings, catálogo)
├── public/             (vazia no git; criada no build)
├── scripts/
│   ├── ci/, ci-runner/ CI e runner local
│   ├── deploy/         14 scripts de VPS (endurecer, SSH, Docker, proxy, env, atualizar)
│   ├── dev/            27 utilitários de desenvolvimento (migrations por psql etc.)
│   ├── e2e/            reset/prepare do banco _test e fixtures do E2E
│   ├── local/          demonstração local em Docker
│   └── ops/            34 comandos de operação (prontidão, backup, privacidade, 2FA)
├── src/
│   ├── app/            rotas Next: (storefront), (admin)/admin, api, uploads, sitemap, robots
│   ├── components/     store/ (90 arquivos) e admin/ (62) — UI sem acesso a Prisma
│   ├── integrations/   adapters externos por tipo/provedor (payments, shipping, email, storage, marketplace, address, identity, ai, backup)
│   ├── jobs/           worker e tarefas (fila em Postgres)
│   ├── lib/            utilitários transversais (db, auth, money, dates, crypto, rate-limit, errors)
│   ├── modules/        44 módulos de domínio (service/repo/schema/ports)
│   ├── middleware.ts   proteção de /admin/* (sessão + permissão da rota)
│   └── instrumentation.ts
├── tests/
│   ├── db/             184 arquivos (integração contra Postgres real)
│   ├── e2e/            26 specs Playwright
│   ├── regression/, scripts/, fixtures/
├── Dockerfile, docker-compose.yml, docker-compose.prod.yml, docker-compose.demo.yml
├── PROJECT_CONTEXT.md, CLAUDE.md, AGENTS.md, README.md, SECURITY.md
└── package.json, pnpm-lock.yaml, tsconfig.json, vitest.config.ts, playwright.config.ts
```

---

## 2. Banco de dados

### 2.1 Números

- `prisma/schema.prisma`: **95 models**, **35 enums**, 2.362 linhas, documentado inline.
- **50 migrations** em `prisma/migrations/` (de `20260917180000_init` a `20261030090000_support_product_link`). A `20260917180001_domain_rules` e `20260917180002_inventory_rules` trazem regras em SQL puro: **6 views** (`v_sale_lines`, `v_sale_lines_profit`, `v_weekly_kpis`, `v_orders_summary`, `v_products_without_cost`, `v_low_stock`), **13 funções** e **9 triggers** (histórico de preço, imutabilidade de movimentos, guardas de estorno etc.), índices parciais e trigram para busca.
- Dinheiro em **centavos inteiros**, datas em UTC, exibição `America/Sao_Paulo`.

### 2.2 Migrations e seed

- **Migrations:** Prisma Migrate (`pnpm db:migrate` = `prisma migrate deploy`, o mesmo comando em dev, CI, E2E e produção; serviço `migrate` do compose roda antes do app). Há `db:verify` (`prisma migrate diff`) e **drift conhecido e documentado** (R-26, `docs/02-arquitetura/banco.md`): parte das regras só existe em SQL (views, triggers, índices DESC/trigram, 5 FKs), então `prisma migrate dev` **não** pode ser usado para "corrigir" — migrations novas são SQL escrito à mão. Para quem for reaproveitar: isso exige disciplina (não regenerar do schema).
- **Seed** (`prisma/seed/seed.ts` + `catalog.ts`): idempotente (upsert por chave natural), nunca semeia estoque físico, não sobrescreve preço/custo editados. Cria papéis/permissões (de `config/roles.ts`), admin (de `SEED_ADMIN_EMAIL`/`SEED_ADMIN_PASSWORD`, com senha forte obrigatória em produção), canais `site` e `mercado_livre`, ~27 settings com placeholders `[CONFIGURAR_*]`, e o **catálogo da Infinity** (15 categorias de LED, marcas Novastar/DH, atributos pitch/ambiente/tensão/compatibilidade, 14 produtos, ofertas em packs, aliases do ML, custos, anúncios).

### 2.3 Entidades por domínio (campos principais e relações)

Legenda: **G** = genérico (qualquer comércio/serviço) · **GB** = genérico mas com suposição Brasil · **E** = específico de e-commerce com variação por pack · **I** = específico da Infinity/LED.

**Equipe, acesso e segurança do painel (G)**
| Model | Campos principais | Relações |
|---|---|---|
| `User` | email, passwordHash, isActive, mustChangePassword, totp* (2FA), mfaFailedCount/LockedUntil | roles, adminSessions, adminDevices, adminRecoveryCodes, adminLoginChallenges |
| `Role`, `Permission`, `RolePermission`, `UserRole` | code, name | RBAC (22 permissões, 4 papéis — `config/roles.ts`) |
| `AdminSession` | ticketHash, mfa, expiresAt, stepUpAt, revokedAt, ip, deviceLabel | user, device |
| `AdminLoginChallenge`, `AdminDevice`, `AdminRecoveryCode` | tokenHash/codeHash, expiresAt, usedAt | user |
| `AuditLog` | actorType, actorId, action, entityType, entityId, before, after, ip, userAgent | — (toda mutação relevante) |

**Clientes e conta (GB — `document`/`documentType` CPF/CNPJ, `zip` CEP)**
| Model | Campos principais | Relações |
|---|---|---|
| `Customer` | email, passwordHash, name, phone, document, companyName, isGuest, emailVerifiedAt, pendingSignup*, deletedAt | addresses, consents, carts, orders, quotes, sessions, supportCases, privacyRequests… |
| `Address` | recipient, zip, street, number, complement, district, city, state, isDefault | customer |
| `Consent` | kind, version, acceptedAt, ip | customer |
| `CustomerSession` | tokenHash, expiresAt, lastSeenAt, revokedAt | customer |
| `CustomerAccessCode`, `AccessCodeFailure`, `AccessCodeVerifyMark`, `QuoteViewerSession` | codeHash, purpose, attempts, expiresAt | order, quote |
| `CustomerLoginEvent`, `AccountDeletionRequest`, `CustomerEmailChange` | ip/method; executeAfter, cancelTokenHash; newEmail, revertTokenHash | customer |

**Catálogo (G, com E em ofertas/packs)**
| Model | Campos principais | Relações |
|---|---|---|
| `Category` | parentId, name, slug, description, imageUrl, sortOrder, isActive, seo* | parent/children, products |
| `Brand` | name, slug, logoUrl, isActive, needsReview | products |
| `Product` | kind (simple/bundle), sku, gtin, name, slug, descriptionHtml, technicalHtml, baseUnit, status, saleMode, peso/dimensões, leadTimeDays, warrantyText, stockMin, allowBackorder, bundleStockMode, seo*, canonicalUrl, stockOnHandCached/ReservedCached | category, brand, images, attributes, offers, costs, channelPrices, movements… |
| `ProductImage` | url, alt, sortOrder, isPrimary | product |
| `Attribute`, `ProductAttributeValue` | name, slug, type, unit, isFilterable; valueText/valueNumber | product |
| `ProductOffer` (**E**) | label, packQty, minQty, qtyStep, isDefault | product, channelPrices, cartItems, orderItems |
| `BundleItem` | bundleProductId, componentProductId, quantity (BOM) | product |
| `ProductAlias` (**I/ML**) | alias, source, status, candidateProductIds | product, offer |
| `SearchAlias` | term, termNormalized, kind, targetType, isActive, source | product, category |

**Preço, custo e promoções (G)**
| Model | Campos principais | Relações |
|---|---|---|
| `ProductCost` | unitCostCents, validFrom, validTo, source | product, import |
| `ChannelPrice`, `PriceTier` | regularPriceCents, promoPriceCents (+janela), wholesalePriceCents/MinQty; minQty/unitPriceCents | channel, product, offer |
| `PriceHistory` | field, oldCents, newCents, reason, bulkOperationId (trigger) | product, offer, channel |
| `Promotion`, `PromotionItem`, `CommercialEvent` | type, value, startsAt/endsAt, scope, publishedAt, version; kind, prepDays | category, products, createdBy |
| `Coupon`, `CouponRedemption` | code, type, value, minSubtotalCents, maxUses(PerCustomer) | order, customer |

**Estoque (G)**
| Model | Campos principais | Relações |
|---|---|---|
| `InventoryMovement` | type, quantity, referenceType/Id, note (imutável por trigger) | product, import |
| `StockReservation` | quantity, status, expiresAt | product, order, customer |

**Carrinho, pedido e checkout (G; `shippingAddress` snapshot com CEP = GB)**
| Model | Campos principais | Relações |
|---|---|---|
| `Cart`, `CartItem` | sessionToken, couponCode, shippingZip, selectedShipping, expiresAt; quantity | customer, product, offer |
| `Order` | number, status, subtotal/discount/shipping/tax/totalCents, couponCode, customerSnapshot, shippingAddress, shippingSelected, idempotencyKey, source, placedWithoutAccount, quoteId, notes*, placedAt/paidAt/shippedAt/deliveredAt/cancelledAt, settledPaymentId | channel, customer, items, payments, shipments, reservations, documents, afterSales, refunds, supportCases, checkoutSessions |
| `OrderItem` | snapshots (sku, name, offerLabel, packQty), quantity, baseUnits, unitPriceCents, discountCents, totalCents, unitCostSnapshotCents, priceSource | order, product, offer, promotion |
| `OrderDocument` | kind, title, number, storageKey, source, issuedAt | order |

**Pagamento (G; adapter atual = Mercado Pago)**
| Model | Campos principais | Relações |
|---|---|---|
| `Payment` | gateway, method, status, amountCents, installments, externalId, gatewayFeeCents, netCents, pix*/boleto*/card*, creationStatus, attemptKey, externalReference, reconcile* (tentativas/backoff), refundEffects* | order, transactions, refunds, exceptions, checkoutSession |
| `PaymentTransaction` | kind, externalEventId, statusBefore/After, amountCents, raw | payment |
| `CheckoutSession`, `CheckoutChargeObservation` | state, methods, preferenceId, checkoutUrl, expectedEnvironment/AccountId, observedCollectorId/LiveMode, envCheck, reconcile*/discovery*; verdict, providerStatus, dispute* | order, payment |
| `PaymentException` | kind, status, detail, resolution | order, payment |
| `PaymentRefund` | amountCents, status, mode, reason, idempotencyKey, providerRefundId, reconcile*, effectsAppliedAt, legacy* | payment, order, afterSalesRequest, returnCase |
| `ProviderRefundObservation`, `PaymentProviderConfirmation` | providerRefundId/externalId, status, amountCents, via | payment |
| `WebhookInbox` | provider, externalId, headers, body, signatureValid, processedAt | — |

**Frete, expedição e devolução (G/GB)**
| Model | Campos principais | Relações |
|---|---|---|
| `ShippingMethod`, `ShippingRule` | provider, serviceCode, config; type, conditions, effect, priority | — |
| `Shipment`, `ShipmentTrackingEvent` | provider, trackingCode, labelUrl, costCents (interno), status, tracking* | order, returnShipment |
| `AfterSalesRequest`, `AfterSalesAttachment` | type, status, reason, details, version | order, customer, returnCase, refunds |
| `ReturnCase`, `ReturnItem`, `ReturnItemDecision`, `ReturnShipment` | status, authorizedBy/At, receivedBy/At; quantityExpected/Received, condition; kind, inventoryMovementId; labelStorageKey | order, orderItem, movement |

**Orçamento e manutenção (I — fluxo de manutenção de painel de LED; o `Quote` genérico é G)**
| Model | Campos principais | Relações |
|---|---|---|
| `Quote` | number, name, email, phone, company, document, zip, message, status, source, kind, discount/shipping/totalCents, acceptedSnapshot, validUntil, adminNotes, sentAt | customer, items, convertedOrder, issues, maintenance, attachments, accessCodes |
| `QuoteItem` | description, quantity, unitPriceCents, totalCents | product, offer |
| `QuoteIssue` (**I**) | issueCode, groupCode (sintomas de `config/maintenance.ts`) | quote |
| `QuoteMaintenance` (**I**) | panelModel, brand, pitch, environment, affectedModules | quote |
| `QuoteAttachment` | kind, storageKey, contentType, sizeBytes | quote |
| `PortfolioCase`, `PortfolioMedia` (**I**) | slug, panelType, kind, problem, solution, status; phase, storageKey, posterKey, dimensões, durationMs | — |

**Canais e marketplace (I/BR — Mercado Livre)**
| Model | Campos principais | Relações |
|---|---|---|
| `SalesChannel`, `ChannelFeeRule` | code, adapter, config, syncPrice/StockEnabled; feePercent, feeFixedCents | prices, listings, orders |
| `MarketplaceListing` | externalId, externalSku/Title/Price/Stock/Status, skuMismatch, stockPolicy, raw | channel, product, offer |
| `ChannelOrder`, `ChannelOrderItem` | externalOrderId, buyerSnapshot, grossCents, importedFrom; marketplaceFeeCents, shippingCostCents (pode ser negativo), unitCostSnapshotCents | channel, import, product |
| `Import`, `ImportRow` | kind, fileName, mapping, status, summary, appliedAt, rolledBackAt; rowNumber, status, problem, suggestion | costs, movements, channelOrders |

**Atendimento e notificações (G)**
| Model | Campos principais | Relações |
|---|---|---|
| `SupportCase`, `SupportMessage`, `SupportAttachment` | number, category, subject, status, priority, origin, intent, waitingSince, priorityOverride*, assignedToId; authorType, visibility, body, systemCode | customer, order, afterSales, returnCase, quote, product, user |
| `NotificationDelivery` | eventKey, channel, template, status, attempts, nextAttemptAt (outbox) | — |

**Privacidade / LGPD (G)**
| Model | Campos principais | Relações |
|---|---|---|
| `PrivacyRequest` | number, kind, channel, subjectRef/Mask, status, receivedAt, dueAt, doneAt | customer, createdBy |
| `PrivacyTombstone`, `PrivacyRestoreMark`, `CouponSubjectMark` | anonEmail, subjectRef, quoteIds, orderIds, fileKeys, filesPending; listSha256; subjectHash | — |

**Plataforma (G)**
| Model | Campos principais | Relações |
|---|---|---|
| `Setting` | key, value (JSON), type, group, label, isSecret | — (configuração editável no painel) |
| `Integration` | provider, kind, isEnabled, configEncrypted (AES-256-GCM), status, lastError | — |
| `Job` | type, payload, status, attempts, runAt, lockedAt | — (fila em Postgres) |
| `AnalyticsEvent` | eventId, type, origin, sessionId (pseudônimo), productId, orderId, device, isBot, meta | — |
| `AiInterpretation`, `AttentionItem`, `AttentionEvent` | contextHash, insightType, provider, model, output; family, state, signalTypes, priority | product |

### 2.4 Genérico × específico — resumo

- **Genéricas (reaproveitáveis em qualquer loja/serviço):** ~75 das 95 tabelas — equipe/RBAC/sessões, cliente/endereço/consentimento, catálogo base, preço/custo/promoção/cupom, estoque, carrinho/pedido, pagamento/estorno, frete/expedição/devolução, atendimento, notificações, LGPD, settings, auditoria, jobs, analytics.
- **E-commerce com "pack" (ProductOffer.packQty, OrderItem.baseUnits):** modelo de venda por embalagem/unidade base. Útil para qualquer loja de itens físicos; para serviços (clínica, advocacia) é peso morto, mas não impede (uma oferta `packQty=1`).
- **Específicas da Infinity/LED:** `QuoteIssue`, `QuoteMaintenance`, `PortfolioCase/Media`, `ProductAlias` (aliases do ML), `MarketplaceListing`, `ChannelOrder*`, `Import*` (formato das planilhas da Infinity), e o **conteúdo** do seed (categorias, atributos pitch/ambiente, produtos).
- **Brasil fixo:** CEP (`zip`), CPF/CNPJ (`document`), BRL, fuso São Paulo; não há coluna de moeda/país por registro.
- **Single-tenant:** nenhuma tabela tem `tenant_id`; `Setting` e a sequência de `Order.number` são globais (confirmado em `CORE_PLATFORM_MAP.md` e no schema).

---

## 3. Back-end e API

### 3.1 Como o front consome o back

**Acoplado no mesmo processo Next.js:** páginas são **Server Components** que chamam services diretamente; mutações são **Server Actions** (42 arquivos `"use server"`, ~175 funções `*Action` exportadas em `src/app/**/actions.ts`); **Route Handlers** (`route.ts`) só para webhooks, downloads de arquivos privados, OAuth, sugestões de busca, analytics, sitemap/robots e uploads grandes. **Não existe API REST/GraphQL pública documentada para um front separado** — este é o ponto mais importante para o cenário "front-end próprio por cliente": o back hoje só é consumível de dentro do Next.js. A UI respeita a regra "componente nunca chama Prisma nem integração" (leitura pública via `*.public-repo.ts`/services).

### 3.2 Rotas HTTP (Route Handlers)

| Domínio | Rota | Método | Função |
|---|---|---|---|
| Saúde | `/api/health` | GET | healthcheck (usado pelo Docker) |
| Auth painel | `/api/auth/[...nextauth]` | GET/POST | Auth.js (credenciais + sessão no servidor) |
| Pagamento | `/api/webhooks/mercadopago` | POST | webhook com HMAC `x-signature` obrigatório; grava `webhook_inbox`; status relido no gateway |
| Pagamento | `/pedido/[id]/retorno-mp` | GET | retorno do Checkout Pro |
| Busca | `/api/busca/sugestoes` | GET | autocomplete |
| Analytics | `/api/analytics` | POST | eventos pseudônimos (GPC respeitado) |
| Atendimento | `/api/suporte`, `/api/pos-venda/fotos`, `/api/manutencao` | POST | envio com anexos (fora do limite de 1 MB das Server Actions); checagem de Origin |
| Portfólio | `/api/painel/trabalhos/[id]/midia` | POST | upload de mídia (painel) |
| Arquivos privados | `/minha-conta/anexos/[id]`, `/minha-conta/documentos/[id]`, `/minha-conta/suporte/anexos/[id]`, `/minha-conta/devolucoes/etiqueta/[id]`, `/pedido/[id]/devolucao/etiqueta/[sid]`, `/admin/*/anexos|arquivos|midia/[id]` | GET | download autorizado (dono do recurso ou permissão) |
| Conversa | `/orcamento/conversa`, `/pedido/[id]/conversa` | POST | mensagens do cliente sem conta |
| Login Google | `/entrar/google`, `/entrar/google/retorno` | GET | OAuth PKCE (desligado por padrão) |
| Uploads públicos | `/uploads/[...path]` | GET | imagens locais |
| SEO | `/sitemap.xml`, `/robots.txt` | GET | dinâmicos; `noindex` enquanto o domínio é placeholder |
| Dev | `/dev/caixa-de-saida/*` | GET | caixa de saída de e-mails (só dev/E2E) |

### 3.3 Server Actions e services por domínio

| Domínio | Onde (actions → service) | Principais funções |
|---|---|---|
| **Catálogo público** | `(storefront)/c`, `p/[slug]/actions.ts` → `catalog.service`, `products.public-repo`, `search.service` | listar categoria/produto, busca com ranking trigram + aliases, dúvida sobre produto, avaliações |
| **Carrinho** | `carrinho/actions.ts` → `cart.service` | adicionar/alterar/remover, cupom (com teto de tentativas R-149), mesclagem visitante→logado; recálculo total no servidor |
| **Checkout** | `checkout/actions.ts`, `address-actions.ts` → `checkout.service`, `shipping.service`, `address.service` | `getCheckoutSummary`, `getCheckoutReview`, `placeOrder` (transação única, idempotência, reserva de estoque), `placeOrderFromQuote` |
| **Pagamento** | `pedido/[id]/actions.ts` → `payments.service`, `checkout-sessions.service`, `refunds.service` | `payOrder`/`payOrderAs`, `applyPaymentStatus` (único caminho de transição), `handleWebhook`, `pollPendingPayments`, `refundPayment`, `cancelOrderPayment`; Checkout Pro (sessão, observação de cobranças, disputa) |
| **Pedidos (painel)** | `admin/pedidos/actions.ts` → `orders.service` | `listOrders`, `getOrder`, `changeOrderStatus` (só `preparing→shipped→delivered`), `registerShipment`, `cancelOrder`, `refundOrder`, `setInternalNote`, bloqueios de expedição |
| **Pedidos (cliente)** | `meus-pedidos/actions.ts`, `minha-conta/pedidos/*` → `orders.service`, `customer-account.service`, `order-access.ts` | consulta por número + e-mail/código, acompanhamento, desistência a caminho (R-103) |
| **Frete** | `admin/frete/actions.ts` → `shipping.service`, `logistics.registry` | cotação (Melhor Envio → tabela interna → retirada), `resolveSelectedOption` recota no servidor; origem, retirada, tabela própria, frete grátis acima de X |
| **Orçamento** | `orcamento/actions.ts`, `admin/orcamentos/actions.ts` → `quotes.service`, `maintenance.service` | `requestQuote` (público, com limites), itens/preço negociado/validade, estados `new_→in_progress→sent→accepted|rejected|expired→converted`, acesso por código no e-mail (SEC-01) |
| **Pós-venda / devolução** | `admin/pos-venda/actions.ts`, `minha-conta/*` → `after-sales.service`, `returns.service`, `deliveries.service` | solicitação, autorização, recebimento, decisão por item (estoque), etiqueta, estorno vinculado |
| **Atendimento** | `admin/atendimento/actions.ts`, `minha-conta/suporte/*` → `support.service` | fila, responder, nota interna, atribuir, prioridade, escalar, resolver/reabrir, "Falar com o cliente" iniciado pela loja, liberar códigos |
| **Produtos/categorias/marcas** | `admin/produtos|categorias|marcas/actions.ts` → `products.service`, `categories.service`, `brands.service`, `storage.service` | CRUD, ofertas, aliases, BOM, imagens (sanitizadas), publicação com bloqueios (texto provisório), importação por planilha (`catalog-import.service`) |
| **Preços/custos/promoções** | `admin/precos|custos|promocoes/actions.ts` → `pricing.service`, `costs.service`, `promotions.service`, `coupons.service` | `resolveUnitPrice` (precedência promotion > tier > wholesale > promo_price > regular), custo versionado, central de promoções, cupons |
| **Estoque** | `admin/estoque/actions.ts` → `inventory.service` | `reserve`/`consume`/`release`, movimentos imutáveis, inventário, kit com reserva das peças (R-135) |
| **Financeiro** | `admin/financeiro`, `canais`, `indicadores` → `finance.service` | lê só as views; KPIs, séries, comparação de canais, margens; imposto de `settings.finance.tax_rate` |
| **Importação ML** | `admin/importacao/actions.ts` → `imports.service`, `marketplace.service` | CSV/API → prévia → aplicar → rollback; só leitura no ML |
| **Empresa/políticas/pacotes** | `admin/empresa|politicas|pacotes/actions.ts` → `store-settings.service`, `settings.service`, `maintenance-plans.service` | dados da empresa, WhatsApp, políticas HTML, pacotes de manutenção preventiva |
| **Usuários/segurança** | `admin/usuarios|seguranca|trocar-senha/actions.ts` → `users.service`, `auth.service`, `admin-mfa.service`, `admin-sessions.service` | papéis, ativar/desativar, 2FA TOTP, códigos de recuperação, sessões, "encerrar todas" |
| **Privacidade** | `admin/privacidade/actions.ts`, `minha-conta/privacidade/*` → `privacy-*.service` | exportar, anonimizar, excluir com carência, retenção por prazo, registro de pedidos do titular |
| **Conta do cliente** | `entrar|criar-conta|esqueci-minha-senha|minha-conta/*` → `customer-auth.service`, `customer-oauth.service`, `customer-account.service` | senha Argon2id, códigos por e-mail, sessão em banco (cookie `infinity_conta`), Google opcional, sem oráculo de cadastro (R-99) |
| **Trabalhos (portfólio)** | `admin/trabalhos/actions.ts` → `portfolio.service` | casos antes/depois com fotos e vídeos validados por conteúdo |
| **Analytics/insights/atenção** | `estatistica/actions.ts`, `admin/insights|atencao/actions.ts` → `analytics.service`, `insights`, `attention.service`, `ai` | funil, comparação de produtos, leituras automáticas, IA opcional |

### 3.4 Jobs (worker `src/jobs/runner.ts`)

`expire-reservations`, `poll-payments`, `expire-quotes`, `reconcile-refunds`, `checkout-pro` (descoberta/reconciliação de cobranças), `payment-reminders`, `security-alerts`, `privacy-retention`, `privacy-deletions`, mais `purgeOldEvents` (analytics), `observeAttention`, `syncPendingTracking`, `retryDeliveries` (outbox de e-mail do atendimento), `purgeAccessCodeFailures`. Fila e locks em Postgres (`jobs`), sem Redis.

### 3.5 Autenticação e autorização do painel

- **Camada 1 — `src/middleware.ts`** (`matcher: /admin/:path*`, runtime Node): exige sessão Auth.js **e** sessão no servidor (`admin_sessions`: prazo 8 h, 30 min parada, revogável) **e** a permissão da rota (`config/admin-menu.ts: routePermissions`). Permissões lidas do **banco** a cada requisição (não do JWT).
- **Camada 2 — services:** `requirePermission(user, "x.y")` em **220 chamadas** em `src/modules` (god node do grafo, 287 arestas). Esconder item do menu não substitui autorização.
- **RBAC:** 22 permissões (`products.*`, `inventory.write`, `costs.*`, `orders.*`, `customers.*`, `quotes.write`, `finance.read`, `settings.write`, `users.write`, `integrations.write`, `audit.read`, `attention.write`, `refunds.execute`, `support.*`, `privacy.manage`, `portfolio.write`) e 4 papéis (`admin`, `financeiro`, `estoque`, `atendimento`).
- **2FA TOTP** obrigatório para quem tem ação crítica, códigos de recuperação, dispositivos conhecidos, **step-up** (reautenticação) nas ações sensíveis (`config/admin-actions.ts`, `config/admin-security.ts`), troca de senha obrigatória, limite de login por conta (e por IP só com `CLIENT_IP_SOURCE` confiável — R-01).
- **Clientes** não usam Auth.js: sessão própria em `customer_sessions` (cookie httpOnly), códigos de 6 dígitos por e-mail com teto de tentativas (R-88), acesso a pedido sem conta por cookie `infinity_orders` ou e-mail (R-71/R-87).

---

## 4. Módulos e integrações

### 4.1 Módulos de domínio (`src/modules`, 44 pastas)

Padrão: `*.service.ts` (regras), `*.repo.ts`/`*.public-repo.ts` (dados; público com `select` explícito), `*.schema.ts`/`*-input.ts` (Zod), `ports/` (interfaces para o mundo externo), `__tests__/`. Classificação (minha, cruzada com `CORE_PLATFORM_MAP.md`):

| Grupo | Módulos | Isolamento | Nota |
|---|---|---|---|
| Núcleo de venda | `catalog`, `products`, `categories`, `brands`, `pricing`, `costs`, `promotions`, `coupons`, `inventory`, `cart`, `checkout`, `orders`, `payments` (inclui `refunds`, `checkout-sessions`), `shipping` (inclui `tracking`), `returns`, `after-sales` | **Alto**: dependem só de `lib/db`, `config/*`, `settings` e ports | `checkout`/`cart` conhecem `packQty`/`baseUnits` (12 e 9 ocorrências) — acoplamento ao modelo de packs, não à Infinity |
| Pessoas e acesso | `auth`, `users`, `customers`, `audit`, `privacy`, `security-alerts` | **Alto** | textos de e-mail em `notifications` dizem "Infinity" |
| Comunicação | `notifications`, `support` | **Médio** | `notifications.service.ts` tem 38 ocorrências de "Infinity" em assuntos/corpos; layout (`email-layout.ts`) já recebe marca por `buildBrand({name, whatsapp, email})` e `store.name` de `settings` |
| Plataforma | `settings`, `store-settings`, `storage`, `ops` (prontidão com ~49 checagens), `backup`, `seo`, `analytics`, `search`, `address`, `finance`, `fiscal` | **Alto/Médio** | `search` tem vocabulário/aliases de LED nos testes e seed; `fiscal` = só a declaração de NF à mão (sem emissor) |
| Específicos Infinity | `quotes` (orçamento + `maintenance.service`), `maintenance-plans`, `portfolio`, `marketplace` (Mercado Livre), `imports` (planilhas da Infinity) | **Médio** | bem isolados em pastas, mas o conteúdo é o negócio da Infinity |
| Experimentais | `insights`, `attention`, `ai` | Isolados | `AI_PROVIDER=none` por padrão |

Acoplamentos internos observados pelo grafo: `Db` (332 arestas), `requirePermission` (287), `audit()` (265), `NotFoundError`/`ValidationError` (`src/lib/errors.ts`), `runAdminAction` (`src/lib/admin-action.ts`, 158) — ou seja, a dependência comum é uma camada fina de utilitários, não um "deus-serviço". Ciclos de import: o `GRAPH_REPORT.md` lista uma seção "Import Cycles" — **NÃO CONFIRMADO o detalhe** (não li a seção inteira).

### 4.2 Integrações externas (`src/integrations`) — todas atrás de ports

| Tipo | Port (`src/modules/*/ports`) | Adapters | Isolamento |
|---|---|---|---|
| Pagamento | `PaymentGateway` (`isConfigured`, `createPayment`, `getPayment`, `findPaymentsByReference`, `refund`, `listRefunds`, `cancel`, `verifyWebhook`), `CheckoutProGateway` | `mercadopago-gateway.ts`, `mercadopago-checkout-pro.ts`, `fixture/*` | **Isolado**; porém a **CSP** (`config/security-headers.ts`) e a **Permissions-Policy** fixam domínios `*.mercadopago.com`; `config/payments.ts` lista só `mercadopago`; webhook em rota com nome do provedor |
| Frete | `ShippingProvider` (`isConfigured`, `quote`), `LogisticsProvider` (etiqueta/rastreio) | `melhorenvio-*`, `internal-table-provider`, `pickup-provider`, `fixture` | **Isolado**; `logistics.registry.ts` escolhe por `config/shipping.ts` |
| E-mail | `EmailSender` (`isConfigured`, `send`) | `resend-sender`, `console-sender`, `outbox-sender` | **Isolado**; Resend sem timeout (R-12 residual) |
| Armazenamento | `FileStorage` (`put`, `delete`), `PrivateFileStorage` | `local-storage`, `local-private-storage`, `s3-storage` | **Isolado**; privado só local (S3 privado não exercitado — `CORE_PLATFORM_MAP`) |
| Identidade | `IdentityProvider` (`authorizationUrl`, `exchangeCode`) | `google-identity`, `fixture` | Isolado |
| Endereço | `AddressLookupProvider` | `viacep-provider`, `fixture` | Isolado, mas o conceito "CEP" permeia schema e UI |
| Marketplace | `SalesChannelReader` (só leitura) | `mercadolivre-channel` | Isolado |
| IA | `AiInsightProvider` | `anthropic-provider` | Isolado, opcional |
| Backup | `BackupDestination`, `DbDumper` | `s3`, `gdrive`, `dir`, `pg-cli-dumper` | Isolado |
| **WhatsApp** | — | — | **Não é integração**: só links `wa.me` montados a partir de `settings.store.whatsapp_number` (componentes `whatsapp-fab.tsx`, `whatsapp-choice.tsx`, botão no painel). Não há API do WhatsApp |
| **Nota fiscal** | — | — | Não existe emissor; só a declaração "NF à mão" (`modules/fiscal`), por decisão do dono (R-39) |

### 4.3 Onde ficam as configurações do negócio

Três camadas, bem separadas:

1. **`.env`** — segredos e ligações (lista na seção 1.3), validadas por `config/env.ts` (Zod; integrações opcionais em dev, obrigatórias em produção).
2. **`config/*.ts`** (34 arquivos) — constantes não persistidas: papéis, menu do painel, máquina de estados de pedido/orçamento, precedência de preço, passos do checkout, limites e rate limits, provedores habilitados, cabeçalhos de segurança, rótulos em português (`labels.ts`), **e também** conteúdo da Infinity (`store.ts`, `storefront.ts`, `maintenance*.ts`, `quotes.ts` MATERIAL_CONDITIONS, `customer-account.ts` cookies `infinity_*`, `portfolio.ts`).
3. **`settings` (banco, editável em `/admin/empresa`, `/admin/politicas`, `/admin/frete`, `/admin/pacotes`)** — ~27 chaves semeadas: `store.name|legal_name|cnpj|address|email|whatsapp_number|origin_zip|pickup_address`, `policies.privacy_html|returns_html|shipping_html|warranty_html`, `notifications.owner_email|owner_quote_requests|alerts_email`, `finance.tax_regime|tax_rate|currency`, `shipping.default_lead_time_days|fallback_enabled|table|origin|free_above`, `checkout.min_order_cents|allow_unquoted_shipping`, `pricing.min_margin_percent`, `seo.default_title|logo_url|locality|region|postal_code|same_as|areas_served`, `analytics.enabled|ga4_id`, `quotes.default_validity_days`, `maintenance.plans`.

Veredito: **centralizadas e disciplinadas**, mas a fronteira entre "constante técnica" e "conteúdo da Infinity" dentro de `config/` precisa ser redesenhada para virar motor (ver seção 6).

---

## 5. Painel administrativo

### 5.1 Telas (`src/app/(admin)/admin`, menu em `config/admin-menu.ts`, 8 grupos)

| Grupo | Tela | Função | Permissão |
|---|---|---|---|
| Início | `/admin` | KPIs do dia/mês, alertas, atalhos | (sessão) |
| | `/admin/atencao` | Centro de atenção (o que olhar primeiro) | `finance.read` |
| | `/admin/insights` | leituras automáticas dos números (IA opcional) | `finance.read` |
| Vendas | `/admin/pedidos`, `/[id]`, `/[id]/itens/[itemId]` | lista com filtros, detalhe, status, expedição, nota, estorno, fotos | `orders.read` / `orders.status` / `refunds.execute` |
| | `/admin/orcamentos`, `/[id]` | gestão de orçamentos e conversão em pedido | `quotes.write` |
| | `/admin/analytics`, `/etapa/[etapa]`, `/produtos` | funil de compra, comparação de produtos | `finance.read` |
| | `/admin/importacao`, `/[id]` | importar vendas do ML (CSV/API), prévia, aplicar, rollback | `integrations.write` |
| Clientes | `/admin/atendimento`, `/[numero]`, `/codigos` | fila de conversas, resposta, nota interna, liberar códigos | `support.*` |
| | `/admin/pos-venda`, `/[id]` | cancelamentos, devoluções, decisões por item, estorno | `orders.read` |
| | `/admin/privacidade` | pedidos LGPD do titular, prazo 15 dias | `privacy.manage` |
| | `/admin/clientes` | **não construída** (`implemented: false`) | `customers.read` |
| Catálogo | `/admin/produtos`, `/novo`, `/[id]`, `/planilha/*` | CRUD, fotos, ofertas, publicação, importação por planilha | `products.*` |
| | `/admin/categorias`, `/admin/marcas` | organização | `products.read` |
| | `/admin/precos`, `/[offerId]` | preço por oferta, faixas, atacado | `products.write` |
| | `/admin/promocoes`, `/nova`, `/[id]`, `/editar` | campanhas, calendário comercial, sugestões | `products.write` |
| | `/admin/estoque`, `/[id]` | entradas/saídas/inventário/alertas | `inventory.write` |
| | `/admin/busca`, `/termo` | o que procuram, termos sugeridos, aliases | `finance.read` |
| Entregas | `/admin/operacao` | o que despachar hoje | `orders.read` |
| | `/admin/frete` | CEP de origem, retirada, tabela própria, frete grátis | `settings.write` |
| Financeiro | `/admin/financeiro`, `/admin/custos`, `/admin/canais`, `/[canal]`, `/admin/indicadores/[metrica]` | relatórios, custos com histórico, desempenho por canal | `finance.read` / `costs.*` |
| Loja e empresa | `/admin/status` | prontidão ("o que falta para vender de verdade") | `settings.write` |
| | `/admin/empresa` | razão social, CNPJ, endereço, e-mail, WhatsApp, e-mails de aviso | `settings.write` |
| | `/admin/politicas` | privacidade, trocas, envio, garantia (HTML) | `settings.write` |
| | `/admin/integracoes` | estado das conexões (ML, MP, Resend…) | `integrations.write` |
| | `/admin/trabalhos`, `/novo`, `/[id]` | portfólio antes/depois | `portfolio.write` |
| | `/admin/pacotes` | pacotes de manutenção preventiva | `settings.write` |
| Equipe e segurança | `/admin/usuarios` | usuários e papéis (step-up) | `users.write` |
| | `/admin/seguranca`, `/ativar`, `/admin/trocar-senha` | 2FA, sessões, "encerrar todas" | (próprio usuário) |
| | `/admin/login`, `/login/codigo` | login + código TOTP | público |

### 5.2 O que é configurável sem programar

**Sim (painel):** dados da empresa, contatos e WhatsApp, políticas (4 textos HTML), frete (origem, retirada, tabela própria, frete grátis, prazo), pedido mínimo, permitir frete "a combinar", categorias/marcas/produtos/atributos/fotos, preços/promoções/cupons/faixas, estoque, pacotes de manutenção (nomes, itens, textos), usuários e papéis (dentro dos 4 papéis fixos), e-mails de aviso, aliases de busca.

**Não (exige código ou `.env`):** nome dos **papéis e permissões** (`config/roles.ts`), **menu** do painel, **máquina de estados** de pedido/orçamento, **composição da Home** (slugs de categorias em `config/storefront.ts`), **textos da página de manutenção** e sintomas (`config/maintenance*.ts`), **textos de e-mail** (código), **tema/cores/logo** (`globals.css`, `brand.tsx` com o símbolo ∞), **moeda/fuso/idioma**, **provedores habilitados** (`config/payments.ts`, `config/shipping.ts`), **páginas institucionais** (slugs fixos em `institucional/[slug]/page.tsx`: sobre, contato, privacidade, trocas, envio, garantia), **imposto** é setting mas o regime é só informativo, **atributos exibidos** na página do produto (`config/storefront.ts: compatibilityAttributes`).

---

## 6. Acoplamento com a Infinity

Varredura em `origin/main` (`git grep -i infinity -- src config prisma/seed`): **442 ocorrências em 133 arquivos** (boa parte em testes). Abaixo o que é fixo no código e como viraria configuração.

| # | O que está fixo | Onde (arquivo) | Como viraria configuração |
|---|---|---|---|
| 1 | Nome padrão "Infinity Technology" | `config/store.ts: storeDefaults.name`; fallback em `notifications.service.ts:489`; `prisma/seed/seed.ts` canal "Site Infinity Technology" | já existe `settings.store.name`; trocar defaults por `[CONFIGURAR_NOME]` e ler sempre de `settings`/env `STORE_NAME` |
| 2 | Textos de e-mail com "na Infinity", "equipe da Infinity" (assuntos e corpos de ~20 e-mails de conta/LGPD) | `src/modules/notifications/notifications.service.ts` (38 ocorrências), `templates.ts: SUPPORT_FOOTER`, `support.service.ts` (14) | interpolar `brand.name` (já existe `buildBrand` em `email-layout.ts`) em todos os textos; mover frases para um dicionário `config/copy.ts`/`settings` |
| 3 | Marca visual: símbolo ∞ com traço RGB, gradiente `--ad-rgb`/`--st-r/g/b` | `src/components/store/brand.tsx`, `src/app/globals.css` (tokens `--st-*`, `--ad-*`) | tema por cliente: arquivo de tokens CSS + componente `BrandMark` injetável (logo em `settings.seo.logo_url` já existe para JSON-LD) |
| 4 | Cookies `infinity_conta`, `infinity_confirmacao`, `infinity_orders`, `infinity_google*` | `config/customer-account.ts` | prefixo vindo de env/config `COOKIE_PREFIX` |
| 5 | Categorias da Home (`pixels-lampadas`, `modulos-pcb`, `placas-receptoras`…), exemplos de busca ("Pixel P3.9", "MRV208", "DH7508"), atributos de compatibilidade (`pitch`, `ambiente`) | `config/storefront.ts` | mover para `settings.storefront.*` editável no painel, ou para o arquivo de tema do cliente |
| 6 | Catálogo semeado de LED: 15 categorias, marcas Novastar/DH, atributos pitch/tensão, 14 produtos, aliases do ML | `prisma/seed/catalog.ts` | separar `seed/core.ts` (papéis, settings, canais) de `seed/<cliente>.ts` (catálogo) |
| 7 | Página de manutenção de painéis de LED (hero, sintomas, segmentos, passos, garantia 90 dias, textos "A Infinity responde…") | `src/app/(storefront)/manutencao/page.tsx`, `config/maintenance-page.ts`, `config/maintenance.ts` (grupos de sintomas), `config/quotes.ts: MATERIAL_CONDITIONS`, `components/store/led-panel-art.tsx`, `symptom-art.tsx`, `maintenance/maintenance-wizard.tsx` | módulo opcional "serviços sob orçamento" com formulário configurável (grupos/sintomas como dados em `settings` ou JSON por cliente); a arte de painel de LED sai |
| 8 | Metadados/SEO da Home: "Peças e manutenção para painéis de LED", descrição com "pixels, módulos, placas receptoras" | `src/app/(storefront)/page.tsx:20-21`, `modules/seo/seo.service.ts` (JSON-LD de serviço de manutenção) | `settings.seo.*` (parte já existe: `default_title`, `locality`, `areas_served`) |
| 9 | Rodapé e grupos de links "Infinity" | `src/app/(storefront)/layout.tsx:22` | ler de `settings`/config do tema |
| 10 | Páginas institucionais com slugs fixos e texto "A Infinity" | `src/app/(storefront)/institucional/[slug]/page.tsx` | páginas de conteúdo em banco (tabela `pages`) ou em `settings.policies.*` (já são) + título da seção por brand |
| 11 | Modelo de venda por pack (`packQty`, `baseUnits`), estoque em unidade base | schema, `cart.service`, `checkout.service`, `pricing.service`, `inventory.service` | é genérico para peças; para serviços usar oferta única `packQty=1` — não exige mudança, só aceitar o peso |
| 12 | Mercado Livre como segundo canal (seed, tarifa 16 % estimada, comparação "Site Infinity e Mercado Livre" no menu) | `prisma/seed/seed.ts`, `config/channels.ts`, `config/admin-menu.ts`, módulos `marketplace`/`imports` | módulo liga/desliga; seed só cria canal `site` por padrão |
| 13 | Pagamento só Mercado Pago na CSP/Permissions-Policy e em `config/payments.ts` | `config/security-headers.ts`, `config/payments.ts` | gerar CSP a partir do gateway ativo; registry de gateways |
| 14 | Brasil: CEP/CPF/CNPJ (32 arquivos em `modules/lib/config`), `America/Sao_Paulo` (66), `BRL`/`pt-BR` (88) | `src/lib/dates.ts`, `money.ts`, `store-settings.service.ts: isValidCnpj`, schema (`document`, `zip`) | para clientes brasileiros **não é problema**; i18n/moeda só se for sair do Brasil |
| 15 | Regras fiscais da Infinity: MEI, imposto 0 %, NF à mão com declaração | `settings.finance.tax_regime/tax_rate` (ok, são settings), `modules/fiscal`, trava `FISCAL` na prontidão | manter como settings; a trava de prontidão vira opcional por cliente |
| 16 | Papéis fixos `admin/financeiro/estoque/atendimento` e 22 permissões | `config/roles.ts`, seed | suficiente para a maioria; papéis personalizados exigem tela (hoje não há) |
| 17 | Textos do painel em pt-BR com vocabulário de loja de peças ("Pedidos", "Estoque", "Frete") | `config/labels.ts`, `config/admin-menu.ts` | dicionário trocável por cliente (já é um dicionário; falta ser carregado por configuração) |
| 18 | Domínio e e-mails do dono | só em `.env`/`settings` — **nada fixo no código** (verificado: `storeDefaults` usa `[CONFIGURAR_*]`) | — |

**Pontos positivos verificados:** não há CNPJ, telefone, endereço, chaves ou domínio da Infinity no código; tudo isso já é `settings` ou `.env` com placeholders visíveis `[CONFIGURAR_*]`; a regra "texto provisório bloqueia a publicação" existe.

---

## 7. Qualidade e riscos

### 7.1 Testes

- **350 arquivos de teste** em `origin/main`: 184 em `tests/db` (integração contra Postgres real, `fileParallelism: false`), 26 specs E2E em `tests/e2e` (Playwright contra build de produção, banco recriado por suíte, adapters fixture, recusa credenciais reais), 2 de regressão, 4 de scripts, e o restante em `src/**/__tests__` e `config/__tests__` (unitários, sem banco).
- **Volume:** ~**52.762 linhas** de teste contra ~**52.865 linhas** de código TS/TSX não-teste em `src` + `config` — proporção ~1:1, muito acima da média.
- **Contagem de casos:** `LAUNCH_READINESS.md` (24/10) cita **Vitest 988/988** e CI verde de ponta a ponta; `PROJECT_CONTEXT.md` fala de 780/781 em 27/09. Não rodei os testes (regra desta auditoria), então o número atual é **NÃO CONFIRMADO por execução**.
- **Cobertura:** **não há medição de cobertura** — nenhuma menção a `coverage`/`c8`/`istanbul` em `package.json`, `vitest.config.ts` ou `ci.yml`. A cobertura real por linha é desconhecida; o que existe é cobertura por cenário (cada risco R-xx tem teste nomeado, ex.: `r37-*.test.ts`, `r38-*.test.ts`, `r87-*.test.ts`).
- **Padrão de qualidade:** muitos testes de "revisão" (`*-review2..7.test.ts`) nascidos de revisões independentes, ensaios de rollback (`docs/evidence/*/rollback-rehearsal.sh`), testes que varrem o código (ex.: garantir que o adapter do ML não tem PUT/PATCH/DELETE; que não há `findMany` sem `take` em listas públicas).

### 7.2 Documentação

**170 arquivos .md** em `docs/`, com índice único (`docs/README.md`), "fonte de verdade" marcada por categoria, estado atual, próximos passos, riscos, prontidão, manual do dono, plano de emergência, roteiro de VPS, evidências por PR. `PROJECT_CONTEXT.md` é denso e atualizado (regras invioláveis, ADR resumido, como fazer tarefas comuns). `CORE_PLATFORM_MAP.md` já classifica módulos em CORE / INFINITY-SPECIFIC / EXPERIMENTAL / FUTURE — este relatório confirma essa classificação com uma ressalva (ver 8.1). Ponto fraco: muita documentação é **narrativa de processo** (handoffs, revisões), o que dificulta um novo time achar a regra atual; um novo cliente precisaria de um "manual do motor" separado.

### 7.3 Segurança (evidente no código)

**Bom:**
- Validação de entrada com Zod em todas as Server Actions relevantes (`*.schema.ts`, `*-input.ts`); dinheiro/estoque/frete nunca vêm do navegador.
- Proteção de rotas em duas camadas (middleware + `requirePermission` em 220 pontos); 2FA TOTP; sessão no servidor revogável; step-up; Argon2id; limites de login.
- Webhook com HMAC obrigatório, `webhook_inbox` idempotente, status relido no gateway, valor divergente recusado.
- Cabeçalhos: CSP, `X-Frame-Options DENY`, `nosniff`, Referrer-Policy, Permissions-Policy, HSTS (com HTTPS), COOP.
- Uploads validados por conteúdo (não pelo MIME do navegador), EXIF/GPS removido, PDF com filtro, arquivos privados fora da pasta pública com download autorizado.
- Segredos de integração cifrados em banco (AES-256-GCM, `APP_ENCRYPTION_KEY`); nenhuma credencial no repositório (varredura da Etapa 21 e `.gitignore`).
- Auditoria em toda mutação relevante na mesma transação.
- **LGPD:** consentimentos versionados, exportação, anonimização com lápides reaplicadas em restore, exclusão com carência de 7 dias, retenção por prazo, registro de pedidos do titular, política pronta para publicar, analytics pseudônimo com GPC e expurgo.

**Riscos abertos (`RISK_REGISTER.md`, 137 linhas de risco; minha contagem automática no commit: HIGH 8, MEDIUM 40, LOW 52 abertos — o documento declara em 18/10 "HIGH 8 · MEDIUM 34 · LOW 52"; a diferença nos MEDIUM vem de linhas adicionadas depois e de riscos "mitigado no código + requer operação", que o próprio critério do registro conta como abertos):**
- **HIGH abertos:** R-01 (IP forjável — mitigado no código, exige proxy configurado), R-02 (2FA — implementado, exige ativação), R-04 (backup — implementado, exige operação), **R-06 pagamento nunca homologado com credenciais reais**, **R-07 e-mail real não configurado**, R-08 (LGPD — código entregue, falta publicar/operar), **R-09 configuração de produção incompleta**, **R-39 sem NF-e automática** (decisão do dono).
- **MEDIUM relevantes para reaproveitamento:** R-13 rate limit em memória (1 instância), R-11 e-mails sem fila de reenvio fora do atendimento, R-12 Resend sem timeout, R-17 CSP com `unsafe-inline`, R-18 `next-auth` beta, R-19 listas sem `take` (heurística), R-22 PDF sem antivírus, R-23 sem métricas/alertas (só logs + `/api/health`), R-26 drift do Prisma.
- Nenhum CRITICAL comprovado no código auditado (afirmação do registro; coerente com o que li).

### 7.4 Dívidas técnicas que atrapalham o reaproveitamento

1. **Sem camada de API separada** — o back só é consumível por Server Components/Actions do próprio Next. Um front-end "próprio" por cliente hoje significa **copiar e re-estilizar o app Next inteiro**, não "plugar um front novo num back".
2. **`config/` mistura constante técnica com conteúdo da Infinity** (seções 4.3 e 6).
3. **Textos em código** (e-mails, página de manutenção, Home, institucionais) em vez de dicionário/CMS.
4. **Single-instance**: rate limit em memória, cache de cotação em memória, uploads em volume local, sequência de pedido global.
5. **Drift Prisma × SQL**: regras críticas (views, triggers, FKs) só em SQL manual — quem clonar precisa saber que `prisma migrate dev` é proibido.
6. **`next-auth` beta** e **patch local do Next** travam a versão (upgrade exige revalidar o patch).
7. **Seed monolítico** (núcleo + catálogo da Infinity no mesmo comando).
8. **Documentação orientada a processo**; falta um guia "como instalar o motor para um cliente novo".
9. **Painel sem tela de Clientes** (`implemented: false`) e **papéis fixos** sem edição.
10. **E-mail transacional sem outbox fora do atendimento** (R-11).

---

## 8. Parecer de reaproveitamento

### 8.1 Classificação por parte

| Parte | Veredito | Justificativa curta |
|---|---|---|
| Auth/RBAC do painel, 2FA, sessões, auditoria (`auth`, `users`, `audit`, `admin-*`) | **Reaproveitável como está** | genérico, testado, sem nada da Infinity além de textos de e-mail de alerta |
| Catálogo, produtos, categorias, marcas, atributos, imagens, busca | **Como está** (conteúdo do seed à parte) | modelo flexível (atributos dinâmicos, bundles, ofertas) |
| Preço/custo/promoções/cupons/histórico | **Como está** | precedência configurável, triggers de histórico, nada específico |
| Estoque (reservas, movimentos, kits) | **Como está** | regras no banco, idempotente; irrelevante para serviços mas inofensivo |
| Carrinho/checkout/pedidos | **Como está / ajustes leves** | só o `packQty`/`baseUnits` é "peça"; snapshot de endereço é CEP (ok no Brasil) |
| Pagamento Mercado Pago (direto + Checkout Pro), estornos, reconciliação, exceções | **Como está** | o módulo mais robusto do sistema; port permite 2º gateway; CSP precisa virar dinâmica |
| Frete (Melhor Envio, tabela, retirada), expedição, rastreio | **Como está** | para serviços sem envio, basta desligar (`shipping.providers`) |
| Pós-venda, devoluções, direito de arrependimento | **Como está** | legislação brasileira embutida (bom para clientes BR) |
| Atendimento (casos, mensagens, anexos, prioridade, outbox) | **Com ajustes** | genérico; textos "Infinity" no rodapé e no serviço |
| Notificações/e-mail (layout, Resend/console/outbox) | **Com ajustes** | layout já aceita marca; ~40 strings com "Infinity" para interpolar; falta outbox geral (R-11) e timeout |
| Conta do cliente (senha, códigos, Google, LGPD "Minha conta") | **Com ajustes** | prefixo de cookie e textos |
| LGPD (export/anonimizar/excluir/retenção/pedidos) | **Como está** | obrigatório para qualquer cliente brasileiro; raro encontrar pronto |
| Settings + store-settings + Empresa/Políticas | **Com ajustes** | ampliar o conjunto de chaves (Home, SEO, cores, textos) e tirar defaults da Infinity |
| Backup cifrado offsite, prontidão (`ops`), scripts de deploy/VPS, Docker | **Como está** | já é "por instalação"; cada cliente = um compose + um `.env` |
| SEO técnico (metadata, JSON-LD, sitemap, robots) | **Com ajustes** | JSON-LD de "serviço de manutenção de LED" e textos da Home |
| Analytics/funil, insights, atenção, IA | **Como está (opcional)** | experimentais, desligáveis |
| Orçamento (`quotes` genérico: itens, preço negociado, validade, aceite, conversão em pedido) | **Com ajustes** | núcleo bom para qualquer "pedido de proposta"; separar da parte de manutenção |
| Manutenção de painel de LED (`maintenance.service`, `QuoteIssue`, `QuoteMaintenance`, `config/maintenance*.ts`, wizard, página `/manutencao`) | **Refazer/extrair como módulo opcional configurável** | é o negócio da Infinity; para outros nichos vira "formulário de serviço" genérico com campos por cliente |
| Pacotes de manutenção, Trabalhos/portfólio | **Módulo opcional** | úteis para prestadores de serviço (clínica/estética/reformas), inúteis para loja pura |
| Mercado Livre (marketplace, imports, aliases, channel_orders) | **Módulo opcional** (liga/desliga) | só para quem vende em marketplace; genérico o bastante para outro canal via `SalesChannelReader` |
| Fiscal (NF à mão) | **Refazer** quando houver emissor | hoje é só uma declaração; qualquer cliente real vai pedir NF-e/NFS-e |
| **Front-end público** (Home, categoria, produto, manutenção, institucionais, tema) | **Refazer por cliente** (mantendo componentes de checkout/conta/carrinho) | identidade da Infinity (∞ RGB, textos, arte de LED); os componentes transacionais são reutilizáveis |
| **Painel administrativo** | **Como está / ajustes** | genérico; menu e rótulos por configuração; esconder módulos desligados |
| Multi-tenant / white-label / billing | **Não existe** | não é dívida: é a decisão correta se cada cliente terá servidor e banco próprios |

### 8.2 Caminho mais curto para um núcleo modular

**Modelo recomendado: "um motor, N instalações"** (não SaaS multi-tenant). Cada cliente roda a mesma imagem Docker com `.env`, banco, volume e tema próprios — exatamente o que `docker-compose.prod.yml` + `scripts/deploy` já fazem. Isso mantém a segurança já conquistada (nada de `tenant_id` esquecido vaza dado) e permite evoluir o motor com um repositório só.

**Passo 1 — Extrair (sem mudar comportamento):**
- Repositório/template `motor-loja` com: `src/modules/*` (menos os específicos), `src/integrations/*`, `src/lib`, `src/jobs`, `prisma/` (schema + migrations), `config/` **técnico**, painel `(admin)`, componentes transacionais da loja (carrinho, checkout, conta, pedido, suporte), `scripts/ops|deploy|e2e|ci`, Docker, testes.
- Separar `prisma/seed/seed.ts` em `seed/core.ts` (papéis, admin, canal `site`, settings com placeholders) e `seed/catalog.<cliente>.ts`.

**Passo 2 — Isolar em módulos liga/desliga por cliente (flag em `config/modules.ts` + `settings`/env):**
- `quotes` (orçamento genérico) — ligado por padrão.
- `maintenance` (sintomas, pacotes, wizard, página de serviço) — **refatorar primeiro** para que grupos de sintomas, campos extras (`QuoteMaintenance`) e textos sejam dados (JSON em `settings` ou arquivo por cliente), não `config/*.ts`.
- `portfolio` (antes/depois), `marketplace+imports` (ML), `ai/insights/attention`, `analytics`, `google-signin` (já é flag), `shipping` (lista de provedores vazia = "sem envio"), `inventory` (modo "sem estoque" para serviços — hoje **NÃO EXISTE**; produto `allowBackorder`/sem controle seria a saída).
- Menu do painel e `routePermissions` já leem de config: basta filtrar por módulo ativo.

**Passo 3 — Mover o conteúdo da Infinity para configuração (seção 6):** tema (tokens CSS + logo), textos de e-mail interpolados por `brand.name`, prefixo de cookie, Home (categorias, exemplos de busca, destaques), SEO, institucionais, rodapé, página de serviço. Resultado: `config/` só com constantes técnicas; tudo que é "cara da loja" em `settings` (editável no painel) ou num arquivo `tema/<cliente>/`.

**Passo 4 — Deixar de fora do motor:** arte de painel de LED (`led-panel-art.tsx`, `symptom-art.tsx`), `home-demo.ts`, catálogo e aliases do ML, vocabulário de busca da Infinity (testes "golden" de busca), declaração fiscal específica (vira módulo `fiscal` com port de emissor quando existir), evidências e handoffs de processo (ficam no repositório da Infinity).

**Passo 5 — Decidir sobre a API:** se o front de cada cliente for **Next.js com tema próprio**, não precisa API: o motor já entrega páginas e Server Actions. Se o front for **outra tecnologia** (site estático, app, WordPress), é preciso criar uma camada HTTP (REST/tRPC) sobre os services — trabalho novo e grande (autenticação de cliente por token, CSRF, limites). Recomendo a primeira opção: tema por cliente, mesmo motor.

**Ordem de dependência mais barata:** Passo 3 (configuração) antes do Passo 1 (extração), porque reduz o diff que a Infinity precisa manter; Passo 2 em paralelo por módulo; Passo 5 só se algum cliente exigir.

### 8.3 Os cinco maiores obstáculos para nichos diferentes (restaurante, clínica, escritório de advocacia)

1. **O domínio é "peça física em pack com estoque e frete".** Restaurante vende item com modificadores e horário; clínica e advocacia vendem **agendamento/serviço por hora**, sem estoque, frete ou pack. Não existe entidade de agenda, horário, profissional, sala, nem "serviço recorrente" — o checkout exige produto/oferta/quantidade. Resolver: módulo `services/appointments` novo + modo "sem estoque/sem frete" no checkout.
2. **Fiscal e pagamento:** só Mercado Pago, só venda de mercadoria (NF-e, não NFS-e), sem recorrência/assinatura, sem split, sem "pagar no local". Clínica/advocacia precisam de NFS-e e muitas vezes de boleto recorrente ou honorários parcelados fora de gateway.
3. **Textos, vocabulário e identidade embutidos:** "Pedidos", "Estoque", "Frete", "Peças", sintomas de painel de LED, ∞ RGB, 440 menções a Infinity. Até o painel fala a língua de loja de peças; um advogado espera "Processos/Clientes/Honorários". É trabalho de dicionário e tema, grande mas mecânico.
4. **Single-instance e Brasil fixo:** rate limit/cache em memória e uploads locais limitam escala por cliente (aceitável para pequenos), e CPF/CNPJ/CEP/BRL/pt-BR estão no schema — ótimo para clientes brasileiros, bloqueio para qualquer cliente fora do país.
5. **Sem API nem CMS:** o front é o próprio Next; páginas institucionais e Home são código. Um cliente que queira editar sua Home ou ter um site em outra tecnologia não consegue sem programador. Além disso, dados sensíveis de saúde (clínica) e sigilo profissional (advocacia) exigem controles LGPD **acima** dos atuais (dado sensível, segregação por profissional, prontuário) — o módulo LGPD é bom, mas foi desenhado para dados cadastrais de e-commerce.

---

## 9. Perguntas em aberto (o dono precisa responder)

1. **Modelo de entrega:** cada cliente terá mesmo servidor + banco + deploy próprios (modelo "N instalações", que o código já suporta), ou a ideia é um painel único administrando várias lojas (multi-tenant, que **não existe** e exigiria `tenant_id` em ~95 tabelas)?
2. **Front-end por cliente:** será Next.js com tema próprio (reaproveita tudo) ou outra tecnologia (exige criar uma API HTTP nova)?
3. **Quem mantém o motor:** um repositório-base com as lojas como "cópias com tema", ou um pacote versionado que cada loja atualiza? Isso define como as 50 migrations e as correções de segurança chegam a cada cliente.
4. **Nichos-alvo reais:** se incluir serviço por agendamento (clínica, advocacia, restaurante com reserva), o motor precisa de um módulo de agenda que não existe — vale a pena, ou o foco é loja de produto físico (onde o reaproveitamento é ~80 %)?
5. **Pagamento e fiscal por cliente:** todos usarão Mercado Pago? Algum precisará de NFS-e, assinatura/recorrência ou outro gateway? Quando entra o emissor de nota (módulo `fiscal` hoje é só a declaração à mão, R-39)?
6. **IA:** a memória do projeto diz "Gemini", o código só tem Anthropic (`AI_PROVIDER` aceita `none`|`anthropic`). Qual é a decisão vigente? Isso muda o adapter em `src/integrations/ai/`.
7. **Infra de produção da Infinity:** `infinityled.com.br`, Hostinger VPS e Cloudflare aparecem só em docs/memória; confirmar se é esse o padrão que cada cliente novo seguirá (um VPS por cliente?) e quem opera backup/chave de cada um.
8. **Licenciamento/propriedade:** o código tem patch local do Next e `next-auth` beta — quem fica responsável por atualizar isso em N instalações?
9. **Dados sensíveis:** algum cliente terá dados de saúde ou sigilo profissional? Se sim, é preciso desenhar controles LGPD adicionais antes de vender para esse nicho.
10. **Número e cobertura dos testes hoje:** não executei nada (regra da auditoria). Confirmar no CI atual o total de casos Vitest/E2E e decidir se vale adicionar medição de cobertura (`vitest --coverage`) antes de extrair o motor, para saber o que fica sem rede de proteção.
11. **Ciclos de import e tamanho de `GRAPH_REPORT.md`:** a seção "Import Cycles" do grafo não foi lida em detalhe (**NÃO CONFIRMADO**); vale pedir ao graphify a lista antes de cortar módulos.

---

*Relatório gerado em 25/10/2026 a partir do commit `e3a04364` de `origin/main`. Nenhum arquivo do projeto foi modificado; nenhum teste, build, banco ou Docker foi executado.*
