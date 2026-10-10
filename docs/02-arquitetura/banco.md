# Guia — Banco de dados (Etapas 3 e 4)

> [Índice da documentação](../README.md) › **Arquitetura**

## Subir o banco local
```
docker compose up -d            # Postgres 16 em localhost:5432 (user/senha/db: infinity/infinity/infinity_store)
cp .env.example .env            # ajuste DATABASE_URL se necessário
pnpm install                    # roda `prisma generate` no postinstall
pnpm db:migrate                 # aplica prisma/migrations (migrate deploy)
```
Sem Docker: instale o Postgres 16, crie o banco e as extensões `pgcrypto`, `pg_trgm`, `unaccent` (a migration também as cria).

## Migrations
| Migration | Conteúdo |
|---|---|
| `20260917180000_init` | Tabelas, enums, FKs e índices simples — **gerada** a partir de `schema.prisma` por `scripts/dev/gen-init-sql.py` |
| `20260917180001_domain_rules` | Regras que o Prisma não expressa: índices parciais de `channel_prices` (R2), checks, `search_vector` + trigram, triggers (cache de estoque, reserva ≤ disponível, histórico de preço, SKU imutável), funções `product_cost_at`/`week_start`, views financeiras |

**Verificação de deriva** (máquina com acesso a binaries.prisma.sh): `SHADOW_DATABASE_URL=postgresql://... pnpm db:verify`. A verdade do BANCO são as migrations aplicadas (SQL escrito à mão desde a `init`); o `schema.prisma` é o modelo do client e não expressa tudo. Por isso o comando **nunca termina sem diferença** (código 2) — conferido em 28/09 numa instalação limpa das 20 migrations. Diferença ESPERADA (não é deriva):
- `DROP DEFAULT` nos `id` (62): o banco tem `DEFAULT gen_random_uuid()` para inserts em SQL; o schema usa `@default(uuid())` no client.
- FKs recriadas (22 pares): o SQL usa `ON UPDATE NO ACTION`, o Prisma `ON UPDATE CASCADE`; mesmo `ON DELETE`, PKs uuid nunca mudam → mesmo efeito.
- FKs só no banco (5: `analytics_events` ×3, `ai_interpretations`, `attention_items`, `ON DELETE SET NULL`): integridade reforçada no SQL; o schema não declara a relação.
- Índices só no SQL (trigram, `search_vector` + coluna gerada, índices de fila/estado) e 10 índices com nome diferente do padrão do Prisma.
- `orders.idempotency_key`: índice único PARCIAL (`WHERE ... IS NOT NULL`) no banco × `@unique` no schema — mesma garantia no Postgres.

Deriva REAL conhecida, sem efeito funcional (REQUER REVISÃO; corrigir só com migration nova, nunca editando as antigas): `price_history`/`product_costs` — o schema declara o índice com `DESC`, a `init` criou ascendente (o btree atende `ORDER BY ... DESC` igual); `product_aliases.candidate_product_ids` tem `DEFAULT '{}'` no banco e nenhum `@default` no schema. Objetos que só existem no SQL são intencionais. **Nenhuma diferença fora desta lista é corrigida sem antes ser classificada** (intencional × deriva real); a deriva real se corrige com uma migration nova **escrita à mão em SQL** (como todas desde a `init`) — nunca editando migrations já aplicadas e **nunca gerando a correção com `pnpm db:migrate:dev`/`prisma migrate dev`**: o diff do Prisma não conhece o que só existe no SQL e geraria uma migration que apaga a coluna `search_vector`, os índices trigram e de busca e 5 FKs que só o SQL declara (sem recriá-las). Em 10/10/2026 (37 migrations) o diff tinha **169** comandos (68 `DROP DEFAULT`; 40 `DropForeignKey` × 35 `AddForeignKey`; 13 `DropIndex`; 3 `CreateIndex`; 10 `RenameIndex`; `DROP COLUMN search_vector`), ainda não classificados contra a lista acima (contada em 28/09, com 20 migrations) — R-26.

**Ambiente sem os engines do Prisma** (como o sandbox onde as Etapas 3–4 foram executadas): `pnpm db:migrate:psql` aplica os arquivos SQL via `psql` e registra em `_local_migrations`. Para gerar o client sem download de binários: `PRISMA_ENGINES_CHECKSUM_IGNORE_MISSING=1 PRISMA_SCHEMA_ENGINE_BINARY=/bin/true PRISMA_QUERY_ENGINE_LIBRARY=/bin/true PRISMA_QUERY_ENGINE_BINARY=/bin/true PRISMA_CLIENT_ENGINE_TYPE=client pnpm db:generate`. O client gerado usa `engineType = "client"` (query compiler WASM + `@prisma/adapter-pg`), portanto **não depende de binário nativo em runtime** em nenhum ambiente.

## Client
`src/lib/db.ts` é o único ponto de acesso; só `src/modules/**/*.repo.ts` importa dele. O client fica em `src/generated/prisma` (ignorado pelo git; regenerado no `postinstall`). Enums persistidos: `import { OrderStatus } from "@/generated/prisma/enums"`.

## Regras aplicadas no banco (e onde estão testadas)
| Regra | Mecanismo | Teste |
|---|---|---|
| 1 preço de produto e 1 por oferta por canal | índices parciais + trigger `offer pertence ao produto` | `tests/db/domain-rules.test.ts` |
| Histórico de preço automático | trigger `channel_prices_history` (autor via `SET LOCAL app.actor_id`, motivo via `app.price_reason`) | idem |
| SKU canônico imutável | trigger | idem |
| Estoque derivado; movimento ≠ 0 | triggers de cache + check | idem |
| Reserva nunca excede o disponível (4 + 3 > 5 falha) | trigger `stock_reservations_within_available` + `FOR UPDATE` no serviço | idem (concorrência real) |
| Frete de marketplace negativo aceito | **ausência** de check | idem |
| Custo NULL → lucro/margem NULL | views `v_sale_lines_profit`, `v_weekly_kpis` | idem |
| Custo vigente por data | `product_cost_at()` | idem |
| Semana começa na segunda | `week_start()` (fuso America/Sao_Paulo) | idem + `src/lib/__tests__/dates.test.ts` |

## Testes de integração
`pnpm test` roda também `tests/db/*` contra `DATABASE_URL` (carregado de `.env.test` ou `.env`). Eles truncam as tabelas — use um banco de desenvolvimento/teste, nunca produção.
