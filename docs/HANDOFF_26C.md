# HANDOFF — Etapa 26C (hardening dos riscos HIGH da 26B, um commit por risco)

> FEATURE FREEZE ativo. Riscos: `docs/RISK_REGISTER.md`. Não iniciar Etapa 27.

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
`docs/SECURITY_HARDENING_PLAN.md`. Operação durante um ataque: `resetAdminLoginLimitsForTests` NÃO é ferramenta de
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

## R-37 — CHECKPOINT WIP (29/09/2026) — LEIA ANTES DA SEÇÃO SEGUINTE

> Implementação INTERROMPIDA a pedido do dono (créditos). **R-37 continua ABERTO** (RISK_REGISTER inalterado). A seção
> "R-37 — Criação de COBRANÇA…" abaixo descreve o DESENHO implementado no WIP; ela NÃO é evidência de validação.

### Fatos comprovados na auditoria (código de `main` = `9055194`)
- O `Payment` é criado ANTES da chamada ao Mercado Pago (`payOrder`, sob `FOR UPDATE` do pedido).
- Falha genérica na chamada (timeout, 5xx, queda, qualquer erro) APAGA o `Payment` no `catch`. **Este é o núcleo do R-37**:
  se o MP criou a cobrança, ela fica sem dono (webhook vira "pagamento desconhecido") e o cliente pode gerar outra.
- A idempotency key atual é estável por pedido+método (`order-<id>-<método>`): trocar o método gera outra cobrança.
- Crash entre a gravação e a resposta deixa um `Payment` `pending` sem `external_id`, sem QR/boleto — nada o recupera.
- A reconciliação atual (`pollPendingPayments`, webhook) depende de `external_id`.
- A reserva de estoque segue lógica independente do pagamento (expira pelo job `expire-reservations`; aprovação re-reserva).

### Estado do WIP (commit "WIP R-37 payment creation reconciliation")
COMPLETO no código (typecheck OK; lint OK nas execuções parciais):
- migration aditiva `20261007120000_payment_creation_reconciliation` (+ rollback em `docs/rollback/…down.sql`);
- `creation_status` requesting/created/failed/unknown, `attempt_key` `pay-<id>`, `external_reference` `INF-<nº>-<id>`, índice
  único "uma tentativa viva por pedido"; `payOrder` não apaga mais (falha ambígua → `unknown`; só 4xx de recusa → `failed`);
- `payment-creation.service.ts` (conciliação por `findPaymentsByReference` com claim/cooldown/backoff), `attachProviderPayment`,
  webhook liga a cobrança pela referência, job `poll-payments` inclui a conciliação, bloqueio de cancelamento, UI cliente/admin,
  filtro/badge/readiness `PAYMENTS_UNCONFIRMED`; adapter MP (`/v1/payments/search`) e gateway fixture.

TESTADO parcialmente (execuções isoladas, banco `_test`):
- `tests/db/r37-payment-creation.test.ts` 31/31 (principal R$ 100 → uma cobrança; erros; janelas A/B/C; webhook antes/depois;
  10× simultâneo; cobrança tardia; RBAC; legado; adapter MP); `tests/db/payments.test.ts` 16/16 (2 asserções adaptadas à regra nova).
- Migration: apply → rollback recusado com `unknown` → rollback → reapply provado em banco `_test` DESCARTÁVEL (já removido).
  Também está aplicada no banco de teste efêmero `infinity_cloud_test`. **Nunca aplicada em dev nem em produção.**

INCOMPLETO / NÃO VALIDADO:
- Vitest completo, build de produção e E2E (`main` + `endereco`) NÃO rodados até o fim (execução interrompida).
- `tests/e2e/r37.spec.ts` e `prepare-stage25.ts --payment-probe` escritos, NUNCA executados.
- Documentos oficiais (RISK_REGISTER, LAUNCH_READINESS, SECURITY_HARDENING_PLAN, NEXT_STEPS) NÃO atualizados de propósito.
- Revisão adversarial do diff financeiro pendente.

### Próximo agente — comece por (nesta ordem)
A. definir/confirmar a state machine da criação de pagamento (seção abaixo);
B. impedir delete em falha ambígua (conferir no WIP);
C. estado `unknown` / conciliação obrigatória;
D. persistir os dados necessários (chave, referência) antes do provider;
E. reconciliar a cobrança sem depender só de `external_id` (referência exclusiva);
F. testar execute-then-timeout;
G. testar webhook-before-response;
H. testar duas abas / refresh / 10 requisições concorrentes;
I. provar que 1 tentativa lógica gera no máximo 1 cobrança.
Depois: Vitest completo, build, E2E completo em modo CI, docs oficiais; só então pedir revisão. Não mexer em NF-e nem em R-38.

## R-37 — Criação de COBRANÇA com resultado ambíguo (29/09/2026)

**Objetivo:** tornar impossível "o Mercado Pago cria a cobrança + a Infinity perde a resposta + o cliente/Infinity cria outra
cobrança da mesma tentativa lógica". Regra: **1 pedido + 1 tentativa lógica = no máximo 1 cobrança efetiva.**
Branch `claude/hardening-payment-creation` (base `main`). R-37 **resolvido no código**; R-06 (homologação real) continua aberto.

### Auditoria (antes)
- A linha `payments` já era gravada antes da chamada ao MP, com chave `order-<id>-<método>`; concorrência já serializada pelo
  `FOR UPDATE` do pedido.
- **Defeito:** o `catch` do `payOrder` APAGAVA a linha em QUALQUER erro (timeout, 5xx, queda). Se o MP tivesse criado a
  cobrança: o webhook dela virava "pagamento desconhecido"; o cliente podia pedir de novo (mesma chave só para o MESMO método —
  trocar Pix → boleto criava outra cobrança); a queda do processo depois da gravação deixava uma linha `pending` sem id no
  gateway, sem QR e sem ninguém que a recuperasse; o admin podia cancelar o pedido "às cegas".

### PAYMENT CREATION STATE MACHINE
Coluna nova `payments.creation_status` (a coluna `status` continua sendo a situação do PAGAMENTO no gateway e só tem
significado com `created`). Mapeamento para os estados pedidos:

| Estado (spec) | `creation_status` | Significado | Quem sai dele |
|---|---|---|---|
| PENDING_REQUEST / PROCESSING | `requesting` | tentativa GRAVADA (chave e referência fixas) antes da chamada; chamada em curso | resposta (→ `created`/`failed`/`unknown`); webhook; job depois de 2 min (processo caiu) |
| SUCCEEDED | `created` | o gateway devolveu/confirmou o id da cobrança; QR/boleto guardados; `status` segue pelo fluxo de sempre | — (a situação do pagamento continua mudando por webhook/poll) |
| FAILED_DEFINITIVE | `failed` | **evidência** de que NÃO criou: recusa 400/401/403/404/422 ou erro antes de enviar; OU consulta pela referência vazia por mais de 10 min | — (libera NOVA tentativa, com NOVA chave e NOVA referência) |
| UNKNOWN | `unknown` | timeout, queda de conexão, 5xx, 429, resposta sem id válido, erro inesperado — **pode ter criado** | conciliação (→ `created` / `failed` após a janela); webhook |

Transições (todas auditadas: `payment.create.requested`, `payment.created`, `payment.create.failed`, `payment.create.unknown`,
`payment.reconciled.created`, `payment.reconciled.failed`, `payment.reconcile.checked`, `payment.attach.conflict`):
```
                 ┌── 2xx com id ─────────────────────────────► created ──► (pending/approved/rejected/... pelo fluxo existente)
 requesting ─────┼── 4xx de recusa / não enviado ────────────► failed  ──► nova tentativa permitida (nova chave)
 (gravada antes) ├── timeout / 5xx / queda / resposta inválida ► unknown ─┬─ consulta acha 1 ───► created
                 └── processo caiu (sem resposta) ──(job, 2 min)──────────┤  consulta acha >1 ──► unknown (multiple_found, revisão)
                                                                           ├─ nada por < 10 min ─► unknown (not_found_yet)
                                                                           └─ nada por ≥ 10 min ─► failed (not_found_at_provider)
```
Invariantes no banco: `attempt_key` e `external_reference` únicos; índice único parcial
`payments_one_live_attempt_uq` = no máximo UMA tentativa viva por pedido (`requesting`/`unknown`, ou `created` com pagamento
`pending`/`in_analysis`/`approved`). Serviço: `payOrder` sob `FOR UPDATE` do pedido devolve a tentativa viva em vez de criar
outra — refresh, clique duplo, duas abas, repetir com OUTRA forma de pagamento: mesma tentativa, nenhuma chamada nova.

### Chave e referência
- `X-Idempotency-Key` = `pay-<id da tentativa>` (fixa desde a gravação; o SDK oficial do MP reenvia com a mesma chave).
- `external_reference` = `INF-<nº do pedido>-<id da tentativa>` (≤ 64, `[A-Za-z0-9-]`): exclusiva por tentativa, enviada na
  criação e usada na consulta. A conciliação **nunca** casa por valor. Exceção de legado (linhas pendentes sem id no gateway
  criadas antes desta migration, marcadas `unknown`/`legacy_no_external_id`): a referência antiga era o nº do pedido — só anexa
  com EXATAMENTE uma cobrança do mesmo valor.

### PAYMENT RECONCILIATION FLOW
```
gatilhos: job poll-payments (lote 20, backoff 1→60 min, máx. 30 tentativas automáticas) · "Verificar situação no Mercado Pago"
          (painel, orders.read) · "Verificar agora" (cliente dono do pedido) · cliente reabrindo o pagamento · webhook
   │
   ▼ claim atômico (UPDATE … RETURNING): só tentativas requesting/unknown SEM id no gateway, respeitando 30 s entre consultas
   │ (job: unknown vencida ou requesting com > 2 min) — gatilhos simultâneos = UMA consulta
   ▼ GET /v1/payments/search?external_reference=<ref>&sort=date_created&criteria=desc&limit=10 (só CONSULTA; filtro exato)
   ├─ erro na consulta ─────────► continua unknown (query_<código>), próxima verificação com backoff
   ├─ > 1 resultado ────────────► continua unknown (multiple_found), auditado para revisão humana — não escolhe
   ├─ 0 resultados ─────────────► unknown (not_found_yet) até 10 min da tentativa; depois failed (not_found_at_provider)
   └─ 1 resultado ──────────────► attachProviderPayment (transação + lock da linha):
                                    id diferente já gravado → conflito auditado, nada muda
                                    valor diferente → continua unknown (amount_mismatch), auditado
                                    senão grava id + QR/boleto (GET do pagamento se a busca não trouxe), created,
                                    e aplica a situação pelo applyPaymentStatus de sempre (aprovado → pedido pago,
                                    estoque consumido UMA vez; recusado/cancelado → fluxo existente)
webhook de cobrança sem linha pelo id → procura a tentativa pelo external_reference do pagamento → mesmo attach.
```

### Pedido, estoque, cliente, painel
- **Pedido:** nunca duplicado nem apagado; continua `awaiting_payment` enquanto `unknown`. Cancelamento pelo painel é RECUSADO
  enquanto houver tentativa `requesting`/`unknown` ("Use “Verificar situação” antes de cancelar") e o botão some.
- **Estoque:** nenhuma regra nova. A reserva segue as regras existentes (expira pelo job `expire-reservations`; aprovação
  re-reserva — Etapa 21). Consumo acontece só no `applyPaymentStatus(approved)`, idempotente: webhook antes da resposta + resposta
  tardia = UM consumo (testado).
- **Cliente:** "Estamos confirmando seu pagamento. Não é preciso pagar de novo…" + "Verificar agora"; nenhuma oferta de nova
  cobrança, nenhum termo interno. `failed`: "Não foi possível gerar o pagamento e nada foi cobrado" + nova tentativa.
- **Painel:** "Resultado não confirmado" no cartão do pedido; linha do pagamento "Resultado ainda não confirmado" / "Cobrança não
  criada — nada foi cobrado"; aviso "Não gere outra cobrança nem cancele o pedido" com referência e últimas/próximas
  verificações; botão "Verificar situação no Mercado Pago" (só consulta). Lista `/admin/pedidos` com aviso e filtro
  `?pagamento=sem_confirmacao`; badge do menu; readiness `PAYMENTS_UNCONFIRMED` (WARNING).
- **Cartão/PCI:** nada novo persistido; teste garante que o `cardToken` não aparece na linha nem na auditoria.

### Janelas de queda (testadas)
- **A** — tentativa gravada, processo cai antes de o gateway criar: `requesting` → job (2 min) → consulta vazia → `unknown` →
  `failed` após 10 min → nova tentativa (nova chave). Nenhuma cobrança.
- **B** — o gateway cria, processo cai antes da resposta: job encontra pela referência e completa. Uma cobrança.
- **C** — resposta chega, gravação falha antes do commit (falha REAL do banco, trigger temporário no teste): continua
  `requesting`; o cliente repetindo recebe a mesma tentativa (nenhuma chamada nova); conciliação completa. Uma cobrança.

### Migration
`20261007120000_payment_creation_reconciliation` — ADITIVA (colunas novas com default, backfill só marca legado `unknown`,
2 índices). Rollback: `docs/rollback/20261007120000_payment_creation_reconciliation.down.sql` (recusa se houver
`requesting`/`unknown`; preserva pagamentos). Provado em banco `_test` descartável: apply (22/22) → índice barra 2ª tentativa
viva → rollback RECUSADO com linha `unknown` → rollback OK sem pendências (pagamento preservado) → reapply → `migrate status`
em dia. Backup do `_test` antes de aplicar: `pg_dump` (fora do git).

### Riscos residuais / interações
- **R-06:** busca por `external_reference` verificada pelo código do SDK oficial (docs públicas bloqueadas nesta sessão), não
  por chamada real — incluir no roteiro de homologação.
- Cobrança que aparece no MP DEPOIS de a tentativa virar `failed` (> 10 min sem aparecer na busca) — testado: o webhook dela
  procura a tentativa DONA da referência. Sem outra tentativa viva → anexa a ela e segue o fluxo normal (nada fica sem dono).
  Com outra tentativa viva do mesmo pedido → o índice único barra a segunda viva, `payment.attach.conflict` é auditado, o
  webhook fica "pagamento desconhecido" e a tentativa nova não é afetada: exige revisão manual (possível estorno). Janela de
  10 min conservadora (`config/payments.ts` `creationReconcile.notFoundGraceMinutes`); ajustar na homologação (R-06).
- Verificação manual de uma tentativa `requesting` recém-criada pode marcá-la `unknown` (seguro: só adia a liberação).
- **R-38:** não tocado. Interação: nenhuma — o estorno usa o id do MP da cobrança, que agora existe também para tentativas
  conciliadas; tentativa `failed` não tem id e não é estornável (correto: nada foi cobrado).
- Refund (26C.3): só compatibilidade (gateways falsos ganharam `findPaymentsByReference`; rótulos de código novos).
