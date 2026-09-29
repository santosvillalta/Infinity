# Graph Report - infinity-store  (2026-10-01)

## Corpus Check
- cluster-only mode — file stats not available

## Summary
- 4086 nodes · 14816 edges · 150 communities (123 shown, 27 thin omitted)
- Extraction: 100% EXTRACTED · 0% INFERRED · 0% AMBIGUOUS · INFERRED: 57 edges (avg confidence: 0.84)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `1cbc279b`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- vitest
- products.service.ts
- audit
- support.service.ts
- rbac.ts
- payments.service.ts
- inventory.service.ts
- collect.ts
- customer-account.service.ts
- runAdminAction
- promocoes/page.tsx
- PageHeader
- maintenance.service.ts
- insights.service.ts
- address.service.ts
- ai-insights.service.ts
- pedidos/[numero]/page.tsx
- promotions.service.ts
- checkout-flow.tsx
- products.schema.ts
- Button
- notifications.service.ts
- Db
- currentUser
- shipping/tracking.service.ts
- requirePermission
- pos-venda/[id]/page.tsx
- catalog-view.tsx
- Section
- returns.service.ts
- customer-session.ts
- shipping.service.ts
- index.tsx
- catalog.service.ts
- suggestions.ts
- 20260917180000_init/migration.sql
- 20260930120000_logistics_returns/migration.sql
- ValidationError
- "products"
- customer-auth.service.ts
- purchase-panel.tsx
- seo.service.ts
- auth.service.ts
- mercadolivre-channel.ts
- attention.service.ts
- engine.service.ts
- search-insights.test.ts
- atendimento/actions.ts
- (storefront)/page.tsx
- storage.service.ts
- next
- imports.service.ts
- finance.service.ts
- confirmar-email/page.tsx
- c/[slug]/page.tsx
- modules/ops/readiness.ts
- analytics.service.ts
- attachment-validate.ts
- scripts
- refunds.service.ts
- search.service.ts
- audit.service.ts
- cn
- returns.ts
- search-receipts.ts
- 20261001120000_support/migration.sql
- accounts.ts
- busca/actions.ts
- carrinho/page.tsx
- package.json
- analytics-clock.test.ts
- "orders"
- entrar/actions.ts
- business-overview.service.ts
- env.ts
- marketplace.service.ts
- compilerOptions
- product-view.tsx
- @playwright/test
- (storefront)/layout.tsx
- home-demo.ts
- street-autocomplete.tsx
- dependencies
- "inventory_movements"
- prepare-after-sales.ts
- support-ui.tsx
- lucide-react
- auth-forms.tsx
- fixture-gateway.ts
- GatewayCallError
- r37-rollback.test.ts
- handleWebhook
- requireCustomer
- seguranca/page.tsx
- normalize.ts
- rank.ts
- devDependencies
- stage26.spec.ts
- mercadopago-gateway.ts
- mp-refund.test.ts
- MercadoPagoGateway
- context-builder.ts
- search-aliases.service.ts
- "analytics_events"
- reset.sh
- "order_items"
- rank.test.ts
- customer-account.test.ts
- buscar/page.tsx
- store-settings.service.ts
- FakeMP
- stage25.spec.ts
- ref_node_path
- FakeGateway
- conta.spec.ts
- stage26a.spec.ts
- eslint.config.mjs
- ref_node_child_process
- r37.spec.ts
- "quotes"
- password-policy.ts
- LocalPrivateFileStorage
- security-headers.ts
- 20260924120000_attention_tracking/migration.sql
- db-guard.sh
- cart.session.ts
- engines
- "ai_interpretations"
- smoke.sh
- postcss.config.mjs
- apply-migrations.sh
- run.sh
- backup.sh
- export.sh
- restore.sh
- { GET, POST }

## God Nodes (most connected - your core abstractions)
1. `requirePermission()` - 219 edges
2. `Db` - 170 edges
3. `audit()` - 161 edges
4. `NotFoundError` - 147 edges
5. `next` - 139 edges
6. `ValidationError` - 132 edges
7. `runAdminAction()` - 117 edges
8. `currentUser()` - 107 edges
9. `SessionUser` - 96 edges
10. `vitest` - 96 edges

## Surprising Connections (you probably didn't know these)
- `guestOrder()` --calls--> `placeOrder()`  [EXTRACTED]
  tests/db/customer-account.test.ts → src/modules/checkout/checkout.service.ts
- `pedidoPago()` --calls--> `placeOrder()`  [EXTRACTED]
  tests/db/refund-stock.test.ts → src/modules/checkout/checkout.service.ts
- `about()` --calls--> `categoryLabel()`  [EXTRACTED]
  src/modules/notifications/templates.ts → config/support.ts
- `RecordingSender` --references--> `EmailMessage`  [EXTRACTED]
  tests/db/helpers/stage26.ts → src/modules/notifications/ports/email-sender.ts
- `RecordingSender` --implements--> `EmailSender`  [EXTRACTED]
  tests/db/helpers/stage26.ts → src/modules/notifications/ports/email-sender.ts

## Import Cycles
- 4-file cycle: `src/lib/runtime-guard.ts -> src/modules/ops/readiness.ts -> src/modules/payments/payment-creation.service.ts -> src/modules/payments/payments.service.ts -> src/lib/runtime-guard.ts`
- 5-file cycle: `src/integrations/email/outbox/outbox-sender.ts -> src/lib/runtime-guard.ts -> src/modules/ops/readiness.ts -> src/modules/payments/payment-exceptions.service.ts -> src/modules/notifications/notifications.service.ts -> src/integrations/email/outbox/outbox-sender.ts`
- 5-file cycle: `src/integrations/email/outbox/outbox-sender.ts -> src/lib/runtime-guard.ts -> src/modules/ops/readiness.ts -> src/modules/payments/refunds.service.ts -> src/modules/notifications/notifications.service.ts -> src/integrations/email/outbox/outbox-sender.ts`

## Communities (150 total, 27 thin omitted)

### Community 0 - "vitest"
Cohesion: 0.04
Nodes (80): vitest, createAfterSalesRequest(), resetAfterSalesLimiterForTests(), setGatewayForTests(), setLogisticsProvidersForTests(), FAKE, FAKE2, pedido() (+72 more)

### Community 1 - "products.service.ts"
Cohesion: 0.05
Nodes (87): pricingConfig, permissions, roles, main(), E2E, main(), main(), main() (+79 more)

### Community 2 - "audit"
Cohesion: 0.05
Nodes (91): canTransition(), orderTransitions, stockConsumedStatuses, PaymentExceptionKind, ADDR, Admin, ask(), authorized() (+83 more)

### Community 3 - "support.service.ts"
Cohesion: 0.05
Nodes (95): canSupportTransition(), categoryLabel(), intentLabel(), OPEN_SUPPORT, SUPPORT_CATEGORIES, SUPPORT_CATEGORY_CODES, SUPPORT_INTENT_CODES, SUPPORT_INTENTS (+87 more)

### Community 4 - "rbac.ts"
Cohesion: 0.04
Nodes (64): channelsConfig, attributes, brands, categories, listings, PLACEHOLDER, products, SeedListing (+56 more)

### Community 5 - "payments.service.ts"
Cohesion: 0.03
Nodes (51): PAYMENT_EXCEPTION_KINDS, paymentsConfig, UNCONFIRMED_CREATION, checkoutInputFromForm(), cancelOrderStock(), releaseOrder(), canAccessOrder(), OrderAccess (+43 more)

### Community 6 - "inventory.service.ts"
Cohesion: 0.04
Nodes (62): checkoutConfig, addItem(), applyCoupon(), assertAddable(), CartProblem, CartView, findOrCreate(), getCart() (+54 more)

### Community 7 - "collect.ts"
Cohesion: 0.05
Nodes (56): zod, ChangeState, dynamic, POST(), dynamic, json(), limiter, POST() (+48 more)

### Community 8 - "customer-account.service.ts"
Cohesion: 0.07
Nodes (59): AFTER_SALES_STATUSES, AFTER_SALES_TRANSITIONS, AFTER_SALES_TYPES, afterSalesConfig, REASONS, SupportTopic, TRACKING_LINKS, SupportCategory (+51 more)

### Community 9 - "runAdminAction"
Cohesion: 0.08
Nodes (57): setCostAction(), saveCompanyAction(), savePolicyAction(), countAction(), done(), movementAction(), reverseAction(), addRuleAction() (+49 more)

### Community 10 - "promocoes/page.tsx"
Cohesion: 0.07
Nodes (55): ACTION_CLASS_LABEL, ActionClass, ADMIN_ACTIONS, AdminActionDef, AdminActionKey, Reversibility, REVERSIBILITY_LABEL, brl() (+47 more)

### Community 11 - "PageHeader"
Cohesion: 0.15
Nodes (50): productStatusLabels, dynamic, StepPage(), dynamic, FunnelPage(), ComparePage(), dynamic, ORDENS (+42 more)

### Community 12 - "maintenance.service.ts"
Cohesion: 0.07
Nodes (55): AFFECTED_MODULES, byCode, ISSUE_CODES, issueByCode(), IssueGroup, IssueGroupCode, IssueIcon, MAINTENANCE_GROUPS (+47 more)

### Community 13 - "insights.service.ts"
Cohesion: 0.06
Nodes (55): fmt(), AdminHome(), dynamic, Filters(), KpiLink(), READ_ICON, READ_LABEL, READ_TONE (+47 more)

### Community 14 - "address.service.ts"
Cohesion: 0.08
Nodes (40): ip(), LimitedResult, lookupZipAction(), searchAddressAction(), DATA, FixtureAddressProvider, never(), make() (+32 more)

### Community 15 - "ai-insights.service.ts"
Cohesion: 0.06
Nodes (38): AI_GUARDRAILS, CONF, AnthropicInsightProvider, AI_RATE, AI_TTL_DAYS, aiTimeoutMs(), aiUsageToday(), auditFailure() (+30 more)

### Community 16 - "pedidos/[numero]/page.tsx"
Cohesion: 0.08
Nodes (47): trackCart(), AccountHome(), dynamic, metadata, AfterSalesState, requestAfterSalesAction(), AccountOrderDetail(), dynamic (+39 more)

### Community 17 - "promotions.service.ts"
Cohesion: 0.07
Nodes (51): PROMOTION_STATUS, back(), createEventAction(), deactivateEventAction(), discardDraftAction(), endPromotionAction(), idv(), pausePromotionAction() (+43 more)

### Community 18 - "checkout-flow.tsx"
Cohesion: 0.08
Nodes (51): checkoutReviewAction(), checkoutShippingAction(), CheckoutState, clientIp(), orderLimiter, placeOrderAction(), quoteLimiter, ReviewState (+43 more)

### Community 19 - "products.schema.ts"
Cohesion: 0.05
Nodes (33): adminMenu, AdminMenuItem, adminNav, menuItemForPath(), permissionForAdminPath(), routePermissions, visibleNav(), allLabelDicts (+25 more)

### Community 20 - "Button"
Cohesion: 0.13
Nodes (38): react, CategoriesPage(), CompanyPage(), dynamic, cep(), dynamic, ShippingPage(), BrandsPage() (+30 more)

### Community 21 - "notifications.service.ts"
Cohesion: 0.06
Nodes (30): ConsoleEmailSender, OutboxEmailSender, ResendEmailSender, AccountSecurityEmail, getEmailSender(), OrderEmailKind, RefundEmailEvent, RETURN_TEXT (+22 more)

### Community 22 - "Db"
Cohesion: 0.09
Nodes (31): seedAdmin(), main(), main(), main(), main(), main(), main(), main() (+23 more)

### Community 23 - "currentUser"
Cohesion: 0.09
Nodes (36): LoginState, signInAction(), signOutAction(), CostsPage(), StockDetailPage(), dynamic, ImportDetailPage(), dynamic (+28 more)

### Community 24 - "shipping/tracking.service.ts"
Cohesion: 0.09
Nodes (34): logisticsConfig, SHIPPING_HOLD_MESSAGE, TRACKING_ERROR_CODES, TRACKING_EVENT_STATUSES, TrackingEventStatus, FixtureLogisticsProvider, testLabelPdf(), wait() (+26 more)

### Community 25 - "requirePermission"
Cohesion: 0.09
Nodes (45): NotFoundError, passwordPolicyError(), getAfterSales(), getAttentionDetail(), markSeen(), requirePermission(), deactivateCoupon(), listCoupons() (+37 more)

### Community 26 - "pos-venda/[id]/page.tsx"
Cohesion: 0.09
Nodes (41): AfterSalesStatus, AfterSalesType, reasonLabel(), STATUS_PUBLIC, TYPE_LABEL, TRACKING_ERROR_LABEL, TRACKING_EVENT_LABEL, TrackingErrorCode (+33 more)

### Community 27 - "catalog-view.tsx"
Cohesion: 0.10
Nodes (40): CatalogView(), EMPTY_TEXT, EmptyState(), FacetGroup(), FacetLink(), FacetPanel(), HelpBand(), activeChips() (+32 more)

### Community 28 - "Section"
Cohesion: 0.12
Nodes (38): AttentionState, DEVICES, dynamic, GROUPS, metadata, SearchIntelligencePage(), DEV, dynamic (+30 more)

### Community 29 - "returns.service.ts"
Cohesion: 0.11
Nodes (40): canReturnTransition(), authorizeReturnAction(), back(), cancelManualRefundAction(), cancelReturnAction(), changeAfterSalesAction(), confirmManualRefundAction(), executeCancellationAction() (+32 more)

### Community 30 - "customer-session.ts"
Cohesion: 0.11
Nodes (32): ACTIVE_AFTER_SALES, returnsConfig, dynamic, GET(), dynamic, GET(), dynamic, json() (+24 more)

### Community 31 - "shipping.service.ts"
Cohesion: 0.09
Nodes (25): shippingConfig, Config, InternalTableProvider, Rule, ApiService, MelhorEnvioProvider, PickupProvider, getIntegrationsOverview() (+17 more)

### Community 32 - "index.tsx"
Cohesion: 0.09
Nodes (37): importRowStatusLabels, importStatusLabels, LabelDef, labelFor(), orderStatusLabels, paymentMethodLabels, paymentStatusLabels, quoteStatusLabels (+29 more)

### Community 33 - "catalog.service.ts"
Cohesion: 0.10
Nodes (37): baseUnitLabels, bestPrice(), generateMetadata(), ProductPage(), Props, revalidate, TrackEvent(), isRealText() (+29 more)

### Community 34 - "suggestions.ts"
Cohesion: 0.09
Nodes (35): addDays(), CALENDAR_KIND_LABEL, CalendarEntry, CalendarKind, easter(), iso(), isoOf(), lastWeekday() (+27 more)

### Community 35 - "20260917180000_init/migration.sql"
Cohesion: 0.08
Nodes (39): "addresses", addresses_customer_id_idx, "attributes", "audit_logs", audit_logs_created_at_idx, audit_logs_entity_type_entity_id_idx, "cart_items", "carts" (+31 more)

### Community 36 - "20260930120000_logistics_returns/migration.sql"
Cohesion: 0.09
Nodes (34): trg_refunds_within_paid(), "payments", payments_order_id_idx, after_sales_active_unique, after_sales_order_idx, "after_sales_requests", after_sales_status_idx, "after_sales_attachments" (+26 more)

### Community 37 - "ValidationError"
Cohesion: 0.11
Nodes (34): addItemAction(), convertAction(), done(), money(), removeItemAction(), statusAction(), termsAction(), updateItemAction() (+26 more)

### Community 38 - ""products""
Cohesion: 0.08
Nodes (32): "brands", "bundle_items", "channel_fee_rules", "channel_prices", channel_prices_channel_id_product_id_idx, "marketplace_listings", marketplace_listings_product_id_idx, "price_history" (+24 more)

### Community 39 - "customer-auth.service.ts"
Cohesion: 0.09
Nodes (36): ChangeResult, codeHash(), codeSchema, ConfirmationTicket, confirmEmail(), ConfirmResult, consumeCode(), createSession() (+28 more)

### Community 40 - "purchase-panel.tsx"
Cohesion: 0.13
Nodes (31): publicOfferAvailabilityLabels, addToCartAction(), removeCartLineAction(), run(), updateCartQuantityAction(), priceForAction(), ShippingEstimate, shippingForAction() (+23 more)

### Community 41 - "seo.service.ts"
Cohesion: 0.11
Nodes (28): storeDefaults, metadata, dynamic, robots(), dynamic, sitemap(), generateMetadata(), InstitutionalPage() (+20 more)

### Community 42 - "auth.service.ts"
Cohesion: 0.08
Nodes (27): ClientIp, ClientIpPolicy, HeaderBag, normalizeIp(), resolveClientIp(), warnMisconfig(), NONE, REAL (+19 more)

### Community 43 - "mercadolivre-channel.ts"
Cohesion: 0.11
Nodes (16): cents(), ItemsSearch, MercadoLivreChannel, MlItem, MlOrder, MlTokens, TokenStore, ChannelAccount (+8 more)

### Community 44 - "attention.service.ts"
Cohesion: 0.10
Nodes (32): ACTIVE_STATES, ATTENTION, ATTENTION_STATES, EFFORT_BY_TYPE, FAMILY_BY_ID_PREFIX, Level, TRACKING, TRANSITIONS (+24 more)

### Community 45 - "engine.service.ts"
Cohesion: 0.12
Nodes (33): INSIGHT_THRESHOLDS, InsightThresholds, brl(), brlUnit(), CONF_ORDER, confidenceOf(), Evidence, fmtPack() (+25 more)

### Community 46 - "search-insights.test.ts"
Cohesion: 0.11
Nodes (29): aliasImpact(), Funnel, iv(), rate(), searchFunnel(), TermDetail, topQueries(), anomalyInsights() (+21 more)

### Community 47 - "atendimento/actions.ts"
Cohesion: 0.11
Nodes (30): SUPPORT_LEVEL_UI, assignAction(), back(), changeSupportStatusAction(), escalateAction(), event(), internalNoteAction(), removeEscalationAction() (+22 more)

### Community 48 - "(storefront)/page.tsx"
Cohesion: 0.12
Nodes (27): HOW, MaintenancePage(), metadata, REAL_CASES, CATEGORY_ICON, DemoNotice(), HomePage(), metadata (+19 more)

### Community 49 - "storage.service.ts"
Cohesion: 0.10
Nodes (13): Env, @aws-sdk/client-s3, dynamic, GET(), TYPES, privateRoot(), LocalFileStorage, uploadRoot() (+5 more)

### Community 50 - "next"
Cohesion: 0.12
Nodes (26): next, DELIVERY, DELIVERY_ERROR, dynamic, fmt(), HIST, kb(), Message() (+18 more)

### Community 51 - "imports.service.ts"
Cohesion: 0.12
Nodes (26): main(), applyAction(), previewAction(), rollbackAction(), bundleCostAt(), costAt(), costInputSchema, listCosts() (+18 more)

### Community 52 - "finance.service.ts"
Cohesion: 0.14
Nodes (25): dynamic, FinancePage(), iso(), Kpi(), MiniBars(), CivilDate, localParts(), STORE_TIMEZONE (+17 more)

### Community 53 - "confirmar-email/page.tsx"
Cohesion: 0.13
Nodes (21): customerAccount, socialLogin, ConfirmEmailPage(), dynamic, metadata, dynamic, metadata, SignupPage() (+13 more)

### Community 54 - "c/[slug]/page.tsx"
Cohesion: 0.13
Nodes (23): catalogPageSize, productPage, searchExamples, storefrontHome, hasQuery(), loadCatalog(), Raw, CatalogPage() (+15 more)

### Community 55 - "modules/ops/readiness.ts"
Cohesion: 0.14
Nodes (26): main(), getNavBadges(), adminCheck(), catalogChecks(), Check, CheckStatus, Env, envChecks() (+18 more)

### Community 56 - "analytics.service.ts"
Cohesion: 0.15
Nodes (27): CHANNEL_LABEL, ChannelCode, CHANNELS, COMPARE_PAGE, DEVICE_LABEL, eventScope(), Funnel, FUNNEL_STEPS (+19 more)

### Community 57 - "attachment-validate.ts"
Cohesion: 0.13
Nodes (20): detectImageType(), InvalidImageError, SanitizedImage, sanitizeImage(), stripJpeg(), stripPng(), stripWebp(), chunk() (+12 more)

### Community 58 - "scripts"
Cohesion: 0.07
Nodes (27): scripts, build, db:generate, db:migrate, db:migrate:dev, db:migrate:psql, db:migrate:status, db:seed (+19 more)

### Community 59 - "refunds.service.ts"
Cohesion: 0.12
Nodes (25): sendOnce(), sendRefundEmail(), refundPayment(), ACTIVE_REFUND_STATUSES, afterRefundCompleted(), AttemptClass, classifyRefundAttempt(), LockedPayment (+17 more)

### Community 60 - "search.service.ts"
Cohesion: 0.16
Nodes (15): legacySearchIds(), damerau(), NormalizedQuery, postgresSearchBackend, Candidate, RankedHit, VocabKind, VocabMatch (+7 more)

### Community 61 - "audit.service.ts"
Cohesion: 0.16
Nodes (18): createCategoryAction(), deleteCategoryAction(), done(), updateCategoryAction(), createBrandAction(), deleteBrandAction(), done(), updateBrandAction() (+10 more)

### Community 62 - "cn"
Cohesion: 0.12
Nodes (19): AdminMenuGroup, STATE_LABEL, AttentionDetailPage(), dt(), dynamic, EVENT, AttentionActions(), VERB (+11 more)

### Community 63 - "returns.ts"
Cohesion: 0.12
Nodes (20): DECISION_LABEL, INSPECTION_DECISIONS, InspectionDecision, QUARANTINE_DECISIONS, QuarantineDecision, REFUND_CODE_LABEL, REFUND_STATUS_LABEL, RETURN_CONDITIONS (+12 more)

### Community 64 - "search-receipts.ts"
Cohesion: 0.14
Nodes (19): SEARCH, SEARCH_INSIGHTS, dynamic, GET(), limiter, Base, ingestSearchEvent(), SearchEventInput (+11 more)

### Community 65 - "20261001120000_support/migration.sql"
Cohesion: 0.15
Nodes (21): "users", "notification_deliveries", notification_deliveries_entity_type_entity_id_idx, notification_deliveries_event_key_key, notification_deliveries_status_next_attempt_at_idx, "support_attachments", support_attachments_case_id_idx, support_attachments_message_id_idx (+13 more)

### Community 66 - "accounts.ts"
Cohesion: 0.11
Nodes (7): E2E_ACCOUNTS, E2E_STAFF, pageErrors, pagesOf, pageErrors, staff(), watch()

### Community 67 - "busca/actions.ts"
Cohesion: 0.16
Nodes (18): changeStateAction(), addAliasAction(), back(), deactivateAliasAction(), discardAction(), generateSearchAiAction(), MOTIVOS, s() (+10 more)

### Community 68 - "carrinho/page.tsx"
Cohesion: 0.18
Nodes (19): MAINTENANCE_PATH, CartItem(), CartPage(), DOT, dynamic, EmptyCart(), metadata, compactLine() (+11 more)

### Community 69 - "package.json"
Cohesion: 0.09
Nodes (21): name, packageManager, private, version, class-variance-authority, clsx, eslint, eslint-config-next (+13 more)

### Community 70 - "analytics-clock.test.ts"
Cohesion: 0.17
Nodes (14): ANALYTICS_ML_ORDERS, main(), msUntilNextYearSP(), pastImportDate(), SAFE_MARGIN_MS, SP_OFFSET_MS, spLocal(), startOfYearSP() (+6 more)

### Community 71 - ""orders""
Cohesion: 0.13
Nodes (17): "orders", orders_customer_id_idx, orders_status_placed_at_idx, "shipments", shipments_order_id_idx, orders_idempotency_key_uq, "customer_access_codes", customer_access_codes_email_purpose_idx (+9 more)

### Community 72 - "entrar/actions.ts"
Cohesion: 0.18
Nodes (17): ActionState, confirmEmailAction(), forgotPasswordAction(), loginAction(), logoutAction(), resetPasswordAction(), signupAction(), track() (+9 more)

### Community 73 - "business-overview.service.ts"
Cohesion: 0.16
Nodes (19): Bucket, bucketOf(), BusinessOverview, getBusinessOverview(), n(), Reading, series(), SeriesPoint (+11 more)

### Community 74 - "env.ts"
Cohesion: 0.12
Nodes (15): envSchema, optional, parseEnv(), productionRequired, E2E_ENV, PORT, present, REAL_CREDENTIALS (+7 more)

### Community 75 - "marketplace.service.ts"
Cohesion: 0.23
Nodes (17): connectAction(), disconnectAction(), done(), readOrdersAction(), syncListingsAction(), connectInputSchema, connectMercadoLivre(), disconnectMercadoLivre() (+9 more)

### Community 76 - "compilerOptions"
Cohesion: 0.10
Nodes (19): compilerOptions, allowJs, esModuleInterop, incremental, isolatedModules, jsx, lib, module (+11 more)

### Community 77 - "product-view.tsx"
Cohesion: 0.25
Nodes (12): publicAvailabilityLabels, ProductGallery(), ProductView(), SectionTitle(), ReturnNotice(), ProductArt(), ProductTile(), TileGrid() (+4 more)

### Community 79 - "(storefront)/layout.tsx"
Cohesion: 0.22
Nodes (14): FOOTER_GROUPS, StoreLayout(), BrandMark(), BrandName(), Opt, SearchCombobox(), Sug, ACCOUNT_LINKS (+6 more)

### Community 80 - "home-demo.ts"
Cohesion: 0.16
Nodes (13): DemoProductPage(), dynamic, metadata, DEMO_PRODUCTS, DemoDetail, DemoEntry, demoProductPage(), ENTRIES (+5 more)

### Community 81 - "street-autocomplete.tsx"
Cohesion: 0.22
Nodes (13): addressLookup, BR_STATES, Addr, candidateLabel(), createLatest(), KEYS, mergeAutofill(), streetSearchReadiness() (+5 more)

### Community 82 - "dependencies"
Cohesion: 0.12
Nodes (17): dependencies, @aws-sdk/client-s3, class-variance-authority, clsx, dotenv, lucide-react, next, next-auth (+9 more)

### Community 83 - ""inventory_movements""
Cohesion: 0.14
Nodes (14): "inventory_movements", inventory_movements_product_id_created_at_idx, "stock_reservations", stock_reservations_product_id_status_idx, stock_reservations_status_expires_at_idx, inventory_movements_cache, recompute_stock_cache(), stock_reservations_cache (+6 more)

### Community 84 - "prepare-after-sales.ts"
Cohesion: 0.21
Nodes (13): fixturePdf(), ADDR, main(), order(), setState(), ADDR, advance(), main() (+5 more)

### Community 85 - "support-ui.tsx"
Cohesion: 0.19
Nodes (14): PhotoUpload(), Category, choice(), Composer(), Intent, Limits, newKey(), NewSupportCase() (+6 more)

### Community 86 - "lucide-react"
Cohesion: 0.23
Nodes (12): lucide-react, LookupState, requestOrderCodeAction(), verifyOrderCodeAction(), dynamic, metadata, MyOrdersPage(), GuestLookup() (+4 more)

### Community 87 - "auth-forms.tsx"
Cohesion: 0.45
Nodes (14): resendConfirmationAction(), Card(), ConfirmEmailForm(), ErrorBox(), Field(), ForgotPasswordFlow(), inputCls, LoginForm() (+6 more)

### Community 88 - "fixture-gateway.ts"
Cohesion: 0.17
Nodes (7): byKey, executed, FixturePaymentGateway, FxPayment, save(), STORE, toStatus()

### Community 89 - "GatewayCallError"
Cohesion: 0.17
Nodes (3): GatewayCallError, RefundResult, FakeProvider

### Community 90 - "r37-rollback.test.ts"
Cohesion: 0.14
Nodes (6): base, DOWN_EXC, DOWN_R37, pg, PgClient, Row

### Community 91 - "handleWebhook"
Cohesion: 0.25
Nodes (11): dynamic, POST(), handleWebhook(), isAcceptableContentType(), isSafeResourceId(), ParsedWebhookBody, parseWebhookBody(), readLimitedBody() (+3 more)

### Community 92 - "requireCustomer"
Cohesion: 0.26
Nodes (11): ProfileState, removeAddressAction(), saveProfileAction(), AccountData(), dynamic, metadata, ProfileForm(), requireCustomer() (+3 more)

### Community 93 - "seguranca/page.tsx"
Cohesion: 0.24
Nodes (11): changePasswordAction(), ChangePasswordState, AccountSecurity(), dynamic, fmt(), metadata, PASSWORD_HINT, ChangePasswordForm() (+3 more)

### Community 94 - "normalize.ts"
Cohesion: 0.31
Nodes (11): canonicalCode(), foldText(), modelTokens(), normalizePitch(), normalizeQuery(), pitchOfToken(), trigramSimilarity(), mark() (+3 more)

### Community 95 - "rank.ts"
Cohesion: 0.36
Nodes (13): searchText(), tokenize(), wordSimilarity(), AMBIENTES, attributeConflict(), attributeIntents(), covers(), queryVariants() (+5 more)

### Community 96 - "devDependencies"
Cohesion: 0.15
Nodes (13): devDependencies, eslint, eslint-config-next, @eslint/eslintrc, @playwright/test, tailwindcss, @tailwindcss/postcss, tsx (+5 more)

### Community 97 - "stage26.spec.ts"
Cohesion: 0.19
Nodes (9): adminLogin(), customer(), noOverflow(), O, pageErrors, S, shots(), watch() (+1 more)

### Community 98 - "mercadopago-gateway.ts"
Cohesion: 0.18
Nodes (9): mapRefundStatus(), methodToMp, MP_EXTERNAL_REFERENCE, MP_PAYMENT_ID, MpPayment, MpRefund, parseRefund(), ProviderRefund (+1 more)

### Community 99 - "mp-refund.test.ts"
Cohesion: 0.18
Nodes (7): classifyHttpFailure(), classifyTransportError(), safeRefundRaw(), transportCode(), gw(), Handler, norm()

### Community 100 - "MercadoPagoGateway"
Cohesion: 0.21
Nodes (5): mapStatus(), MercadoPagoGateway, safeRaw(), CreatePaymentInput, WebhookVerification

### Community 101 - "context-builder.ts"
Cohesion: 0.23
Nodes (12): buildInsightContext(), BuiltContext, HISTORY_ACTIONS, insightFingerprint(), MAX_CONTEXT_CHARS, PROMPT_VERSION, sha(), Source (+4 more)

### Community 102 - "search-aliases.service.ts"
Cohesion: 0.19
Nodes (12): AddAliasInput, AddAliasResult, addSearchAlias(), ALIAS_KINDS, AliasKind, AliasRow, clean(), deactivateSchema (+4 more)

### Community 103 - ""analytics_events""
Cohesion: 0.27
Nodes (10): "analytics_events", analytics_events_order_idx, analytics_events_product_time_idx, analytics_events_session_idx, analytics_events_time_idx, analytics_events_type_time_idx, analytics_events_search_session_idx, "search_aliases" (+2 more)

### Community 104 - "reset.sh"
Cohesion: 0.18
Nodes (9): ADDRESS_LOOKUP_PROVIDER, APP_ENV, EMAIL_TRANSPORT, fixture(), LOGISTICS_PROVIDER_MODE, PAYMENT_GATEWAY_MODE, reset.sh script, PATH (+1 more)

### Community 105 - ""order_items""
Cohesion: 0.22
Nodes (10): "categories", "order_items", order_items_order_id_idx, order_items_product_id_idx, "promotion_items", "promotions", "commercial_events", commercial_events_starts_on_idx (+2 more)

### Community 106 - "rank.test.ts"
Cohesion: 0.20
Nodes (10): explain(), ALL, DH, ids(), MRV208, MRV412, PCB, PIXIN (+2 more)

### Community 107 - "customer-account.test.ts"
Cohesion: 0.27
Nodes (8): admin, flush(), guestOrder(), lastCode(), mails(), register(), resetWith(), sent

### Community 108 - "buscar/page.tsx"
Cohesion: 0.24
Nodes (7): limiter, metadata, SearchPage(), SearchTracker(), sent, fired, Props

### Community 109 - "store-settings.service.ts"
Cohesion: 0.27
Nodes (9): COMPANY_FIELDS, CompanyKey, companySchema, formatCnpj(), isValidCnpj(), PENDENTE(), POLICY_FIELDS, PolicyKey (+1 more)

### Community 111 - "stage25.spec.ts"
Cohesion: 0.24
Nodes (5): admin(), customer(), pageErrors, S, watch()

### Community 112 - "ref_node_path"
Cohesion: 0.28
Nodes (5): DevOutbox(), dynamic, metadata, OUTBOX_DIR, readOutbox()

### Community 114 - "conta.spec.ts"
Cohesion: 0.25
Nodes (5): asCustomer(), login(), OUTBOX, sessions, SUBJECT

### Community 115 - "stage26a.spec.ts"
Cohesion: 0.31
Nodes (7): admin(), customer(), noOverflow(), pageErrors, shots(), watch(), WIDTHS

### Community 116 - "eslint.config.mjs"
Cohesion: 0.25
Nodes (5): compat, __dirname, eslintConfig, __filename, @eslint/eslintrc

### Community 117 - "ref_node_child_process"
Cohesion: 0.32
Nodes (6): c(), post(), guardName(), harness(), runReset(), url()

### Community 118 - "r37.spec.ts"
Cohesion: 0.32
Nodes (4): fabio(), pageErrors, staff(), watch()

### Community 119 - ""quotes""
Cohesion: 0.48
Nodes (6): "quotes", "quote_attachments", quote_attachments_quote_id_idx, "quote_issues", quote_issues_issue_code_idx, "quote_maintenance"

### Community 120 - "password-policy.ts"
Cohesion: 0.43
Nodes (5): COMMON, customerPasswordError(), isPattern(), normalize(), KNOWN_WEAK_PASSWORDS

### Community 123 - "security-headers.ts"
Cohesion: 0.50
Nodes (3): buildSecurityHeaders(), HeaderEntry, nextConfig

### Community 124 - "20260924120000_attention_tracking/migration.sql"
Cohesion: 0.70
Nodes (4): "attention_events", attention_events_item_idx, "attention_items", attention_items_state_idx

### Community 125 - "db-guard.sh"
Cohesion: 0.60
Nodes (4): e2e_db_name_from_url(), e2e_is_test_db_name(), require_test_database(), db-guard.sh script

### Community 126 - "cart.session.ts"
Cohesion: 0.50
Nodes (3): CART_COOKIE, newCartToken(), ensureCartToken()

### Community 127 - "engines"
Cohesion: 0.67
Nodes (3): engines, node, pnpm

## Knowledge Gaps
- **971 isolated node(s):** `State`, `Mode`, `Ev`, `MarginEstimate`, `PriceSource` (+966 more)
  These have ≤1 connection - possible missing edges. (Counts symbols only; 1302 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **27 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `next` connect `next` to `vitest`, `audit`, `support.service.ts`, `collect.ts`, `runAdminAction`, `promocoes/page.tsx`, `PageHeader`, `maintenance.service.ts`, `insights.service.ts`, `address.service.ts`, `pedidos/[numero]/page.tsx`, `promotions.service.ts`, `checkout-flow.tsx`, `products.schema.ts`, `Button`, `Db`, `currentUser`, `pos-venda/[id]/page.tsx`, `catalog-view.tsx`, `Section`, `customer-session.ts`, `index.tsx`, `catalog.service.ts`, `ValidationError`, `purchase-panel.tsx`, `seo.service.ts`, `atendimento/actions.ts`, `(storefront)/page.tsx`, `imports.service.ts`, `confirmar-email/page.tsx`, `c/[slug]/page.tsx`, `audit.service.ts`, `cn`, `search-receipts.ts`, `busca/actions.ts`, `carrinho/page.tsx`, `package.json`, `entrar/actions.ts`, `marketplace.service.ts`, `product-view.tsx`, `(storefront)/layout.tsx`, `home-demo.ts`, `support-ui.tsx`, `lucide-react`, `auth-forms.tsx`, `handleWebhook`, `requireCustomer`, `seguranca/page.tsx`, `ref_node_path`, `security-headers.ts`, `cart.session.ts`?**
  _High betweenness centrality (0.102) - this node is a cross-community bridge._
- **Why does `Db` connect `Db` to `vitest`, `products.service.ts`, `audit`, `support.service.ts`, `rbac.ts`, `payments.service.ts`, `inventory.service.ts`, `collect.ts`, `customer-account.service.ts`, `runAdminAction`, `promocoes/page.tsx`, `PageHeader`, `maintenance.service.ts`, `insights.service.ts`, `ai-insights.service.ts`, `promotions.service.ts`, `Button`, `notifications.service.ts`, `currentUser`, `shipping/tracking.service.ts`, `requirePermission`, `pos-venda/[id]/page.tsx`, `Section`, `returns.service.ts`, `customer-session.ts`, `shipping.service.ts`, `index.tsx`, `catalog.service.ts`, `suggestions.ts`, `ValidationError`, `customer-auth.service.ts`, `auth.service.ts`, `attention.service.ts`, `engine.service.ts`, `search-insights.test.ts`, `atendimento/actions.ts`, `imports.service.ts`, `finance.service.ts`, `modules/ops/readiness.ts`, `analytics.service.ts`, `refunds.service.ts`, `search.service.ts`, `audit.service.ts`, `search-receipts.ts`, `analytics-clock.test.ts`, `business-overview.service.ts`, `marketplace.service.ts`, `prepare-after-sales.ts`, `context-builder.ts`, `search-aliases.service.ts`, `customer-account.test.ts`, `store-settings.service.ts`?**
  _High betweenness centrality (0.093) - this node is a cross-community bridge._
- **Why does `vitest` connect `vitest` to `products.service.ts`, `audit`, `support.service.ts`, `rbac.ts`, `payments.service.ts`, `inventory.service.ts`, `collect.ts`, `customer-account.service.ts`, `maintenance.service.ts`, `address.service.ts`, `checkout-flow.tsx`, `products.schema.ts`, `notifications.service.ts`, `Db`, `shipping/tracking.service.ts`, `pos-venda/[id]/page.tsx`, `catalog-view.tsx`, `suggestions.ts`, `purchase-panel.tsx`, `auth.service.ts`, `search-insights.test.ts`, `atendimento/actions.ts`, `(storefront)/page.tsx`, `finance.service.ts`, `attachment-validate.ts`, `returns.ts`, `busca/actions.ts`, `carrinho/page.tsx`, `package.json`, `analytics-clock.test.ts`, `env.ts`, `home-demo.ts`, `street-autocomplete.tsx`, `r37-rollback.test.ts`, `normalize.ts`, `mp-refund.test.ts`, `rank.test.ts`, `customer-account.test.ts`, `ref_node_path`, `ref_node_child_process`, `password-policy.ts`?**
  _High betweenness centrality (0.064) - this node is a cross-community bridge._
- **What connects `State`, `Mode`, `Ev` to the rest of the system?**
  _971 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `vitest` be split into smaller, more focused modules?**
  _Cohesion score 0.04226475279106858 - nodes in this community are weakly interconnected._
- **Should `products.service.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.04541935483870968 - nodes in this community are weakly interconnected._
- **Should `audit` be split into smaller, more focused modules?**
  _Cohesion score 0.04603669089650398 - nodes in this community are weakly interconnected._