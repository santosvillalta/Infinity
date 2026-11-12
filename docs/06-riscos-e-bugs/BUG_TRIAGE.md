# BUG TRIAGE — Etapa 26B (28/09/2026)

> [Índice da documentação](../README.md) › **Riscos e bugs**

> Bug = comportamento incorreto observável. Risco sem defeito observável fica em `RISK_REGISTER.md` (IDs R-xx).
> Regra da etapa: descobrir → classificar → priorizar → gates → só então corrigir. Nada abaixo foi corrigido nesta etapa.

## Abertos

| ID | Sev. | Bug | Onde | Evidência | Frequência | Bloqueia | Relação |
|---|---|---|---|---|---|---|---|
| B-01 | HIGH | ~~Estorno com erro de rede/timeout vira `failed` mesmo que o gateway tenha executado~~ — **RESOLVIDO (26C.3)** | `refunds.service.ts` | teste principal R$ 100/R$ 40 + crash window + adapter real com timeout (`tests/db/stage26c3-refunds.test.ts`) | — | — | R-03 |
| B-02 | HIGH | ~~IP do cliente lido do 1º `X-Forwarded-For` (forjável)~~ — **MITIGADO NO CÓDIGO (26C.1)** no login do ADMIN (`src/lib/client-ip.ts`, política `CLIENT_IP_SOURCE`); falta configurar o proxy em produção. Limitadores da LOJA e login do painel com header recusado: corrigidos no PR #25 (R-33/R-57); sem política, ver R-52 | `lib/auth.ts`, `lib/request-ip.ts` (loja) | testes `client-ip.test.ts`, `stage26a-auth.test.ts` | — | Fase 0 (configuração) | R-01, R-33 |
| B-03 | HIGH | ~~`pnpm test:e2e`/CI não prepara as fixtures que os specs exigem~~ — **RESOLVIDO (26C.2)** | `scripts/e2e/reset.sh`, `playwright.config.ts`, `ci.yml` | Antes: CI 2/2 vermelho no E2E. Depois: 3 rodadas locais em modo CI limpas e GitHub Actions run 36508494768 (PR #1, commit `d8a5554`, `ubuntu-latest`, 29/09/2026, 12m34s): 20/20 migrations por `prisma migrate deploy`; typecheck 0 erros; lint 0 erros + 1 aviso conhecido (R-32); Vitest 881/881; build de produção OK; E2E `main` 94 passed / 3 skipped / 0 failed; E2E `endereco` 6/6; 0 `ECONNRESET`; 0 #418; nenhuma integração externa real chamada; 0 artifacts (nenhuma falha) | — | — | R-05 (resolvido) |
| B-04 | MEDIUM | Hydration #418 intermitente (pedido do cliente e painel) — **IMPLEMENTADO (backport de facebook/react#35494 via `patches/next@15.5.25.patch`); integrado à `main` (PR #16, `c44ec63`)** | bug do React embutido no `next@15.5.25` (ver §B-04 abaixo) | A/B sob carga, 132 navegações por superfície: controle 17/264 → candidato 0/264 | raro sem carga; ~6% das navegações de detalhe sob carga | não | R-21, R-41 |
| B-05 | MEDIUM | Upload de imagem de produto aceita qualquer conteúdo com MIME declarado de imagem e publica EXIF | `admin/produtos/actions.ts:140` | leitura de código | sempre | Fase 3 | R-10 |
| B-06 | LOW | Pedidos com mesmo `placedAt` podem trocar de página | `customer-account.service.ts:35` | leitura de código | raro | não | R-20 |
| B-07 | LOW | Documento de ameaças desatualizado | `THREAT_MODEL_ADMIN.md` | comparação com testes 26A.7 | — | não | R-28 |
| B-08 | LOW | ~~Painel: usuário desativado com sessão viva que abre `/admin` gera `TypeError: Cannot read properties of null (reading 'permissions')` no log do servidor. O layout redireciona corretamente para o login (sem dado exposto), mas a página renderiza em paralelo com `currentUser()!`~~ — **CORRIGIDO NO CÓDIGO (PR #14, `2e6b9f2`, na `main` desde `4026a89`)**: páginas do painel usam `requireCurrentUser()`; nenhum `currentUser()!` restante em `src/` (conferido em `e8d483a`) | `src/app/(admin)/admin/page.tsx:63` | log do servidor do E2E `fluxos-criticos` "desativar encerra o acesso", presente em todos os logs de servidor desde a Etapa 23B | sempre nesse fluxo | não | ruído de log; mascara erro real. Corrigido com `requireCurrentUser()` (PR #14) |
| B-09 | MEDIUM | Webhook/polling com pagamento `approved` rebaixava `partially_refunded` → `approved` (o MP mantém `approved` após estorno parcial) — **CORRIGIDO (26C.3)** | `payments.service.ts` `applyPaymentStatus` | teste "webhook/polling … NÃO desfaz estorno parcial" | toda vez que o MP avisar o pagamento depois de um estorno parcial | — | R-03 |
| B-10 | LOW → **IMPLEMENTADO no PR do B-10 — validado localmente; CI pendente**: e-mail "pronto/atualizado", botão do WhatsApp e os textos da loja que prometiam valores por e-mail trocados por textos sobre o aviso (MÉDIA-2 da revisão do PR #55; proposta com capturas). Fecha com CI verde, merge e o "sim" do dono nas telas, nos e-mails e nos textos novos; sem o "sim" aos textos, volta a PARCIAL ([`B-10_AVISO_ORCAMENTO_PRONTO.md`](../03-funcionalidades/B-10_AVISO_ORCAMENTO_PRONTO.md)) | **A tela promete e-mail de "orçamento pronto" que o sistema não envia**: "A equipe vai preparar os valores e avisar por e-mail quando o orçamento estiver pronto" (`quote-card.tsx`) e "Receba os valores por e-mail" (`/orcamento`). O único e-mail do fluxo de orçamento é o do código de acesso; o envio do orçamento (`sent`) não manda nada | `src/components/store/quote-card.tsx`, `src/app/(storefront)/orcamento/page.tsx`; `quotes.service.ts` não importa notificações | revisão independente do #26 (achado 8); leitura de código | todo orçamento enviado | não (o cliente pode consultar a qualquer hora; a equipe avisa à mão) | R-72 (com o texto escondido até o envio, o cliente depende mais do aviso). **Decisão do dono:** e-mail automático de "orçamento pronto" no envio, ou mudar o texto da tela |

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

## B-04 — causa e correção do #418 (09/10/2026)

- **Mecanismo** (provado com React de produção instrumentado): durante a hidratação, um elemento host (ex.: a `div` raiz da página do pedido) reivindica o nó do DOM e avança o cursor para o 1º filho; os filhos são linhas *lazy* do RSC (`$L…`) que chegam em scripts posteriores. Sob carga essas linhas atrasam, a hidratação começa com o documento ainda em `loading`, o React suspende ao reconciliar os filhos e faz *replay* do elemento sem devolver o cursor — a 2ª tentativa compara o elemento com o próprio 1º filho → #418 ("HTML"). Conteúdo do servidor e do cliente é idêntico; não é dado, data/fuso nem componente da aplicação.
- **Correção oficial**: facebook/react#35494 ("[Fiber] Correctly handle replaying when hydrating", corrige facebook/react#35210), publicada no React 19.3.0. O Next 15.5.25 embute React `19.2.0-canary-0bdb9206-20250818` (sem a correção); nenhuma versão 15.x publicada a contém (15.5.27 conferido); Next 16.4 contém.
- **Backport**: `patches/next@15.5.25.patch` (pnpm `patchedDependencies`) acrescenta, no ramo HostComponent do replay das 10 cópias de `react-dom` embutidas no Next (estável e experimental), a mesma restauração do cursor do commit oficial (`popToNextHostParent` + `nextHydratableInstance = fiber.stateNode`). +9 linhas por arquivo, nada removido. Instalação limpa aplica automaticamente (inclusive no CI).
- **Prova (A/B)**: mesmo harness, build novo por variante, perfil com 8 requisições concorrentes no servidor, 132 navegações fixas por superfície, detector validado por canário em cada execução. Controle: cliente 9/132, admin 8/132 (todas com documento em `loading` e cursor no 1º filho do elemento esperado). Candidato: cliente 0/132, admin 0/132, com 89 replays de HostComponent durante a hidratação (o caminho do bug foi exercitado e recuperado). Fisher unilateral p ≈ 6×10⁻⁶. Não prova ausência absoluta: limite superior de 95% para o candidato ≈ 1,1%.
- **Regressão**: `tests/regression/react-hydration-replay.test.ts` falha se o React embutido no Next não restaurar o cursor (aceita o backport e a forma oficial do React ≥ 19.3).
- **Remoção do patch**: ao migrar para um Next cujo React embutido contenha a correção (ex.: Next 16.4 — versão principal, só por proposta), remover `patches/` e `pnpm.patchedDependencies`; o teste de regressão continua valendo.

## B-04 — captura persistente do #418 (preparada, não executada)
Rodar as rodadas E2E com:
`pnpm exec playwright test --trace retain-on-failure --output ../e2e-artifacts/<data>-<rodada> <specs>`
(o `--output` FORA de `test-results/`: o lote seguinte limpa `test-results/` — foi assim que o trace da 1ª ocorrência se perdeu). Registrar junto: `git rev-parse HEAD`, `.next/BUILD_ID`, viewport, conta, horário UTC e a sequência de requisições do trace. Na ocorrência: comparar HTML do servidor × DOM do snapshot e, se preciso, repetir com build de React não minificado. Capturar primeiro; corrigir depois.

## Corrigidos recentemente (referência)
| ID | Bug | Commit |
|---|---|---|
| — | Painel › Produtos: "Filtrar" com Situação "Todas" mandava `status=` vazio → ZodError → "Application error" (digest 4073915450, produção 10/11); paginação perdia o filtro de revisão (`NOME_DA_LOJA_E_TERMOS.md` §4) | branch `claude/arq36-nome-loja-filtro` |
| — | Navegação do painel presa (lista→detalhe, redirect de Server Action) por `admin/loading.tsx` | `34e9ec4` |
| — | Landmark "Por canal", spec de produto dependente de ordem, spec de indicador 26A, overflow 320 px no atendimento | `34e9ec4` |
| — | Teste de frete do painel resetava o formulário; E2E era falso positivo | `82e7d56` |
