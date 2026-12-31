# R-190 — frete grátis com teto: a loja paga até R$ 30,00 do frete cotado

> [Índice da documentação](../README.md) › [Funcionalidades](.) › **R-190**

Escrito **antes** do código (mexe no valor do frete cobrado, portanto em dinheiro). Base: `main` `769a96ff`. Autor: Arquiteto 21. Número
R-190 reservado pela coordenação (Coordenação 7, 01/11/2026). Capturas para o "sim" do dono: `coordenacao/capturas-arq21/r190/` (fora do repositório).

> **Extensão (31/12/2026):** o dono pode escolher no painel, em "Onde a loja ajuda", entre "Em todas as entregas" (esta regra, como está abaixo, e o que vale
> enquanto nada for escolhido) e "Pela entrega mais barata" (a mesma ajuda sai de todas as opções e só a mais barata fica grátis) —
> [`FRETE_GRATIS_MAIS_BARATA.md`](FRETE_GRATIS_MAIS_BARATA.md). A conta continua numa função só, `applyFreeShipping`.

## 1. O problema e a decisão do dono
- Hoje o frete grátis **nunca vale com o Melhor Envio**: a regra "frete grátis a partir de" (R$ 150,00 em /admin/frete) só existe dentro da
  tabela própria (`internal-table-provider.ts`), e a tabela só entra quando o Melhor Envio não cota (`shipping.service.ts`, `quoteShipping`).
- Decisão do dono (01/11/2026): *"pago até 30 reais de frete, acima disso o cliente paga a diferença"*.

## 2. A regra nova (uma fonte só)
Pedido com subtotal **a partir de** "frete grátis a partir de" → a loja abate **até o teto** (padrão R$ 30,00, editável no painel) do frete
**cotado** de cada opção:
- frete cotado ≤ teto → **Grátis** (`priceStatus: "free"`, R$ 0,00);
- frete cotado > teto → o cliente paga a diferença (`priceStatus: "quoted"`, valor = cotado − teto), com a nota "A loja paga R$ 30,00
  deste frete".
- vale para **todas** as opções cotadas (o cliente escolhe: PAC, SEDEX, tabela…). Retirada (já grátis) e "a combinar" (sem cotação) não
  mudam — "a combinar" continua nunca virando grátis.
- **Subtotal** = valor dos produtos antes do cupom — o mesmo número que a regra da tabela usa hoje (`packagesForCart`).

Implementação: função **pura** `applyFreeShipping(opções, subtotal, política)` em `src/modules/shipping/free-shipping.ts`, aplicada em
`quoteShipping` **depois** do cache das cotações (a política é lida a cada chamada: mudar o teto vale na hora, sem cache velho). Como
`resolveSelectedOption`, a revisão do checkout, o pedido, a página do produto e o "Testar frete" do painel passam todos por
`quoteShipping`, todos veem o mesmo valor. A tabela própria deixa de ter regra de grátis própria (a regra passa a ser só esta).

**Vitrine (Arq 23, PR B #212):** a caixa de compra da página do produto mostra "A loja paga até R$ X do frete nos pedidos a partir de R$ Y",
lida de `shipping.service.publicFreeShippingPolicy()` → `getFreeShippingPolicy()` + `freeShippingHighlight()` (pura, testada): sem "a partir de"
ou com teto 0 a linha some; só aparece quando a compra é possível; se a leitura falhar, a linha some e a página continua (`.catch`). Nada é
calculado na tela — o valor final continua saindo de `quoteShipping` no checkout. Efeito colateral conhecido: teto gravado inválido faz o
`console.error` de `validCap` também a cada visita à página do produto (r212 B-3; corrigir salvando o teto de novo no painel).

Onde fica cada número:
- "frete grátis a partir de": continua onde está hoje (`shipping_methods.config.freeAboveCents` da tabela, sem migration), agora lido
  **mesmo com a tabela desligada** — é a política da loja, não da tabela;
- teto: setting nova `shipping.free_shipping_cap_cents` (inteiro em centavos; padrão **3000** quando a linha não existe — o banco de
  produção não tem a linha; a 1ª gravação no painel cria, como `store.stock_display_threshold`).
- No painel (/admin/frete): seção nova **"Frete grátis"** com os dois campos e um botão (código de confirmação, painel de impacto
  `shipping.free_above`). O campo saiu da seção "Tabela própria", que fica com nome e "usar no checkout" (impacto `shipping.table`).

## 3. Dinheiro: o que é gravado e cobrado
- `orders.shipping_cents` = o frete que o **cliente paga** (cotado − abatimento). O total do pedido, a revisão (`expected`) e o Checkout Pro
  (um item com o total do pedido) usam esse número — batem por construção.
- `orders.shipping_selected` passa a guardar `storeSubsidyCents` (quanto a loja abateu) e `fullPriceCents` (o cotado) quando houve abatimento,
  para a equipe e o financeiro. `costCents` continua = o que o cliente paga (a mesma semântica de hoje).
- **Estorno / arrependimento** (`returnRefundCeiling`, R-107): devolve o frete **pago** (`shipping_cents`) — a parte paga pela loja nunca vira
  dinheiro do cliente. Nada muda no código do estorno.
- **Cupom de frete grátis** (R-148): opção já "Grátis" pelo teto → o cupom não é gasto (`already_free`, regra existente); opção com diferença →
  o cupom zera a diferença (`quotedCents` = a diferença).

## 4. Cenários de falha (CLAUDE.md, item 2)
| Cenário | Comportamento |
|---|---|
| O dono muda o teto ou o "a partir de" entre a revisão e o "Finalizar" | o pedido recota; frete diferente do revisado → `CheckoutChangedError("shipping")`, nada gravado, o cliente recalcula (regra 24B.1) |
| Clique duplo / retry | idempotência do pedido inalterada (mesma chave → mesmo pedido, sem recobrar frete) |
| Melhor Envio fora / lento | cai na tabela (como hoje); o abatimento vale igual sobre o valor da tabela |
| Nenhuma cotação | "a combinar" ou bloqueio, como hoje — **nunca** grátis |
| Setting com valor estranho (texto, negativo, fracionado) | **falha fechada** (B-2 da r208): nenhum abatimento e um log `shipping.free_shipping_cap.invalid`; só a linha **ausente** vale o padrão (R$ 30,00). O painel só grava inteiro ≥ 0 e ≤ R$ 500,00 |
| Teto 0 | nenhum abatimento (frete grátis desligado na prática); o painel avisa |
| Navegador manda preço de frete | ignorado, como hoje (só o id da opção) |
| Acesso de outra pessoa | o painel exige `settings.write` + código de confirmação (step-up), com auditoria |

## 5. Impacto
- Pedidos a partir de R$ 150,00 com Melhor Envio passam a ter até R$ 30,00 de frete pagos pela loja **a partir do deploy** (o padrão já é
  R$ 30,00, decisão do dono).
- **Tabela própria:** antes, a partir do valor, o frete da tabela saía **inteiro** grátis; agora também segue o teto (faixa de R$ 25,00 →
  grátis; faixa de R$ 50,00 → cliente paga R$ 20,00).
- Textos novos: nota da opção ("A loja paga R$ … deste frete"), seção "Frete grátis" no painel, rótulo do "Testar frete" e painel de impacto
  → capturas (computador e celular) para o "sim" do dono.
- Sem migration; +2 leituras pequenas por cotação (política), fora do cache.

## 6. Rollback
Reverter o commit. Sem migration. A setting `shipping.free_shipping_cap_cents`, se criada pelo painel, fica sem uso (pode ficar ou ser
apagada). O "a partir de" continua no mesmo lugar e volta a valer só na tabela. Pedidos já feitos não mudam (o valor está gravado).

## 7. Testes
- `src/modules/shipping/__tests__/free-shipping.test.ts` (pura): limite, ≤ teto → grátis, > teto → diferença, abaixo do valor, retirada e
  "a combinar" intocadas, teto 0, setting estranha.
- `tests/db/r190-frete-gratis-teto.test.ts` (banco `_test`, escrito ANTES): Melhor Envio (falso) cotando R$ 24,50 e R$ 38,90 com pedido ≥ R$ 150 →
  PAC "Grátis", SEDEX R$ 8,90; o pedido grava `shipping_cents` e total certos e o abatimento; a revisão bate com o pedido; abaixo do valor nada
  muda; cupom de frete grátis; teto mudado no meio → recusa "frete mudou"; tabela com teto; sem cotação nunca vira grátis; painel grava
  com auditoria e recusa teto negativo ou acima de R$ 500,00. O estorno lê `shipping_cents` (código inalterado): o teste prova o `shipping_cents` gravado
  (o frete pago) e o valor enviado ao Checkout Pro.
- Ajustados ao R-190: `shipping.test.ts` (a tabela só dá o preço da faixa; o grátis vem da cotação da loja), `admin-ops.test.ts` (o frete grátis
  saiu das opções da tabela), `frete-page.test.ts` e `admin-step-up.test.ts` (seção e ação novas).

## 8. Revisão do #208 (`coordenacao/r208-revisao.md`, APROVADO COM RESSALVAS 0/0/2/6) — acompanhamento
- **M-1:** os logs `docs/evidence/r190/*.log` entraram no PR (`git add -f`; `*.log` é ignorado pelo Git).
- **M-2:** decisões confirmadas pelo dono (registro no PR): telas, tabela própria com teto e "a partir de" antes do cupom.
- **B-1 (corrigido):** `setFreeShipping` grava o teto e o "a partir de" numa transação só (`updateSetting` e `saveTable` aceitam a transação de quem chama).
- **B-2 (corrigido):** teto gravado fora do formato falha fechado (sem abatimento) e deixa log; teste unitário e de banco.
- **Para depois (anotado no PR):** B-3 (aviso na revisão quando o cupom de frete grátis não vale porque a opção já é grátis pelo teto), B-4 (página do produto cota só com o subtotal daquele item — conservador), B-5 (testes de `freeAboveCents` malformado e da action), B-6 (`quotedCents` agora é a diferença depois do abatimento; o cotado fica em `fullPriceCents`).
- Provas: `docs/evidence/r190/r208-baixas-after.log`.
