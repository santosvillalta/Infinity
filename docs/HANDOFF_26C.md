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
| Importação ML com data fixa `2026-09-10` | 23C.2 ("Este ano") quebraria em 2027 | data relativa (hoje, fuso da loja) |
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
