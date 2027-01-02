# PROJECT_CONTEXT.md — Infinity LED (Infinity Technology Store)

> **Leia este arquivo antes de qualquer alteração.** Ele responde: o que o sistema faz, como está organizado, onde alterar cada coisa e quais regras não podem ser quebradas. **É uma FOTO DE HOJE (22/12/2026), curta de propósito** — não é diário.
>
> **Regra de manutenção (dono, 08/12/2026):** PR novo **atualiza a foto** — troca o texto que mudou, não acrescenta linha de "o que este PR fez". O **histórico** (o que cada PR/etapa entregou, números, SHAs de época, decisões datadas) vai para o diário em [`docs/08-historico/DIARIO_PROJECT_CONTEXT.md`](docs/08-historico/DIARIO_PROJECT_CONTEXT.md) e [`docs/08-historico/DIARIO_CURRENT_STATE.md`](docs/08-historico/DIARIO_CURRENT_STATE.md). O estado de hoje (produção, abertos, decisões vigentes) está em [`docs/00-comece-aqui/CURRENT_STATE.md`](docs/00-comece-aqui/CURRENT_STATE.md).

## 1. O que este sistema é e como está hoje

E-commerce próprio da **Infinity LED** (nome da loja decidido pelo dono em 10/11/2026; a empresa e o logo seguem "Infinity Technology"; `storeDefaults.name` e `NOME_DA_LOJA_E_TERMOS.md`) — manutenção, peças e componentes para painéis de LED: pixels, PCBs/módulos, receiving cards Novastar/DH, CIs, kits. A empresa também vende no Mercado Livre; o site é o segundo canal, com catálogo, estoque, custos e pedidos **centralizados** e integrados ao ML (hoje só leitura de anúncios e vendas, mais aviso de venda; sincronizar preço/estoque exige confirmação do administrador).

**Estado em 31/12/2026:** a loja está **no ar** em `infinityled.com.br` (Hostinger VPS atrás do Cloudflare "Full (strict)"), com **pagamento online em modo produção** (Mercado Pago, só pelo Checkout Pro). **produção = `5ac003c7`** (31/12, 12h10; entre outros, a ficha do cliente, o frete grátis na entrega mais barata, o preço do envio no pedido e a imagem nova do link). 72 migrations no ar e na `main` (a última: `20261230120000_products_delete_permission`). Antes dela, `c0ee7f00` (30/12), `003b6bbe` (30/12), `1960d2ff` (29/12) e `46c4e12b` (28/12); o que entrou em cada uma e como voltar está em `docs/00-comece-aqui/CURRENT_STATE.md` §1. A versão anterior, `faf59139` (27/12; #261 a #264), trouxe **2 migrations** (`20261222140000_guides` e `20261227120000_ml_import_cost_estimated`), então voltar para `603da42a` exige os dois `.down.sql` antes. O CI roda no GitHub (`CI_RUNNER=ubuntu-24.04`).

O que ainda está aberto, a ordem do que vem e as decisões vigentes do dono ficam em `CURRENT_STATE.md`, `NEXT_STEPS.md` e `docs/06-riscos-e-bugs/RISK_REGISTER.md` (o veredito de lançamento escrito em `LAUNCH_READINESS.md` é de 24/10 e está desatualizado — quem o atualiza é a coordenação).

**Desligado por padrão no código** (liga só por decisão do dono, no painel ou no servidor): retirada expressa por app, medição de anúncios do Google (Consent Mode), pedido de avaliação por e-mail, "Entrar com o Google", a Infinity AI (trilho estacionado por decisão do dono). O estado real das chaves no servidor está no painel (Integrações/Status) e nas evidências de deploy — não neste arquivo.

## 2. Stack

Next.js 15 (App Router) · TypeScript · PostgreSQL 16 · Prisma · Tailwind + shadcn/ui · Zod · Auth.js v5 (Argon2id) · Vitest + Playwright · pnpm.
Integrações (todas atrás de interfaces): Mercado Pago (pagamento), Melhor Envio + tabela interna + retirada (frete), Resend (e-mail), S3/R2 (imagens), Mercado Livre (canal, leitura primeiro).

## 3. Mapa do repositório

| Caminho | O que é | Altere aqui quando… |
|---|---|---|
| `config/*.ts` | constantes de negócio e mapeamento de env | mudar limites, papéis, status, provedores habilitados |
| `prisma/schema.prisma` + `migrations/` | banco (documentado inline); regras SQL em `20260917180001_domain_rules` | criar/alterar entidade — sempre via migration (ver `docs/02-arquitetura/banco.md`) |
| `prisma/seed/` | dados iniciais (papéis, categorias, catálogo canônico, aliases) | catálogo base mudar |
| `src/modules/<dominio>/` | **regras de negócio** (`*.service.ts`), acesso a dados (`*.repo.ts`), validação (`*.schema.ts`), portas (`ports/`) | qualquer regra: preço, estoque, pedido, financeiro |
| `src/integrations/<tipo>/<provedor>/` | adapters externos | trocar/adicionar gateway, transportadora, canal, e-mail, storage |
| `src/app/(storefront)` | loja pública | páginas/UX de compra |
| `src/app/(admin)/admin` | painel | telas administrativas |
| `src/app/api` | webhooks, cotação, busca, sitemap | endpoints HTTP |
| `src/jobs/` | tarefas assíncronas (fila em Postgres) | webhooks, e-mails, expiração de reservas |
| `src/modules/imports/` | importação de vendas do Mercado Livre (`imports.service`; `ml-report` lê o Excel do ML, ou CSV; telas em `/admin/importacao`) e de produtos (`catalog-import`) | migração de dados |
| `src/modules/products/` | cadastro de produtos; a lista do painel separa os arquivados numa aba (`PRODUTOS_ARQUIVADOS.md`, R-227); "Excluir" um arquivado é marcar `deleted_at`, só Administrador (`delete-product.ts`, R-227 B2, ainda não instalado); toda escrita ligada a um produto recusa excluído (`live-product.ts`) | mudar produto, opção, foto ou a lista do painel (`products.service`); **escrita nova ligada a produto em qualquer módulo passa por `live-product.ts`**; na tela do cliente, a trava vem só na hora de gravar (nunca antes de leituras) |
| `scripts/` | `ci/` e `ci-runner/` (CI), `deploy/` (servidor de produção), `dev/`, `e2e/` (fixtures do E2E, só `_test`), `local/` (demonstração), `ops/` (prontidão, backup, privacidade, auditoria) | operação e desenvolvimento |
| `docs/` | `00-comece-aqui` · `01-negocio-e-dados` · `02-arquitetura` · `03-funcionalidades` · `04-pagamentos` · `05-seguranca` · `06-riscos-e-bugs` · `07-lancamento` · `08-historico` · `rollback` · `evidence` (índice: `docs/README.md`) | sempre que uma decisão mudar |

## 4. Conceitos centrais (não confundir)

- **Product** = peça física, com `sku` canônico (controlado pelo sistema), custo e estoque em **unidade base**.
- **ProductOffer** = forma de venda no site (pack de 100/500/1000, unidade). Preço vem de `channel_prices`.
- **MarketplaceListing** = anúncio em um canal externo (título, SKU, preço e estoque **daquele canal**). SKU do ML **nunca** é o canônico; identificadores antigos ficam em `product_aliases`.
- **Bundle** = kit de peças diferentes, com `bundle_items` (BOM). Pack da mesma peça **não** é bundle, é oferta.
  - Kit "vender sem estoque" (R-188): uma peça só passa do livre se o kit **e** a peça aceitam encomenda. Regra única `mayExceedStock`/`sellCeiling` (`inventory.service.ts`), usada pelo checkout, carrinho, página do produto e vitrine.
- **Consultas em lote (Arq. 29, `docs/03-funcionalidades/ARQ29_LOJA_MAIS_RAPIDA_LOTE.md`):** tudo que mostra preço, custo, margem ou estoque de MUITOS itens lê em lote e pela MESMA regra da leitura unitária — vitrine/busca/home (`publicOfferPriceMany`, `publicAvailabilityMany`, `getStockMany`), Produtos/Preços, **prévia de promoção** e **tela Custos** (`estimateMarginMany` + `marginFrom` = a conta única de `estimateMargin`; `costAtMany`/`saleUnitCostAtMany` chamam a mesma função SQL `product_cost_at`). Número de consultas fixo (não cresce com o catálogo), provado por `tests/db/helpers/query-counter.ts`. Carrinho, checkout e orçamento seguem em `resolveUnitPrice`, uma oferta por vez. Aplicar/desfazer planilha e importação de vendas renovam a loja (`revalidateStore`) só no sucesso.
- **Copiar dados do envio** (R-237 P1, `docs/03-funcionalidades/COPIAR_DADOS_ENVIO.md`): na Expedição do pedido (pago/em preparação/enviado, não retirada, com `orders.status`, sem hold nem exceção de estoque) o quadro "Dados para a etiqueta do Melhor Envio" monta nome, endereço, itens e pacote (cadastro de hoje, mesma regra `offerPackage`) e COPIA no navegador (`navigator.clipboard`); nenhum dado sai do navegador, nada é gravado. Regras puras: `src/modules/orders/shipment-label-data.ts`; leitura: `orderLabelVolumes`.
- **Volume da opção para o frete** (R-216, `docs/03-funcionalidades/PESO_DO_PACOTE.md`): fonte única `offerPackage` (`src/modules/shipping/offer-package.ts`) — peso e medidas do PACOTE quando preenchidos na opção de venda (os quatro ou nenhum, CHECK no banco), senão peso da unidade × pacote com as medidas da unidade; usada por carrinho/checkout, página do produto, "Testar frete", retirada expressa e `g:shipping_weight` do feed. **Onde se edita (R-235, `docs/03-funcionalidades/PESO_UM_LUGAR.md`):** o peso (da peça, em GRAMAS, e o pacote de cada opção) só na aba Frete e medidas do produto; a aba Venda só mostra "Frete usa: …"; mudança de 10× ou mais pede confirmação "de X para Y" (`weight-change-guard.tsx`, regra em `weight-input.ts`). Ordem das opções: `OFFER_ORDER` (`src/modules/products/offer-order.ts`), a de cima à venda com preço é a que a página abre e a que vai ao Google (`OPCAO_PADRAO_PAINEL.md`).
- **Retirada expressa por app** (Uber/99/motoboy em SP; `docs/03-funcionalidades/RETIRADA_EXPRESSA_PLANO.md`): módulo isolado `src/modules/pickup-express` (porta única `index.ts`), chave `pickup.express.enabled` **desligada por padrão**, código de 6 dígitos por HMAC com `PICKUP_CODE_SECRET` (sem segredo = desligada). Provedor `pickup_express` fora do cache de cotação; tabela `pickup_handoffs` (uma linha por pedido, o código não é guardado); portão único `pickupGateReason` (código e endereço só com o pagamento aprovado e nada bloqueando); `collectPickup` é o ÚNICO caminho do pedido expresso para "entregue" (envio e botões de status recusam). "Retirar na loja" antigo também só mostra o endereço depois do pagamento. Partes A a E no código: checkout, pedido, painel de entrega, vitrine e configuração em Frete. Ligar é decisão do dono e exige `PICKUP_CODE_SECRET` no servidor e a compra-teste real (roteiro em `RETIRADA_EXPRESSA_PLANO.md`).
- **SalesChannel** = `site` ou `mercado_livre` (ou futuros). Tarifa de marketplace (`marketplace_fee`) e taxa de gateway (`gateway_fee`) são colunas diferentes.
- **Order ≠ OrderItem.** Nº de pedidos = `COUNT(DISTINCT orders)`; itens = `SUM(order_items.quantity)`; ticket médio por pedido.

## 5. Regras que NÃO podem ser quebradas

1. **Nunca confiar no navegador.** Preço, desconto, frete, estoque e total são recalculados no servidor a cada mutação do checkout.
2. **Nunca expor dado interno ao público**: custo, margem, lucro, markup, tarifas, frete pago pela loja, imposto, estoque exato, dados de canal, credenciais. Leitura pública só via `*.public-repo.ts`.
3. **Preços**: resolvidos no servidor por (oferta, canal, quantidade, data); precedência estrita promotion > tier > wholesale > promo_price > regular; cupom é desconto de pedido (o link de parceiro aplica o cupom PRÓPRIO do parceiro pelo mesmo motor, um desconto por pedido: vale o maior entre ele e o cupom digitado; textos, cor e logo da faixa são do painel e só para quem tem o link; o preço cortado das telas sai só de `partner-price.ts` e nunca entra em leitura compartilhada, JSON-LD ou feed; no pedido mínimo, o desconto do parceiro não conta e o cupom digitado conta — `LINK_PARCEIRO.md`); preço nunca é copiado entre canais; promoção nunca altera o regular.
4. **Financeiro**: `lucro = faturamento − custo − tarifa − frete − imposto`; `margem = lucro / faturamento`. Produto sem custo → custo, lucro e margem **NULL** com alerta — nunca 0 nem 100 %.
5. **Custo é versionado** (`product_costs.valid_from`); a venda guarda `unit_cost_snapshot_cents` da sua data.
6. **Estoque é derivado** de `inventory_movements` + `stock_reservations`; nunca editar caches à mão. `inventory_movements` é **imutável** (correção = novo movimento). Baixa definitiva só em `paid` (`consume`); reserva em `awaiting_payment` com expiração; todas as operações são idempotentes e sob `FOR UPDATE` (ver `docs/03-funcionalidades/admin-estoque.md`).
7. **Frete de canal pode ser negativo** (subsídio ML). Não criar validação `>= 0` em `channel_order_items.shipping_cost_cents`.
8. **Semana começa na segunda-feira**, sempre via `lib/dates.ts: weekStart()`.
9. **Pedidos ML com sufixo `-A/-B`** são itens do mesmo pedido: importar como 1 `channel_order` + N itens; detectar duplicados pelos DOIS números da venda (pacote e pedido — R-163). Vínculo de identificador a produto só por escolha humana, sempre com a opção de venda.
10. **Imposto é configuração** (`settings.finance.tax_rate`, hoje 0 % por MEI). Nunca hard-code.
11. **Sem valores soltos no código**: constantes em `config/`, editáveis em `settings`, segredos só em `.env`.
12. **Integrações só via `ports/` + `integrations/`**; nenhum componente React chama API externa ou Prisma.
13. **Sincronização com canais (preço/estoque) só com confirmação explícita** do administrador e registro em `audit_logs`.
14. **Nunca inventar dados.** Faltou informação → placeholder `[CONFIGURAR_*]`/`[CONFIRMAR_*]` e linha em `docs/01-negocio-e-dados/05-DADOS-PENDENTES.md`.
15. **Toda mutação relevante gera `audit_logs`** na mesma transação.
16. Dinheiro em **centavos inteiros**; datas em UTC; exibição `America/Sao_Paulo`.
17. **Simples por fora, robusto por dentro** (`docs/01-negocio-e-dados/06-PRINCIPIOS-UX.md`): telas com poucos campos, defaults e linguagem simples; canal/vigência/autor/histórico são determinados pelo sistema, nunca pedidos ao usuário; nada de UUID digitado à mão. As planilhas não são dependência operacional.
18. **Dentro de `$transaction`, use só o `tx`** (R-230): nada de `db` global, direto ou por função que o usa por padrão; rastro que tem de sobreviver ao rollback é gravado depois da transação. `config/__tests__/transaction-client.test.ts` confere.
19. **A espera por conexão tem fim** (R-230b, 8 s): a gravação que guarda uma resposta externa sem outra forma de recuperar (ex.: id de estorno) repete **só a gravação**, condicional ao estado; o provedor não é chamado de novo.
20. **Um envio do carrinho vira um pedido** (R-231): a compra trava o cadastro (leve: o da sessão ou, sem sessão, o do e-mail digitado) e depois o carrinho, e só então lê os itens. O envio repetido vai para o pedido já criado só quando tela, entrega, cupom e dono conferem; na dúvida, "carrinho vazio". Ver `docs/03-funcionalidades/R-231_CARRINHO_ENVIADO_DUAS_VEZES.md`.
21. **Carrinho por link** (R-232): o link guarda só oferta e quantidade; preço, estoque e regras são os da loja na hora; abrir (pessoa, robô, prévia) não grava nada, só o botão. A imagem de prévia é a guardada: o que o painel mostra é o que o WhatsApp recebe. Quem escreve linhas de vários produtos toma os produtos de uma vez, por `id`, a ordem da compra.
22. **O nome da marca não se escreve em texto novo**: use `brand` de `config/brand-text.ts` (lê `config/store.ts › storeBrand`). A catraca `config/__tests__/brand-ratchet.test.ts` só deixa o número descer; prefixos internos (cookies, backup, chaves do navegador) NÃO se trocam. Ver `docs/03-funcionalidades/MARCA_FONTE_UNICA.md`.

## 6. Como fazer tarefas comuns

| Tarefa | Onde |
|---|---|
| Adicionar campo a produto | `schema.prisma` → migration → `products.schema.ts` (Zod) → `products.service.ts` → formulário em `app/(admin)/admin/produtos` → se público, `products.public-repo.ts` |
| Adicionar gateway de pagamento | criar `integrations/payments/<nome>/` implementando `PaymentGateway`; registrar em `config/payments.ts`; ligar em `settings` |
| Adicionar transportadora | `integrations/shipping/<nome>/` implementando `ShippingProvider`; registrar em `config/shipping.ts` |
| Adicionar canal de venda | `integrations/marketplace/<nome>/` implementando `SalesChannel`; linha em `sales_channels` |
| Rolagem do painel depois de salvar (a página fica onde estava; erro continua indo ao topo) | `src/components/admin/keep-scroll.tsx`, montado no `AdminShell` (`docs/03-funcionalidades/PAINEL_ROLAGEM.md`) |
| Tela de erro (a página quebrou: loja, painel, último recurso) | `src/app/global-error.tsx`, `src/app/error.tsx`, `src/app/(storefront)/error.tsx`, `src/app/(admin)/admin/error.tsx` (textos e regras puras em `src/lib/error-screen.ts`); nenhuma depende de banco, serviço ou sessão e nenhuma mostra a mensagem do erro (`docs/03-funcionalidades/PAGINA_DE_ERRO.md`) |
| Rascunho local do painel (texto longo guardado 12 h neste navegador) | `src/lib/draft-store.ts`, `src/components/admin/draft-guard.tsx`, `src/lib/offline-action.ts`; ligado só a produto (cadastro e editar), políticas, parceiros e guias; nunca senha, código nem dado de cliente; regra única: só salvar AQUELE texto, descartar AQUELE texto, Sair, 12 h ou outra pessoa entrar apagam (sessão vencida não apaga; "Restaurar" troca e nada se perde; o dono é quem tem a sessão no momento; a resposta de um envio só mexe no texto que ele enviou); avisa se o registro mudou antes de restaurar (`docs/03-funcionalidades/RASCUNHO_LOCAL.md`) |
| Menu do painel (11 linhas com abas no alto e busca "Ir para uma tela"; endereços e permissões iguais aos de antes) | `config/admin-menu.ts` (grupo = linha, itens = abas) e `src/components/admin/shell.tsx` (`docs/03-funcionalidades/PAINEL_MENU.md`) |
| Alterar regra de preço | `modules/pricing/pricing.service.ts` (`resolveUnitPrice`) + `config/pricing.ts` (precedência/estratégia) + testes |
| Alterar status de pedido permitidos | `config/order-status.ts` (máquina de estados) |
| Importar dados | `/admin/importacao` (`src/modules/imports`) → grava em `imports`/`import_rows` → aplicar só após validação |
| Trocar texto de política/WhatsApp/CEP | painel → Configurações (`settings`), não no código |

## 7. Comandos

```
pnpm install            pnpm dev               pnpm build            pnpm typecheck
pnpm test               pnpm test:watch        pnpm lint             pnpm test:e2e (Etapa 21)
docker compose up -d    (Postgres 16 local — Etapa 3)
pnpm db:migrate / db:seed / db:studio   (lista completa dos comandos: docs/00-comece-aqui/START_HERE.md §6)
```
Ambiente: Node 22, pnpm 9. `node_modules` exige filesystem com symlink (pnpm).

## 8. Variáveis de ambiente (ver `.env.example`)

`DATABASE_URL`, `AUTH_SECRET`, `APP_ENCRYPTION_KEY`, `NEXT_PUBLIC_SITE_URL`, `MP_PUBLIC_KEY`, `MP_ACCESS_TOKEN`, `MP_WEBHOOK_SECRET`, `ME_CLIENT_ID`, `ME_CLIENT_SECRET`, `ME_SANDBOX`, `RESEND_API_KEY`, `EMAIL_FROM`, `S3_ENDPOINT`, `S3_BUCKET`, `S3_ACCESS_KEY`, `S3_SECRET_KEY`, `ML_CLIENT_ID`, `ML_CLIENT_SECRET`, `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD`. Validadas por `config/env.ts` na inicialização.

## 9. Testes que definem o sistema

- `finance.week-2026-09-07.test.ts`: faturamento 1.613,73 · custo 770,00 · tarifa ML 265,91 · frete 140,45 · lucro 437,37 · margem 27,10 % · **6 pedidos / 8 itens / ticket 268,95**.
- Produto sem custo → margem NULL. Pedido com 2 itens → 1 order + 2 items. `-A/-B` → 1 pedido. Frete negativo aceito. `weekStart` = segunda. Reserva expira. Webhook sem assinatura válida rejeitado. Público não recebe colunas internas.

## 10. Decisões arquiteturais (ADR resumido)

| Decisão | Motivo | Alternativas descartadas |
|---|---|---|
| Next.js full-stack, um deploy | simplicidade para um operador; SEO; devs no Brasil | Laravel (duas linguagens), microserviços (complexidade), plataformas prontas (não atendem financeiro/orçamento/IA-friendly) |
| Produto ≠ oferta ≠ anúncio | ML tem N anúncios do mesmo item; estoque físico é um só | produto por anúncio (duplicaria estoque e custo) |
| Estoque em unidade base | pixel vendido em packs de 100/500/1000 com custo unitário único | estoque por pack |
| Mercado Pago no MVP | conta CNPJ existente, PIX 0,99 %, antifraude incluso, Bricks tokeniza no navegador | Pagar.me/Stripe (taxa menor, mas novo onboarding); ficam como 2º adapter |
| Melhor Envio + tabela interna + retirada | cotação real gratuita com fallback obrigatório | só Correios (contrato), Frenet (planos pagos) |
| Fila em Postgres | evitar Redis no início | BullMQ (quando volume exigir) |
| Financeiro em views | uma única fórmula, auditável, sem duplicar dados | tabelas de snapshot |
| Orçamento no MVP | parte do negócio hoje | Fase 2 |

## 11. Pendências de dados

Ver `docs/01-negocio-e-dados/05-DADOS-PENDENTES.md` (o que o dono ainda precisa fornecer). Pendências técnicas e de lançamento: `CURRENT_STATE.md` e `RISK_REGISTER.md`.

## 12. Onde achar cada assunto (o detalhe de cada etapa saiu daqui)

Os antigos §11b–§11w (o que existe no código por etapa; checkout, frete, pagamento, pedidos, orçamentos, financeiro, importação, SEO, Mercado Livre, HUD, analytics, insights, IA, Centro de Atenção, loja pública, conta, busca, pós-compra, logística, atendimento) e o antigo §12 "Histórico" estão **sem perder uma linha** em [`docs/08-historico/DIARIO_PROJECT_CONTEXT.md`](docs/08-historico/DIARIO_PROJECT_CONTEXT.md). Para trabalhar num assunto, comece pelo documento vivo dele (índice completo: [`docs/README.md`](docs/README.md)):

| Assunto | Documento vivo |
|---|---|
| Estado de hoje, abertos, decisões do dono | `docs/00-comece-aqui/CURRENT_STATE.md` · `NEXT_STEPS.md` · `START_HERE.md` (regras de PR/merge/migration) |
| Riscos, bugs e números reservados | `docs/06-riscos-e-bugs/RISK_REGISTER.md` · `BUG_TRIAGE.md` · `RESERVAS.md` |
| Lançamento, servidor, backup, emergência | `docs/07-lancamento/` (`IMPLANTACAO_SERVIDOR.md`, `LAUNCH_READINESS.md`, `PLANO_DE_EMERGENCIA.md`, `MANUAL_DO_DONO.md`) |
| Pagamento (Checkout Pro) e estorno | `docs/04-pagamentos/CHECKOUT_PRO.md` · `docs/08-historico/HANDOFF_26C.md` (R-37/R-38) |
| Segurança, acesso, LGPD | `docs/05-seguranca/` (`SECURITY_BASELINE.md`, `THREAT_MODEL_ADMIN.md`, `R-02_2FA_PAINEL.md`, `R-08_LGPD_DIREITOS_DO_TITULAR.md`) |
| Carrinho, checkout, loja pública, painel | `docs/03-funcionalidades/` (`carrinho.md`, `CUPOM_NO_CHECKOUT.md`, `LINK_PARCEIRO.md`, `loja-publica.md`, `admin-produtos.md`, `admin-precos.md`, `admin-estoque.md`, `auth-admin.md`) |
| Frete e peso | `UIUX_FRETE_MAIS_FACIL.md`, `UX_FRETE_CHECKOUT_CONTA.md`, `PESO_DO_PACOTE.md`, `R-190_FRETE_GRATIS_ATE_TETO.md`, `FRETE_GRATIS_MAIS_BARATA.md` |
| Caixa de compra e página do produto | `CAIXA_FIXA_PRODUTO.md`, `R-210_COMPRAR_AGORA.md`, `COMPRA_EM_QUANTIDADE.md`, `FOTO_AMPLIAR_PRODUTO.md` |
| Fotos leves e foto do produto ao compartilhar o link (WhatsApp) | `FOTOS_LEVES.md`, `FOTO_NO_COMPARTILHAMENTO.md` |
| Mercado Livre, SEO, anúncios | `MERCADO_LIVRE_INTEGRACAO.md`, `SEO.md`, `GOOGLE_MERCHANT_FEED.md`, `MEDICAO_ANUNCIOS_GOOGLE.md` |
| Banco e migrations | `docs/02-arquitetura/banco.md` · `03-MODELO-DADOS.md` · `docs/rollback/` |
| CI e testes | `docs/00-comece-aqui/CI_LOCAL.md` · `START_HERE.md` §6–§7 |
| Mapa do código para navegar (graphify) | o mapa válido da `main` fica em `%USERPROFILE%\Downloads\infinity\graphify-main` (ver `CLAUDE.md`) |
