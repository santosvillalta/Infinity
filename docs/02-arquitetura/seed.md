# Guia — Seed (Etapa 5)

> [Índice da documentação](../README.md) › **Arquitetura**

`pnpm db:seed` (idempotente; usa `DATABASE_URL`, `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD`).

## O que entra
| Dado | Origem | Quantidade | Observação |
|---|---|---|---|
| Permissões e papéis | `config/roles.ts` | 15 / 4 | `role_permissions` é re-sincronizada a cada seed |
| Administrador | `.env` | 1 | Argon2id (`@node-rs/argon2`). Sem senha no `.env` → não cria e avisa |
| Canais | `site`, `mercado_livre` | 2 | ML com sync de preço/estoque **desligado** |
| Tarifa ML estimada | planilha (~16 %) | 1 | o valor real do canal sempre prevalece |
| Settings | `prisma/seed/seed.ts` | 21 | todos comerciais com `[CONFIGURAR_*]` |
| Categorias / marcas / atributos | `prisma/seed/catalog.ts` | 15 / 2 / 4 | marca "DH" é placeholder `needs_review` |
| Produtos canônicos | `catalog.ts` (doc 01 §3 + R1) | **14, todos `draft`** | 11 simples + 3 bundles **sem BOM** |
| Ofertas (packs) | idem | 16 | pack 500 do P3.9 marcado `needs_review` (B4) |
| Aliases | planilha + SKUs v1 | 9 | os do pixel em `pending_confirmation` (B15) |
| Custos | `custos-mestre.xlsx` | **4** | por unidade base (pixel = R$ 0,10/un). Só insere se não houver custo |
| Anúncios ML | tabela transcrita dos prints | **18** | `external_id = pending:<título>` até vir o MLB da API; flags `sku_mismatch` (1), `title_incomplete` (3), `needs_review` |
| Preço do site | copiado do ML | 1 por oferta com anúncio | `needs_review = true`, `is_active = false`; histórico com `reason = import` |
| Estoque físico | — | **0** | nunca semeado |

## O que o seed NÃO faz (de propósito)
Não ativa produto; não cria `bundle_items`; não importa estoque do ML; não decide P2.9×P3.9, DH×Novastar, indoor×outdoor, part number do CI nem títulos cortados; não cria pedidos (isso é a Etapa 18 e o fixture da 17).

## Verificação (`tests/db/seed.test.ts`)
Idempotência; 14 draft / 18 anúncios / 0 estoque; `v_products_without_cost` = **10 (7 simples + 3 bundles)** derivado do fixture; custos por unidade base; aliases resolvem para produto/oferta certos; flags dos anúncios; preço do site `needs_review`/inativo com histórico `import`; admin com todas as permissões e hash `$argon2id$`.

## Padrão para gravar autor/motivo de preço em serviços
`set_config('app.actor_id' | 'app.price_reason', …, true)` é **local à transação**: use `db.$transaction(async (tx) => { await tx.$executeRaw…; await tx.channelPrice.update(…) })` — fora de transação o trigger registra `manual` sem autor.
