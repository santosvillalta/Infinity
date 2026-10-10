# R-33 / R-57 — limites por IP só com a origem confiável

> [Índice da documentação](../README.md) › **Segurança**

> PR #25, branch `claude/r33-r57-trusted-ip`. Nasceu empilhada no trilho do orçamento (PR #13, `48c378f`), porque
> `rateLimitIpKey` e `trustedRequestIp` vêm do SEC-01. O trilho entrou na `main` em 10/10 (`0be6e18`) e foi integrado
> aqui (`a4e77a2`).

## Problema
**R-33 (MEDIUM):** os limitadores da LOJA liam o **1º valor do `X-Forwarded-For`**, que é escrito pelo visitante. Valia para:
- entrar, cadastro, confirmar e-mail, esqueci/redefinir senha;
- consulta de pedido sem conta;
- cotação de frete e criação do pedido no checkout;
- busca de endereço, frete na página do produto;
- busca, sugestões e analytics.

O efeito dependia de como o pedido chegava:
- **Com proxy:** trocar esse valor a cada tentativa renovava a cota por IP. Teste de senhas espalhado por muitas contas
  ficava limitado só pela cota de cada e-mail.
- **Sem proxy:** todos caíam na mesma chave `"local"`, e um visitante esgotava a cota de todos os outros.

**R-57 (MEDIUM):** o login do PAINEL usava `resolveClientIp`, que devolve `null` quando o header é recusado (lista longa,
header gigante). Isso valia **mesmo com política configurada**, e aí o limite por IP era pulado. Só o limite por conta
continuava valendo.

Reprodução: [`../evidence/r33-r57/before.log`](../evidence/r33-r57/before.log), com 5 falhas no código de `48c378f`.

## Correção
- `src/lib/request-ip.ts`: o antigo `requestIp` **saiu**. A única fonte de IP para limite da loja é `trustedRequestIp`
  (→ `rateLimitIpKey`, política `CLIENT_IP_SOURCE`/`TRUSTED_PROXY_HOPS`), e ela devolve:
  - com política e IP válido na posição confiável → esse IP (o visitante não escolhe);
  - com política e header ausente, curto ou inválido → balde `ip-indisponivel:<origem>`, sem pular o limite;
  - sem política (`none`) → `null`. Aí o limite **por IP é pulado** (uma chave comum trancaria todos) e ficam os limites
    por e-mail, código e conta. A prontidão já bloqueia produção sem política (R-52).
- `customer-auth.service.ts`: `signUp`, `logInWithPassword`, `confirmEmail`, `requestPasswordReset`, `resetPassword`,
  `requestOrderLookupCode` e `verifyOrderLookupCode` recebem `ip: string | null` (mesmo padrão dos fluxos de orçamento).
- Ações e rotas: `entrar`, `meus-pedidos`, `checkout` (frete, revisão, pedido), `checkout/address-actions`,
  `p/[slug]` (frete do produto), `buscar`, `api/busca/sugestoes`. O analytics (`analytics/session.ts`) usa a mesma chave
  no limitador por sessão; ela nunca é gravada.
- **R-57:** `loginWithCredentials` ganhou `limitKey`. `src/lib/auth.ts` passa `rateLimitIpKey(headers)` como chave dos
  limites, e a auditoria continua gravando o IP **resolvido** (ou `null`), nunca a chave do balde. Sem `limitKey`, o
  comportamento é o de antes (compatível com os testes e chamadas existentes).
- Teste-guarda: nenhum arquivo de `src/` (fora de `lib/client-ip.ts` e da checagem de prontidão) lê
  `x-forwarded-for`/`x-real-ip` à mão, e ninguém chama o antigo `requestIp`.

## Análise de impacto
| Área | Efeito |
|---|---|
| Produção com proxy configurado (exigido pela prontidão) | limites por IP passam a valer de verdade (antes, burláveis) |
| Dev/E2E sem política (`none`) | limites **por IP** deixam de existir (antes, um balde `"local"` compartilhado); os por e-mail/código/conta continuam. Os E2E já usam `x-forwarded-for` próprio por contexto; com `none` ele é ignorado, sem efeito |
| Login do cliente | sem política, o limite fica só por e-mail (30/15 min) — igual ao que um atacante já conseguia trocando o header |
| Login do painel | com política e header recusado, passa a contar no balde `ip-indisponivel` (antes, pulava) |
| Auditoria | inalterada: o IP gravado continua sendo o resolvido; a chave do balde nunca vira IP |
| Banco / migrations / configuração | nenhum |
| PR #9 (Checkout Pro) | o #9 não lê IP: sem conflito. Ao integrar, o `checkout/actions.ts` do #9 recebe a troca `clientIp` → `trustedRequestIp` (conferir no merge) |

**Risco residual:** sem política (`none`) não há limite por IP em nenhum fluxo. É o desenho (R-52), e a prontidão
bloqueia produção nesse estado. Os limitadores seguem em memória, por instância (R-13, R-51).

## Rollback
1. `git revert` do commit. Não há dado nem migration a desfazer.
2. Efeito: volta o `requestIp` forjável, ou seja, **reabre R-33 e R-57**.
3. Só faça com R-33/R-57 aceitos de volta como riscos abertos.

## Testes
- `tests/db/r33-r57-trusted-ip.test.ts` (6):
  - "esqueci minha senha" e consulta de pedido com o 1º valor do header trocado a cada tentativa → barrados no limite;
  - sem política, visitantes diferentes não dividem cota;
  - header sem IP utilizável → balde `ip-indisponivel`;
  - login do painel com `limitKey` barra na 31ª falha, e a auditoria fica com `ip = null`;
  - guarda estática.
- Antes/depois: [`../evidence/r33-r57`](../evidence/r33-r57).
