# BUG TRIAGE — Etapa 26B (28/09/2026)

> Bug = comportamento incorreto observável. Risco sem defeito observável fica em `RISK_REGISTER.md` (IDs R-xx).
> Regra da etapa: descobrir → classificar → priorizar → gates → só então corrigir. Nada abaixo foi corrigido nesta etapa.

## Abertos

| ID | Sev. | Bug | Onde | Evidência | Frequência | Bloqueia | Relação |
|---|---|---|---|---|---|---|---|
| B-01 | HIGH | ~~Estorno com erro de rede/timeout vira `failed` mesmo que o gateway tenha executado~~ — **RESOLVIDO (26C.3)** | `refunds.service.ts` | teste principal R$ 100/R$ 40 + crash window + adapter real com timeout (`tests/db/stage26c3-refunds.test.ts`) | — | — | R-03 |
| B-02 | HIGH | ~~IP do cliente lido do 1º `X-Forwarded-For` (forjável)~~ — **MITIGADO NO CÓDIGO (26C.1)** no login do ADMIN (`src/lib/client-ip.ts`, política `CLIENT_IP_SOURCE`); falta configurar o proxy em produção. Limitadores da LOJA seguem em R-33 | `lib/auth.ts`, `lib/request-ip.ts` (loja) | testes `client-ip.test.ts`, `stage26a-auth.test.ts` | — | Fase 0 (configuração) | R-01, R-33 |
| B-03 | HIGH | ~~`pnpm test:e2e`/CI não prepara as fixtures que os specs exigem~~ — **RESOLVIDO (26C.2)** | `scripts/e2e/reset.sh`, `playwright.config.ts`, `ci.yml` | Antes: CI 2/2 vermelho no E2E. Depois: 3 rodadas locais em modo CI limpas e GitHub Actions run 36508494768 (PR #1, commit `d8a5554`, `ubuntu-latest`, 29/09/2026, 12m34s): 20/20 migrations por `prisma migrate deploy`; typecheck 0 erros; lint 0 erros + 1 aviso conhecido (R-32); Vitest 881/881; build de produção OK; E2E `main` 94 passed / 3 skipped / 0 failed; E2E `endereco` 6/6; 0 `ECONNRESET`; 0 #418; nenhuma integração externa real chamada; 0 artifacts (nenhuma falha) | — | — | R-05 (resolvido) |
| B-04 | MEDIUM | Hydration #418 em `/minha-conta/pedidos?pagina=1` — **REQUER REVISÃO** | desconhecido; captura persistente ativa desde 26C.2 (trace + screenshot em `e2e-artifacts/`) | 1/9 rodadas completas; 0/125 direcionadas | raro | não | R-21 |
| B-05 | MEDIUM | Upload de imagem de produto aceita qualquer conteúdo com MIME declarado de imagem e publica EXIF | `admin/produtos/actions.ts:140` | leitura de código | sempre | Fase 3 | R-10 |
| B-06 | LOW | Pedidos com mesmo `placedAt` podem trocar de página | `customer-account.service.ts:35` | leitura de código | raro | não | R-20 |
| B-07 | LOW | Documento de ameaças desatualizado | `THREAT_MODEL_ADMIN.md` | comparação com testes 26A.7 | — | não | R-28 |
| B-08 | LOW | Painel: usuário desativado com sessão viva que abre `/admin` gera `TypeError: Cannot read properties of null (reading 'permissions')` no log do servidor. O layout redireciona corretamente para o login (sem dado exposto), mas a página renderiza em paralelo com `currentUser()!` | `src/app/(admin)/admin/page.tsx:63` | log do servidor do E2E `fluxos-criticos` "desativar encerra o acesso", presente em todos os logs de servidor desde a Etapa 23B | sempre nesse fluxo | não | ruído de log; mascara erro real. Correção sugerida: `if (!user) redirect("/admin/login")` na página (tocar auth ⇒ etapa própria) |
| B-09 | MEDIUM | Webhook/polling com pagamento `approved` rebaixava `partially_refunded` → `approved` (o MP mantém `approved` após estorno parcial) — **CORRIGIDO (26C.3)** | `payments.service.ts` `applyPaymentStatus` | teste "webhook/polling … NÃO desfaz estorno parcial" | toda vez que o MP avisar o pagamento depois de um estorno parcial | — | R-03 |

## B-03 — mapa spec × fixture (histórico da 26B; aplicado em 26C.2 — mapa vigente em `HANDOFF_26C.md` §26C.2)

| Spec | Precisa (além de `reset.sh` = migrations + seed + `prepare-db` + `seed-attention`) | Env do servidor | Env do Playwright |
|---|---|---|---|
| `fluxos-criticos`, `atencao`, `catalogo`, `produto`, `manutencao` | — | — | — |
| `checkout` | `prepare-preview` | — | — |
| `checkout-endereco` | dados publicados | `ADDRESS_LOOKUP_PROVIDER=fixture` | — (lote SEPARADO: estado em memória conflita com `conta`) |
| `conta` | `prepare-preview`, `prepare-accounts` | `EMAIL_TRANSPORT=outbox` | — |
| `busca` | `prepare-search` | — | — |
| `pos-compra` | `prepare-after-sales` | — | — |
| `stage25` | `prepare-stage25` | `LOGISTICS_PROVIDER_MODE=fixture`, `PAYMENT_GATEWAY_MODE=fixture` | mesmos + `DATABASE_URL` (chama fixtures) |
| `stage26` | `prepare-stage25`, `prepare-stage26` | `EMAIL_TRANSPORT=outbox` | idem |
| `stage26a` | + `prepare-stage26 --26a` | idem | idem |

Ordem de dependência: `prepare-db` → `prepare-preview` → `prepare-accounts` → `prepare-search` → `prepare-after-sales` → `prepare-stage25` → `prepare-stage26` → `prepare-stage26 --26a`. Todas recusam banco sem `_test` / produção.
Proposta mínima (não aplicada): `reset.sh` chama a cadeia inteira; `webServer` do Playwright exporta as flags de fixture; `checkout-endereco` em projeto Playwright próprio executado por último. Validado manualmente nesta sessão: 94 passados + 3 pulados por desenho, endereço 6/6.

## B-04 — captura persistente do #418 (preparada, não executada)
Rodar as rodadas E2E com:
`pnpm exec playwright test --trace retain-on-failure --output ../e2e-artifacts/<data>-<rodada> <specs>`
(o `--output` FORA de `test-results/`: o lote seguinte limpa `test-results/` — foi assim que o trace da 1ª ocorrência se perdeu). Registrar junto: `git rev-parse HEAD`, `.next/BUILD_ID`, viewport, conta, horário UTC e a sequência de requisições do trace. Na ocorrência: comparar HTML do servidor × DOM do snapshot e, se preciso, repetir com build de React não minificado. Capturar primeiro; corrigir depois.

## Corrigidos recentemente (referência)
| ID | Bug | Commit |
|---|---|---|
| — | Navegação do painel presa (lista→detalhe, redirect de Server Action) por `admin/loading.tsx` | `34e9ec4` |
| — | Landmark "Por canal", spec de produto dependente de ordem, spec de indicador 26A, overflow 320 px no atendimento | `34e9ec4` |
| — | Teste de frete do painel resetava o formulário; E2E era falso positivo | `82e7d56` |
