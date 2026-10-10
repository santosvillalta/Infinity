# 02 — Arquitetura

> [Índice da documentação](../README.md) › **Arquitetura**

> Versão 2 — validada contra o briefing oficial e os dados do Mercado Livre. Substitui a v1.
> Pergunta-guia em toda decisão: *isso torna o sistema mais fácil ou mais difícil de manter?*

---

## 1. Visão de produto

Um catálogo central alimenta **N canais de venda**:

```
                 ┌──────────────── CATÁLOGO CENTRAL ────────────────┐
                 │ products · offers · bundles · costs · inventory   │
                 └───────────────┬───────────────────┬──────────────┘
                                 │                   │
                    ┌────────────▼──────┐   ┌────────▼──────────────┐
                    │ canal "site"      │   │ canal "mercado_livre" │   … futuros
                    │ (esta aplicação)  │   │ MercadoLivreAdapter   │
                    │ preços do site    │   │ listings, preços ML,  │
                    │ pedidos do site   │   │ pedidos importados    │
                    └───────────────────┘   └───────────────────────┘
```

Regra central: **produto físico ≠ oferta ≠ anúncio.**
- `product` — a peça (Pixel P3.9 outdoor). Tem custo, estoque em unidade base, especificações.
- `product_offer` — a forma de venda no site (pack de 100 / 500 / 1.000; unidade). Tem preço, pack_qty, quantidade mínima.
- `marketplace_listing` — o anúncio em um canal externo (MLB…), com título, preço, estoque e SKU **daquele canal**, apontando para uma oferta/produto.
- `bundle` — produto composto (kit manutenção), com `bundle_items` (BOM).

## 2. Stack (confirmada)

| Camada | Escolha | Justificativa curta |
|---|---|---|
| App | **Next.js 15 (App Router) + TypeScript** | SSR/SSG para SEO, API e UI num único deploy, ecossistema com muitos devs no Brasil, código que IAs leem bem |
| Banco | **PostgreSQL 16** | Integridade relacional, `pg_trgm` para busca tolerante, JSONB para especificações variáveis, views para o financeiro |
| ORM | **Prisma 6** | Schema legível = documentação; migrations e seed versionados |
| UI | **Tailwind + shadcn/ui** | Componentes copiados para o repo, sem lock-in |
| Validação | **Zod** | Mesmo schema no cliente e no servidor |
| Auth | **Auth.js v5**, senha **Argon2id**, RBAC por papel/permissão | |
| Jobs | Tabela `jobs` no Postgres (polling) | Sem Redis no início; webhooks/e-mails reprocessáveis |
| E-mail | Interface `EmailSender`; adapter inicial **Resend** (provedor pode ser trocado) | |
| Storage | Interface `FileStorage`; adapter **S3-compatível** (Cloudflare R2 no início) | |
| Testes | **Vitest** (regras) + **Playwright** (fluxo de compra) | |

## 3. Camadas e regras de dependência

```
src/app (páginas, route handlers)  →  src/modules/*  →  prisma
                                          │
                                          └→ src/integrations/* (só via interfaces)
```

1. `app/` nunca importa `prisma` nem `integrations/` diretamente; só chama serviços de `modules/`.
2. `modules/` não conhece React nem HTTP. Entrada e saída são tipos/Zod.
3. `integrations/` implementa interfaces definidas em `modules/*/ports/`; a escolha do adapter vem de `config/` + `settings`.
4. Toda constante de negócio vive em `config/*.ts` (código) ou `settings` (painel). Segredos só em `process.env` via `config/env.ts` (validado com Zod na inicialização).
5. Dinheiro em **centavos inteiros**; datas UTC no banco; fuso de exibição `America/Sao_Paulo`.
6. O servidor **recalcula** preço, promoção, cupom, frete, estoque e total em cada mutação do checkout; o cliente envia só IDs, quantidades, CEP e escolhas.
7. Leitura pública passa por repositórios `*.public-repo.ts` que **não selecionam** colunas internas (custo, margem, estoque exato, dados de canal).
8. Toda mutação relevante grava `audit_logs` dentro da mesma transação.

## 4. Estrutura de pastas

```
infinity-store/
├── PROJECT_CONTEXT.md            ← leia primeiro (humanos e IAs)
├── README.md
├── docs/                         ← 01…05 + guias operacionais (adicionados por etapa)
├── .env.example                  ← todas as variáveis, comentadas
├── config/
│   ├── env.ts        (Zod sobre process.env)      ├── pricing.ts     (margem mín., desconto máx.)
│   ├── store.ts      (defaults exibíveis)          ├── shipping.ts    (providers, fallback, embalagem default)
│   ├── checkout.ts   (passos, pedido mínimo)       ├── payments.ts    (gateways, parcelas)
│   ├── order-status.ts (máquina de estados)        ├── channels.ts    (canais habilitados)
│   ├── roles.ts      (papéis × permissões)         └── analytics.ts
├── prisma/  { schema.prisma, migrations/, seed.ts, seed/*.ts }
├── src/
│   ├── app/
│   │   ├── (storefront)/  home, c/[slug], p/[slug], busca, carrinho, checkout/*, conta/*, orcamento, institucional/*
│   │   ├── (admin)/admin/ dashboard, produtos, categorias, marcas, estoque, precos, pedidos, orcamentos,
│   │   │                  clientes, financeiro, frete, pagamentos, integracoes, configuracoes, usuarios, logs
│   │   └── api/           webhooks/{mercadopago,melhorenvio}, shipping/quote, search, sitemap.xml, robots.txt, health
│   ├── modules/
│   │   ├── products/ categories/ brands/ bundles/     (catálogo)
│   │   ├── inventory/ pricing/ costs/                 (estoque, preços, custos)
│   │   ├── cart/ checkout/ orders/ payments/ shipping/ quotes/ customers/
│   │   ├── finance/ marketplace/ imports/
│   │   ├── users/ auth/ settings/ audit/ notifications/ search/
│   │   └── <modulo>/ { *.service.ts, *.repo.ts, *.public-repo.ts?, *.schema.ts, *.types.ts, ports/?, __tests__/ }
│   ├── integrations/
│   │   ├── payments/  { mercadopago/ }              implementa modules/payments/ports/PaymentGateway
│   │   ├── shipping/  { melhorenvio/, internal-table/, pickup/ }   implementa ShippingProvider
│   │   ├── marketplace/ { mercadolivre/ }           implementa SalesChannel
│   │   ├── email/     { resend/ }                   implementa EmailSender
│   │   └── storage/   { s3/ }                       implementa FileStorage
│   ├── components/ { ui/, storefront/, admin/ }
│   ├── lib/ { db.ts, money.ts, dates.ts (weekStart), slug.ts, cep.ts, logger.ts, rate-limit.ts }
│   └── jobs/ { process-webhooks.ts, send-emails.ts, expire-reservations.ts, low-stock.ts }
├── scripts/ { import/, backup/, dev/ }
└── tests/ { e2e/, fixtures/ }
```

## 5. Interfaces de integração (ports)

```ts
// modules/payments/ports/payment-gateway.ts
interface PaymentGateway {
  id: 'mercadopago' | 'pagarme' | string
  createPayment(input: CreatePaymentInput): Promise<PaymentResult>      // pix | credit_card | boleto
  getPayment(externalId: string): Promise<PaymentStatusResult>          // polling / conciliação
  refund(externalId: string, amountCents?: number): Promise<RefundResult>
  cancel(externalId: string): Promise<void>
  verifyWebhook(headers, rawBody, query): WebhookVerification            // assinatura + idempotência
  parseWebhook(payload): NormalizedPaymentEvent
}

// modules/shipping/ports/shipping-provider.ts
interface ShippingProvider {
  id: 'melhorenvio' | 'internal_table' | 'pickup' | string
  quote(input: QuoteInput): Promise<ShippingOption[]>                   // origem, destino, volumes
  createShipment?(order): Promise<ShipmentResult>                       // etiqueta (fase 2)
  track?(trackingCode): Promise<TrackingEvent[]>
}

// modules/marketplace/ports/sales-channel.ts
interface SalesChannel {
  id: 'mercado_livre' | string
  fetchListings(): Promise<ExternalListing[]>
  fetchOrders(since: Date): Promise<ExternalOrder[]>
  pushPrice?(listingId, priceCents): Promise<void>                      // só com confirmação explícita
  pushStock?(listingId, qty): Promise<void>
}
```

Adapters do MVP: `MercadoPagoGateway`, `MelhorEnvioProvider`, `InternalTableProvider`, `PickupProvider`. `MercadoLivreAdapter` entra na Etapa 20 com `fetchListings/fetchOrders` (leitura) antes de qualquer `push`.

## 6. Pagamento — decisão e verificação de documentação

Gateway do MVP: **Mercado Pago, Checkout Bricks (Payment Brick)** com criação do pagamento no servidor (`POST /v1/payments` via SDK Node oficial `mercadopago`).
Verificado na documentação oficial (set/2026):
- Payment Brick cobre cartão (tokenizado no navegador), PIX (QR no site) e boleto num único componente; o `onSubmit` entrega exatamente o payload que o backend usa para criar o pagamento.
- Webhooks trazem o header `x-signature` (`ts` + `v1`); validação por HMAC-SHA256 sobre o template `id:[data.id];request-id:[x-request-id];ts:[ts];` com a chave secreta da aplicação. **IPN está sendo descontinuado** — usar só Webhooks.
- Ambientes de teste: credenciais de teste + contas de teste no painel de desenvolvedor.
- Estorno: `POST /v1/payments/{id}/refunds` (total/parcial); cancelamento: `PUT /v1/payments/{id}` com `status=cancelled` (só pendentes).
Fluxo: pedido `awaiting_payment` → pagamento criado → webhook **e** polling (job) → `payments.status` → `orders.status` → estoque baixado só em `paid`.
Trade-off documentado: taxa de cartão acima de Pagar.me/Stripe; compensado pela conta CNPJ já existente, PIX a 0,99 % e antifraude incluso. Segundo gateway entra sem tocar no checkout (interface acima).

## 7. Frete — decisão e verificação

Provedor principal: **Melhor Envio**, endpoint `POST /api/v2/me/shipment/calculate` (cotação por produtos: peso, dimensões, valor segurado, quantidade), autenticação OAuth2 (`shipping-calculate` no MVP; `shipping-checkout/generate/print/tracking` na Fase 2), com **sandbox** próprio. Token de acesso + refresh guardados criptografados em `integrations.config`; job renova.
Fallback obrigatório: `InternalTableProvider` (tabela por faixa de CEP × peso, editável no painel). Se a API falhar ou passar do timeout (`config/shipping.ts: quoteTimeoutMs`), o carrinho mostra a tabela interna com aviso "prazo estimado".
`PickupProvider`: retirada, custo zero, exige `settings.store.pickup_address`.
Empacotamento: no MVP, um volume por item (dimensões do SKU × pack); regra de caixa padrão na Fase 2 (`[CONFIGURAR_EMBALAGENS]`).

## 8. Papéis e permissões

`config/roles.ts` define permissões atômicas (`products.read`, `products.write`, `inventory.write`, `orders.read`, `orders.status`, `finance.read`, `costs.read`, `costs.write`, `quotes.write`, `settings.write`, `users.write`, `integrations.write`, `audit.read`) e papéis iniciais:

| Papel | Permissões |
|---|---|
| `admin` | todas |
| `financeiro` | finance.read, costs.read/write, orders.read, audit.read |
| `estoque` | products.read/write, inventory.write, costs.read |
| `atendimento` | customers.read/write, orders.read/status, quotes.write |

Custo/margem só aparecem para quem tem `costs.read`/`finance.read` — inclusive na API do painel, não só na tela.

## 9. Segurança (o que a implementação obrigatoriamente faz)

Argon2id; sessões HttpOnly/SameSite=Lax; CSRF em mutações do painel (Server Actions com origin check + token); RBAC verificado no serviço; rate limit em login, checkout, cotação e busca; Zod em toda entrada; Prisma (parametrizado); sanitização de HTML de descrições (allow-list); CSP; webhooks: assinatura + `webhook_inbox` idempotente; segredos só em env; logs sem dados pessoais; backups diários (`pg_dump` → storage); LGPD: coleta mínima, consentimento registrado, exportação/anonimização de cliente no painel.

## 10. Infraestrutura (reavaliada, não garantida)

| Item | Início | Quando crescer |
|---|---|---|
| App | Vercel Hobby (não comercial) → **Vercel Pro** ou VPS Docker (Hetzner/Contabo ~R$ 30–60) | idem |
| Postgres | Neon/Supabase free → pago ao passar limites; ou no VPS | RDS/managed |
| Storage | Cloudflare R2 (10 GB grátis) | idem |
| E-mail | Resend free (3 k/mês) | plano pago |
| Domínio | Registro.br ~R$ 40/ano | — |
| Gateway / frete | só % por venda / só etiqueta | — |

Estimativa: **R$ 0–220/mês** para começar; confirmada como faixa, não como valor. Decisão de hospedagem definitiva fica para a Etapa 22 com os dados de volume reais.
