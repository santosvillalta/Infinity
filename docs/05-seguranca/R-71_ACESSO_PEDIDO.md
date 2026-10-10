# R-71 — acesso à página pública de pedido (cookie assinado)

> [Índice da documentação](../README.md) › **Segurança**

> Branch `claude/r71-signed-order-access`, empilhada sobre o PR #20 (que registra o R-71). Sem migration e sem mudança de
> schema. Risco: [`RISK_REGISTER.md`](../06-riscos-e-bugs/RISK_REGISTER.md) R-71.

## Problema (na `main` `e8d483a`)
O cookie `infinity_orders` guardava os UUIDs dos pedidos **sem assinatura**. `canAccessOrder` aceitava qualquer UUID
presente nele como prova de posse. Como o UUID está na própria URL (`/pedido/<uuid>`), quem tinha o link (encaminhado,
print, histórico, log) montava o cookie e:
- via nome, endereço e pagamento do cliente (página do pedido);
- passava pela checagem de acesso de **pagar** e **verificar pagamento** (`payOrderAs`, `verifyPaymentAsCustomer`).

Reprodução: `tests/db/r71-order-access.test.ts`, casos "UUID puro…". No código antigo os dois falham: o pedido abre e a
cobrança passa da checagem de acesso, parando só porque o gateway não está configurado no teste. Log:
[`../evidence/r71/before-e8d483a.log`](../evidence/r71/before-e8d483a.log).

## Correção
- Cada entrada do cookie é `<uuid>.<expiração em segundos>.<HMAC-SHA256 base64url>`. A assinatura usa o segredo do
  servidor (`AUTH_SECRET`, obrigatório em produção) e o rótulo `grant|order|…`, que é distinto do dos códigos de acesso.
- `parseOwnedOrders` só devolve entradas bem-formadas, no prazo, com prazo não maior que o emitido e com assinatura
  válida (comparação em tempo constante). Entrada inválida é **ignorada**, nunca lança.
- `addOwnedOrder` emite a permissão, renova o mesmo pedido sem duplicar e guarda no máximo 20.
- Os nomes e assinaturas das funções foram mantidos. As rotas não mudaram, e a rota `retorno-mp` do PR #9 herda a checagem.
- `src/lib/access-grant.ts`: segredo do servidor e assinatura num módulo sem dependências de domínio.
  `customer-auth.service` passou a ler o segredo dele, com a mesma derivação de antes. Importar o serviço de autenticação
  a partir do controle de acesso criava um ciclo de imports (pagamentos → readiness → política de senha).
- `config/customer-account.ts` → `orderAccess { cookie, ttlDays: 90, maxOrders: 20 }`, no lugar dos números soltos.
  A vida do cookie é a mesma de antes (90 dias).

## Análise de impacto
| Quem / o quê | Efeito |
|---|---|
| Cliente com conta | nenhum (o acesso pela conta não mudou) |
| Visitante que comprou neste navegador | nenhum: o checkout emite a permissão assinada e a página abre |
| Visitante que comprovou o e-mail em "Meus pedidos" | nenhum: o código certo emite a permissão assinada |
| Cookie antigo (sem assinatura) | deixa de valer. O cliente usa "Meus pedidos" (código por e-mail) ou a conta. **Não há produção**, então nenhum cliente real é afetado |
| Troca de `AUTH_SECRET` | invalida todas as permissões de pedido (como já invalidava os códigos pendentes); o cliente refaz pelo código |
| Dev sem `AUTH_SECRET` | chave do processo (como antes): reiniciar o servidor invalida as permissões |
| Tamanho do cookie | até 20 × ~90 bytes (< 4 KB) |
| Banco / migrations | nenhum |
| PR #9 (Checkout Pro) | `retorno-mp/route.ts` usa `parseOwnedOrders`: passa a exigir permissão válida sem mudar código |
| Trilho do orçamento (PR #10 → #12 → #13) | ao incorporar a `main`: (1) `quote-access.ts` importa `accessGrantMac` de `@/lib/access-grant` e a cópia em `customer-auth.service` sai; (2) conflito esperado em `customer-auth.service` na região de `secret()`/`codeHash` — manter `secret()` → `serverSecret()` e o `codeHash` com `subjectId` do #10 |

**Risco residual (inalterado):** a permissão funciona como portador. Quem roubar o cookie (httpOnly, SameSite=Lax,
Secure em produção) abre o pedido por até 90 dias. Prazo menor é decisão de produto.

**Mudar `ttlDays` (`config/customer-account.ts`):** o prazo vai dentro de cada permissão, e o servidor recusa como
forjada a que vencer depois de "agora + `ttlDays` + 60 s".
- **Reduzir** o prazo invalida na hora as permissões já emitidas que passam do novo limite. O cliente perde o atalho e
  recupera o acesso pelo código em "Meus pedidos" ou pela conta. Não há dado a migrar.
- **Aumentar** vale só para as permissões novas; as antigas mantêm o prazo com que foram emitidas.
- A vida do cookie (`maxAge`) acompanha o mesmo número.

## Rollback
1. **Normal:** `git revert` do commit da correção. Não há dado nem migration a desfazer.
2. **Efeito:** volta a aceitar o UUID puro, ou seja, **reabre o R-71**. As permissões assinadas já emitidas deixam de valer
   no código antigo (o formato `uuid.exp.mac` não passa na regex de UUID): os visitantes perdem o atalho e usam
   "Meus pedidos".
3. Só faça rollback com o R-71 aceito de volta como risco aberto.

## Testes
- `tests/db/r71-order-access.test.ts` (13: 8 da entrega + 5 de bordas, ver abaixo): UUID puro; formato antigo com vários ids; cobrança com cookie forjado (0
  pagamentos criados); permissão emitida abre o pedido (inclusive com URL em maiúsculas); assinatura adulterada,
  transplantada ou com prazo esticado; vencida; emitida "no futuro"; limite de 20 com renovação; lixo e cookie gigante;
  atributos do cookie.
- E2E `tests/e2e/checkout.spec.ts` "I": o navegador que comprou abre o pedido. Outro navegador sem cookie, com o UUID
  puro ou com uma assinatura inventada é mandado para `/meus-pedidos` e não vê o nome do cliente.
- Antes/depois: [`../evidence/r71`](../evidence/r71) (comandos em [`../evidence/r71/README.md`](../evidence/r71/README.md)).

## Acompanhamento da revisão do PR #21 (achados baixos, 10/10/2026)
- **Tipo conferido:** `OrderAccess.ownedOrderIds` passou a ser `readonly VerifiedOrderId[]`, e só `parseOwnedOrders`
  produz um `VerifiedOrderId`. Antes, qualquer `string[]` compilava como prova de posse. Agora `string`/`string[]` cru (da
  URL, de um formulário ou do cookie sem conferir) não compila. O tipo não barra `any` nem o id dado a `addOwnedOrder` (que
  EMITE permissão): um teste estático (`src/modules/orders/__tests__/order-access-callers.test.ts`) limita `addOwnedOrder`
  ao checkout e ao código de "Meus pedidos", onde a posse é provada no servidor. O teste:
  - conta toda menção do nome em `src/` (alias, reexport, uso como valor, `.call`, `?.(`, `.js`): cada arquivo liberado
    tem exatamente o import e 1 chamada;
  - fixa a lista de funções exportadas dos dois arquivos `"use server"` (cada uma é um endpoint público) e de
    `order-access.ts`: uma action ou função exportada nova, mesmo que chame um helper do arquivo ou o `sign` local, muda a
    lista e passa por revisão;
  - conta quem assina por fora de `addOwnedOrder`: `accessGrantMac` (só `access-grant`, `order-access` e `quote-access`) e
    o segredo `serverSecret` (só `access-grant` e `customer-auth.service`).

  Provas: [`../evidence/r71/followup-type-probe.log`](../evidence/r71/followup-type-probe.log) e [`../evidence/r71/followup-guard-variants.log`](../evidence/r71/followup-guard-variants.log) (19 desvios, todos pegos).
  Resíduos:
  - um `any` passado em `ownedOrderIds` não é pego (só uma regra de lint com tipos o pegaria);
  - um HMAC montado à mão com `env.AUTH_SECRET` (sem passar por `serverSecret`) não é contado; hoje o segredo só é lido em
    `access-grant.ts` (a prontidão só confere o tamanho). Derivação por finalidade e rotação: R-77;
  - mudar o CORPO de uma action já liberada (por exemplo, emitir a permissão para outro id) não muda contagem nem lista: isso
    fica com a revisão humana do arquivo, que o teste aponta como sensível.

  Sem mudança de comportamento em execução.
- `tests/db/hardening.test.ts` monta as permissões como as rotas, por `parseOwnedOrders(addOwnedOrder(…))`.
- **Testes de borda** (`r71-order-access.test.ts`, bloco "bordas da permissão", 5 testes):
  - entrada duplicada vale uma vez só, a de maior prazo, em qualquer ordem;
  - id em maiúsculas é ignorado, não normalizado (o servidor emite em minúsculas);
  - a permissão vence exatamente no `exp`;
  - espaço ao redor da entrada é tolerado, espaço dentro dela a invalida;
  - o prazo do cookie e o da permissão andam juntos.
- Nota do `ttlDays` acima e comandos dos logs de evidência.
