# HANDOFF — Etapa 26C (hardening dos riscos HIGH da 26B, um commit por risco)

> [Índice da documentação](../README.md) › **Histórico das etapas**

> FEATURE FREEZE ativo. Riscos: `docs/06-riscos-e-bugs/RISK_REGISTER.md`. Não iniciar Etapa 27.

## 26C.1 — R-01: IP de cliente confiável no login do painel — MITIGADO NO CÓDIGO + REQUER CONFIGURAÇÃO DE PRODUÇÃO

### Causa original
`src/lib/auth.ts` passava ao login o PRIMEIRO valor de `X-Forwarded-For`. Esse valor é escrito pelo visitante (proxies
comuns ACRESCENTAM o endereço real à direita). Efeitos: trocar de "IP" a cada tentativa (limites por IP e IP+conta
contornados), IP forjado gravado na auditoria e — o pior — o "IP confiável" (IP que já tinha entrado com sucesso,
lido da auditoria) DESBLOQUEAVA a conta em espera. Provado pelo endpoint real do Auth.js (A/B em 28/09): no código
antigo, senha certa + `X-Forwarded-For` forjado com o IP do dono entrava mesmo com a conta bloqueada; no novo, recusado.

### Arquitetura nova
- `src/lib/client-ip.ts` — `resolveClientIp(headers, policy)`: IP só de header cuja origem a infraestrutura garante.
  Sem fallback entre headers; `Forwarded` e headers de provedor não são lidos; validação por `node:net` (sem
  dependência nova): tamanho, lista onde se espera um valor, porta, zona, lixo → `null`; IPv4-mapped → IPv4; IPv6 canônico.
- Política `CLIENT_IP_SOURCE` (tipada e validada no `config/env.ts`; valor desconhecido = a aplicação não sobe):
  | Valor | Quando usar | IP resultante |
  |---|---|---|
  | `none` (padrão) | proxy ainda não definido, dev, teste | sempre desconhecido (`null`) |
  | `x-real-ip` | o proxy confiável SOBRESCREVE `X-Real-IP` com o endereço do par | o valor único do header |
  | `x-forwarded-for` + `TRUSTED_PROXY_HOPS=N` | N proxies confiáveis ACRESCENTAM ao header | o valor a N posições da DIREITA |
- Login do painel (`modules/auth/auth.service.ts`):
  - CONTA: 20 falhas / 15 min, SEMPRE (com ou sem IP), e-mail normalizado (NFKC + trim + minúsculas); espera expira sozinha.
  - IP+CONTA (10 tentativas/15 min) e IP (30 falhas/15 min): SÓ com IP confiável. IP desconhecido NÃO vira chave
    comum (`unknown`) — as duas camadas são puladas, para não bloquear todos os visitantes juntos.
  - "IP confiável" REMOVIDO: IP não é fator de autenticação e não desbloqueia nada.
  - Auditoria (`auth.login.failed/success/rate_limited`) grava o IP RESOLVIDO ou `null` — nunca o forjado.
  - Resposta externa inalterada e neutra ("E-mail ou senha inválidos, ou muitas tentativas"); conta inexistente
    passa pelo mesmo hash (`spendPasswordTime`) e tem o mesmo limite.
- `ops:readiness` → check `CLIENT_IP_SOURCE`: `none`/inválido = **BLOCKED**; configurado = **WARNING** (o código não
  consegue provar que o origin não é acessível direto — confirmação manual obrigatória).
- Proxy configurado mas header ausente/malformado em produção → aviso no log (sem valores), no máximo 1×/5 min.

### Comportamento quando o IP não é confiável
Proteção por conta intacta; limites por IP desligados (não inventados); auditoria com `ip = null`. Um atacante com
muitas máquinas continua limitado a 20 falhas por conta a cada 15 min.

### DoS por bloqueio (atacante que só sabe o e-mail)
Não existe trava permanente: nada é gravado na conta; a espera vence 15 min depois da última janela (teste com
relógio simulado). **Risco residual**: um atacante que CONTINUA errando a cada janela mantém a conta em espera
enquanto durar o ataque (antes, o "IP confiável" contornava isso — mas era forjável). Mitigação futura sem usar IP
como identidade: cookie de dispositivo assinado (padrão OWASP para DoS de bloqueio) + MFA/passkeys + break-glass —
`docs/05-seguranca/SECURITY_HARDENING_PLAN.md`. Operação durante um ataque: `resetAdminLoginLimitsForTests` NÃO é ferramenta de
produção; reiniciar o processo zera os limites em memória (último recurso; também zera a proteção contra o atacante).

### Configuração local / teste
Padrão `none`: nada a configurar; login funciona; só o limite por conta atua. Testes passam a política explicitamente.

### Configuração de produção (PRÉ-REQUISITO DE DEPLOY — o provedor ainda não foi escolhido)
1. O processo Next NÃO pode ser acessível sem passar pelo proxy (o `docker-compose.prod.yml` publica só em
   `127.0.0.1:3000`; em outro destino: firewall/security group/ingress equivalente). Sem isso, qualquer header é forjável.
2. Escolher UM modelo e configurar o proxy para garanti-lo:
   - proxy único que sobrescreve `X-Real-IP` com o endereço do par TCP → `CLIENT_IP_SOURCE=x-real-ip`;
   - cadeia (ex.: CDN → proxy → app) em que cada salto confiável acrescenta ao `X-Forwarded-For` →
     `CLIENT_IP_SOURCE=x-forwarded-for` e `TRUSTED_PROXY_HOPS` = número de saltos confiáveis.
3. Documentar no runbook do deploy: quem remove/sobrescreve os headers recebidos do cliente, quem escreve o canônico,
   quantos saltos a aplicação confia, e como o acesso direto ao origin é bloqueado.
4. Rodar `pnpm ops:readiness` (deve sair de BLOCKED para WARNING neste item) e um teste manual: requisição com
   `X-Forwarded-For` forjado deve aparecer na auditoria com o IP real (ou `null`), nunca com o forjado.

### Fora do escopo (registrado)
- Os limitadores da LOJA (`lib/request-ip.ts`, checkout, endereço, frete do produto, manutenção, analytics) ainda leem
  o 1º `X-Forwarded-For` (R-33). Não foram trocados neste bloco: com a política `none` eles cairiam numa chave comum
  ("local") e um visitante poderia bloquear todos — precisam de política própria (por e-mail/sessão) antes da troca.
- MFA, passkeys, cookie de dispositivo, Redis, WAF, proxy/CDN concretos: blocos próprios.

### Testes
- `src/lib/__tests__/client-ip.test.ts` (10): IPv4/IPv6/mapped, lixo, porta, zona, lista, gigante, privado/localhost,
  política `none` ignora XFF/X-Real-IP/Forwarded, `x-real-ip` sem fallback, XFF com 1 e 2 saltos, cadeia curta,
  malformado na posição confiável, centenas de valores.
- `tests/db/stage26a-auth.test.ts` (12, caminho real headers → resolver → serviço): XFF rotativo não dá tentativas;
  XFF 1.1.1.1/2.2.2.2/3.3.3.3 da mesma origem contam juntos; auditoria sem IP forjado; IP forjado não desbloqueia;
  ataque distribuído barrado pela conta; spraying barrado por IP; IP desconhecido não vira balde comum; enumeração;
  e-mail normalizado; espera EXPIRA e o dono entra; login legítimo; auditoria 1×/janela.
- `tests/db/ops.test.ts` (+1): readiness BLOCKED/WARNING conforme a política; ambiente de produção completo inclui a política.
- A/B HTTP pelo endpoint real do Auth.js (antigo × novo) — resultado acima.
- Geral: typecheck, lint (0 erros), Vitest 881/881, build.

## 26C.2 — R-05: CI autocontido, determinístico e confiável — RESOLVIDO (prova real no GitHub Actions, 29/09/2026)

### Causa das falhas anteriores do CI (GitHub Actions run 36476870363, `main`, 28/09)
Tudo passava até o build; o E2E falhava (103 testes: 38 falhas, 24 não executados, 38 aprovados, 19,7 min) porque o
`webServer` do Playwright só rodava `reset.sh` = migrations por `psql` + seed + `prepare-db` + `seed-attention`, e subia o
servidor SEM os adapters de fixture. Os specs de busca, conta, checkout, pós-compra, Etapa 25/26/26A e endereço exigem
fixtures e variáveis que só existiam em preparo MANUAL (a "prévia"). Ruído adicional: `pg_isready -U infinity` sem `-d`
logava `FATAL: database "infinity" does not exist` a cada 10 s.

### Dependências implícitas encontradas (e o que foi feito)
| Dependência | Efeito | Correção |
|---|---|---|
| 8 scripts de fixture rodados à mão | specs falhavam no CI | `reset.sh` virou o FIXTURE RUNNER único (todas, em ordem) |
| Flags de adapter de teste só no shell do dev | servidor/fixtures sem fixture | `playwright.config.ts` fixa as flags para o servidor e para os specs |
| Migrations do E2E por `psql` (`_local_migrations`) | não provava o caminho de produção | `prisma migrate deploy` (psql só com `E2E_MIGRATE_WITH_PSQL=1`, fora do CI) |
| `checkout-endereco` × `conta` no mesmo servidor | limite de CEP 30/min por IP; sem proxy todos os navegadores caem na chave `"local"` (R-33) → `conta` falhava por timing | suíte `endereco` com banco e servidor PRÓPRIOS; defeito de produto registrado (R-33), não corrigido aqui |
| Importação ML com data fixa `2026-09-10` | 23C.2 ("Este ano") quebraria em 2027 | ~~data relativa (hoje)~~ → corrigido em 26C.3 (abaixo): importador com data sempre no passado + alinhamento de analytics |
| `produto.spec` × `fluxos-criticos` (PCB publicado) | dependência de ordem | já corrigida em `34e9ec4` (rascunho que nenhum spec publica) |
| Senha fictícia do admin repetida em 7 specs | manutenção/erro | `E2E_STAFF` em `scripts/e2e/accounts.ts` (fonte única) |
| Host do navegador (`127.0.0.1`) ≠ `NEXT_PUBLIC_SITE_URL` (`localhost`) | cookie de sessão não acompanha → falhas falsas | `baseURL` = host canônico + a config RECUSA hosts divergentes |

### CI ARCHITECTURE
- **Banco**: serviço `postgres:16` do job (efêmero, `infinity_store_test`). Guardas: `db-guard.sh` (nome termina em
  `_test`, antes de qualquer DROP), `truncateAll` (Vitest) e `playwright.config.ts` (recusa `DATABASE_URL` sem `_test`).
- **Ordem**: checkout → `pnpm install --frozen-lockfile` → ferramentas do sistema → `prisma generate` →
  `prisma migrate deploy` → typecheck → lint → Vitest (usa e trunca o banco) → build (sem banco) → Chromium →
  `pnpm test:e2e` → artefatos se o E2E falhar. Passo que falha interrompe os seguintes (E2E não roda sem build).
- **Lifecycle do E2E** (`scripts/e2e/run.sh`): para cada suíte (`main`, depois `endereco` — as duas sempre rodam; o status
  é a falha de qualquer uma): o `webServer` do Playwright executa `reset.sh` (DROP SCHEMA → `prisma migrate deploy` →
  seed → 9 fixtures, ~22 s) e `next start` do build de produção em `127.0.0.1:${E2E_PORT:-3200}`; espera o `/api/health`
  real (até 300 s); roda os specs com 1 worker; encerra o servidor. Nada depende do estado do Vitest nem da suíte anterior.
- **Fixture runner**: `pnpm e2e:prepare` (= `reset.sh`). Mapa spec → fixture na tabela abaixo.
- **Hermético**: a config recusa rodar com credencial real (`MP_*`, `RESEND_API_KEY`, `ME_CLIENT_SECRET`, `ML_CLIENT_SECRET`,
  `ANTHROPIC_API_KEY`, `S3_*`) ou `AI_PROVIDER≠none`; adapters de TESTE ligados (logística, pagamento, endereço, e-mail em
  arquivo). Sem credencial, MP/Resend/Melhor Envio/ML ficam inativos por construção. Conexões de fundo do Chromium
  (google.com, gvt1) não são da aplicação e são recusadas pelo proxy do ambiente local.
- **Sem retries** (inclusive no CI): numa jornada `describe.serial` a repetição reexecuta passos que mudam o estado e
  gera falhas secundárias enganosas (observado na 1ª simulação); a evidência vem do trace da primeira falha.
- **Keep-alive do servidor de E2E (`--keepAliveTimeout 600000`)** — causa comprovada, não "timeout maior por via das
  dúvidas". Na 1ª série de 3 rodadas, `pos-compra.spec.ts:137` (CSRF) falhou 1× com `ECONNRESET`: o servidor ABORTOU a
  action forjada corretamente (`Invalid Server Actions request` no log), mas a conexão caiu antes da resposta. Mecanismo:
  o agente HTTP do Playwright (`page.request`) é keep-alive, global entre testes e sem timeout de ociosidade; o `next start`
  fecha sockets ociosos em 5 s + 1 s de folga (Node 22). Reaproveitar um socket com ~6,0 s de ociosidade = RST.
  Reprodução isolada (`next start` + agente keep-alive, 400 conexões por varredura, ociosidade 5,900–6,100 s a cada
  0,5 ms): 29, 24 e 7 `ECONNRESET` nas 3 varreduras; com `--keepAliveTimeout 600000`: 0 de 1.600 (e 0 de 400 entre 5,3 e
  85 s). 600 s > duração de uma suíte (~4 min, servidor novo por suíte). Só no servidor de TESTE; produção inalterada
  (recomendação de deploy: `keepAliveTimeout` do Node MAIOR que o idle timeout do proxy, para o mesmo motivo).
- **Artefatos** (`e2e-artifacts/<suíte>/`, fora de `test-results/`, ignorado pelo git): relatório HTML, traces
  (`retain-on-failure`: DOM, rede, console), screenshots de falha e `server.log` com URL de banco mascarada. No CI:
  `upload-artifact` só quando o E2E falha, retenção 7 dias. Os traces contêm cookies e senhas digitadas das contas FICTÍCIAS
  (cookies válidos só para o `AUTH_SECRET` efêmero daquele job) — R-36. Provado com spec-sonda temporário que falha de
  propósito (apagado): trace + screenshot + relatório + `server.log` gerados; 0 ocorrência da senha do banco, de URL de
  banco com credencial, de nomes de segredo ou de `.env`.
- **Segurança do workflow**: `permissions: contents: read`; `persist-credentials: false`; nenhum secret do repositório
  (segredos gerados no job e mascarados com `::add-mask::`); PR de fork não recebe segredos; nenhum `env`/`printenv`/`cat .env`;
  cache só do store do pnpm; `concurrency` cancela execuções velhas do mesmo ref; `timeout-minutes: 60`.
- **Actions externas**: `actions/checkout@v4`, `pnpm/action-setup@v4`, `actions/setup-node@v4`, `actions/upload-artifact@v4`
  (tags de major, não SHA). Risco de supply chain registrado (R-35): fixar por SHA na próxima revisão.
- **Gatilhos**: `pull_request` (todo PR, inclusive para o `main`), `push` no `main`, `workflow_dispatch`. Branches
  `claude/*` só rodam via PR (evita custo duplicado). Recomendado (não alterado por código): proteger o `main` —
  PR obrigatório, status check `ci / verify` obrigatório, merge bloqueado com CI vermelho.
- **Comandos**: `pnpm test:e2e` (completo, como o CI) · `pnpm test:e2e:smoke` (fluxos-criticos, conta, produto, catálogo) ·
  `pnpm e2e:prepare` (só o banco) · `E2E_SUITE=all pnpm exec playwright test <spec>` (um spec, banco novo) ·
  `E2E_BASE_URL=… ` (servidor já no ar, sem reset). Local: `.env.test` com `DATABASE_URL` `_test`; `PW_CHROMIUM_PATH` se
  não houver o Chromium do Playwright.
- **Troubleshooting**: "E2E recusado: …" = ambiente inválido (a mensagem diz qual); webServer não sobe = ver
  `e2e-artifacts/<suíte>/server.log` e a saída `E2E fixture: <nome>` (a última impressa é a que falhou); falha de spec =
  `pnpm exec playwright show-trace e2e-artifacts/<suíte>/results/<teste>/trace.zip`.

### Evidência de validação (29/09, modo CI local)
Simulação do `ci.yml` com `env -i` (só o env que o workflow define + Chromium local), `CI=true`, segredos aleatórios por
rodada, banco `_test` recriado pelo próprio pipeline:
| Rodada | migrate | typecheck | lint | Vitest | build | E2E `main` | E2E `endereco` | ECONNRESET / #418 |
|---|---|---|---|---|---|---|---|---|
| 1 (completa) | OK 1 s | OK 5 s | OK 9 s | 881/881, 150 s | OK 77 s | 94 ✓ + 3 pulados, 3,9 min | 6/6 | 0 / 0 |
| 2 (E2E) | — | — | — | — | — | 94 ✓ + 3 pulados, 4,1 min | 6/6 | 0 / 0 |
| 3 (E2E) | — | — | — | — | — | 94 ✓ + 3 pulados, 4,0 min | 6/6 | 0 / 0 |
Smoke (`pnpm test:e2e:smoke`): 47 ✓ + 3 pulados, 106 s com recriação do banco. Nenhum `next-server` órfão ao fim.
Série anterior (antes do `--keepAliveTimeout`): 1 falha em 3 rodadas (`ECONNRESET`, acima) — por isso a série foi refeita
do zero. Os 3 pulados são por desenho (`test.skip` condicional pré-existente, não adicionado aqui).
NÃO executado: ordem aleatória/reversa de specs (opcional; `workers: 1` segue a ordem de arquivos do Playwright e cada
suíte recria o banco — independência entre arquivos garantida pelas fixtures, não testada por permutação).
### Prova real no GitHub Actions (fecha R-05, B-03 e G-CI)
Run **36508494768** (evento `pull_request`, PR #1 → `main`), commit **`d8a5554`**, `ubuntu-latest`, 29/09/2026,
**12m34s** (01:33:51 → 01:46:25 UTC), 1 job (`verify`), conclusão **success**, 1ª tentativa (sem re-execução).
| Etapa | Resultado | Duração |
|---|---|---|
| Postgres 16 do job (health check no banco `_test`) | OK | 23 s |
| `pnpm install --frozen-lockfile` | OK | 20 s |
| Migrations (`prisma migrate deploy`) | 20 encontradas, 20 aplicadas | 2 s |
| Typecheck | 0 erros | 24 s |
| Lint | 0 erros; 1 aviso conhecido (R-32) | 14 s |
| Vitest | 88/88 arquivos, 881/881 testes | 2m46s |
| Build de produção (sem banco) | OK | 1m48s |
| E2E `main` | 94 passed, 3 skipped (por desenho), 0 failed | 5,1 min |
| E2E `endereco` | 6 passed, 0 failed | 42 s |
| Artefatos | etapa pulada (só roda na falha); 0 artifacts | — |
Log: 0 `ECONNRESET`, 0 #418, 0 falha de rede/DNS, nenhuma URL de MP/ML/Melhor Envio/Resend/Anthropic/S3/serviço de CEP;
fixtures recriadas nas duas suítes (9 + 9). Ruído esperado: `prisma:error` de testes de concorrência do Vitest (todos
passam); aviso do GitHub de Node 20 nas actions `@v4` (tratar com R-35).
**Continua aberto** (não resolvido por esta etapa): R-33 (IP/limite da loja), R-35 (actions sem SHA), R-36 (traces com
cookies/senhas fictícias), B-08 (TypeError do admin desativado), #418 (R-21/B-04, REQUER REVISÃO). Proteção do `main`:
recomendação, não configurada.

### Mapa spec → fixture (todas preparadas pelo `reset.sh`)
| Spec | Dados | Fixture |
|---|---|---|
| `catalogo`, `manutencao` | catálogo do seed | seed |
| `produto` | produto publicado + rascunho que nenhum spec publica (`circuito-integrado-pendente`) | seed + `prepare-db` |
| `fluxos-criticos` | admin, operador de estoque, pixel publicado, frete de teste | `prepare-db` (jornadas `describe.serial`: pedido → painel; importação → canais) |
| `atencao` | 25 sessões sem compra, produto parado há 70 dias | `seed-attention` |
| `checkout` | vários produtos publicados | `prepare-preview` |
| `checkout-endereco` | produto publicado; endereços fictícios | `prepare-preview` + `ADDRESS_LOOKUP_PROVIDER=fixture` (suíte própria) |
| `conta` | Ana/Bruno/Carla/Diego | `prepare-accounts` + `EMAIL_TRANSPORT=outbox` |
| `busca` | produtos, vocabulário, eventos relativos a "agora" | `prepare-search` |
| `pos-compra` | Elisa, pedidos A–J | `prepare-after-sales` |
| `stage25` | Fábio, A–N; `--fresh` por execução | `prepare-stage25` + adapters de logística/pagamento |
| `stage26` | atendimentos A–K; `--fresh`/`--replied` por execução | `prepare-stage26` |
| `stage26a` | Q/P/R/W/U/M/T | `prepare-stage26 --26a` |
`describe.serial` só existe DENTRO de um arquivo (jornadas em que o passo seguinte usa o que o anterior criou); nenhum
spec depende de outro arquivo.

### Fluxos E2E críticos cobertos
CLIENTE: cadastro/login (`conta`) → produto (`produto`, `fluxos-criticos`) → carrinho → checkout → pedido (`fluxos-criticos`,
`checkout`) → Minha Conta (`conta`, `pos-compra`). ADMIN: login → pedido → operação/expedição (`fluxos-criticos`, `stage25`).
PÓS-VENDA: solicitação → análise → fluxo permitido (`pos-compra`, `stage25`). ATENDIMENTO: cliente → equipe → cliente
(`stage26`, `stage26a`). Segurança: RBAC, IDOR, CSRF, mass assignment, XSS (`conta`, `pos-compra`, `stage26`, `fluxos-criticos`).

## 26C.3 — R-03 / R-12: estorno ambíguo + timeout + conciliação financeira (Mercado Pago)

### Causa do risco antigo
`refunds.service.ts` (Etapa 25) chamava o gateway uma vez e tratava QUALQUER exceção como `failed`. `failed` sai do teto
(`processing/succeeded/manual_pending`). Timeout, queda de conexão ou 5xx depois de o Mercado Pago executar o estorno →
ledger `failed` → teto liberado → outro estorno (outra chave) podia devolver o MESMO dinheiro de novo. Agravantes:
`fetch` sem timeout (podia ficar pendurado), erro genérico sem classificação, id do estorno no MP nunca guardado (o
`external_id` recebia o id do PAGAMENTO), nenhuma consulta posterior, `processing` órfão (queda do processo) preso para
sempre, e o webhook do pagamento (`approved` no MP após estorno parcial) rebaixava `partially_refunded` → `approved`.

### Fluxo antigo → fluxo novo
- Antes: `requestRefund` → ledger `processing` (reserva) → `gateway.refund()` → ok = `succeeded` · exceção = `failed` (libera).
- Agora: `requestRefund` → ledger `processing` (reserva; chave `refund-<id>` estável) → **uma** chamada com timeout →
  `classifyRefundAttempt` → `succeeded` · `processing` (MP `in_process`) · `failed` (SÓ com evidência) · `unknown` (dúvida:
  continua reservado) → gravação condicional (`WHERE status='processing'`, com auditoria) → conciliação resolve o resto.

### REFUND STATE MACHINE
```
                 ┌───────────── gateway não configurado ─────────────► manual_pending ──confirmar──► succeeded
                 │                                                            └──cancelar (equipe)──► failed
 (criado) ─► processing ──(1 chamada, timeout 20 s)──┬─ approved (valor igual) ─────────────────────► succeeded
   reserva       │                                   ├─ in_process ─► processing (id do MP, agenda) ─┐
                 │                                   ├─ recusa 400/401/403/404/422, não enviado,      │
                 │                                   │  rejected/cancelled ─────────────────────────► failed
                 │                                   └─ timeout/reset/5xx/408/409/429/ilegível/       │
                 │                                      valor divergente/erro inesperado ─► unknown ──┤
                 └─ processo caiu antes de gravar: fica processing (reservado) ───────────────────────┤
                                                                                                       ▼
                                   CONCILIAÇÃO (só consulta GET /v1/payments/{id}/refunds):
                                     encontrado approved → succeeded · in_process → processing
                                     rejected/cancelled → failed · consulta falhou → sem mudança
                                     não encontrado: com id do MP → sem mudança (nunca "falhou");
                                                     sem id e depois de 30 min → failed (not_found_at_provider)
```
Conta no teto (valor reservado/consumido): `processing`, `succeeded`, `manual_pending`, **`unknown`**. Só `failed` libera.
Trigger `trg_refunds_within_paid` (2ª barreira) atualizado para incluir `unknown`.

### Classificação de erros (adapter real `mercadopago-gateway.ts`)
| Situação | Resultado | Por quê |
|---|---|---|
| 2xx com estorno `approved` e valor igual | succeeded | confirmação explícita |
| 2xx `in_process`/`authorized`/`pending` | processing | aceito, sem conclusão |
| 2xx `rejected`/`cancelled` | failed | o MP diz que não executou |
| 2xx sem id/valor, JSON inválido, situação desconhecida, valor divergente | unknown | o pedido chegou; pode ter executado |
| HTTP 400, 401, 403, 404, 422 | failed | o MP avaliou e recusou (nada executado) |
| HTTP 408, 409, 425, 429, 5xx, qualquer outro | unknown | o SDK oficial repete estes com a MESMA chave = "pode ter acontecido" |
| timeout (`AbortSignal.timeout`), ECONNRESET/EPIPE/socket fechado, erro de rede sem código | unknown | o corpo pode ter chegado |
| DNS (ENOTFOUND/EAI_AGAIN), ECONNREFUSED, conexão/TLS não estabelecidos | failed | a requisição não saiu desta máquina |
| qualquer erro NÃO classificado no serviço | unknown | erro genérico nunca prova "não aconteceu" |
Fonte verificada: SDK oficial `mercadopago/sdk-nodejs` (`X-Idempotency-Key` em todo POST; `DEFAULT_RETRY_ON = [429,500,502,503,504]`
+ erros de rede repetidos com a mesma chave; `GET /v1/payments/{id}/refunds` e `/refunds/{refund_id}`; campos `id`, `amount`,
`status` `approved`/`in_process`, `date_created`). O site de documentação do MP estava bloqueado pelo proxy desta sessão.
**Não homologado com o MP real (R-06).**

### Timeout
`PAYMENT_GATEWAY_TIMEOUT_MS` (config tipada `config/env.ts`, 3–60 s, padrão 20 s, `.env.example`), aplicado a TODA chamada ao
MP (`AbortSignal.timeout` no `fetch`, cobre também a leitura do corpo). Estouro = `unknown` em estorno. Na criação de
cobrança o comportamento anterior foi mantido (ver R-37).

### Idempotência
- Formulário: chave gerada no servidor ao renderizar (`idempotency_key` única) — clique duplo/refresh = o mesmo estorno.
- Gateway: `X-Idempotency-Key = refund-<id do estorno>` (derivada do id do ledger → nunca muda por timeout, reinício, refresh ou
  conciliação). Uma nova chave só existe para uma NOVA operação financeira, e essa passa pelo teto (que reserva o `unknown`).
- Sem retry automático de criação: a conciliação só CONSULTA. (Repetir o POST com a mesma chave seria seguro enquanto o MP
  guardar a chave, mas a janela de retenção não é documentada — não dependemos dela.)

### REFUND RECONCILIATION FLOW
1. Gatilhos: botão "Verificar situação no Mercado Pago" (`refunds.execute`), job `reconcile-refunds` (a cada 2 min, lote 20,
   `pg_try_advisory_xact_lock` 22_008) e webhook do pagamento (evidência nova; best-effort, nunca derruba o webhook).
2. Claim atômico (`UPDATE … RETURNING`): estorno em `processing/unknown`, modo gateway, sem consulta nos últimos 30 s (lease);
   o job exige ainda agenda vencida (`next_reconcile_at`) ou `processing` com mais de 10 min. Simultâneos = UMA consulta.
3. Consulta FORA de transação (`listRefunds`), com timeout.
4. Decisão SOB LOCK (pedido → pagamento → estorno), revalidando o estado; estornos do MP já atribuídos a outras linhas são
   excluídos (e `payment_refunds_provider_refund_uq` é a 2ª barreira). Casamento: por id do MP quando conhecido; senão mesmo
   valor, criado depois do registro local (−5 min de tolerância de relógio), o mais antigo primeiro.
5. Resultado auditado (`refund.reconciled.succeeded|failed|processing`; verificação manual inconclusiva =
   `refund.reconcile.checked`). `succeeded` executa os efeitos de conclusão UMA vez (status do pagamento, e-mail, conclusão do
   cancelamento).
6. Backoff: 2 min × 2^tentativas, teto 6 h; após 20 tentativas o job para (`next_reconcile_at = null`) — o estorno continua
   reservado, visível e verificável manualmente. Nunca libera saldo por cansaço.

### Crash window
Gateway executou → processo cai antes de gravar: o estorno fica `processing` (reservado desde antes da chamada). Depois de 10 min
o job consulta, encontra o estorno no MP e conclui. Se a resposta original chegar depois (processo lento, não morto), a gravação
condicional não encontra mais `processing` e NÃO repete efeitos (teste "crash window"). Queda ANTES de enviar: o MP não tem o
estorno → após 30 min vira `failed` e o saldo volta. Risco residual: o MP executar um POST mais de 30 min depois de
recebê-lo (não documentado nem observado) — o estorno ficaria no MP sem linha no ledger (ver R-38).

### Webhook
Continua com as proteções da 26A.7 (assinatura, limite de corpo, id numérico, corpo ≠ assinado, tópico, inbox idempotente,
status/valor relidos do gateway). Novo: após aplicar o status do pagamento, concilia os estornos pendentes daquele pagamento.
Regressão corrigida: webhook/polling com `approved` não rebaixa `partially_refunded`/`refunded` (o MP mantém `approved` após
estorno parcial).

### Pagamento, pedido, estoque, cancelamento, notificações
- `unknown`/`processing` não mexem em pagamento, pedido nem estoque. Pagamento só muda quando um estorno CONCLUI
  (`partially_refunded`/`refunded` pelo `applyPaymentStatus` de sempre; estoque segue a regra 23B).
- Cancelamento: decisão continua `approved`; nova execução é recusada (sem saldo); conciliação concluída fecha a solicitação.
- E-mail: "reembolso iniciado" na solicitação (já existia); "reembolso concluído" só depois de `succeeded` (inclusive por
  conciliação). Nenhum e-mail de "concluído" ou "falhou" em `unknown`.

### UX (admin e cliente)
- Admin (pedido e pós-venda): `unknown` = "Resultado ainda não confirmado" + "Não faça outro estorno. A Infinity está verificando
  se o Mercado Pago processou esta devolução. O valor fica reservado…", motivo humano (sem payload), id do MP quando existe,
  última/próxima verificação e o botão "Verificar situação no Mercado Pago". Sem botão de "tentar de novo". Retorno da ação em
  ATENÇÃO (novo canal `aviso`), nunca "Não foi possível". `failed` agora diz "Não executado — nada foi devolvido (motivo)".
- Pós-venda: "Executar cancelamento" some enquanto o estorno do cancelamento não tem resultado; estorno sem confirmação entra na
  fila "Precisa de ação". Lista de pedidos: aviso + filtro `?estorno=sem_confirmacao`; menu "Pedidos" com contador (`refunds.execute`).
- Cliente: "Reembolso em processamento" (nada interno; nunca "concluído" antes da confirmação).
- Readiness: `REFUNDS_UNCONFIRMED` (WARNING) e `PAYMENT_HOMOLOGATION` (BLOCKED até `MP_HOMOLOGATED_AT` registrar a homologação real).
- Central de Atenção: NÃO usada — o motor é de insights analíticos (vendas/produto); acoplar dinheiro nele seria forçado.
  Detecção fica em: menu, lista de pedidos, fila do pós-venda, readiness, auditoria e saída do job (`unresolved`).

### Dados persistidos (migration `20261006120000_refund_reconciliation`, aditiva)
`payment_refunds`: status `unknown` (CHECK), `provider_refund_id` (id do estorno no MP; único por pagamento), `reconcile_attempts`,
`last_reconciled_at`, `next_reconcile_at`, `last_reconcile_code` (código normalizado ≤ 60). `failure_code` passa a guardar o
código normalizado da tentativa. Nada de corpo, cabeçalho, token ou dado do pagador. Resposta do estorno: allowlist
`safeRefundRaw` (id, payment_id, amount, status, date_created). `payment_transactions.raw` já era allowlist (`safeRaw`, 26A.7)
e não muda. PAN/CVV: nunca chegam ao servidor (inalterado); nenhum escopo PCI novo.

### Rollback
Script manual `docs/rollback/20261006120000_refund_reconciliation.down.sql` (junto com o rollback do CÓDIGO). Recusa se houver
estorno `unknown`; preserva o histórico (id, valor, status, datas, auditoria) e remove só os metadados de conciliação.
Provado em banco `_test` descartável: apply (21) → rollback (20; CHECK original) → reapply (21); com uma linha `unknown` o
script é RECUSADO e nada muda. Backup do `_test` antes: `pg_dump -Fc` (scratchpad da sessão).

### Riscos residuais
- R-06: nada disto foi homologado com o Mercado Pago real (semântica verificada pelo SDK oficial, não por chamada real).
- R-37: criação de COBRANÇA com resposta perdida continua apagando o registro local (comportamento anterior, fora do escopo).
- R-38: casamento por valor na conciliação pode atribuir a uma linha `unknown` um estorno de mesmo valor feito FORA da Infinity
  (painel do MP) — o dinheiro devolvido bate, a atribuição pode trocar; estornos do MP sem linha no ledger não são listados.
- R-33 (IP/limites da loja), R-35 (actions sem SHA), R-36 (traces), B-08 (TypeError do admin desativado), #418: inalterados.

### Evidência de validação 26C.3 (29/09, modo CI local — env limpo, banco recriado, build de produção)
| Etapa | Resultado |
|---|---|
| migrate / typecheck / lint | OK / 0 erros / 0 erros (1 aviso conhecido, R-32) |
| Vitest completo | 90/90 arquivos, **949/949** (novos: `mp-refund.test.ts` 41, `stage26c3-refunds.test.ts` 27); os 2 novos 3× seguidos: 68/68 |
| Build de produção | OK |
| E2E `main` | 98 passed, 3 skipped (por desenho), 0 failed — inclui `stage26c3.spec.ts` 4/4 |
| E2E `endereco` | 6/6 |
| Migration | apply → rollback → reapply em `_test` descartável; rollback recusado com linha `unknown` |
Testes que existiam e mudaram: 7 gateways falsos ganharam `listRefunds` (método novo da porta); o helper da Etapa 25 passou a
lançar RECUSA tipada (`GatewayCallError("not_executed")`) onde lançava `Error` genérico — mesmo significado ("recusado pelo
gateway"), que pela nova regra precisa ser explícito; `ops.test.ts` inclui o job novo no inventário e a data de homologação no
ambiente "produção completa". Nenhuma asserção removida, nenhum `.skip`.

### LINKS PARA REVISÃO VISUAL
Sem servidor público nesta sessão: as telas foram exercitadas pelo E2E (capturas em `test-results/stage26c3/`, fora do git).
Para revisar localmente: `pnpm e2e:prepare` + `pnpm build` + `pnpm start -p 3200` (com o env de fixture do `playwright.config.ts`),
depois `tsx scripts/e2e/prepare-stage25.ts --refund-probe` → abrir `/admin/pedidos/<orderId>` como admin, estornar `0,17`.

### Correção da fixture temporal de analytics (PR #2, CI run 36514921118)
- **Falha:** `fluxos-criticos.spec.ts` › 23C.1 "card → detalhe" no CI real iniciado às 00:02 de SP. A data "hoje" que a 26C.2 pôs
  no CSV é gravada pelo importador às 12:00 de SP (regra de produção, mantida); o período "Este ano" termina em `now`. Resultado:
  entre 00:00 e 12:00 de SP (03:00–15:00 UTC) as vendas ficavam no FUTURO, fora do período. Em 1º de janeiro de manhã nenhuma
  data de CSV resolveria. Defeito da fixture da 26C.2, não do código da 26C.3.
- **Correção (só teste/fixture; nenhuma regra de produto alterada):**
  - o teste do IMPORTADOR usa `pastImportDate(now)` = dia de SP de agora − 36 h (12:00 desse dia sempre no passado). As asserções
    não mudam: prévia, NEEDS_REVIEW, 2 pedidos, reimportar = 0. O custo continua vigente (seed desde 2026-08-30);
  - os blocos 23C.1/23C.2 chamam no `beforeAll` a fixture `scripts/e2e/align-analytics-clock.ts`, que move só o `ordered_at` das
    2 vendas fictícias (`9100000000001/2`) para `yearSafeTimestamp(now) = max(início do ano em SP, now − 60 s)`. Valores, itens e
    custos do importador não mudam. Faltando menos de 2 min para a virada do ano em SP, a fixture espera o ano novo; a causa do
    timeout do hook, 3 min, está documentada.
- **Prova:**
  - `tests/scripts/analytics-clock.test.ts`: 39 casos contra o `resolveRange` REAL, cobrindo 1/1 00:00:30, 1/1 00:01, 1/1 antes e
    depois do meio-dia, dia comum antes e depois do meio-dia (inclui o horário do CI vermelho), 31/12 12:00 e 23:59, viradas UTC
    ≠ SP, 29/02, virada do ano e leitura atrasada;
  - reprodução local às 00:18 de SP: a versão anterior do spec FALHA no mesmo teste; a corrigida passa às 00:20;
  - E2E completo às 00:23–00:30 de SP: `main` 98 + 3 pulados, `endereco` 6/6.

---

## R-37 — Criação de COBRANÇA com resultado ambíguo + pagamento confirmado × estoque (29/09/2026)

**Objetivo:** 1 tentativa lógica de pagamento = no máximo 1 cobrança; "não recebi resposta" nunca significa "pode cobrar de
novo"; e **pagamento confirmado nunca vira "pedido normalmente pago" se o estoque necessário já não existe**.
Branch `claude/hardening-payment-creation`: base `9055194` → `5ff14e9` (WIP, preservado) → commit de conclusão.
Status: ver "Evidência" no fim desta seção e `RISK_REGISTER.md` (R-37 só fecha com CI Linux real verde no PR).

### Histórico: WIP `5ff14e9` → conclusão
O WIP (interrompido por créditos, não validado) implementou: tentativa persistida ANTES da chamada, `unknown` em vez de
apagar, conciliação por `external_reference` exclusiva, índice "uma tentativa viva por pedido", UI e migration
`20261007120000`. A revisão adversarial do WIP encontrou (e a conclusão corrigiu):
1. **UNKNOWN × reserva (grave):** a reserva expirava pelo prazo (30 min) mesmo com a cobrança em `unknown`; outro cliente
   comprava a última unidade; a aprovação tardia virava pedido PAGO com a falta registrada SÓ em auditoria
   (`order.paid.stock_unavailable`) — dinheiro recebido sem estoque, invisível, com expedição liberada.
2. **Pix pago depois da reserva (grave, sem UNKNOWN):** `pixExpirationMinutes` (30) existe em `config/payments.ts` mas NÃO é
   enviado ao Mercado Pago (vale a validade padrão do MP, bem maior que a reserva) — mesmo desfecho do item 1.
3. **Aprovação não atômica:** pagamento aprovado numa transação; re-reserva, baixa e pedido em outras, sem estado seguro.
4. **Pagamento aprovado em pedido cancelado:** passava sem alerta (pedido cancelado, dinheiro recebido, nada visível).
5. **Recusa cancelava o pedido:** `rejected/cancelled` no gateway ⇒ pedido `cancelled` — o cliente com cartão recusado não
   podia tentar de novo (e Pix expirado cancelava o pedido).
6. **Rollback do WIP deixava dados incompatíveis:** tentativas `failed` viravam `pending` sem id para o código antigo (que as
   reaproveitaria como cobrança sem QR).
7. **Minha conta:** `unknown` aparecia como "Pendente".
8. **Nova tentativa sem revalidar estoque** (reserva expirada desde o checkout ⇒ cobrava item que podia não existir).

### STATE MACHINE (tentativa × pagamento × pedido × exceção)
`payments.creation_status` = a TENTATIVA; `payments.status` = o PAGAMENTO no gateway (só com `created`); `orders.status` =
o PEDIDO; `payment_exceptions` = dinheiro recebido fora do fluxo normal. Dimensões separadas (Order ≠ Payment ≠ Reservation).
```
 TENTATIVA   requesting ──2xx com id──────────────────────► created ──► status pending/in_analysis/approved/rejected/cancelled…
 (gravada    │  └─requisição que NEM SAIU (not_sent_*) ────► failed   (única prova de NÃO criação; 4xx ⇒ unknown)
  antes)     └─timeout/reset/5xx/inválida/erro/queda ──────► unknown ─┬─ consulta acha 1 ─────► created
                                                                       ├─ >1 / consulta falhou ─► unknown (revisão)
                                                                       └─ nada (qualquer prazo) ► unknown (not_found_yet) — NUNCA
                                                                          failed por tempo/busca vazia (revisão do PR #4)
 PAGAMENTO   approved ─► liquidação ATÔMICA (abaixo) · rejected/cancelled no gateway ─► encerra SÓ a tentativa (pedido segue
             aguardando; nova tentativa permitida) · refunded/chargeback ─► pedido estornado (fluxo 23B) + exceções resolvidas
 PEDIDO      awaiting_payment ─aprovado─► paid ─► preparing ─► shipped ─► delivered   (cancelado só por ação explícita)
 EXCEÇÃO     open ─► resolved (stock_allocated | refunded — SÓ verificável; `manual` recusado no serviço e no banco)
             "Registrar ciência" = auditoria nominal; NÃO encerra nem libera expedição
```

### IDEMPOTENCY LIFECYCLE (mesma tentativa × nova tentativa legítima)
- **Chave = `pay-<id da tentativa>`**, gravada com a linha ANTES da chamada; `external_reference = INF-<nº>-<id>`.
- **MESMA tentativa ⇒ mesma linha ⇒ mesma chave:** refresh, timeout, retry técnico, duas abas, 10 requisições simultâneas,
  troca de forma de pagamento enquanto há tentativa viva, queda do processo, conciliação (só CONSULTA), webhook (liga pela
  referência). `payOrder` sob `FOR UPDATE` do pedido devolve a tentativa VIVA; o índice `payments_one_live_attempt_uq` é a
  2ª barreira. Tentativa viva = `requesting`/`unknown`, ou `created` com pagamento `pending`/`in_analysis`/`approved`.
- **NOVA tentativa ⇒ nova linha ⇒ NOVA chave** só quando nenhuma está viva: tentativa `failed` (evidência), pagamento
  recusado (cartão) ou cancelado/expirado no gateway — e o domínio ainda permite pagar (pedido `awaiting_payment`). Antes de
  chamar o gateway, NA MESMA TRANSAÇÃO: limite de 5 tentativas por pedido (anti-abuso) e **revalidação do estoque**
  (reserva ativa, ou realocada agora; faltou ⇒ `StockUnavailableForPaymentError`, nada cobrado, nada realocado pela metade).
- Não é mais pedido+método: trocar a forma de pagamento com tentativa viva devolve a MESMA tentativa (nunca 2ª cobrança);
  depois que ela termina, a nova forma é uma nova operação.

### POLÍTICA DE RESERVA DURANTE UNKNOWN (hold com teto)
Arquiteturas avaliadas: (a) preservar a reserva durante UNKNOWN; (b) hold separado de confirmação; (c) realocar atomicamente
na aprovação tardia; (d) estado NEEDS_REVIEW quando confirmado sem estoque. **Escolhida: (a) + (c) + (d)**; (b) descartada
— duplicaria a reserva existente (duas fontes de verdade para o mesmo estoque).
- **(a)** `expireReservations` decide cada reserva SOB LOCK dela e NÃO libera reserva de pedido cuja cobrança está
  `requesting`/`unknown` há menos de **60 min** (`creationReconcile.reservationHoldMaxMinutes`). Por que 60: a conciliação
  resolve quase tudo em minutos + margem para indisponibilidade do MP. **Teto rígido** contado da criação da tentativa: depois
  dele a reserva expira normalmente — estoque nunca fica preso para sempre. O teto é do ESTOQUE: liberar a reserva NÃO encerra
  a tentativa (ela continua `unknown`, viva, bloqueando nova cobrança) — revisão do PR #4.
- **Abuso/DoS:** `unknown` só nasce de falha do gateway (não é acionável pelo cliente); 1 tentativa viva por pedido; teto de
  60 min por tentativa; no máximo 5 tentativas por pedido (cada nova realoca por 1 TTL). Reservar estoque sem pagar já é
  possível pelo checkout (30 min) — o hold não abre vetor novo além disso.
- **(c)** aprovação tardia (UNKNOWN resolvido depois do teto, Pix/boleto pago depois da reserva) realoca atomicamente se ainda
  houver saldo (auditoria `order.paid.stock_reacquired`; aviso no pedido do painel).
- **(d)** sem saldo ⇒ exceção `paid_without_stock` (abaixo).

### LIQUIDAÇÃO ATÔMICA DA APROVAÇÃO (`settleApprovedPayment`)
Uma transação, ORDEM DE LOCK `orders → payments → products → stock_reservations` (a mesma de `config/logistics.ts`):
grava o status do pagamento + `payment_transactions` e, se aprovado:
- pedido `awaiting_payment` → `allocateOrderStock(consume)`: reserva ativa (mesmo vencida) é baixada; liberada é realocada
  se houver saldo AGORA (produto travado + recálculo + trigger de não-negativo); o que faltar vira lista. Pedido → `paid`.
  Faltou ⇒ pedido `paid` (o dinheiro entrou), NADA inventado nem negativo, o que existe é baixado, exceção
  `paid_without_stock` aberta, e-mail "já vamos preparar o envio" NÃO sai;
- pedido `cancelled` ⇒ NÃO reabre, NÃO mexe em estoque ⇒ exceção `paid_on_cancelled_order`;
- pedido já pago/adiante ⇒ nada (idempotente: webhook repetido, polling, conciliação e resposta tardia convergem).
Nunca existe "pagamento aprovado + pedido/estoque decididos depois sem estado". Cancelamento administrativo também revalida
SOB LOCK: aprovação e cancelamento concorrentes ⇒ ou paga (cancelamento recusado) ou cancela (exceção) — testado 5×.

### EXCEÇÕES FINANCEIRO-OPERACIONAIS (`payment_exceptions`, migration `20261008120000`)
| Tipo | Quando | Efeito | Resolução válida |
|---|---|---|---|
| `paid_without_stock` | aprovado sem estoque suficiente | pedido pago, **preparação/expedição bloqueadas** até resolução POR ALOCAÇÃO ou ESTORNO TOTAL (serviço + trigger `trg_orders_block_fulfillment_without_stock`, regra endurecida em `20261009`) | "Alocar estoque agora" (só com TODO o faltante disponível; baixa na mesma transação; senão nada muda) · estorno total concluído (automático). Estorno PARCIAL e ciência NÃO liberam |
| `paid_on_cancelled_order` | aprovado depois do cancelamento | pedido continua cancelado — não reabre nem expede (trigger `trg_orders_keep_cancelled_with_payment`) | estorno total concluído · "Verificar devolução no Mercado Pago" com o valor devolvido na consulta |
| `unmatched_provider_payment` | 2ª cobrança com a referência de uma tentativa; cobrança tardia de tentativa encerrada com outra viva; cobrança aprovada em pedido já liquidado por outro pagamento (`order_already_paid`) | cobrança no MP sem vínculo / a mais; devolvê-la NÃO estorna o pedido legítimo | devolver no painel do MP → "Verificar devolução no Mercado Pago" (consulta prova) ou webhook de estorno da própria cobrança |
"Registrar ciência" (`refunds.execute`, justificativa ≥ 10): auditoria nominal (`payment.exception.acknowledged.*`) — a
exceção continua ABERTA. Encerrar exige evidência verificável; o banco recusa `resolution = manual` (`20261009`).
Abertura idempotente (única por pagamento+tipo), na mesma transação da decisão, auditada (`payment.exception.opened.*`).
**Nada de estorno, reabertura ou cancelamento automático.** Visível em: bloco vermelho no pedido do painel (itens faltantes,
ações), lista `/admin/pedidos` (aviso + filtro `?pagamento=excecao`), contador do menu "Pedidos", readiness
`PAYMENT_EXCEPTIONS_OPEN` (WARNING), histórico do pedido. Cliente: "Pagamento recebido — em análise" / "Recebemos seu
pagamento. Estamos verificando a disponibilidade de um item e vamos falar com você antes do envio." (nunca promete envio);
pedido cancelado: "Recebemos um pagamento para este pedido. Nossa equipe vai entrar em contato…". Nenhum detalhe interno.

### Recusa (cartão) e expiração (Pix/boleto) no gateway
Encerram a TENTATIVA: o pedido segue `awaiting_payment`, a reserva continua até o prazo normal, a loja mostra "Não foi
possível concluir o pagamento. Tente novamente ou escolha outra forma." e a nova tentativa usa NOVA chave, com o estoque
revalidado. Cancelar o PEDIDO é só ação explícita (`cancelOrderPayment`, que agora cancela o pedido pela própria transação).
O polling de "pedidos dessincronizados" não trata mais recusado/expirado como motivo de cancelamento.

### PAYMENT RECONCILIATION FLOW (inalterado do WIP, revisado)
Gatilhos: job `poll-payments` (lote 20, backoff 1→60 min, 30 tentativas), "Verificar situação no Mercado Pago" (painel,
`orders.read`), "Verificar agora" (cliente dono), cliente repetindo o pagamento, webhook. Claim atômico com 30 s entre
consultas; `GET /v1/payments/search?external_reference=<ref>` (só consulta; correspondência EXATA; nunca por valor, exceto o
legado pré-migration com UMA cobrança do mesmo valor). 1 resultado ⇒ `attachProviderPayment` (lock da tentativa; id
diferente ⇒ conflito + exceção `unmatched_provider_payment`; valor diferente ⇒ continua `unknown`) ⇒ `applyPaymentStatus`
(liquidação atômica). >1 ⇒ `unknown` (`multiple_found`, revisão). 0 ⇒ continua `unknown` (`not_found_yet`; legado:
`legacy_not_found`) SEM prazo de encerramento: backoff 1→60 min por 30 consultas e depois a cada 6 h, sempre visível
(`PAYMENTS_UNCONFIRMED`, filtro `?pagamento=sem_confirmacao`). Nova tentativa só com evidência de encerramento: requisição
que nem saiu, ou a cobrança encontrada recusada/cancelada no gateway (incl. cartão recusado, que o MP devolve como cobrança
criada com status `rejected`). Qualquer resposta HTTP de erro na criação ⇒ `unknown` (verificação final, abaixo).

### Webhook
Proteções da 26A.7 intactas (assinatura, limite de corpo, id numérico, corpo × assinado, tópico, inbox idempotente, status e
valor relidos do gateway, revalidação). Cobrança sem linha pelo id ⇒ procura a tentativa pela referência ⇒ mesmo anexo.
Webhook antes da resposta HTTP, depois dela, durante a conciliação ou duplicado ⇒ UM pagamento, UMA transição, UMA baixa.

### Janelas de queda
A (tentativa gravada, gateway não criou) e B (gateway criou, processo caiu) ⇒ `requesting` preso ⇒ job em 2 min ⇒ conclui.
C (resposta chegou, gravação falhou antes do commit — falha REAL do banco no teste) ⇒ `requesting` ⇒ repetir devolve a mesma
tentativa ⇒ conciliação converge. Queda no meio da liquidação ⇒ a transação inteira volta (pagamento continua não
aprovado localmente) ⇒ o próximo webhook/poll/conciliação refaz tudo de uma vez.

### Segurança de dados de pagamento
PAN/CVV nunca chegam ao servidor (inalterado); `cardToken` não persiste nem vai à auditoria (teste). `payment_exceptions.detail`
só guarda SKU/nome/quantidades ou id/valor da cobrança no gateway — nada do pagador. Nenhum escopo PCI novo.

### Migrations e rollback (FAIL-CLOSED)
- `20261007120000_payment_creation_reconciliation` (WIP, revisada) e `20261008120000_payment_exceptions` (nova): aditivas.
- Rollback = script manual por migration + rollback do código, **na ordem 20261008 → 20261007**:
  `docs/rollback/20261008120000_payment_exceptions.down.sql` ABORTA se houver QUALQUER linha em `payment_exceptions`;
  `docs/rollback/20261007120000_payment_creation_reconciliation.down.sql` ABORTA se a tabela de exceções existir, se houver
  pagamento com semântica nova (qualquer `creation_status` ≠ `created`, chave/referência de tentativa, código de falha ou
  metadado de conciliação) ou pedido aguardando com tentativa recusada/expirada. Nada é convertido, apagado ou reinterpretado.
  Na prática: só é possível reverter antes de a nova versão criar/conciliar qualquer cobrança.
- Provado AUTOMATICAMENTE (`tests/db/r37-rollback.test.ts`, banco descartável `*_r37rb<pid>_test` criado e removido pelo
  teste; roda também no CI): recusa com exceção (aberta ou resolvida), UNKNOWN, `requesting`, FAILED nova, legado conciliado,
  referência nova, aprovado pela state machine nova, recusa que não cancela — banco byte-a-byte inalterado; sem dependência ⇒
  reverte preservando pagamentos ⇒ `migrate deploy` reaplica as duas.

### Riscos residuais
- **R-06:** busca por `external_reference`, idempotência e semântica de erros verificadas pelo SDK oficial, não pelo MP real.
- **R-40 (novo):** Pix/boleto sem `date_of_expiration` alinhado à reserva ⇒ pagamentos tardios continuam possíveis; agora
  SEGUROS (realocação atômica ou exceção visível), mas geram trabalho operacional. Alinhar na homologação (R-06).
- Exceções dependem de alguém olhar o painel/readiness: sem alerta ativo (observabilidade R-23).
- `unmatched_provider_payment` não entra no ledger de estornos (a cobrança não tem linha local): devolução pelo painel do MP.
- `unknown` com consulta falhando sempre (ou `multiple_found`) segura a reserva só até o teto e o pedido não pode ser cancelado
  pelo painel até a verificação — é revisão humana, visível em `PAYMENTS_UNCONFIRMED`.
- Aprovações em pedido cancelado ANTERIORES a esta versão não são detectadas retroativamente (não há produção).
- Cartão continua desligado na UI; a regra nova de nova tentativa já vale para quando for ligado.
- R-38 (estorno por valor), NF-e (R-39/Stage 27): inalterados, fora do escopo.

### Revisão final do PR #4 (29/09/2026, sobre `1cbc279`, CI run 36635340213 verde)
- **BLOQUEADOR corrigido:** aprovação de uma cobrança num pedido JÁ liquidado por OUTRO pagamento que deixou de ser "vivo"
  (estorno parcial/total, contestação) passava em silêncio — `settleApprovedPayment` retornava "nada" para pedido pago/adiante.
  Cenário: tentativa A dada como `failed` (não achada em 10 min) → B aprovada → B estornada parcialmente → cobrança tardia de
  A aprovada ⇒ cliente cobrado 2× sem nenhum aviso. Agora: se ESTE pagamento acaba de ser aprovado e outro já liquidou o
  pedido ⇒ exceção `unmatched_provider_payment` (`reason: order_already_paid`, `paidBy`), idempotente. Teste:
  `r37-payment-creation.test.ts` › "revisão PR #4…" (falha sem a correção, passa com ela).
- "Registrar decisão" encerrava QUALQUER exceção, inclusive `paid_without_stock`, liberando preparação/envio sem baixa do
  item faltante (comprovado) — tratado como BLOQUEADOR na 2ª rodada (abaixo).
- Migration aplicada sobre dados no formato ANTIGO (banco descartável `_test`: schema de 21 migrations com pendente sem id,
  em análise sem id, Pix pendente, pago e recusado) ⇒ legados sem id viram `unknown`/`legacy_no_external_id` agendados; nenhum
  pendente inutilizável; nenhuma 2ª tentativa viva; rollback recusado depois disso.

### Revisão do PR #4 — 2ª rodada: dois bloqueadores de domínio (29/09/2026, sobre `af9f443`)
**B1 — ausência na busca não prova que não houve cobrança.** Causa: `reconcilePaymentCreation` transformava `unknown` em
`failed` quando a busca por `external_reference` ficava vazia por 10 min; a tentativa deixava de ser viva e uma NOVA cobrança
era liberada enquanto a 1ª podia existir (a exceção de `af9f443` só detectava depois). Correção
(`payment-creation.service.ts`): busca vazia ⇒ continua `unknown` (`not_found_yet`/`legacy_not_found`) sem prazo; o job
nunca desiste (depois de 30 consultas com backoff, a cada 6 h — `reviewBackoffMinutes`); `notFoundGraceMinutes` removido
de `creationReconcile`. O prazo da reserva (hold de 60 min) é só do estoque. Classificação da criação
(`mercadopago-gateway.ts`): nesta rodada, 400/401/403/422 ainda eram "não criada" — REVISTO na verificação final (abaixo):
só a requisição que nem saiu prova não criação.
Tentativas `failed` liberadas pela regra anterior continuam cobertas pela exceção `order_already_paid`.
**B2 — decisão manual não dispensa estoque nem devolução.** Causa: `resolveExceptionManually` gravava `resolution = manual`
e o trigger só olhava exceção ABERTA ⇒ "Registrar decisão" liberava preparação/envio com 0 movimento de venda. Correção:
"Registrar ciência" (`acknowledgeException`) só audita; encerramento só verificável (`allocateStockForException` —
alocação + baixa na mesma transação; estorno total; `verifyExceptionAtGateway` — consulta da cobrança da exceção);
migration ADITIVA `20261009120000_payment_exception_guards`: trigger de expedição exige resolução por alocação/estorno,
trigger recusa `resolution = manual`, trigger impede pedido cancelado com pagamento de sair de `cancelled`. Achado junto:
estornar a cobrança DUPLICADA (`order_already_paid`) movia o PEDIDO legítimo para "estornado" e devolvia o estoque dele —
agora só resolve a exceção (`applyPaymentStatus`).
**Achado no gate completo — deadlock produto × reserva.** A liquidação da aprovação trava `products → stock_reservations`;
`expireReservations` (hold do `1cbc279`) e `release()` travavam a RESERVA e, pelo trigger de cache
(`stock_reservations_cache` → `UPDATE products`), o produto depois ⇒ ordem invertida ⇒ `40P01 deadlock detected` na suíte
completa (teste "E / OBRIGATÓRIO 10"). Correção (`inventory.service.ts`, `lockReservationProduct`): trava o produto ANTES da
reserva — também em `consume()` e `cancelOrderStock` (mesmo padrão). Ordem única em todos os caminhos de estoque:
`orders → payments → products (ORDER BY id) → stock_reservations (ORDER BY id)`; checkout/`reserve()`/`allocateOrderStock`
ordenam os produtos por id (sem inversão entre dois pedidos com os mesmos produtos); movimentos avulsos (entrada, ajuste,
contagem, devolução) travam só o produto. Testes: determinístico ("ordem de lock…", falha com `40P01` no código anterior) e
"VÁRIOS produtos" (2 pedidos × 2 produtos, liquidações + expirações simultâneas, 5 rodadas, zero erro). Nenhum retry.
**Cobrança ADICIONAL — estorno.** Achado nesta rodada: se a cobrança adicional chegasse JÁ estornada (nunca aprovada aqui —
evento fora de ordem), `applyPaymentStatus(refunded)` estornava o PEDIDO legítimo e devolvia o estoque dele (teste falha sem
a correção). Regra: só um pagamento que foi APROVADO aqui (transação `approved`/`partially_refunded`) e não é a duplicada
(`order_already_paid`) move o pedido para estornado; o salto direto para estornado fica auditado
(`payment.refunded.without_settlement`). Estorno parcial da adicional (o MP a mantém "approved") não quita a exceção;
total (webhook, inclusive duplicado) resolve só a exceção dela. "Verificar devolução no Mercado Pago": só consulta
(`getPayment` + `listRefunds`, nunca estorna); confere o id da cobrança na resposta; "estornada" só conta se a soma dos
estornos APROVADOS cobrir o valor integral; timeout/erro propaga sem alterar nada; id divergente ou valor não coberto ⇒
continua aberta sem aplicar status.
**Mercado Pago — fontes e limites.** NENHUMA afirmação sobre o MP foi verificada em documentação oficial INTEGRAL nesta
revisão: as páginas (`mercadopago.com.*/developers`) estão bloqueadas pela rede da sessão. Verificado no código-fonte do SDK
oficial (GitHub, sessão anterior): rota e parâmetros de `GET /v1/payments/search` e resposta `results`/`paging`;
`X-Idempotency-Key` enviado em todo POST. NÃO confirmado (só trechos de resultados de busca, sem valor de garantia): `X-Idempotency-Key` obrigatória (1–64 caracteres; notícia
"Idempotency key usage will be mandatory"); reutilização com payload diferente em 24 h ⇒ 409 (documentado na API Orders — não
confirmado para `/v1/payments`); `GET /v1/payments/search` com `external_reference`, `sort`, `criteria`, `results`/`paging`
(referência "Search payments"). **Nenhuma** garantia documentada encontrada sobre consistência/atraso de indexação da busca
nem sobre o prazo de validade da chave em `/v1/payments` — por isso nenhuma regra depende delas. A Infinity nunca repete o
POST de uma tentativa (uma chave = uma chamada), então o prazo da chave não é usado. Verificar tudo na homologação (R-06).
Evidência: `tests/db/r37-review-blockers.test.ts` (20 testes; dos 13 primeiros, 9 falham no código de `af9f443`; o de deadlock falha com `40P01` e o de estorno fora de ordem falha sem as respectivas correções; 20 passam com o código final);
testes antigos ajustados à regra nova sem remover asserções (`r37-payment-creation`, `r37-stock-settlement`, `r37-rollback`).

### Verificação final — classificação da resposta de CRIAÇÃO (30/09/2026, sobre `1d8d594`)
Caminho: `call()` lê o corpo mas, com `!res.ok`, classifica SÓ pelo status (`classifyHttpFailure`) e descarta o corpo →
`createPayment` → `payOrder`: `not_executed` ⇒ `failed` (tentativa encerrada, nova liberada); `unknown` ⇒ tentativa viva.
Evidência disponível: documentação oficial INTEGRAL do MP inacessível (domínio bloqueado pela rede da sessão; nenhum espelho
oficial permitido encontrado); o código-fonte do SDK oficial (`mercadopago/sdk-nodejs`, `utils/config`/`restClient`) só
mostra que o SDK repete com a MESMA chave em 429/500/502/503/504 e não repete 4xx — política de retry, não garantia de que
um 4xx signifique "nada criado". Portanto nenhum 4xx de `POST /v1/payments` está PROVADO definitivo. Decisão:
| Resposta da criação | Classificação | Evidência |
|---|---|---|
| 2xx com cobrança (id válido) | criada | resposta com o id da cobrança |
| 2xx sem corpo / malformado / sem id | desconhecido | a requisição chegou; resultado ilegível |
| 400, 401, 403, 422 (com corpo de erro do MP, sem corpo ou malformado) | **desconhecido** (antes: não criada) | status/corpo não provam não criação sem documentação integral |
| 404, 408, 409, 429, 5xx, código desconhecido | desconhecido | idem |
| timeout, reset, socket fechado, cabeçalhos atrasados | desconhecido | pode ter sido processada |
| DNS, conexão recusada, conexão não estabelecida (`not_sent_*`) | **não criada** (`failed`) | fato do transporte: nenhum byte chegou ao servidor |
Nova tentativa legítima continua possível: "nem saiu", ou cobrança encontrada `rejected`/`cancelled` (cartão recusado vem
como cobrança criada `rejected`). Consequência operacional: erro de validação do MP (ex.: CPF inválido) deixa o pedido em
"confirmando" até a cobrança aparecer — visível em `PAYMENTS_UNCONFIRMED`; sem saída automática (REQUER REVISÃO do dono).
Fora do escopo (estorno 26C.3, R-38): `refund` ainda trata 400/401/403/404/422 como não executado — mesma análise pendente.
Testes: `r37-review-blockers.test.ts` (matriz de respostas; serviço+adapter real com 400 ⇒ unknown e bloqueio; conexão
recusada ⇒ failed ⇒ nova tentativa com nova chave e estoque revalidado) — os 3 de 4xx falham no código de `1d8d594`.

### Evidência de validação (29/09/2026 — local; CI real = PR)
| Etapa | Resultado |
|---|---|
| Banco `_test` | backup `pg_dump -Fc` antes (fora do git) → `prisma migrate deploy` 23/23; dev e produção NÃO tocados |
| Testes direcionados (Windows, `_test`) | R-37 + pagamentos + estoque + checkout + pedidos + estornos: 9 arquivos, **148/148**; `r37-rollback` **10/10**; `order-view` 9/9 |
| Gate Linux (container `mcr.microsoft.com/playwright:v1.51.1-noble`, cópia do repositório com LF como no CI, `pnpm install --frozen-lockfile`, Postgres 16 `_test`) | migrate OK · Vitest **94/94 arquivos, 1050/1050** · build de produção OK · E2E `main` **103 passed + 3 skipped por desenho** (98 anteriores + 5 de `r37.spec.ts`) · E2E `endereco` **6/6** |
| typecheck / lint | 0 erros / 0 erros (1 aviso conhecido, R-32) |
| Windows (informativo) | 2 falhas só de ambiente, já conhecidas: `ops.test` exportação (sem `zip`) e guarda de scripts (checkout com CRLF); no Linux passam |
Testes existentes que mudaram por DECISÃO de negócio (29/09, dono do projeto: "recusa ≠ cancelar pedido"): `payments.test.ts`
"pagamento recusado…" e `r37-payment-creation.test.ts` (recusa/expiração na criação) — as asserções antigas ("pedido
cancelado") foram trocadas por asserções MAIS FORTES da regra nova (pedido aguardando, reserva ativa, nova tentativa com nova
chave, uma baixa). Nenhuma asserção removida sem substituto, nenhum `.skip`, nenhum retry; timeout explícito (60 s) só nos 3
testes de corrida que repetem 5–10 ciclos completos de checkout + cobrança.

### LINKS PARA REVISÃO VISUAL
Sem servidor público nesta sessão; as telas foram exercitadas pelo E2E (capturas em `test-results/r37/`, fora do git). Para
revisar localmente: `pnpm e2e:prepare` + `pnpm build` + `pnpm start -p 3200` (env de fixture do `playwright.config.ts`), depois
`tsx scripts/e2e/prepare-stage25.ts --exception-probe` (imprime os ids) e `--payment-probe`. Rotas: `/admin/pedidos`,
`/admin/pedidos?pagamento=excecao`, `/admin/pedidos/<id>` (admin), `/pedido/<id>` e `/minha-conta/pedidos/<nº>` (Fábio).
Contas/senhas FICTÍCIAS: `scripts/e2e/accounts.ts`.

---

## R-38 — Segurança da conciliação de ESTORNOS (30/09/2026)

**Objetivo:** estorno ambíguo nunca libera saldo para outro estorno; devolução externa nunca é atribuída à tentativa errada;
em nenhum cenário sai mais dinheiro que o valor pago. Branch `claude/hardening-refund-reconciliation` a partir de `main` =
`3f41054`. Sem migration (nenhuma mudança de schema). Garantias do 26C.3 preservadas: teto em centavos no servidor sob lock,
chave `refund-<id do ledger>`, claim/lock/backoff da conciliação, `unknown` reservando o teto, trigger de 2ª barreira, e
nenhum estorno automático a partir das exceções do R-37.

### Matriz (gatilho → estado → saldo → evidência → antes / depois)
| Gatilho | Evidência do gateway | Antes | Depois |
|---|---|---|---|
| POST 2xx com estorno (`approved`/`in_process`/`rejected`/`cancelled`) | objeto do estorno com id, resposta ao NOSSO POST | pelo status | igual (identidade provada) |
| POST com HTTP 400/401/403/404/422 | só o status (corpo descartado) | `failed` — saldo LIBERADO | **`unknown`** — reservado (`mercadopago-gateway.ts` `refund`) |
| requisição que nem saiu / id inválido local | transporte / nada enviado | `failed` | igual (única falha provada) |
| timeout, 5xx, 429, ilegível, valor divergente | nenhuma | `unknown` | igual |
| conciliação SEM id do estorno | lista do pagamento (valor/data) | casava o mais antigo de mesmo valor → `succeeded`/`failed` | **nunca casa**: `unknown`/`processing` reservado, `identity_unproven` (há estorno sem vínculo) ou `not_found_yet` |
| conciliação SEM id, nada na lista por 30 min | ausência | `failed` — saldo LIBERADO | **continua reservado** (sem prazo) |
| conciliação COM id | objeto pelo id | pelo id | igual; sumiço da lista = `not_listed_by_id` (reservado) |
| estorno feito no PAINEL do MP (sem linha no ledger) | lista do pagamento | ignorado no teto | **consome o teto**: teto = pago − ledger ativo − estornos do MP `approved`/`in_process` sem linha com o mesmo id; a consulta é OBRIGATÓRIA antes de um estorno novo (falhou ⇒ nada criado nem enviado) |
| alvo do estorno do pedido | — | pagamento aprovado mais recente (podia ser a cobrança adicional do R-37) | pagamento que FINANCIOU o pedido (exclui `order_already_paid`) — também no resumo das telas |

### Ciclo de idempotência
Mesma tentativa lógica = mesma linha do ledger = mesma chave `refund-<id>` (clique duplo, retry técnico, queda, webhook e
conciliação nunca geram POST novo — a conciliação só CONSULTA). Nova tentativa = nova linha/chave, só se o teto (agora
incluindo os estornos sem vínculo no gateway) permitir. Gateway executa e a resposta se perde ⇒ `unknown` reservado; a resposta
tardia do MESMO POST (processo que "voltou") traz o id e conclui a linha ainda `processing` uma única vez.

### Operação (casos que não convergem)
`identity_unproven` / `not_found_yet` ficam visíveis no pedido ("Resultado ainda não confirmado", motivo humano, próxima
verificação), na lista `/admin/pedidos?estorno=sem_confirmacao` e na readiness `REFUNDS_UNCONFIRMED`. "Verificar situação no
Mercado Pago" (`refunds.execute`, intervalo mínimo de 30 s por estorno, auditada) só consulta e explica que há estorno no MP sem
prova de identidade. **Não existe botão que libere o saldo**: o valor segue reservado até o gateway prover identidade (id do
estorno). O operador confere no painel do MP; o dinheiro reservado já reflete a pior hipótese. Decisão pendente do dono / R-06:
como encerrar esses casos com prova (ex.: confirmar na homologação a semântica de idempotência do `POST /refunds` com a mesma
chave, ou vínculo manual a um id do MP que nunca libere saldo).

### Efeitos em dinheiro, pedido e estoque
- Dinheiro: nenhum cenário testado devolve mais que o pago (`moneyOut ≤ pago` em todos). O teto pode ficar MENOR que o real
  (conservador): uma resposta perdida cujo estorno já aparece no MP conta como `unknown` E como "sem vínculo".
- Pedido/estoque: só estorno CONCLUÍDO (com identidade) move o pagamento e, se total, o pedido/estoque (regra 23B inalterada);
  `unknown` nunca muda pedido, estoque nem e-mail de "concluído". Estorno de pedido cancelado/cancelamento aprovado só conclui
  com o id. A cobrança adicional do R-37 nunca é alvo do estorno do pedido.

### Mercado Pago — fontes e limites
Documentação oficial integral inacessível (domínio bloqueado na rede da sessão). Código-fonte do SDK oficial
(`mercadopago/sdk-nodejs`): o corpo do `POST /refunds` só tem `amount`; a resposta traz `id`, `amount`, `status`, `source`,
`metadata`, `date_created` — nada que a Infinity envie e que identifique a tentativa, exceto o `id` devolvido na resposta. Não
confirmado (e não usado como garantia): semântica da `X-Idempotency-Key` com a mesma chave depois de uma resposta perdida,
prazo de validade da chave, consistência/atraso da listagem de estornos, significado dos 4xx no POST, limite de estorno aplicado
pelo MP. Tudo isso vai para a homologação (R-06).

### Evidência
- `tests/db/r38-refund-reconciliation.test.ts` (11): resposta perdida após executar; 4xx ambíguo pelo adapter REAL; busca
  vazia > 30 min; dois estornos de mesmo valor + painel; estorno do painel consumindo o teto; consulta indisponível bloqueia
  estorno novo; id divergente; teto sob 10 pedidos simultâneos; webhook + job + manual simultâneos com evento repetido e fora de
  ordem; falha definitiva ⇒ nova tentativa com nova chave; cobrança adicional nunca é alvo. **8 falham no código anterior.**
- Testes existentes ajustados à regra nova sem remover asserções (`stage26c3-refunds.test.ts`, `mp-refund.test.ts`,
  `tests/e2e/stage26c3.spec.ts`): convergência automática agora demonstrada com o id do estorno (`in_process` → `approved`);
  resposta perdida afirma `identity_unproven` e reserva.

---

## R-38 — Revisão do Codex sobre `3f41054`: identidade, conclusão recuperável e legado (01/10/2026)

**Base:** `main` = `66800c9` + o commit `9ed89f4` do PR #5 (incorporado, preservado), branch `claude/affectionate-tesla-k1omga`.
A revisão do Codex examinou `3f41054` (antes do PR #5). Cada achado foi revalidado no código atual antes de corrigir; a falha
foi reproduzida rodando os testes novos contra o código anterior (worktree em `d45e070`, banco `_test` separado).
Migration nova: `20261010120000_r38_financial_identity` (aditiva) + rollback `docs/rollback/20261010120000_r38_financial_identity.down.sql`.
Esta seção SUBSTITUI, na regra de alvo do estorno, a linha "pagamento que FINANCIOU o pedido (exclui `order_already_paid`)"
da seção anterior: o alvo agora é a IDENTIDADE gravada, nunca uma escolha por data.

### Achados × situação
| # | Achado | Já corrigido antes? | Correção nesta retomada |
|---|---|---|---|
| 1 | Webhook com a mesma `externalReference` e outro `externalId` DEPOIS da resposta de criação caía em "pagamento desconhecido" (cobrança sumia); a 2ª adicional da mesma tentativa era descartada (`ON CONFLICT (payment_id, kind)`) | não | webhook abre exceção `unmatched_provider_payment` (`attempt_has_other_charge`) por cobrança; unicidade por (pagamento, tipo, cobrança externa); replay = a mesma exceção; resolver uma não toca a outra nem o pedido legítimo |
| 2 | Polling aplicava efeito por `orderId + status` (B estornada × C aprovada → pedido pago virava estornado e o estoque voltava) | não | `orders.settled_payment_id` (gravado na liquidação); `reconcileOrderForPayment` só move o pedido pelo pagamento RESPONSÁVEL, relido sob lock; legado sem identidade: só com 1 candidato |
| 3 | `refundPayment(paymentId)` descartava o id e o estorno ia para o pagamento "mais recente" (PR #5 só excluía a adicional) | parcial (PR #5) | `paymentId` segue até gateway/ledger/conclusão; ações por pedido usam o pagamento que liquidou; legado com 2 aprovados = recusa (o operador escolhe o pagamento) |
| 4 | 4xx no POST, busca vazia/prazo e associação por valor provavam "não executado" | **sim — PR #5 (`9ed89f4`)** | lista com item ilegível era tratada como completa → agora `incomplete_list` (inconclusiva: nada concluído, nenhum estorno novo) |
| 5 | Legado: `failed` antigo por erro ambíguo, associação antiga por valor, `succeeded` sem id, efeitos incompletos | não | migration conservadora (abaixo) |
| 6 | Teto local + externo | parcial (PR #5 somou estornos sem vínculo) | lista incompleta bloqueia; mesmo id conta 1×; incerteza NÃO é deduplicada por valor/data (decisão do dono, 01/10) |
| 7 | `succeeded` durável sem os efeitos (queda entre a conclusão e pagamento/pedido/estoque/cancelamento) | não | obrigação durável `effects_applied_at`; job `reconcile-refunds` e webhook completam (idempotente, sem nova operação financeira) |
| 8 | Agregado calculado fora do lock (total podia regredir a parcial); fallback do P2002 dentro da transação abortada (`25P02`) | não | agregado recalculado sob o lock que aplica o estado e monotônico; colisão tratada numa transação NOVA (`unknown` + `provider_id_conflict` + evidência auditada) |
| 9 | Rollback | — | script fail-closed com `LOCK TABLE`, identidades preservadas, sequência 10 → 09 → 08 → 07 (guardas adicionadas em 09 e 06) |
| 10 | Contrato HTTP do POST de estorno | **sim — PR #5** | falha na LEITURA do corpo de uma resposta de erro também é `unknown` (teste novo) |

### Identidade
- `orders.settled_payment_id`: gravado na MESMA transação da liquidação (`settleApprovedPayment`). Estorno por pedido,
  cancelamento, `refundOrder`, resumo das telas e efeitos de estorno no pedido seguem essa identidade.
- `requestRefund` aceita `paymentId` explícito (usado por `refundPayment`); a chave de idempotência não pode ser reaproveitada
  em outro pagamento.
- Pedido sem identidade gravada (legado com mais de um aprovado): ação por pedido é RECUSADA com mensagem; nada é escolhido por data.

### Conclusão recuperável (obrigação durável)
`succeeded` nasce com `effects_applied_at = NULL` na mesma transação que o conclui. `afterRefundCompleted` converge, de forma
idempotente: (1) status do pagamento pelo agregado do ledger sob lock (monotônico); (2) pedido/estoque pelo pagamento
responsável (transição sob lock e depois o estoque — idempotente; mercadoria expedida não volta); (3) cancelamento aprovado
concluído. Só então marca a obrigação (compare-and-set) e quem marcou emite `payment.refunded`; e-mail/analytics são melhor
esforço DEPOIS da marca (não bloqueiam a convergência). Reparo: `completePendingRefundEffects` no job (janela de graça 60 s) e
no webhook do pagamento — nunca chama o gateway nem reenvia aviso ao cliente. Readiness `REFUNDS_UNCONFIRMED` passa a contar
efeitos pendentes e linhas em revisão.

### Teto (local + externo)
`teto = pago − ledger ativo (processing/succeeded/manual_pending/unknown) − estornos do gateway approved/in_process cujo id não
está no ledger`. Mesmo id = uma operação (conta 1×). Distintos somam. `unknown` sem id + estorno externo de mesmo valor: a
identidade é incerta ⇒ AMBOS reservados (conservador; nunca deduplicar por valor/data). Lista incompleta/indisponível ⇒ nenhum
estorno novo. **Limite que nenhum lock local resolve:** um estorno feito no painel do MP entre a consulta e o nosso POST não é
visto. A garantia externa necessária é o próprio gateway recusar estorno acima do saldo DELE (comportamento a confirmar na
homologação R-06); nesse caso a recusa chega como HTTP de erro ⇒ `unknown` reservado (teste "teto-corrida"). Mitigação
operacional: política "estorno só pela Infinity".

### Legado (migration `20261010120000`)
- `failed` AMBÍGUO (status HTTP, erro genérico anterior à 26C.3, ausência na busca, recusa atribuída por valor) ⇒ `unknown`
  (reserva) com `legacy_status = failed`, `review_reason = legacy_ambiguous_failed`, auditoria `refund.legacy_reclassified`
  com o antes/depois — em ordem cronológica e só se couber no teto; se o teto já foi reutilizado ⇒ continua `failed` com
  `legacy_ambiguous_failed_overcommitted` (revisão prioritária; nada forçado; trigger nunca violado).
- `failed` COMPROVADO (`not_sent_*`, `invalid_payment_id`, recusa do PRÓPRIO estorno pelo id devolvido no POST — provado pela
  auditoria `refund.<estado>`; estorno manual cancelado) ⇒ inalterado.
- `succeeded`/`processing` com id atribuído pela conciliação ANTIGA por valor ⇒ status mantido + `legacy_value_association`.
- `succeeded` sem id do gateway (contrato antigo) ⇒ mantido + `legacy_succeeded_without_provider_id`.
- `succeeded` com efeitos coerentes ⇒ obrigação cumprida; incoerentes ⇒ pendente (o job completa).
- `settled_payment_id` só quando inequívoco (1 aprovado aqui, fora adicionais/pedido cancelado).
Nenhuma confirmação externa é inventada; nenhuma linha é apagada.

### Rollback e recuperação
- `20261010…down.sql`: `LOCK TABLE orders, payments, payment_refunds, payment_exceptions IN SHARE ROW EXCLUSIVE MODE` (escritor
  concorrente espera ou é esperado; a verificação vê o dado final) e RECUSA, sem alteração parcial, se houver: estorno
  `processing`/`unknown`; `succeeded` com efeitos pendentes; linha em revisão/reclassificada; mais de uma exceção por
  pagamento+tipo; pedido com mais de um pagamento aprovado. Preserva as identidades em `r38_rollback_preserved_settlement`
  (a reaplicação as restaura exatamente) e mantém `provider_refund_id`.
- Sequência: 10 → 09 → 08 → 07 (→ 06). 09 e 06 agora recusam enquanto 10 estiver aplicada; 08 já exigia 09; 07 já exigia 08.
- **Restore de backup NÃO desfaz operações feitas no Mercado Pago depois do backup.** Antes de retomar a operação após um
  restore: (1) manter a loja sem estornos/cobranças novos; (2) para cada pagamento com atividade após o horário do backup,
  consultar no MP cobranças (por referência) e estornos (por pagamento); (3) registrar no ledger o que existir no MP e não no
  banco restaurado como revisão operacional (nunca como "falhou"); o teto já desconta estornos sem vínculo; (4) só então liberar.

### Mercado Pago — o que é documentação, simulação e homologação
- Documentação oficial: não acessível nesta sessão; nada nela foi usado como garantia.
- Simulação (testes): gateway falso programável e o adapter REAL com `fetch` falso — provam a lógica da Infinity, não o MP.
- Homologação (R-06, pendente): semântica da `X-Idempotency-Key` no `POST /refunds` após resposta perdida, consistência da
  listagem, significado dos 4xx, recusa de estorno acima do saldo, cobrança adicional com a mesma `external_reference`.
Sem evidência suficiente, todo resultado continua incerto (reservado).

### Evidência (01/10/2026 — VALIDADO LOCALMENTE; CI = PR)
- `tests/db/r38-identity-recovery.test.ts` (22): itens 1, 2, 3, 4, 6, 7, 8. Contra o código anterior: **13 falham**
  (comportamento: adicional "desconhecida", segunda adicional descartada, polling estorna o pedido de C, estorno no pagamento
  errado, legado escolhido por data, lista incompleta aceita, obrigação não reparada ×4, regressão total → parcial, `25P02` na
  colisão); 9 já passavam (não regressão).
- `tests/db/r38-legacy-rollback.test.ts` (11, banco descartável): upgrade do legado e rollback fail-closed com escritor
  concorrente, preservação e sequência.
- `mp-refund.test.ts`: lista incompleta (4) e falha na leitura do corpo (6). O teste antigo "ignora itens inválidos" foi
  substituído pela regra mais estrita.
- `r37-rollback.test.ts`: passa a reverter 10 antes de 09 (sequência obrigatória).

---

## R-38 — 2ª revisão independente do PR #8 (sobre `2d47634`, 01/10/2026)

**Base:** branch `claude/affectionate-tesla-k1omga` (PR #8), sem reescrita de histórico. Migration CORRETIVA nova
`20261011120000_r38_review_guards` (aditiva) + rollback `docs/rollback/20261011120000_r38_review_guards.down.sql`. A
`20261010` NÃO foi editada: pode já estar aplicada em bancos de desenvolvimento/CI e o Prisma confere o checksum de migration
aplicada — tudo que ela fez de forma insuficiente é corrigido pela `20261011` (estratégia de evolução: corrigir para frente).
Cada achado tem teste em `tests/db/r38-review2.test.ts` (20) rodado também no SHA revisado: **17 falham lá** (comportamento;
os 3 restantes são não-regressão). Upgrade/rollback em `tests/db/r38-legacy-rollback.test.ts`.

| # | Achado (2ª revisão) | Correção |
|---|---|---|
| 1 | Webhook: duas buscas sem lock (dono com id → tentativa sem id); a resposta da criação ligando a tentativa ENTRE elas fazia o evento ser encerrado sem exceção | uma busca pela REFERÊNCIA (única) e decisão SOB LOCK da tentativa (`attachProviderPayment`): sem id → liga; outro id → exceção da cobrança adicional na mesma transação; o evento só é encerrado depois. Corrida provada com barreira determinística nos dois sentidos + replay + B/C |
| 2 | Cumprimento antes da recuperação: estorno total `succeeded` com efeitos nulos (queda) deixava preparar/expedir/enviar | barreira `order_refund_fulfillment_block` (mesma função no serviço, sob lock do pedido, e em triggers de `orders` e `shipments` para escritores diretos): pagamento LIQUIDANTE estornado/contestado, estorno concluído com efeitos pendentes, ou exposição (processing/succeeded/manual/unknown) ≥ pago. Cobrança adicional não liquidante não bloqueia. Pedido cancelado mantém a regra própria (nunca reabre) |
| 3 | `20261010` marcava a obrigação como cumprida olhando só o PAGAMENTO | `r38_reopen_incomplete_refund_effects()` reabre obrigações cujo pedido/estoque/cancelamento não convergiu (auditoria `refund.effects_reopened` com o motivo); o job converge sem POST, sem aviso e sem `payment.refunded` duplicado (auditoria idempotente por estorno); mercadoria expedida não volta ao vendável |
| 4 | Id histórico atribuído por valor tratado como identidade (ex.: 702 alheio `rejected` liberaria a reserva) | id da conciliação antiga movido para `legacy_provider_refund_id` (evidência preservada + `refund.legacy_identity_demoted`); `provider_refund_id` só com identidade comprovada. Sem identidade ⇒ reservado (`identity_unproven`), e o estorno externo volta a contar no teto (exposição não deduplicada). Linha em revisão NUNCA é liberada automaticamente (`review_required_*`) |
| 5 | Legado overcommitted (não reservado) com saldo restante permitia novo estorno | `BLOCKING_REVIEW`: nenhum estorno novo no pagamento (gateway ou manual), mesmo com listagem vazia, até resolução comprovada. Readiness WARNING não é barreira — a barreira é no serviço |
| 6 | Estorno externo com status ausente/desconhecido ficava fora do teto | só `rejected`/`cancelled` provam não execução; qualquer outra situação conta (pago 100 + externo 40 desconhecido ⇒ máximo 60) |
| 7 | `afterSalesRequestId` de OUTRO pedido aceito; conclusão concluía a solicitação alheia | `assertAfterSalesLink` sob lock (pedido → solicitação → pagamento), antes de qualquer POST: mesmo pedido, tipo coerente com a finalidade, cancelamento só APROVADO, devolução só da própria solicitação. Conclusão revalida (registro antigo inválido não toca B) |
| 8 | Parte externa + parte local: webhook `refunded` não concluía o cancelamento; o retry respondia "já feito" sem concluir | `completeApprovedCancellations`: conclui solicitação aprovada DESTE pedido com estorno do ledger vinculado, sem nenhum estorno sem resultado, quando o pagamento liquidante está estornado (ledger OU evidência do gateway). Chamada na conclusão, no webhook/polling que estorna e no retry. Nunca cedo demais (local `unknown` mantém aprovada) |
| 9 | Cliente via o pagamento MAIS RECENTE (cobrança adicional devolvida aparecia como o pagamento do pedido) | `customerFacingPayment`: o que liquidou; aguardando/cancelado sem liquidação → última tentativa; legado ambíguo → nenhum (projeção neutra). Página do pedido e Minha Conta |
| 10 | Rollout/rollback: a `20261010` remove o alvo `ON CONFLICT (payment_id, kind)` da aplicação anterior | incompatibilidade PROVADA em teste (o código anterior falha contra o schema novo, e vice-versa); troca coordenada obrigatória; todos os scripts de rollback (11 → 10 → 09 → 08 → 07 → 06) recusam com outra sessão conectada (drenagem) e travam as tabelas; identidades preservadas |

### Rollout e rollback coordenados (procedimento obrigatório — vale para TODAS as migrations R-37/R-38, 06–14)
Não existe "voltar só a imagem": código e schema mudam juntos. **Sequência única de rollback (atualizada na 6ª revisão):
15 → 14 → 13 → 12 → 11 → 10 → 09 → 08 → 07 → 06** — cada script recusa enquanto o seguinte estiver aplicado e com qualquer dado
que a versão anterior não representa (as menções a sequências menores nas seções históricas abaixo/acima valiam no SHA daquela
revisão).
- **Rollout:** (1) manutenção na loja (sem checkout/estorno novos); (2) parar webhooks (o MP reenvia depois — o evento é
  idempotente), jobs e a aplicação; confirmar zero sessões no banco; (3) backup; (4) `pnpm db:migrate`; (5) subir a versão
  nova; (6) rodar `reconcile-refunds` até `REFUNDS_UNCONFIRMED` não listar efeitos pendentes NÃO retidos (a `20261011` e a
  `20261013`/`20261014` reabrem obrigações; a `20261015` deixa de aceitar origem nominal como prova — obrigações que só tinham
  essa "prova" ficam retidas até uma consulta real; a barreira de cumprimento segura a expedição desses pedidos até convergirem; efeitos
  RETIDOS por falta de prova — `unproven_refund` — ficam para revisão humana e não impedem a saída da manutenção); (7) smoke e só
  então sair da manutenção.
- **Rollback:** mesma drenagem (os scripts RECUSAM com outra sessão conectada) → scripts na ordem 15 → 14 → 13 → 12 → 11 → 10 →
  09 → 08 → 07 → 06, até a versão desejada (cada um recusa sem alteração parcial se houver dado que a versão anterior não representa)
  → imagem anterior → smoke.
- **Restore de backup** não desfaz cobranças/estornos feitos no Mercado Pago depois do backup: antes de reabrir, conciliar
  esses pagamentos (§"Rollback e recuperação" acima).

### Procedimento de reparo
`SELECT r38_reopen_incomplete_refund_effects();` (devolve quantas obrigações reabriu, cada uma auditada) e em seguida o job
`reconcile-refunds` (ou o webhook do pagamento). Nada chama o gateway nem reenvia aviso; pode ser repetido (idempotente).

### Limites reais (não resolvidos aqui)
- Legado overcommitted e linhas `identity_unproven` não têm fluxo de resolução comprovada no sistema: ficam bloqueadas/reservadas
  até a homologação (R-06) e uma decisão do dono sobre como provar o encerramento.
- Legado com dois pagamentos aprovados e sem identidade bloqueia expedição (`ambiguous_payment`) e estorno por pedido até
  revisão humana.
- Estorno feito no painel entre a consulta e o nosso POST continua dependendo do saldo do próprio gateway (R-06).

### Evidência (01/10/2026 — VALIDADO LOCALMENTE; CI = PR #8)
Vitest 99 arquivos / 1149 testes; typecheck; lint (só o aviso conhecido R-32); build; E2E (ver o PR).

---

## R-38 — 3ª revisão do PR #8 (sobre `b39a997`, 01/10/2026)

Migration ADITIVA `20261012120000_r38_evidence_consistency` + rollback `docs/rollback/20261012120000_r38_evidence_consistency.down.sql`.
`20261010` e `20261011` NÃO foram editadas (podem estar aplicadas; checksum do Prisma). Testes:
`tests/db/r38-review3.test.ts` (15; no SHA revisado **15 falham**), `tests/db/r38-concurrency.test.ts` (3, banco descartável,
duas conexões SQL), `tests/db/r38-legacy-rollback.test.ts` (+4: proveniência no upgrade direto e em linha que já passou por
10/11; roles distintas na drenagem), `src/components/store/__tests__/payment-box.test.ts` (19; no componente revisado **11
falham**), `tests/e2e/r38.spec.ts` (desktop 1280 px e celular 390 px).

| # | Achado | Resultado |
|---|---|---|
| 1 | Estorno total = R$ 60 no painel + R$ 40 pelo sistema: teto via evidência externa, mas estado do pagamento e barreira só pelo ledger ⇒ pedido seguia preparável | **Corrigido.** `provider_refund_observations`: todo estorno listado pelo gateway vira evidência persistente POR ID (histórico em `previous`). Funções do banco `payment_refund_exposure` (teto + barreira) e `payment_refunded_out` (estado do pagamento) — as MESMAS para todos. A consulta do pedido de estorno, a conciliação e o webhook gravam a evidência; o job `reconcile-refunds` converge pagamentos cuja evidência ainda não chegou ao estado. Nenhum estorno local inventado; nada associado por valor/data. Parte externa ainda `in_process`: estado conservador (não estorna o pedido), mas a exposição bloqueia a expedição |
| 2 | Proveniência pelo marcador `found_%`, que pode ter sido sobrescrito (`query_*`, `not_listed_by_id`, `amount_mismatch`) | **Corrigido.** `provider_refund_id_source` (só `post_response`, provado pela auditoria `refund.<estado>` da resposta ao NOSSO POST) + CHECK `payment_refunds_provider_id_proven`: id no ledger ⇒ origem comprovada. `r38_demote_unproven_provider_ids()` rebaixa a evidência (`legacy_provider_refund_id`, auditoria `refund.legacy_identity_demoted`) todo id sem essa prova, qualquer que seja o código atual — no upgrade direto E em linhas que já passaram por 10/11. No SHA revisado o conciliador CONFIRMAVA a operação pelo id 808 sem proveniência |
| 3 | Mesmo id com valor divergente (pedido R$ 40, gateway R$ 80): reservava R$ 40 e a deduplicação excluía os R$ 80 | **Corrigido.** `provider_amount_cents` guarda o valor informado, separado do solicitado (histórico não reescrito); exposição pelo MAIOR; `review_reason = provider_amount_divergence` BLOQUEIA estorno novo no pagamento até a revisão (justificativa: com a mesma identidade dizendo dois valores, nenhuma disponibilidade é segura). Coberto: approved, in_process, unrecognized e divergência descoberta só pela consulta (auditoria `refund.provider_amount_divergence`) |
| 4 | `PaymentBox` mostrava formulário com `payment = null` e gateway pronto, mesmo em pedido pago; e QR/boleto antigos de pagamento estornado | **Corrigido.** Formulário, QR e boleto só com o pedido AGUARDANDO pagamento; pago/em preparação/enviado/entregue/estornado ⇒ estado neutro (`settled`, `settled-unidentified`, `refunded`) com orientação; retry legítimo preservado |
| 5 | Drenagem ignorava sessão de outra role (backend_type NULO para quem não tem `pg_read_all_stats`) | **Corrigido.** Guarda conservadora em 06–12 (`backend_type = 'client backend' OR backend_type IS NULL`). Teste com operador (DDL, sem `pg_read_all_stats`) e aplicação (escrita): ociosa e com transação aberta ⇒ todos os scripts recusam antes de mudanças; a guarda antiga contava 0 sessões, a nova 1 |
| A | Hipótese: deadlock `attachProviderPayment` × `applyPaymentStatus` | **CONFIRMADA** (`40P01 deadlock detected`, reproduzida com barreira determinística) e **corrigida**: o anexo trava pedido → pagamento, a mesma ordem da aprovação |
| B | Hipótese: trigger de cumprimento × reserva concorrente (SQL direto) | **CONFIRMADA** na barreira do SHA revisado (expedição e reserva total confirmam juntas) e **corrigida**: a barreira trava o pagamento liquidante e é VOLÁTIL; a reserva (INSERT/ativação/aumento) trava o mesmo pagamento no trigger do ledger. Ordem: reserva antes ⇒ expedição espera e é recusada; expedição antes ⇒ o estorno pós-envio prossegue. Os fluxos pelos serviços já serializam pelo lock do PEDIDO — o teste prova a 2ª barreira (banco) |

**Limitações da simulação:** gateway simulado e adapter real com `fetch` falso provam a lógica da Infinity, não o Mercado Pago
(listagem completa, consistência, semântica de valores divergentes, saldo do gateway — R-06). Não há preview publicado: as
telas do item 4 foram validadas no build de produção LOCAL pelo E2E (capturas em `test-results/r38/`, fora do git).

**Rollout/rollback:** sequência (no SHA desta revisão) 12 → 11 → 10 → 09 → 08 → 07 → 06 — hoje 14 → … → 06 (§"Rollout e rollback coordenados" — hoje 15 → … → 06); o procedimento coordenado (manutenção + drenagem + backup +
migrate + job até convergir) não muda. O rollback da 12 recusa com qualquer evidência gravada, valor informado ou id rebaixado
por ela. **Reparo:** `SELECT r38_demote_unproven_provider_ids();` (idempotente) + job `reconcile-refunds` (converge
obrigações e pagamentos com evidência, sem POST).

## R-38 — 4ª revisão do PR #8 (sobre `1cea344`, 02/10/2026)

Migration ADITIVA `20261013120000_r38_refund_effects_obligation` + rollback
`docs/rollback/20261013120000_r38_refund_effects_obligation.down.sql`. `20261010`, `20261011` e `20261012` NÃO foram editadas.
O rollback da 12 passou a recusar enquanto a 13 estiver aplicada (sequência **13 → 12 → 11 → 10 → 09 → 08 → 07 → 06** naquele SHA; hoje 14 → … → 06).
Testes: `tests/db/r38-review4.test.ts` (18; no SHA revisado **17 falham** — o 18º é a não regressão "id comprovado 40 + painel 60", que já passava), `payment-box.test.ts` (+11 casos; no componente
revisado **9 falham**), `r38-legacy-rollback.test.ts` (+1: upgrade da 13 sobre dado histórico; recusas da 13),
`stage26c3-refunds.test.ts` (caso UNKNOWN separado em "ainda não listado aprovado" × "listado aprovado"), `tests/e2e/r38.spec.ts`
(+2: aguardando pagamento com Pix/boleto estornados, 1280 px e 390 px). Reprodução: worktree do `1cea344` + banco
`infinity_store_r38rev4_test` (mesmos testes; só as linhas que leem colunas novas foram neutralizadas).

| # | Achado | Resultado |
|---|---|---|
| 1 | A evidência da consulta do pedido de estorno era gravada na MESMA transação que recusava (teto, divergência) ⇒ o rollback a apagava | **Corrigido.** `recordRequestEvidence`: transação PRÓPRIA, confirmada antes da decisão, sob pedido → pagamento; revalida que o pagamento consultado ainda é deste pedido e tem o MESMO id externo consultado (senão nada é gravado — nunca em outro pagamento); depois converge o estado pelo caminho de sempre (sem POST). A decisão relê a evidência já gravada; divergência revelada pela consulta recusa com a mensagem própria e fica em revisão. Reproduzido: externo aprovado 100 + pedido 40 recusado; local 40 + externo 60 + pedido 10 recusado; externo em processamento (barreira antes/depois do job); divergência descoberta na recusa; pagamento-alvo que muda durante a consulta; id externo que muda (o SHA revisado gravava a lista no pagamento mesmo assim) |
| 2 | `payment_refunded_out` somava estorno concluído SEM id comprovado (legado do gateway, manual) + estorno observado que pode ser a mesma operação; e usava o MAIOR valor informado | **Corrigido.** Saída confirmada = concluídos com id COMPROVADO (menor entre solicitado e informado) + MAIOR entre {concluídos sem id comprovado} e {aprovados observados sem id no ledger/associação antiga} — limite inferior comprovado, sem associação por valor/data. Exposição (teto/barreira) inalterada: conservadora. Valor maior inconclusivo eleva a reserva, não o dinheiro confirmado. Pago 100 + legado 50 sem id + id X aprovado 50 ⇒ parcial; pedido, cancelamento e estoque intactos; expedição bloqueada |
| 3 | Efeitos do pagamento estornado só pelo gateway (sem ledger) não eram duráveis: o conversor excluía `refunded` e o reparo exigia ledger concluído | **Corrigido.** `payments.refund_effects_due_at`, gravada pelo TRIGGER do banco na mesma transação que muda o pagamento para refunded/chargeback (qualquer caminho, inclusive SQL direto). `completePaymentRefundEffects` (pedido pelo pagamento que liquidou, estoque — expedido nunca volta —, exceções, cancelamento) só então cumpre a obrigação por compare-and-set do instante exato; o job `reconcile-refunds` (`completePendingPaymentRefundEffects`) retoma após a janela de graça. Quedas reais simuladas por trigger: depois do commit do pagamento/antes do pedido; depois do pedido/antes do estoque; mercadoria expedida. Idempotente: auditoria e estoque 1×, zero POST |
| 4 | `convergePaymentsFromEvidence` mantinha elegíveis os parciais já aplicados, por id, limitado ao lote ⇒ pendentes posteriores nunca convergiam | **Corrigido.** Elegível só quem o estado ainda muda (aprovado com saída > 0, ou parcial com saída ≥ pago); fila justa por `payments.refund_sync_attempted_at` (tentado vai para o fim). Falha recuperável: contada em `convergeErrors`, continua elegível e visível na prontidão (`convergePending`), sem monopolizar |
| 5 | `PaymentBox` mostrava QR/boleto antigos com o pedido aguardando pagamento e o pagamento estornado/contestado (evento fora de ordem) | **Corrigido** no servidor e no componente: `isPayableInstrument` (pendente/em análise e criação concluída). `getPublicPaymentState` não devolve QR/boleto de instrumento encerrado; o componente mostra "o pagamento anterior foi estornado/contestado e não vale mais" + nova tentativa (o servidor a permite: a tentativa estornada não é viva) ou, sem gateway, orientação de contato sem prometer separação/envio; parcialmente estornado aguardando ⇒ "em conferência", sem cobrança |

**Prontidão (`REFUNDS_UNCONFIRMED`)** passa a contar também: efeitos de pagamento estornado pendentes, estado atrás da saída
confirmada e `refundedUnconfirmed` (pagamento que o agregado ANTERIOR marcou como estornado sem saída confirmada que cubra o total
— auditado pela migration como `payment.refunded_out_unconfirmed`; NÃO regride sozinho: efeitos podem ter sido aplicados — revisão
humana).

**Upgrade (dado histórico):** a 13 reabre a obrigação de todo pagamento refunded/chargeback cujo pedido não está estornado nem
cancelado (auditoria `payment.refund_effects_reopened`); o job a cumpre revalidando a identidade (cobrança adicional e evento fora de
ordem continuam sem efeito no pedido). **Rollback da 13 (fail-closed):** recusa com obrigação pendente ou com pagamento cuja
saída seria contada em dobro pela regra anterior; requer drenagem. **Reparo:** job `reconcile-refunds` (sem POST).

**Limites:** gateway simulado (a completude da listagem do MP segue em R-06); `refundedUnconfirmed` e as divergências exigem
revisão humana sem fluxo de encerramento; a página do pedido continua mostrando "Itens separados até …" (reserva real do pedido,
fora do bloco de pagamento) mesmo com o pagamento anterior estornado. Sem preview publicado: as telas foram validadas no build de
produção LOCAL pelo E2E (capturas em `test-results/r38/`, fora do git).

## R-38 — 5ª revisão do PR #8 (sobre `4988802`, 02/10/2026)

Migration ADITIVA `20261014120000_r38_refund_effects_guard` + rollback `docs/rollback/20261014120000_r38_refund_effects_guard.down.sql`.
`20261010`–`20261013` NÃO foram editadas; o rollback da 13 passou a recusar enquanto a 14 estiver aplicada. Sequência única naquele SHA:
**14 → 13 → 12 → 11 → 10 → 09 → 08 → 07 → 06** — hoje 15 → … → 06 (unificada nos cabeçalhos dos scripts e em §"Rollout e rollback coordenados").
Testes: `tests/db/r38-review5.test.ts` (7, concorrência com barreira determinística, quarentena em execução, observadores),
`tests/db/r38-review5-upgrade.test.ts` (2, banco DESCARTÁVEL: estado histórico construído no SCHEMA ANTERIOR por rollback real
de 14 e 13 + SQL no formato antigo, depois `prisma migrate deploy` e o job real), `r38-review4.test.ts` (2 casos endurecidos),
`r38-legacy-rollback.test.ts`/`r38-concurrency.test.ts`/`r37-rollback.test.ts` (sequência com a 14 e recusas). No SHA revisado
(worktree + banco `_test` próprio; shim mínimo: só o ponto de pausa de teste no helper antigo e as colunas novas lidas como
nulas) **11 de 27** falham — ver a tabela. Honestidade da reprodução: 2 dessas falhas (reabertura durante o trabalho; descarte da
cobrança adicional) só divergem na CLASSIFICAÇÃO/auditoria nova — o SHA revisado já protegia a reabertura pelo instante e já encerrava a
obrigação da cobrança adicional; as demais são defeitos de comportamento.

| # | Achado | Resultado |
|---|---|---|
| 1 | A 13 reabria a obrigação de pagamento estornado pelo agregado ANTIGO (`payment.refunded_out_unconfirmed`) e o helper aplicava os efeitos pelo status | **Corrigido.** `payment_refund_effects_proven`: só há efeito com saída confirmada por identidade ≥ pago, OU com o próprio gateway informando a situação terminal (transação de webhook/consulta). Sem prova ⇒ obrigação RETIDA (`refund_effects_hold = 'unproven_refund'`, auditada uma vez): pedido pago, cancelamento aprovado, estoque intacto; o pagamento NÃO regride e nada aplicado antes é desfeito; reserva (exposição), revisão (prontidão `refundedUnconfirmed` + retidos) e bloqueio de expedição mantidos. `completeApprovedCancellations` exige a mesma prova (o retry do cancelamento também não conclui). Reproduzido no schema anterior + upgrade real (H1: 50 sem id + mesma operação aprovada 50 + agregado antigo + queda): no SHA revisado o pedido era estornado. Controle positivo (H1P, total com id comprovado) converge; quando a prova chega depois (outro estorno aprovado cobrindo o total), o job converge. Escritor DIRETO de status sem prova passa a ficar retido (teste da 4ª revisão endurecido) |
| 2 | O backfill da 13 excluía pedidos já estornados: estoque não devolvido depois do pedido não era recuperado | **Corrigido.** `order_refund_stock_pending` detecta além do status: pedido estornado, mercadoria que não saiu (sem envio, data de envio/entrega ou remessa postada) e reserva ativa ou consumida sem movimento de retorno. A 14 reabre a obrigação só do pagamento RESPONSÁVEL (o que liquidou; legado só com candidato único), auditada (`payment.refund_effects_reopened`, motivo `order_refunded_stock_pending`); só o job a cumpre, uma vez. Controles: estoque já devolvido e mercadoria expedida ficam intocados (a auditoria `stock_not_restored` não se repete); identidade e auditoria do pedido preservadas |
| 3 | O trigger mantinha o mesmo instante em refunded → chargeback e o helper limpava a marca mesmo sem efeito | **Corrigido.** `refund_effects_version`: toda mudança para refunded/chargeback (e toda reabertura) gera obrigação NOVA (instante + versão; retenção zerada). O helper decide pelo que leu e só encerra/retém com a MESMA versão e status. `reconcileOrderForPayment` classifica o resultado: concluído (`moved`/`already`), DESCARTE legítimo auditado (`payment.refund_effects_discarded`: cobrança adicional, evento fora de ordem, pedido liquidado por outro pagamento, pedido cancelado) e PENDÊNCIA retida (`ambiguous_identity`, `status_changed`, `order_blocked`). Barreira determinística: trabalhador lê refunded/v1, outro fluxo confirma chargeback e cai antes dos efeitos, o antigo retoma ⇒ no SHA revisado devolvia `done: true` e apagava a obrigação do chargeback (pedido ficava pago para sempre); agora retém `status_changed`, a obrigação atual segue e o job converge (estoque e auditoria 1×). Reabertura durante o trabalho: o antigo não a confirma. O polling de órfãos passa pelo mesmo helper |
| 4 | `recordRequestEvidence` descartava a lista quando o id externo mudava, mas `requestRefund` seguia (só o UUID local era revalidado) | **Corrigido.** Correlação recusada ⇒ `ConflictError` ao chamador; a transação decisória também revalida o id externo consultado. No SHA revisado a operação seguia, criava a reserva e fazia o POST para o NOVO id. Os observadores fazem o mesmo: `observeProviderRefunds` (webhook/consulta) não atribui nada (`correlation: rejected`) e `reconcileRefund` mantém a linha reservada com `query_correlation_changed`. **Classificação:** a troca do id externo de um pagamento aprovado só ocorre por ESCRITOR DIRETO/reparo — nenhum fluxo HTTP normal o faz (`attachProviderPayment` nunca sobrescreve um id existente); não é corrida HTTP |

**Prontidão (`REFUNDS_UNCONFIRMED`):** efeitos retidos por motivo (sem prova de devolução total, identidade ambígua, status alterado,
pedido incompatível), além dos contadores da 4ª revisão.

**Upgrade:** a 14 adiciona versão/retenção, troca o trigger (obrigação nova a cada mudança), cria as funções de prova e de estoque
pendente e reabre (com versão) os pedidos estornados com estoque pendente; obrigações reabertas pela 13 recebem versão e o serviço
decide prova/retenção ao executá-las. **Rollback da 14 (fail-closed):** recusa com qualquer obrigação pendente ou retida (o código
anterior aplicaria sem prova ou confirmaria por leitura antiga); requer drenagem.

**Limites:** a prova pelo status terminal informado pelo gateway depende da semântica real do MP (R-06); efeitos retidos
`unproven_refund`/`ambiguous_identity` exigem revisão humana sem fluxo de encerramento na interface; o legado sem identidade com
mais de um candidato aprovado continua sem efeito automático. **Observação fora do escopo:** na 1ª execução local completa do E2E,
`stage26a.spec.ts` (atendimento, "relógio recomeçou") falhou uma vez com erro de hidratação React #418 na fila do admin; o spec
isolado passou (5/5) e a execução completa seguinte passou (107 + 3 pulados) — causa não identificada, código não tocado por este
PR; registrado, não tratado como causa raiz. Sem mudança de interface do cliente nesta rodada (só texto da prontidão no painel).

## R-38 — 6ª revisão do PR #8 (sobre `75e1dc1`, 02/10/2026): prova NOVA em pagamento JÁ terminal

Migration ADITIVA `20261015120000_r38_provider_status_confirmation` + rollback
`docs/rollback/20261015120000_r38_provider_status_confirmation.down.sql`; 10–14 NÃO editadas; o rollback da 14 passou a recusar
enquanto a 15 estiver aplicada. **Sequência única: 15 → 14 → 13 → 12 → 11 → 10 → 09 → 08 → 07 → 06.** A migration é necessária:
a prova precisa de um registro DURÁVEL que não depende de mudança de status (a transação só existe quando o status muda) e a
função de prova (da 14, já aplicável) precisa deixar de aceitar origem nominal — só uma migration nova troca a função sem editar a 14.

**Achado:** `applyPaymentStatus` só gravava `payment_transactions` quando o status mudava, e a 14 aceitava transação de
webhook/consulta como prova: uma confirmação REAL de `refunded` sobre pagamento já `refunded` sem prova não acrescentava nada.
Caminho concreto: `verifyExceptionAtGateway` obtinha a lista aprovada cobrindo o total, calculava `refund_confirmed`, DESCARTAVA a
lista e reaplicava o mesmo status — obrigação seguia `unproven_refund`, exceção aberta.

**Correção:**
- `payment_provider_confirmations` (pagamento, cobrança, status terminal, valor, via): a confirmação EFETIVAMENTE recebida numa
  consulta real (webhook → GET do pagamento, polling, verificação de exceção, conciliação da criação) é gravada em
  `applyPaymentStatus`, sob o lock pedido → pagamento, MESMO SEM mudança de status, só se a resposta for da MESMA cobrança (id
  externo revalidado), do MESMO valor e com o status terminal que o pagamento tem agora; idempotente (replay não duplica prova
  nem auditoria `payment.provider_confirmation.recorded`). Divergente (outra cobrança, outro valor, status não terminal) ⇒ nada.
- `ProviderConfirmation` só é passada por quem consultou (`handleWebhook`, `pollPendingPayments`, `attachProviderPayment` em
  webhook/conciliação, `verifyExceptionAtGateway`). Status local, `source` nominal e corpo de webhook nunca são prova — a função
  `payment_refund_effects_proven` deixou de aceitar transação de origem nominal (saída confirmada ≥ pago OU confirmação registrada).
- `incorporateProviderRefunds` = CAMINHO COMUM da evidência externa: revalida a cobrança sob lock, grava por id
  (`recordProviderRefunds`; sem valor/data; nenhum estorno local; nenhum POST) e converge (aprovado/parcial → saída confirmada;
  terminal → efeitos). Usado pelo webhook/consulta (`observeProviderRefunds`) e pela verificação de exceção (a lista real deixa de
  ser descartada — inclusive a insuficiente, que fica como evidência por id sem efeito terminal).
- Dado histórico: nenhuma confirmação é inventada a partir de transações antigas; obrigação pendente que só tinha essa "prova" fica
  RETIDA até uma consulta real ou saída confirmada (revisão humana visível na prontidão).

**Testes:** `tests/db/r38-review6.test.ts` (7). No SHA revisado **6 falham** (5 financeiras, 1 só de forma do retorno; nenhuma por
schema) — classificação, comandos, logs sanitizados e diff completo dos shims em `docs/evidence/r38-review6/README.md` (inclui a
reprodução RECLASSIFICADA da 5ª revisão em `4988802`: 11 de 27, 9 financeiras, 2 de classificação/auditoria, 0 de schema).
Ajustes em testes existentes (sem asserção removida): `r38-review5.test.ts` passa a declarar a confirmação nos eventos que simulam
uma consulta ao gateway e ordena as asserções financeiras antes das de forma/versão; o caso de conciliação ganhou um estorno com id
inédito (antes o upsert idempotente mascarava a atribuição indevida); `r37-review-blockers.test.ts` (lista real parcial de R$ 30)
passa a exigir o estado verdadeiro — cobrança PARCIALMENTE estornada, evidência gravada por id, exceção aberta, nenhuma obrigação
terminal; a fixture E2E (`prepare-stage25 --paid-states-probe`) declara a confirmação simulada do gateway.

**#418 (atendimento do painel):** causa INDETERMINADA — ver `docs/evidence/r38-review6/README.md` (ocorrência única, trace
perdido por sobrescrita, 5 tentativas de reprodução sem falha, componentes examinados, procedimento de coleta na próxima vez).

**Limites:** a confirmação depende da semântica real do status do MP (R-06); retenções seguem sem fluxo de encerramento na
interface; o legado sem identidade com mais de um candidato continua sem efeito automático.
