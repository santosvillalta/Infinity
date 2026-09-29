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
