# R-52 — produção não sobe sem a política de IP

> [Índice da documentação](../README.md) › **Segurança**

> **Decisão do dono (10/10/2026, ~19:45 UTC):** em PRODUÇÃO, recusar subir sem a política de IP configurada, com uma
> mensagem que diga exatamente qual variável preencher. Em desenvolvimento, testes e na demonstração local, nada muda.
> Branch `claude/r52-production-ip-policy`. Escrito ANTES da implementação (regra do `CLAUDE.md`).

## Problema
Desde o PR #25 (R-33/R-57), todo limite por IP da loja e do login do painel passa pela mesma política
(`CLIENT_IP_SOURCE` / `TRUSTED_PROXY_HOPS`, `src/lib/client-ip.ts`). Sem ela (padrão `none`), a camada de IP é pulada em
todos os fluxos: entrar, cadastro, códigos e redefinição de senha do cliente, consulta de pedido sem conta, criação de pedido
e cotação de frete do checkout, busca, analytics, orçamento, manutenção e login do painel. Ficam só os limites por e-mail,
código, conta e orçamento ([`RISK_REGISTER.md`](../06-riscos-e-bugs/RISK_REGISTER.md), R-52).

A prontidão (`pnpm ops:readiness`) marca BLOQUEADO, mas o app sobe e atende normalmente: um deploy que esqueça a variável
roda sem nenhum limite por IP sem que ninguém perceba.

## Correção
- **Regra (função pura, sem dependências):** `src/lib/runtime-env.ts`.
  - `isProductionRuntime` passa a morar aqui, **sem mudança de comportamento**: produção = `NODE_ENV=production` E `APP_ENV`
    fora de `test`, `e2e`, `development` e `staging-demo`. O `src/lib/runtime-guard.ts` reexporta a função, então nenhum
    importador muda. O motivo da mudança de lugar: o gancho de inicialização não deve carregar a prontidão (que o
    `runtime-guard` importa) só para saber se está em produção.
  - `clientIpPolicyBootError(env)`: em produção, devolve a mensagem de recusa quando `CLIENT_IP_SOURCE` não é
    `x-forwarded-for` nem `x-real-ip` (ausente, vazia, `none` ou outro valor), ou quando `TRUSTED_PROXY_HOPS` é inválido
    (o mesmo critério de `config/env.ts`: vazio = padrão 1; senão inteiro de 1 a 5 — inválido faria o app subir respondendo
    500, achado da revisão do #30); fora de produção, ou com política válida, devolve `null`.
- **Gancho de inicialização:** `src/instrumentation.ts` (`register()`, convenção do Next), que chama `registerNode()` de
  `src/instrumentation-node.ts` só dentro de `if (process.env.NEXT_RUNTIME === "nodejs")` (#172: o código só de Node fica fora do
  pacote edge). No runtime Node, se a regra
  devolver mensagem, escreve a mensagem no log de erro e encerra o processo com código 1, antes de atender qualquer
  requisição.
  - Por que encerrar o processo e não só lançar erro: no Next 15.5, o `register()` roda na inicialização porque o construtor
    do servidor de produção chama `prepare()` (fora do modo dev, independente da pré-carga `preloadEntriesOnStart` e também
    no modo mínimo — conferido na revisão do PR #30). Esse `prepare()` não é aguardado: o Next só registra o erro ("Failed
    to prepare server") e toda requisição espera o mesmo `prepare()` rejeitado. Um erro lançado deixaria o servidor de pé
    respondendo 500 a tudo. Encerrar com código 1 faz o `next start` e o `server.js` standalone da imagem Docker pararem na
    hora, e o orquestrador mostra a mensagem no log.
- **Mensagem:** diz que o servidor não vai subir, o nome exato da variável (`CLIENT_IP_SOURCE`), os dois valores aceitos e
  quando usar cada um (`x-forwarded-for` com `TRUSTED_PROXY_HOPS` de 1 a 5, padrão 1; `x-real-ip`), o valor atual (ausente,
  `none` ou o texto recebido, cortado em 40 caracteres) e este documento. Nenhum segredo é escrito.

## O que NÃO muda
- **Desenvolvimento** (`NODE_ENV=development`), **testes** (`NODE_ENV=test`), **E2E** (`APP_ENV=e2e`, mesmo com
  `next start`) e **demonstração local** (`APP_ENV=staging-demo`, `docker-compose.demo.yml`): a regra devolve `null`.
- **Worker** (`pnpm jobs:run`): não atende requisição nem usa IP; continua subindo (confirma pagamentos e expira reservas).
- **Scripts** (`pnpm ops:readiness`, seed, migrations): não passam pelo gancho. A prontidão continua rodando e relatando
  o bloqueio `CLIENT_IP_SOURCE`.
- **`next build`:** não executa o `register()`.
- **Valor inválido** em `CLIENT_IP_SOURCE` (ex.: `X-Forwarded-For`) já derruba a validação de configuração
  (`config/env.ts`, `z.enum`) onde ela roda; o gancho também recusa esse caso.

## Análise de impacto
- **Produção real:** ainda não existe ambiente publicado. Quem publicar precisa definir `CLIENT_IP_SOURCE`, o que já era
  pré-condição de lançamento (R-01, R-52; prontidão BLOQUEADA).
- **Homologação real** com `NODE_ENV=production` e `APP_ENV` diferente dos isentos conta como produção e também precisa da
  política. É intencional: a homologação deve ter o proxy configurado como a produção.
- **Falso negativo:** um deploy de produção com `APP_ENV` em `test`, `e2e`, `development` ou `staging-demo` desliga esta e as
  outras guardas de produção. Já era assim para `isProductionRuntime`; não muda aqui.
- **Dinheiro, pedido, estoque e dados pessoais:** nenhum efeito. A recusa acontece antes de qualquer requisição; não há
  gravação, cobrança nem leitura de dados.
- **Cenários de falha da regra do dono:** resposta perdida, duplicidade, clique duplo, concorrência, atraso e provedor fora
  não se aplicam (checagem de inicialização, sem estado e sem chamada externa). Acesso de outra pessoa é justamente o que a
  política protege: com ela configurada, os limites por IP voltam a valer.
- **Orquestrador:** o container sai com código 1, o `HEALTHCHECK` nunca passa e o orquestrador reinicia em laço até a
  variável ser definida, mostrando a mensagem a cada tentativa.

## Rollback
- **Operacional (sem código):** definir `CLIENT_IP_SOURCE` conforme o proxy do deploy — é a correção esperada. Não há
  variável de contorno, de propósito (decisão do dono).
- **Código:** reverter o PR. Sem migration, sem schema, sem dado.

## Testes
- **Antes da correção** (falham no código atual, que não tem a regra nem o gancho):
  `src/lib/__tests__/r52-production-ip-policy.test.ts`.
  - Produção sem a variável, com valor vazio, `none` ou inválido → mensagem com `CLIENT_IP_SOURCE`, os dois valores aceitos
    e `TRUSTED_PROXY_HOPS`.
  - Produção com `x-forwarded-for` ou `x-real-ip` → sem mensagem.
  - `NODE_ENV` `development`/`test`, `APP_ENV` `test`/`e2e`/`development`/`staging-demo` → sem mensagem, mesmo sem política.
  - `register()`: em produção sem política, escreve a mensagem e chama `process.exit(1)`; com política, ou fora do runtime
    Node, não encerra.
  - `isProductionRuntime` reexportado pelo `runtime-guard` é a mesma função.
- **Prova real:** `next build` e depois, com `NODE_ENV=production`, sem `APP_ENV` e sem `CLIENT_IP_SOURCE`, o `next start` e
  o `server.js` standalone encerram com código 1 e a mensagem; com `CLIENT_IP_SOURCE=x-forwarded-for`, `/api/health`
  responde; com `APP_ENV=staging-demo` e sem política, sobe.
