# RISK REGISTER — Etapa 26B (auditoria de 28/09/2026)

> Base: código em `82e7d56` (branch `claude/clever-fermi-xd1w02`), banco PostgreSQL 16 efêmero `_test`, CI GitHub Actions.
> Só entra aqui o que foi VERIFICADO no código, em teste ou em execução. "Não verificado" é dito explicitamente.
> Severidade: CRITICAL (impede lançamento público) · HIGH (corrigir/mitigar antes do lançamento) · MEDIUM (backlog com mitigação) · LOW.
> Probabilidade/impacto: Alta · Média · Baixa. "Bloqueia" = bloqueia a fase indicada do `PRODUCTION_ROLLOUT_PLAN.md`.

## Resumo

| Severidade | Abertos | Observação |
|---|---|---|
| CRITICAL | 1 (lacuna de conformidade, não vulnerabilidade) | R-39 — não existe emissão fiscal (NF-e); impede venda real. Nenhuma vulnerabilidade CRITICAL comprovada no código auditado. **Isso NÃO significa pronto**: há bloqueios de configuração e HIGHs abertos. |
| HIGH | 7 (R-01 mitigado no código; aguarda configuração de produção) | R-01 … R-09 (R-05 resolvido em 26C.2; R-03 resolvido na arquitetura em 26C.3). R-37 resolvido no código em 29/09 — fechamento definitivo com o CI real do PR |
| MEDIUM | 17 | R-10 … R-23 (R-12 resolvido para o MP em 26C.3), R-33, R-34, R-38, R-40 |
| LOW | 10 | R-24 … R-32 (R-27 resolvido em 26C.2), R-35, R-36 |

## HIGH

| ID | Risco | Área | Prob. | Impacto | Reproduzível / frequência | Evidência | Mitigação atual | Risco residual | Bloqueia | Próxima ação |
|---|---|---|---|---|---|---|---|---|---|---|
| R-01 | **Limite de login do painel contornável por `X-Forwarded-For` forjado** — **MITIGADO NO CÓDIGO (26C.1) + REQUER CONFIGURAÇÃO DE PRODUÇÃO** | Segurança / auth admin | Baixa no código; depende do proxy do deploy | Alto | Antes: sim (A/B HTTP 28/09: senha certa + XFF com o IP do dono entrava com a conta bloqueada). Depois: não | `src/lib/client-ip.ts` (política explícita `CLIENT_IP_SOURCE`, padrão `none`); bypass por "IP confiável" removido; auditoria sem IP forjado; testes `client-ip.test.ts`, `stage26a-auth.test.ts`, `ops.test.ts` | Proteção por conta sempre; camadas de IP só com origem confiável; readiness BLOCKED sem política | Origin acessível direto ou proxy mal configurado reabre o problema; bloqueio sustentado da conta (R-34) | Fase 1 (configuração) | Escolher o proxy, configurar `CLIENT_IP_SOURCE`, bloquear acesso direto ao origin, teste manual (`docs/HANDOFF_26C.md`) |
| R-02 | **Admin com fator único (sem MFA)** | Segurança / admin takeover | Média | Crítico se ocorrer: preços, pedidos, PII de clientes, estornos (vão ao pagador original, não ao atacante) | n/a | Nenhum TOTP/WebAuthn no código; `THREAT_MODEL_ADMIN.md` já recomenda | Senha forte obrigatória (política 14+ caracteres), limites de login (ver R-01), sessão 8 h, papéis lidos do banco a cada requisição | Alto | Fase 3 (público); aceitável em Fase 1–2 com R-01 corrigido e poucos admins | Plano em `SECURITY_HARDENING_PLAN.md` §Admin |
| R-03 | ~~Estorno com resposta AMBÍGUA do gateway é tratado como falha definitiva~~ — **RESOLVIDO NA ARQUITETURA (26C.3); homologação real segue em R-06** | Financeiro / refunds | — | — | Antes: por leitura de código (`refunds.service.ts:137-140`). Depois: impossível pelo teste principal (R$ 100 pago, R$ 40 executado com timeout → `unknown`, R$ 100 recusado, máximo R$ 60, nunca R$ 140) | Estado `unknown` que RESERVA o teto (serviço + trigger), classificação de falhas, chave estável `refund-<id>`, conciliação só-consulta (manual/job/webhook) com claim, lock e backoff; 27 testes de integração + 41 do adapter + 4 E2E (`HANDOFF_26C.md` §26C.3) | Nenhum caminho converte resposta perdida em `failed`; `failed` só com evidência | R-06 (sem prova com o MP real); R-38 (atribuição por valor) | Fase 2 (homologação) | Homologar estorno parcial/total + consulta de estornos no MP real (roteiro R-06) |
| R-04 | **Backup não cobre arquivos** (anexos privados, documentos, imagens) e não tem criptografia nem cópia offsite automática | Recuperação | Média | Alto: perda de documentos/anexos de clientes após falha de disco | Sim | `scripts/ops/backup.sh` = `pg_dump` apenas; `docker-compose.prod.yml` usa volumes `uploads`/`private` sem rotina de backup | Banco: backup→restore **provado em 28/09** (formato produção, 20/20 migrations, contagens idênticas, app sobe) | Alto para arquivos; baixo para banco | Fase 2 | Backup dos volumes + criptografia + offsite + teste de restore dos ARQUIVOS |
| R-05 | ~~CI não é um portão confiável~~ — **RESOLVIDO (26C.2, prova real em 29/09/2026)** | CI / qualidade | — | — | Antes: 2/2 execuções no `main` vermelhas só no E2E (run 36476870363). Depois: verde no Linux do GitHub Actions | GitHub Actions run 36508494768 (PR #1, commit `d8a5554`, `ubuntu-latest`, 29/09/2026, 12m34s): 20/20 migrations por `prisma migrate deploy`; typecheck 0 erros; lint 0 erros + 1 aviso conhecido (R-32); Vitest 881/881; build de produção OK; E2E `main` 94 passed / 3 skipped / 0 failed; E2E `endereco` 6/6; 0 `ECONNRESET`; 0 #418; nenhuma integração externa real chamada; 0 artifacts (nenhuma falha). Causa e correção: fixture runner único, suítes `main`/`endereco`, `prisma migrate deploy`, config hermética, keep-alive do servidor de E2E (`HANDOFF_26C.md` §26C.2) | Workflow em todo PR e push no `main`, least privilege, concurrency, timeout, artefatos só na falha | `main` ainda sem proteção de branch (recomendação, `SECURITY_HARDENING_PLAN.md` §9–10); actions não fixadas por SHA (R-35) | — | Configurar proteção do `main` com status check `ci / verify` obrigatório (decisão do dono, não automatizada) |
| R-06 | **Pagamento online nunca homologado com credenciais reais** | Pagamento | n/a | Alto: primeiro pagamento real é um teste em produção | Sim | `pnpm ops:readiness`: MP e segredo do webhook BLOCKED; cartão desativado na UI ("ainda não está disponível") | Adapter coberto por testes (HMAC real, mapeamento de status, idempotência); pedido sem pagamento online segue com contato manual | Alto | Fase 2 | Homologar Pix/boleto no sandbox MP com domínio HTTPS real; roteiro em `LAUNCH_READINESS.md` G-PAYMENT |
| R-07 | **E-mail transacional não configurado** (Resend) | Operação / cliente | n/a | Alto: cliente sem confirmação de pedido, códigos de acesso e redefinição de senha | Sim | `ops:readiness`: RESEND_API_KEY BLOCKED | Adapter console/outbox em dev/teste | Alto | Fase 1 | Configurar domínio de envio + Resend; testar entrega real |
| R-08 | **LGPD: sem fluxo de direitos do titular e políticas não publicadas** | Privacidade / legal | Média | Alto (legal/reputacional) | Sim | Nenhum fluxo de exclusão/anonimização/exportação (`deletedAt` existe em `customers`, sem uso para o titular); `ops:readiness`: políticas (privacidade, trocas, envio) e dados da empresa BLOCKED | Coleta mínima (ver `LAUNCH_READINESS.md` §Privacidade); analytics com expurgo (`purgeOldEvents`) | Alto | Fase 3 | Procedimento manual documentado já na Fase 2; políticas publicadas; fluxo de exclusão/anonimização no pós-lançamento |
| R-09 | **Configuração de produção incompleta** (domínio/HTTPS, `AUTH_URL`, senha forte do admin, dados da empresa) | Infra / config | n/a | Alto | Sim | `pnpm ops:readiness` → "BLOCKED FOR PRODUCTION", 9 bloqueantes | O próprio verificador impede declarar pronto | Alto | Fase 1 | Preencher e rodar `ops:readiness` + `ops:smoke` no ambiente alvo |

## MEDIUM

| ID | Risco | Área | Evidência | Mitigação atual | Bloqueia | Próxima ação |
|---|---|---|---|---|---|---|
| R-10 | Upload de imagem de PRODUTO confia no MIME do navegador; sem checagem de conteúdo nem remoção de EXIF (GPS de quem fotografou pode ir público) | Upload / privacidade | `src/app/(admin)/admin/produtos/actions.ts:140-144` usa `file.type`; anexos de cliente usam `sanitizeImage` | Exige `products.write`; extensão fixa .jpg/.png/.webp | Fase 3 | Reusar `sanitizeImage` (mesma função dos anexos) |
| R-11 | E-mails de pedido/pagamento/estorno/pós-venda/devolução sem fila de reenvio | Notificações | Só atendimento usa `notification_deliveries` + job `retry-notifications`; demais: `try/catch` + audit `email.failed` | Falha não desfaz pedido/estorno (provado por leitura: envio após a operação) | Fase 2 | Levar para o outbox existente |
| R-12 | ~~Mercado Pago sem timeout de rede~~ — **RESOLVIDO para o Mercado Pago (26C.3)**; Resend continua sem timeout | Resiliência | `mercadopago-gateway.ts`: `AbortSignal.timeout(PAYMENT_GATEWAY_TIMEOUT_MS)` em toda chamada + classificação (`classifyHttpFailure`/`classifyTransportError`), testado com timeout real; `resend-sender.ts` ainda sem `AbortSignal` | Resend: e-mail tem reenvio (`retry-notifications`) | Fase 2 | Timeout no Resend (fora do escopo financeiro) |
| R-13 | Rate limits em memória (por processo) | Segurança / escala | `src/lib/rate-limit.ts` (documentado) | Compose de produção = 1 instância | Escala horizontal | Postgres/Redis antes de >1 instância |
| R-14 | Sessão do admin (JWT 8 h) sem revogação sob demanda / logout global / lista de dispositivos | Auth admin | `src/lib/auth.config.ts` (jwt 8 h); revogação só por troca de senha ou desativação (`session-user.ts:18`) | Troca de senha derruba sessões; desativação vale na hora | Fase 3 | `sessionsValidAfter` por usuário + "sair de todos" |
| R-15 | Conceder papel `admin` não exige reautenticação (step-up) | Auth admin | `setUserRoles` só `requirePermission("users.write")` | Último admin protegido; auditoria `user.*` | Fase 3 | Step-up (senha/MFA) para papéis e usuários |
| R-16 | `console.error(e)` com objeto completo pode levar valores de entrada (PII) ao log | Logs / PII | `src/lib/admin-action.ts:19`, `orcamento/actions.ts:22`, `p/[slug]/actions.ts:37`; erro do MP embute 200 caracteres do corpo | Demais pontos logam só `e.name` | Fase 2 | Logar nome/código + id de correlação |
| R-17 | CSP com `script-src 'unsafe-inline'` | XSS (defesa em profundidade) | `config/security-headers.ts:16` | React escapa; nenhum `dangerouslySetInnerHTML` com dado de usuário (só JSON-LD escapado); HSTS com HTTPS | Pós-lançamento | CSP com nonce |
| R-18 | `next-auth@5.0.0-beta.32` (beta) em produção | Dependências | `package.json` | Uso restrito ao painel; sessão revalidada no banco | Pós-lançamento | Acompanhar versão estável; não subir major automaticamente |
| R-19 | Listas possivelmente sem limite (95 `findMany` sem `take` na mesma linha) | Performance | Heurística; não auditado item a item | Paginação nas telas principais (pedidos do cliente, painel) | Fase 4 | Auditoria item a item + teste de carga (`PRODUCTION_ROLLOUT_PLAN.md`) |
| R-20 | Pedidos do cliente ordenados só por `placedAt` (sem desempate) | Dados / paginação | `customer-account.service.ts:35` | Empates raros | Pós-lançamento | `orderBy: [{ placedAt: "desc" }, { number: "desc" }]` |
| R-21 | Hydration #418 intermitente em `/minha-conta/pedidos` — **REQUER REVISÃO** (causa desconhecida) | Frontend | 1/9 rodadas completas; 0/125 direcionadas (`HANDOFF_26A.md`); 0 nas 6 rodadas E2E locais de 26C.2 e 0 no run 36508494768 — ausência de ocorrência não é prova de correção | Página funcional (React regenera no cliente) | Não bloqueia sozinho | Captura persistente automática desde 26C.2 (`BUG_TRIAGE.md` B-04) |
| R-22 | PDF de anexo sem antivírus (conteúdo ativo em streams comprimidos passa pelo filtro) | Upload | `attachment-validate.ts` (declarado no próprio arquivo) | Privado, download como anexo, `nosniff`, CSP `sandbox` | Pós-lançamento | Scanner (ClamAV) no pipeline de upload |
| R-23 | Observabilidade limitada a logs stdout + auditoria; sem métricas/alertas | Ops | Sem Sentry/OTel/alertas no código; jobs logam JSON | `ops:readiness`, `/api/health`, auditoria de falhas (`email.failed`, `refund.failed`, `payment.webhook.amount_mismatch`) | Fase 2 | Alertas mínimos listados em `LAUNCH_READINESS.md` G-OBSERVABILITY |

## LOW

| ID | Risco | Evidência | Próxima ação |
|---|---|---|---|
| R-24 | Vulnerabilidades só em ferramentas de dev/build (vitest critical com UI ligada, vite/esbuild dev server, playwright download, postcss/CSS próprio, deepmerge-ts via CLI Prisma) — nenhuma no runtime | `pnpm audit` 28/09: 1 critical, 5 high, 7 moderate, todas em dev/build; `next@15.5.25` sem advisory | Atualizar ferramentas de teste em janela própria (majors não automáticos) |
| R-25 | Webhook sem janela de tempo (`ts`) anti-replay | `verifyWebhook` não compara `ts` com o relógio | Efeito idempotente + status relido do gateway (provado: replay 20× = 1 efeito); opcional: janela de 5 min |
| R-26 | Drift real conhecido do `db:verify` (índices DESC, default de `candidate_product_ids`) | `docs/banco.md` | Migration nova quando conveniente |
| R-27 | ~~E2E/prévia migra por `psql` (`_local_migrations`), produção por Prisma~~ — **RESOLVIDO (26C.2)**: o E2E migra por `prisma migrate deploy` (`_prisma_migrations`, 20 linhas); `psql` só com `E2E_MIGRATE_WITH_PSQL=1` fora do CI (a prévia manual ainda pode usá-lo) | `scripts/e2e/reset.sh` | — |
| R-28 | `THREAT_MODEL_ADMIN.md` desatualizado (lista como pendentes itens da 26A.7 já corrigidos) | comparado com `stage26a-webhook/auth` | Atualizar na próxima revisão de segurança |
| R-29 | Checagem de Origin duplicada inline em 3 rotas | `api/suporte`, `api/pos-venda/fotos`, `api/manutencao` | Extrair helper (sem mudar regra) |
| R-30 | pnpm 9 executa scripts de instalação sem allowlist (hoje só esbuild, prisma, unrs-resolver) | varredura de `node_modules` | `onlyBuiltDependencies` |
| R-31 | Skeleton de carregamento do painel removido (efeito colateral da correção de navegação) | `HANDOFF_26A.md` | Decisão de produto; reintroduzir só com prova A/B |
| R-32 | Aviso de lint (`eslint-disable` sem uso) | `src/lib/admin-redirect.ts:9` | Remover |

## Adicionados em 26C.1

| ID | Sev. | Risco | Evidência | Mitigação atual | Próxima ação |
|---|---|---|---|---|---|
| R-33 | MEDIUM | Limitadores da LOJA (login/cadastro/redefinição do cliente, busca, checkout, endereço, frete do produto, manutenção) ainda usam o 1º `X-Forwarded-For` (forjável) | `lib/request-ip.ts:6` e 5 cópias inline | Login/redefinição do cliente também têm limites por e-mail; checkout tem idempotência e valores do servidor | Política própria (por e-mail/sessão) + `resolveClientIp`; não usar chave comum quando o IP for desconhecido |

**Evidência adicional de R-33 (26C.2)**: sem proxy, TODOS os navegadores do E2E caem na mesma chave `"local"` do limitador de CEP (30/min). `checkout-endereco` esgotava a cota e `conta` falhava por timing — no ambiente real, clientes atrás do mesmo NAT/proxy sem cabeçalho de IP dividiriam a cota. Mitigação de TESTE (não de produto): `checkout-endereco` roda em suíte com servidor próprio. Defeito de produto continua aberto.

## Adicionados em 26C.2

| ID | Sev. | Risco | Evidência | Mitigação atual | Próxima ação |
|---|---|---|---|---|---|
| R-35 | LOW | Actions externas do CI referenciadas por tag de major (`@v4`), não por SHA — tag movida por terceiro executa código novo no job | `.github/workflows/ci.yml` | `permissions: contents: read`, `persist-credentials: false`, nenhum secret do repositório no job, actions só de `actions/*` e `pnpm/*` | Fixar por SHA (com comentário da versão) + Dependabot para actions |
| R-36 | LOW | Traces do E2E contêm cookies de sessão e as senhas digitadas das contas FICTÍCIAS (ex.: `dev-only-change-me`, já pública no repositório) e o HTML das telas. Sonda 26C.2: 0 ocorrência da senha do banco, de URL de banco com credencial, de nomes de segredo e de `.env` | `e2e-artifacts/*/results/*/trace.zip` | Cookies valem só para o `AUTH_SECRET` efêmero do job (descartado ao fim); só dados fictícios; artefato só na falha, retenção 7 dias, visível só a quem lê o repositório | Revisar se o repositório for público ou ganhar colaboradores externos |
| R-34 | MEDIUM | Atacante que sabe o e-mail do admin e continua errando mantém a conta em espera enquanto durar o ataque (bloqueio temporário renovável) | `ADMIN_LOGIN_RATE.accountFailures` (20/15 min, sem desbloqueio por IP desde 26C.1) | Nada permanente; expira 15 min após o ataque parar (teste com relógio simulado) | Cookie de dispositivo assinado (OWASP) + MFA/passkeys + break-glass |

## Adicionados em 26C.3

| ID | Sev. | Risco | Evidência | Mitigação atual | Próxima ação |
|---|---|---|---|---|---|
| R-37 | HIGH → **RESOLVIDO NO CÓDIGO (29/09/2026); fechamento definitivo = CI Linux real verde no PR da branch `claude/hardening-payment-creation`** | ~~Criação de COBRANÇA com resposta perdida apaga o registro local~~ (+ achados da revisão: reserva expirando durante UNKNOWN, Pix pago depois da reserva, aprovação não atômica, pagamento em pedido cancelado sem alerta, recusa cancelando o pedido, rollback do WIP inseguro) | Antes: `payOrder` (catch → delete); aprovação tardia sem estoque só em auditoria. Depois: `tests/db/r37-payment-creation.test.ts`, `r37-stock-settlement.test.ts` (12 cenários obrigatórios, concorrência real), `r37-rollback.test.ts` (banco descartável), `tests/e2e/r37.spec.ts` | Tentativa persistida antes da chamada (`pay-<id>` / `INF-<nº>-<id>`), `unknown` nunca apaga nem vira falha, conciliação só-consulta, 1 tentativa viva por pedido (serviço + índice), hold da reserva com teto de 60 min, liquidação da aprovação numa transação (realoca ou abre exceção), exceções `payment_exceptions` com bloqueio de expedição (serviço + trigger) e visibilidade (painel, filtro, menu, readiness, cliente), recusa encerra só a tentativa (nova chave + estoque revalidado), rollback fail-closed — `HANDOFF_26C.md` §R-37 | R-06 (sem prova com o MP real); R-40; exceções sem alerta ativo (R-23) | Registrar o run do CI do PR; homologar busca por referência e idempotência no MP real (R-06) |
| R-38 | MEDIUM | Conciliação casa estorno sem id do MP por VALOR (+ data): um estorno de mesmo valor feito FORA da Infinity (painel do MP) pode ser atribuído a uma linha `unknown`; estornos do MP sem linha no ledger não são listados | `refunds.service.ts` `reconcileRefund` | Dinheiro devolvido bate com o ledger (a soma é a mesma); um estorno do MP nunca vai para duas linhas (índice único + lock) | Relatório de estornos do MP sem linha no ledger; política "estorno só pela Infinity" |

## Adicionados em 29/09 (continuidade)

| ID | Sev. | Risco | Evidência | Mitigação atual | Próxima ação |
|---|---|---|---|---|---|
| R-39 | CRITICAL | **Não existe emissão fiscal (NF-e)**: sem nota, nenhuma venda real pode ser feita — o site não é operacional para lançamento | não há módulo fiscal; `order_documents` só guarda DANFE/XML de TESTE (`source = test_fixture`); requisito "Central Fiscal" em `PROJECT_CONTEXT.md` §11r | Nenhuma venda real acontece hoje (produção não publicada) | STAGE 27 (27A–27E) — diretrizes em `NEXT_STEPS.md`; gate `G-FISCAL` |
| R-40 | MEDIUM | **Validade do Pix/boleto maior que a reserva (30 min)**: `pixExpirationMinutes` existe em `config/payments.ts` mas NÃO é enviado ao MP (vale a validade padrão do MP) → pagamento pode chegar depois de a reserva expirar e de o estoque ser vendido | leitura de código (`mercadopago-gateway.ts` sem `date_of_expiration`); cenários provados em `r37-stock-settlement.test.ts` | R-37: aprovação tardia realoca atomicamente se houver saldo; senão pedido pago com exceção `paid_without_stock` (expedição bloqueada, visível, sem estoque negativo) | Enviar `date_of_expiration` alinhado à reserva — só junto com a homologação real (R-06) |

## Itens verificados SEM risco aberto (evidência)
- **PAN/CVV**: nunca chegam ao servidor (só `cardToken` ≤ 200 caracteres; cartão desativado na UI); persistidos só bandeira + últimos 4 (`payments`), teste `payments.test.ts` "cartão: só token, bandeira e últimos 4 dígitos". Transação guarda `safeRaw` (allowlist sem pagador/cartão); inbox do webhook guarda tipo/ação/id/request-id.
- **Webhook MP**: 15 testes (`stage26a-webhook.test.ts`) — assinatura, id, tamanho, id do corpo × assinado, status/valor adulterados, replay, concorrência, falha após gravar.
- **Refund**: RBAC (`rbac-26a-refunds`), teto sob `FOR UPDATE`, clique duplo = 1, concorrência com chaves diferentes ≤ pago (`stage25-returns`), idempotência com estoque (`refund-stock`).
- **Estoque**: última unidade disputada → 1 pedido (`checkout.test.ts`), reservas concorrentes, trigger de não-negativo, expiração idempotente.
- **IDOR**: pedido, rastreio, documento, pós-venda, atendimento+anexo, etiqueta, fotos, carrinho, pagar pedido alheio, endereço (`deleteMany { id, customerId }`) — rotas e serviços.
- **CSRF**: Server Actions (checagem Origin×Host do Next) + rotas `POST` com Origin obrigatório; E2E "remover endereço" com Origin de outro site.
- **SQL**: `$queryRawUnsafe` só com SQL fixo (`readiness.ts`); demais `$queryRaw` parametrizado.
- **SSRF**: todas as chamadas de saída para hosts fixos (MP, ME, ML, Resend, ViaCEP com `redirect:"error"`, Anthropic).
- **XSS**: sem HTML de usuário renderizado; políticas como texto; testes de XSS em atendimento e busca.
- **Open redirect**: allowlists `safeAdminPath` e `safeBack`.
- **Restore**: provado 28/09 (ver R-04).
