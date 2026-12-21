# Link de parceiro — desconto automático e marca de origem (Arq 51, R-221)

> [Índice da documentação](../README.md) › Funcionalidades
>
> Escrito ANTES do código (regra "Segurança e dinheiro vêm antes de prazo", `CLAUDE.md`). Toca checkout, desconto, pedido, migration,
> painel e e-mail: **risco ALTO**. Revisão independente Opus com `infinity-reviewer` + `infinity-financial-review` antes do merge.

## 1. O que o dono pediu (19/12/2026)

"Estou com uma parceria com a RGBTech e quero que, a partir de um link que ela mande, um desconto seja aplicado para o cliente
diretamente na hora da compra, sem precisar aplicar cupom, mas que, se a venda for feita pelo link, eu saiba da mesma forma que a venda
veio de um cliente RGBTech." E: "quero que de alguma forma o site mostre pra pessoa que eu sei que ela veio pelo link e que ela está
recebendo um desconto e que esse desconto fique claro".

Decisões do dono: **10%**, em **todos os produtos** (o frete não muda), o clique vale **7 dias** no mesmo aparelho, aviso **no painel e
por e-mail** a cada venda **paga** do parceiro, parceiros **cadastráveis** no painel (pensando no white-label).

Pedido seguinte do dono (20/12): "deixa isso de alguma maneira modular, para que eu consiga reaproveitar [...] ativar, desativar, escolher as
posições dos banners, o que vai estar escrito, cor, porcentagem de desconto, tudo". **Nada da RGBTech fica no código**: ela é só a primeira
linha da tabela `partners`. Dividido em 2 PRs (§10).

## 2. Desenho — uma fonte de verdade para o desconto

- **O parceiro é um cadastro** (`partners`): nome, apelido do link (`rgbtech`), dias de validade do clique, aviso por e-mail (liga/desliga
  + endereço; vazio = o e-mail de avisos da loja), **onde aparece** (`display`, §4) e **um cupom próprio** (`partners.coupon_id`, único).
  O **%, o ativo/pausado e as datas de início/fim moram no cupom** (tipo `percent`, sem limites de uso): não existem dois lugares com o
  mesmo número, e as datas usam as MESMAS regras do motor (`validateCoupon`) — a faixa e o link seguem a mesma régua
  (`partners.service.activeBySlug`). O cupom do parceiro é escrito só por
  `coupons-admin.service.ts` (a regra "um só escritor de cupom", teste `coupons-single-writer`), com os mesmos tetos (1% a 50%).
- **O desconto é o motor R11 de sempre** (`validateCoupon`): o carrinho, a revisão e o pedido chamam a MESMA função nova
  `resolveOrderDiscount` (em `coupons.service.ts`), que decide qual cupom vale: o **maior** entre o digitado pelo cliente e o do **parceiro**
  do cookie (decisão do dono de 20/12, §13; empate = parceiro). Um desconto por pedido. Nenhuma conta de desconto nova.
- **O cupom do parceiro não pode ser digitado**: `validateCoupon` recusa, com a frase única do R-149 ("Cupom inválido ou indisponível."),
  um cupom de parceiro que não chegou pelo cookie daquele parceiro. O código interno (`PARCEIRO-…`) nunca vai ao navegador.
- **No pedido** (`placeOrder`, na transação, sob a trava): trava o cupom digitado e o do parceiro em ordem fixa, pelo código (R-147), valida os
  dois, aplica o maior e grava a **marca de origem congelada**: `orders.partner_id`, `orders.partner_name` (foto do nome) e `orders.partner_discount`
  (o desconto do pedido foi o do parceiro). Com cupom digitado valendo, a marca continua e `partner_discount = false`.
- **Valor cobrado** continua vindo só de `order.totalCents` → Mercado Pago. `compareWithExpected` recusa o pedido se o desconto mudou
  entre a revisão e o "Finalizar" (parceiro pausado, clique vencido, % alterado).

## 3. Link e cookie

- `https://infinityled.com.br/parceiro/rgbtech` (rota `src/app/parceiro/[slug]/route.ts`): parceiro ativo → grava o cookie e leva à
  home (ou a `?para=/caminho` interno, conferido contra open redirect). Apelido inválido ou parceiro pausado → leva ao mesmo destino,
  **sem cookie e sem erro**. Resposta `no-store` e `X-Robots-Tag: noindex`.
- `?parceiro=rgbtech` em qualquer página da loja: o `middleware` (mesmo arquivo do painel; o ramo do parceiro roda ANTES e só para
  caminhos fora de `/admin`, `/api`, `/_next`, `/parceiro`) redireciona para `/parceiro/rgbtech?para=<a página sem o parâmetro>`.
- Cookie `infinity_parceiro`: `httpOnly`, `Secure` (produção), `SameSite=Lax`, `path=/`, validade = dias do cadastro. Valor
  `apelido.expira.assinatura` (HMAC-SHA256 com o segredo do servidor, rótulo `partner|`). **Só o apelido e a data**: nenhum dado pessoal.
  Assinado para que ninguém estique a validade à mão. Cookie forjado, adulterado ou vencido = ignorado (sem desconto, sem marca).
- Política de privacidade: a página `/institucional/privacidade` ganha um quadro fixo (do código, com o nome do cookie e o teto de dias de
  `config/partners.ts`) explicando o `infinity_parceiro` — necessário para o desconto, sem dado pessoal, sem publicidade. O texto da
  política em si é do dono (Painel › Empresa) e não é alterado.

## 4. O que o cliente vê (só com o cookie válido e o parceiro ativo)

> Desde o PR 3 (§17), cartões, produto, carrinho, checkout e página do pedido mostram também o **preço cortado com o valor da parceria** e o
> **selo** das duas marcas. O §17 vale sobre as frases antigas abaixo.

- **Faixa de boas-vindas** no topo de todas as páginas, no fluxo da página (não é fixa: não cobre cabeçalho, botões nem a caixa de compra
  — #245/#247): "Bem-vindo, cliente RGBTech! Você tem 10% de desconto em todos os produtos, aplicado automaticamente no carrinho. Válido
  até DD/MM." (desde o PR 3: "…: os preços já aparecem com o desconto") Pode ser recolhida (fica uma linha fina "Desconto RGBTech ativo · Mostrar"). Com outro cupom vencendo: "Seu cupom X está
  valendo no lugar do desconto RGBTech, porque você economiza mais com ele." Texto do cadastro (nome, %, data do cookie).
- **Página do produto**: preço cheio cortado e o valor da parceria (§17; o PR 1 mostrava uma linha abaixo do preço cheio). O JSON-LD, os metadados, o feed e o sitemap **não mudam** (Merchant Center em
  análise; o robô do Google nunca tem o cookie).
- **Carrinho e checkout**: linha verde "Desconto parceiro RGBTech (10%) −R$ X" e selo "Você economiza R$ X". A caixa de cupom continua
  (para digitar outro cupom; vale o maior dos dois, e a tela diz qual e por quê — §13).
- **E-mail de pedido recebido/pago e página do pedido**: "Desconto parceiro RGBTech: −R$ X".
- Leitor de tela: a faixa é uma região rotulada; a linha do desconto faz parte do resumo (`dl`); o selo tem texto, não só cor.
- **Posições** (`partners.display.positions`, uma caixa por posição no painel): topo, produto, carrinho, checkout, e-mail, pedido. Só
  APARÊNCIA: desligar esconde o aviso daquele lugar; o valor do desconto e o total continuam aparecendo (o cliente vê o que paga). No
  e-mail e no pedido, desligado = a linha diz só "Desconto". `{}` (ou lixo) no banco = tudo ligado (`partner-display.ts`, leitura
  tolerante; gravação estrita com zod).

## 5. Painel

- **Painel › Parceiros** (`/admin/parceiros`, grupo Vendas, permissão `coupons.write`, só Administrador): lista com situação (Ativo,
  Pausado, Agendado, Encerrado), link para copiar e o **resumo por período** (pela data do PAGAMENTO: pedidos pagos, total vendido, desconto
  do parceiro dado, quantos usaram outro cupom no lugar, aguardando pagamento); criar/editar com nome, apelido, %, dias do clique, datas,
  posições e aviso por e-mail (salvar e reativar pedem o código do aplicativo — `partner.save`, `partner.resume`; pausar é o freio de
  emergência, sem código — `partner.pause`). Trava a linha do parceiro e a do cupom e confere a "foto" (duas abas: a segunda é recusada).
  Auditoria `partner.*` + a do cupom (`coupon.*`). Parceiro nunca é apagado. Os cupons de parceiro não aparecem em Painel › Cupons e
  não são editáveis lá. Trocar o apelido faz o link antigo (e os cookies já gravados) parar de dar desconto.
- **Pedidos**: selo do parceiro na lista e no detalhe, e filtro "Parceiro".
- **E-mail ao dono** (`owner_partner_sale`) quando o pedido do parceiro fica **pago** — no mesmo ponto do aviso de venda (`notifyOwnerSale`,
  chamado pelo webhook e pela conciliação). Fila `notification_deliveries` com `event_key = owner.partner_sale:<pedido>` único + claim
  atômico: webhook repetido não duplica. Sem NENHUM dado do cliente (nem cidade — o destinatário pode ser de fora). Vai ao e-mail do
  parceiro no painel (vazio = e-mail de avisos da loja); o botão "Ver pedido no painel" só vai quando o destinatário é o e-mail da loja.
  Aviso desligado no parceiro → não enfileira (e, se desligar depois de enfileirar, não sai). O aviso de venda normal da loja continua.
- **E-mails do pedido ao cliente** ganham a linha do desconto acima do total ("Desconto parceiro RGBTech" ou "Desconto (cupom X)").

## 6. Impacto

| Área | Muda? | Como |
|---|---|---|
| Preço público, catálogo, feed, JSON-LD, sitemap | **não** | o desconto é de PEDIDO; quem tem o cookie vê o preço cortado nas telas (§17); o JSON-LD, o feed e o mapa do site ficam com o preço cheio |
| Carrinho/checkout sem cookie | **não** | `resolveOrderDiscount` com `partner = null` = o comportamento de hoje |
| Pedido mínimo | **sim (correção)** | o carrinho passa a usar a MESMA conta do pedido (produtos − desconto ≥ mínimo); antes o carrinho deixava seguir e o pedido recusava |
| Pagamento, estorno, estoque, reserva | **não** | só o total do pedido (já calculado como hoje) vai ao MP; estorno usa os mesmos campos |
| Financeiro (views) | **não** | o desconto já entra em `discount_cents` |
| Middleware do painel | **sim (ramo novo)** | antes de tudo, só para `?parceiro=` fora de `/admin`; o caminho do painel não muda (teste) |

## 7. Cenários de falha

| Cenário | Resultado esperado | Teste |
|---|---|---|
| Cookie forjado / adulterado / vencido / apelido inexistente | ignorado: sem desconto, sem marca, sem erro | unit `partner-cookie` + db |
| `?para=` tentando sair da loja (`//site`, `/x/..//site`, `/%2e//site`, `\`, esquema, painel, API) | vai para a home: o destino é conferido DEPOIS de a URL ser normalizada | unit `partner-link` |
| Dois pedidos ao mesmo tempo com os mesmos dois cupons trocados | travas em ordem fixa, sem deadlock | unit `resolve-order-discount-lock` |
| Link com apelido inválido ou parceiro pausado | redireciona sem cookie, sem erro | unit `partner-link` + db |
| Parceiro pausado entre carrinho e pagamento | `placeOrder` recalcula sem desconto → `CheckoutChangedError("price")`, nada gravado; pedido novo sem marca | db |
| % alterado entre revisão e "Finalizar" | idem (total diferente do revisado é recusado) | db |
| Pedido já criado e parceiro pausado antes do pagamento | o pedido mantém o total combinado (nunca cobra diferente do revisado) | db |
| Parceiro + cupom digitado **maior** | vale o digitado; marca de origem continua; `partner_discount = false`; faixa avisa | db `arq51-maior-desconto` + E2E |
| Parceiro + cupom digitado **menor ou igual** | vale o parceiro; o uso do cupom não é gasto; a caixa do cupom explica; o pedido guarda o código para a equipe | unit `biggest-discount` + db + E2E |
| Parceiro + frete grátis, frete maior / menor / igual ao desconto | maior → frete grátis; menor ou igual → parceiro | unit + db |
| O vencedor muda entre a revisão e "Finalizar" (frete, % ou pausa; inclusive no empate, com o mesmo total) | recusado, nada gravado | db |
| 4 pedidos ao mesmo tempo no último uso do cupom maior | um leva; os outros são recusados e, revisando, vale o parceiro | db |
| Cupom de **frete grátis** digitado numa entrega já grátis, "a combinar" ou cotada a R$ 0,00 (r250 M-2, r250-b N-1) | não muda o frete → vale o desconto do parceiro, com o mesmo total na revisão e no pedido; o uso do cupom não é gasto; a tela explica e o pedido registra o cupom digitado para a equipe | unit `free-shipping-vs-partner` + db `r250-link-parceiro` + E2E |
| O frete muda de pago para grátis entre a revisão e "Finalizar" com esse cupom | recusado (total diferente do revisado), nada gravado | db |
| Parceiro com data de fim antes do fim do clique (r250 M-1) | a faixa mostra o que acabar primeiro (com a hora, se for no meio do dia) | unit `partner-until` + db |
| Link de anúncio longo (utm, fbclid, gclid) | volta para a mesma página com a campanha; acima de 1.500 caracteres codificados (r250-b N-2) perde só os parâmetros | unit `partner-link` |
| Dois pedidos/6 pedidos/pausa no meio, ao mesmo tempo, no Postgres real | sem deadlock; cada pedido sai com o total revisado ou é recusado | db `r250-link-parceiro` |
| `/admin?parceiro=x` sem sessão | login do painel, nunca o link | unit `middleware-parceiro` |
| Cliente digita o código interno do parceiro | recusado com a frase única (R-149), conta no limite de tentativas | db |
| Limite de tentativas (R-149) | inalterado: o link não passa por `applyCoupon` | existente |
| Cupom só com conta (R-146) digitado sem conta | não vale → cai no desconto do parceiro | db |
| Cupom que cobre tudo (R-181) | `% ≤ 50` (teto) e o `totalCents ≤ 0` continua recusado | existente + db |
| Pedido mínimo | carrinho e pedido usam produtos − desconto | db |
| Clique duplo / retry no "Finalizar" | idempotência do pedido de sempre | existente |
| Webhook repetido / conciliação + webhook | um e-mail só ao dono (event_key único + claim) | db |
| Pedido cancelado/estornado antes do e-mail sair | o e-mail não sai (montado na hora, exige pago/preparando) | db |
| Duas abas salvando o parceiro no painel | a segunda é recusada pela "foto" (como cupons) | db |
| Cliente sem JavaScript | link e `?parceiro=` funcionam (servidor); a faixa aparece; recolher precisa de JS (fica aberta) | — |
| LGPD | cookie só com apelido + data + assinatura; política atualizada; e-mail ao dono sem dado do cliente | unit |

## 8. Migration `20261220100000_partners` (aditiva) e rollback

- Cria `partners` (FK `coupon_id` → `coupons`, `ON DELETE RESTRICT`, único; `notify_enabled boolean default true`; `display jsonb
  default '{}'` com CHECK de objeto — guarda as posições hoje e os textos/cor do PR 2, sem outra migration), colunas novas em `orders` (`partner_id` FK RESTRICT,
  `partner_name`, `partner_discount boolean default false`) com CHECKs de coerência e índice `(partner_id, placed_at)`. **Nada é apagado
  nem reescrito**: pedidos antigos ficam com `partner_id NULL`, `partner_discount = false`.
- Já deixa a **RGBTech** criada (não destrutivo, `ON CONFLICT DO NOTHING`): cupom `PARCEIRO-RGBTECH` 10% ativo + parceiro `rgbtech`,
  7 dias, e-mail vazio (= e-mail de avisos da loja). O dono pode pausar ou mudar no painel.
- **Por que a RGBTech vem na migration** (e não criada à mão depois): são só dados decididos pelo dono, sem nenhum dado pessoal (o
  repositório é público), os dois `INSERT` são idempotentes (`ON CONFLICT DO NOTHING`) e o link só dá desconto a quem o recebe. Enquanto
  ninguém mandar o link, nada muda na loja. O aviso usa o destinatário que a loja já tem (Painel › Empresa); sem esse e-mail, nada é
  enviado. No rollback, o script remove a linha e o cupom dela (ou deixa o cupom pausado, se algum pedido o usou).
- **Rollback, na ordem que funciona** (corrigido em 20/12/2026: o texto anterior mandava voltar só o código, e o `infinity-atualizar` **recusa**
  isso, com código 3, quando o banco tem uma migration que o commit-alvo não conhece — achado do Arq 35 na instalação da `fa17f73e`):
  1. **Pausar o parceiro no painel** (Parceiros › Pausar, todos os "Ativo" e "Agendado"). O desconto, a faixa e a marca de origem param na hora,
     sem mexer no servidor. Na maioria dos casos **termina aqui**; o defeito se corrige num commit novo, para a frente
     ([`IMPLANTACAO_SERVIDOR.md`](../07-lancamento/IMPLANTACAO_SERVIDOR.md) §9, caminho 1).
  2. **Voltar para um commit que já conhece a migration** (da `fa17f73e` em diante; é o caso do PR 2): `infinity-atualizar <commit>` aceita,
     sem `down.sql`.
  3. **Só se for preciso voltar para ANTES da `fa17f73e`** (§9, caminho 3), dentro do `tmux`, com revisão e autorização do dono:
     a) conferir se há pedido marcado: `SELECT count(*) FROM orders WHERE partner_id IS NOT NULL;` (qualquer status conta);
     b) ensaiar o `down.sql` num banco `_test` descartável;
     c) fazer e conferir um backup novo do banco;
     d) `infinity-compose stop app worker backup`: o app novo lê a tabela e as colunas que o script apaga, então **a loja fica fora do ar** do
        passo e) até o fim do f);
     e) rodar `docs/rollback/20261220100000_partners.down.sql` no banco;
     f) `infinity-atualizar <commit antigo>` (agora a trava aceita, faz o backup, monta e sobe) e conferir o `/api/health`.
  - **Com pedido marcado**, o `down.sql` **recusa e não muda nada**: a marca é histórico de venda. O caminho é ficar com o código novo, com os
    parceiros pausados (passo 1), e corrigir para a frente. Apagar a marca à mão para o script passar perde a origem das vendas e a prova do
    desconto dado: só com decisão escrita do dono, depois de exportar os pedidos marcados. Restaurar um backup antigo não é atalho: perde os
    pedidos feitos depois dele (§9, caminho 2).
  - O `down.sql` remove colunas, tabela, o cupom de parceiro sem uso (o usado fica pausado) e a linha da migration. Ensaiado em banco `_test`
    descartável (`docs/evidence/arq51-link-parceiro/`).
- **Código antigo + banco novo: a loja funciona, mas o cupom do parceiro vira cupom COMUM.** A trava que recusa digitar `PARCEIRO-RGBTECH`
  está no código novo, e esse código é público (repositório aberto). Isso acontece:
  - **na subida**, entre o `migrate deploy` e a troca do app (minutos): quem digitar o código ganha os mesmos 10% do link, sem a marca de
    origem e sem o aviso ao dono. Aceito: é o desconto que o link já dá a qualquer um. Depois da troca, o código digitado é recusado;
  - **num código antigo posto no ar por fora do `infinity-atualizar`** (ele recusa): duraria até alguém pausar. Por isso pausar vem sempre primeiro.
- Código novo + banco antigo: não sobe sem a migration
  (o deploy aplica `migrate deploy` antes).

## 9. Fora do escopo (anotado)

- Da revisão r250, anotado para depois: B-5 (nome do parceiro no lugar do código interno em duas telas da equipe), B-6 (leituras repetidas),
  B-7 (o resumo conta o total cheio de pedido com estorno parcial), B-8 (aviso que falha na primeira gravação).
- O B-1 da r250 foi decidido pelo dono em 20/12 ("sim ao maior desconto"): §13.
- Comissão ao parceiro, relatório para o parceiro e link por produto curto: fora do pedido do dono.

## 10. Módulo reaproveitável (pedido do dono, 20/12) — 2 PRs

- **PR 1 (este)**: motor (cupom do parceiro no R11), link e cookie, desconto, marca no pedido, e-mails, Painel › Parceiros com
  ativo/pausado, datas, apelido + copiar link, %, dias do clique, aviso por e-mail liga/desliga + endereço, **posições** (uma caixa cada)
  e o resumo por período; selo e filtro em Pedidos. A migration já cria `partners.display` (JSONB), então o PR 2 não precisa de migration.
- **PR 2**: textos de cada posição com variáveis prontas (`{parceiro}` `{desconto}` `{validade}` `{economia}`), texto padrão, limite de
  caracteres e escape (sem HTML livre); cor da faixa (cores da marca + cor livre com verificação de contraste AA que recusa salvar
  ilegível); prévia ao vivo no celular e no computador. Só apresentação: não toca no desconto.
- Arquitetura: `src/modules/partners` (`partners.public-repo.ts` — a única leitura pública da tabela; `partners.service.ts` — o clique e o
  parceiro ativo; `partners-admin.service.ts` — o painel; `partner-rules.ts`/`partner-display.ts`/`partner-link.ts`/`partner-cookie.ts` —
  puros). A UI não acessa o Prisma.

## 11. Autorrevisão (Arq 51, 20/12) — não substitui a revisão independente

Com `infinity-reviewer`, `infinity-financial-review` e `infinity-security-review`. Dois achados, corrigidos com teste que falhava antes
(`docs/evidence/arq51-link-parceiro/autorrevisao.txt`):
- **ALTA (segurança), só nesta branch:** open redirect em `/parceiro/<apelido>?para=/x/..//site.com` — o `new URL` resolve os pontos e deixa
  `//site.com`, que o navegador lê como outro site. Agora o caminho já normalizado que começa com `//` vai para a home.
- **BAIXA (concorrência):** dois pedidos com os mesmos dois cupons trocados podiam travar em ordem inversa (deadlock, pedido recusado, nada
  gravado). Agora a ordem é fixa, pelo código.

## 12. Correções da revisão independente r250 (20/12)

A r250 (Opus, sobre `bae1f768`) aprovou com ressalvas: 0 bloqueante, 0 alta, 2 médias, 11 baixas. Corrigido no mesmo PR, com teste que falhava
antes (`docs/evidence/arq51-link-parceiro/r250.txt`):

- **M-1** — a validade mostrada é a menor entre o fim do clique e a data de fim do parceiro (exclusiva: fim à meia-noite do dia 25 → "até
  24/12"; fim no meio do dia → "até 24/12 às 10h"). Validade do clique continua só com o dia.
- **M-2** — cupom digitado de frete grátis só vence se houver frete a zerar (a regra de quem vence mudou depois: §13). A regra continua única (`resolveOrderDiscount`): a revisão e o
  pedido informam a mesma opção de entrega recotada; o carrinho, que ainda não conhece o frete, diz que o checkout decide e não mostra
  nenhum dos dois como certo. Com o desconto do parceiro de volta, o pedido mínimo é reconferido na revisão, com a mesma conta do pedido.
- **B-2** — a página do produto só mostra o preço do parceiro se nenhum cupom digitado estiver no lugar.
- **B-3** — §8: pausar todos antes de voltar o código, e o intervalo da subida explicado.
- **B-4** — destino longo (§7). As conferências contra redirecionamento aberto são as mesmas e vêm antes.
- **B-9** — um botão só na faixa: o foco fica nele, e o `aria-controls` sempre aponta para um elemento que existe.
- **B-10** — a página de privacidade diz que o pedido guarda a origem e o que vai no aviso de venda.
- **B-11** — testes que faltavam (§7).

Impacto: só muda valor para quem tem o link **e** digitou cupom de frete grátis numa entrega sem frete a zerar (o total diminui). Sem o
link, revisão, pedido, frete e uso do cupom ficam iguais; muda só o texto do pedido mínimo na recusa do "Finalizar". Rollback: voltar o
commit (sem migration nem dado).

## 13. Vale o MAIOR desconto (decisão do dono, 20/12/2026)

Escrita antes do código. O dono decidiu em 20/12: "sim ao maior desconto" (registro no PR #250). Resolve o B-1 da r250 e **substitui** a regra
anterior ("o cupom digitado vence sempre"). Continua **um desconto por pedido**, sem somar.

**A regra** (só em `resolveOrderDiscount`; carrinho, revisão e pedido chamam a mesma função):

| Cupom digitado × parceiro | Vale |
|---|---|
| inválido, vencido, esgotado, só com conta | o do parceiro (como antes) |
| percentual ou fixo | o que tira mais **centavos** dos produtos |
| frete grátis, entrega já escolhida | compara o frete cotado que o cliente pagaria com o desconto do parceiro |
| frete grátis sem frete a zerar (grátis, "a combinar" ou cotado a R$ 0,00 — N-1 da r250-b) | o do parceiro |
| frete grátis no carrinho (entrega desconhecida) | nenhum dos dois é prometido: "o checkout decide" |
| empate | o do parceiro, para não gastar o cupom do cliente |

- O cupom que perde **não gasta uso** (o resgate gravado é só o do vencedor), mas os dois continuam travados em ordem fixa.
- A marca de origem fica no pedido nos dois casos; `partner_discount` diz quem venceu. Quando o digitado perde, o pedido guarda o código e
  quanto ele daria (`shipping_selected.couponOutweighed`), só para a equipe.
- **Empate e corrida:** com valores iguais, o total não denuncia a troca do vencedor (parceiro pausado entre a revisão e o "Finalizar" gastaria
  o cupom que a tela disse que não seria gasto). Por isso a tela devolve também `expected.partnerDiscount`, e o pedido recusa se mudou.

**Impacto:** só quem tem o link de um parceiro ativo **e** digitou um cupom válido. Sem parceiro, nenhuma conta muda. O cliente nunca paga mais
do que pagaria com a regra antiga, porque vale o maior dos dois.

**Cenários de falha:** frete, % ou pausa mudando entre a revisão e "Finalizar" → recusado, nada gravado; dois pedidos no último uso do cupom →
em série pela trava, e só o vencedor conta; clique duplo → idempotência de sempre.

**Ponto que ficou em aberto — pedido mínimo (decidido pelo dono em 20/12 e feito no PR 2: §15).** No PR 1, a conta do mínimo era produtos − desconto. O desconto maior pode levar o pedido abaixo do mínimo
quando o menor não levaria (ex.: mínimo R$ 95,00, carrinho R$ 100,00, cupom de 5% passa e os 10% do parceiro não), e o cliente não tem como
recusar o desconto do parceiro. Nenhuma regra nova foi inventada: o pedido é recusado com a frase de sempre. O pedido mínimo nasce em R$ 0,00
(desligado); só aparece se o dono ligar. Cupom digitado que cobre tudo (R-181) também continua recusado quando não sobra valor a pagar, mas
esse o cliente pode remover.

**Rollback:** voltar o commit (sem migration nem dado novo obrigatório). Pedidos gravados continuam válidos: o código antigo ignora
`couponOutweighed`. O formulário antigo é estrito e recusa `expected.partnerDiscount`: quem tem o link e estava com o checkout **aberto** na hora
da volta precisa atualizar a página (nada é cobrado nem gravado). A tela só manda esse campo quando há parceiro, então os outros clientes não
são afetados; na subida não há problema, porque o campo é opcional.

**Autorrevisão (20/12, `infinity-reviewer` + `infinity-financial-review`):** achou o caso do empate com o parceiro pausado (mesmo total, cupom
gasto sem aviso; corrigido com `expected.partnerDiscount`) e este ponto do rollback. Prova por mutação: com a regra antiga, com o empate
trocado, sem a conferência do vencedor, sem o N-1 ou com a revisão sem a entrega, os testes falham
(`docs/evidence/arq51-link-parceiro/maior-desconto.txt`).

## 14. PR 2: editor de textos e cor, prévia e logo do parceiro (dono, 20/12) — escrito antes do código

Pedidos do dono: §10 ("o que vai estar escrito, cor, … tudo") e §12 do brief ("coloca a logo da empresa"). **Só apresentação**: nenhum
valor, regra de desconto, marca de origem ou e-mail muda de conta. Tudo mora em `partners.display` (JSONB, já existe): **sem migration**.

**O que entra**
- **Textos por posição**, com variáveis prontas e limite de caracteres. Vazio = texto padrão (o de hoje, aprovado). Cada posição aceita só as
  variáveis que fazem sentido nela; variável desconhecida, `<`, `>` ou caractere de controle = o painel recusa salvar.
  | Posição | Variáveis | Limite |
  |---|---|---|
  | Faixa no topo | `{parceiro}` `{desconto}` `{validade}` | 200 |
  | Linha da página do produto | `{parceiro}` `{desconto}` `{preco}` `{economia}` | 90 |
  | Aviso no carrinho / no checkout | `{parceiro}` `{desconto}` `{validade}` `{economia}` | 160 |
  | Linha do e-mail / da página do pedido | `{parceiro}` | 60 |
  O e-mail e a página do pedido só aceitam `{parceiro}` porque o pedido é antigo: o % e a validade de hoje não são os do pedido; o nome é o
  congelado no pedido. Os avisos que explicam a regra (cupom que vale no lugar, frete grátis, "o checkout decide") **não** são editáveis:
  precisam dizer a verdade em cada combinação (§13).
- **Cor da faixa**: "padrão da loja" (acompanha o tema claro/escuro, como hoje), cores da marca prontas, ou cor livre (`#rrggbb`) com texto
  claro ou escuro. O servidor calcula o contraste (WCAG 2.1) e **recusa abaixo de 4,5:1** (AA); a tela avisa antes, ao vivo.
- **Prévia** ao vivo da faixa no celular e no computador, com o mesmo componente da loja, antes de salvar.
- **Logo** (§12 do brief): envio pela rota de fotos do painel (mesmas defesas da foto de produto: mesma origem, tamanho declarado e real,
  permissão `coupons.write`, limite por pessoa, tipo pelo CONTEÚDO e metadados fora — `sanitizeImage`, R-10). Só PNG, JPEG ou WebP (SVG
  recusado), até 2 MB. Guardada em `partners/<id>/<uuid>.<ext>`; a loja mostra a versão leve da fábrica de fotos (`/fotos/v1/320/partners/…`),
  que passa a aceitar a pasta `partners/` com as mesmas regras de caminho. Aparece numa **plaquinha arredondada** (escura por padrão, ou
  clara), com altura fixa (24 px no celular, 28 px no computador), à esquerda do texto, no lugar do aperto de mão; uma caixa para a faixa,
  outra para a linha do produto e outra para o aviso do carrinho. Texto alternativo = nome do parceiro. Sem logo = o ícone de hoje.
  Nunca entra no feed, no JSON-LD, nos metadados nem no sitemap, e só aparece para quem tem o cookie do parceiro ativo.
- **C-2 da r250-c**: com os dois descontos em R$ 0,00 (carrinho sem valor), a frase "é igual ao do cupom" some. Só texto; a regra não muda.
- **C-3 da r250-c**: no "Finalizar", `expected.partnerDiscount` ausente conta como `false`. Um parceiro que aparece entre a revisão e o
  "Finalizar" (link aberto em outra aba) passa a recusar o pedido, como os outros casos de troca de vencedor.
- **CI**: `docker pull` do Postgres com 5 tentativas e espera crescente, e o Docker Hub (mesma imagem oficial, mesma etiqueta) como segunda
  fonte. Hoje caiu 3 vezes em `toomanyrequests`.
- **C-1 (pedido mínimo)**: o dono disse "sim" em 20/12 (registro no PR #250). Desenho no §15.

**Impacto**
- Loja: muda só para quem tem o cookie de um parceiro ativo, e só a aparência. Sem textos, cor ou logo cadastrados, a faixa e os avisos ficam
  **iguais aos aprovados**.
- Painel: a tela do parceiro ganha os campos novos; salvar continua pedindo o código do aplicativo e gravando o histórico. A logo é gravada pela
  rota própria (como a foto de produto, sem código do aplicativo: não dá desconto), com histórico `partner.logo.updated`/`partner.logo.removed`.
- Rota pública `/fotos`: passa a servir também `partners/<pasta>/<arquivo>`; as outras pastas continuam recusadas.
- Checkout (C-3): só quem tem o link e revisou SEM ele. Nada é cobrado nem gravado na recusa.

**Cenários de falha**
- Texto com HTML, `{variável}` inventada, controle ou longo demais → recusado no servidor (o React e o e-mail escapam de qualquer jeito).
- Cor ilegível → recusada no servidor, mesmo que a tela seja burlada.
- Logo SVG/HTML renomeado, arquivo truncado, imagem gigante, envio de outra origem, sem permissão, envio repetido → recusado antes de gravar;
  falha do armazenamento → nada muda no cadastro. Duas abas: envio e formulário gravam chaves diferentes do `display`, sob a mesma trava.
- Logo que não carrega (disco, S3) → volta o ícone de hoje; a variante que falha → o original.
- `display` antigo, estranho ou editado à mão → leitura tolerante: cada campo inválido volta ao padrão.

**Rollback**: `infinity-atualizar fa17f73e` (já conhece a migration dos parceiros, então a trava aceita — §8). Sem migration e sem dado obrigatório: o código do PR 1 lê `display.positions` e ignora as chaves novas
(`texts`, `color`, `logo`, `logoOptions`), então a loja volta à faixa padrão. Os arquivos de logo ficam em `uploads/partners/` sem uso.

## 15. Pedido mínimo: o desconto do parceiro não conta (C-1, decisão do dono, 20/12/2026) — escrito antes do código

O dono respondeu "2 sim" (registro no PR #250): **o desconto automático do parceiro não conta para o pedido mínimo; o cupom digitado continua
contando.** O pedido mínimo nasce desligado (R$ 0,00); a regra só aparece se o dono ligar.

| Desconto que vale no pedido | O mínimo compara com |
|---|---|
| nenhum | valor dos produtos |
| do parceiro (inclusive quando ganha do cupom digitado, ou no lugar de um frete grátis sem efeito) | valor dos produtos, **sem** tirar o desconto |
| cupom digitado, percentual ou fixo | valor dos produtos **menos** o desconto (como sempre) |
| cupom digitado de frete grátis | valor dos produtos (o frete nunca entrou nesta conta) |

**Uma conta só:** `src/modules/cart/order-minimum.ts` (puro), chamada pelo carrinho, pela revisão e pelo pedido. Para desligar a regra, basta
`partnersConfig.discountCountsForMinimum = true` em `config/partners.ts`; o resto do código não muda.

**Impacto:** só quem tem o link de um parceiro ativo, com o pedido mínimo ligado e o carrinho entre "mínimo" e "mínimo + desconto". Esse cliente
antes era recusado e agora compra. O valor cobrado não muda (mesmo desconto, mesmo frete, mesmo total); a loja aceita receber pelos produtos um
pouco menos que o mínimo (no máximo o % do parceiro). O limite de total zero (R-181) continua valendo. Sem parceiro, nada muda, nem a frase.

**Cenários de falha**
- Mínimo aumentado, preço mudado ou parceiro pausado entre a revisão e o "Finalizar" → o pedido refaz a conta sob a trava: recusa pelo mínimo
  ou pela diferença do que foi revisado; nada é gravado.
- Frete grátis digitado + parceiro: o carrinho não promete nenhum dos dois; a revisão e o pedido fazem a conta com o desconto que **valeu** na
  entrega escolhida. Nos dois casos o mínimo olha o valor dos produtos, então a resposta é a mesma do carrinho.
- Cupom digitado que vence o parceiro e deixa o pedido abaixo do mínimo → recusado, como sempre foi com cupom; o cliente pode tirar o cupom, e aí
  vale o desconto do parceiro, que não conta para o mínimo.
- Clique duplo, concorrência e resposta perdida: nada muda (mesma transação, trava e idempotência).

**Rollback:** o do §14 (sem migration nem dado novo). Pedidos aceitos pela regra nova continuam válidos: o mínimo só é conferido ao criar o pedido.

## 16. Autorrevisão do PR 2 (Arq 51, 21/12) — não substitui a revisão independente

Lidos de novo: a conta do mínimo nos três lugares, a rota da logo, os textos, a cor, a leitura do `display` e o script do CI.

**Pego pelos testes e pelas capturas, e corrigido**
- A tela "Novo parceiro" quebrava: o servidor chamava uma função de um componente do navegador. Tipos e testes unitários não pegavam; o E2E
  pegou. A função foi para `partner-look.ts`.
- A logo era pré-carregada no `<head>`, à frente da foto do produto. Agora tem prioridade baixa.
- Com o carrinho barrado pelo mínimo, a revisão bloqueava sem dizer o motivo. Agora mostra a mesma frase do pedido.
- No celular, a logo da linha do produto caía sozinha numa linha acima do texto. Agora fica ao lado.

**Fica como está, de propósito**
- Tirar ou trocar a logo não apaga o arquivo antigo do armazenamento (como na foto de produto). Se a gravação no banco falhar depois do envio,
  sobra um arquivo sem uso; nada aparece na loja.
- Trocar a logo não pede o código do aplicativo: ela não dá desconto. Exige `coupons.write` e fica no histórico.
- O arquivo da logo é público para quem souber o endereço (como toda foto da loja), mas nenhuma página, feed ou dado para o Google aponta para ele.
- No celular, a prévia "Computador" é mais larga que a tela e rola para o lado dentro da própria caixa.

## 17. PR 3: preço da parceria e selo no site inteiro (dono, 21/12/2026) — escrito antes do código

O dono pediu "um texto cortando o valor original e substituindo pelo valor com a parceria", "um ícone com um sinal de parceria entre a Infinity e a
RGBTech com as duas logos" e "o valor tem que estar condizente em todo o site"; aprovou o desenho em 21/12 ("sim, aprovo o preço riscado e O OPÇÃO A").
**Substitui**, só para quem tem o cookie, as frases do §4 e do §6 que deixavam o preço cheio fora do carrinho. O motor de cupom, o valor cobrado, o
frete, o pedido mínimo e a marca de origem **não mudam**. Sem migration.

### 17.1 Onde a loja mostra preço de produto (levantado no código antes de mudar)

| Lugar | Arquivo | Com o cookie |
|---|---|---|
| Cartões: início, catálogo, categoria, busca, relacionados | `product-tile.tsx` (`TileGrid`) | riscado + valor + selo |
| Produto: preço grande, por pacote, por unidade | `purchase-panel.tsx` | riscado + valor + selo + economia, sobre o **total da quantidade** |
| Produto: opções de pack | `purchase-panel.tsx` | riscado + valor |
| Caixa compacta (computador) e barra do celular | `compact-buy-bar.tsx`, `purchase-panel.tsx` | riscado + valor + selo |
| Carrinho: linhas | `carrinho/page.tsx` | riscado + valor (rateio) |
| Checkout: resumo e revisão | `checkout-flow.tsx` | riscado + valor (rateio) |
| Página do pedido e Minha conta › Pedido | `pedido/[id]`, `minha-conta/pedidos/[numero]` | riscado + valor (rateio dos valores **gravados**) |
| Totais do carrinho, checkout, barra fixa e pagamento | os mesmos | já saem do motor; não mudam |
| Sugestões da busca, e-mail do pedido | `search-combobox.tsx`, `notifications.service.ts` | não mostram preço por produto; nada a mudar (o e-mail já tem a linha do desconto) |
| Frete ("a loja paga até…"), orçamento, reembolso | — | não são preço de produto com desconto; não mudam |
| JSON-LD, metadados, feed, sitemap | `seo.service.ts`, `feeds/` | **sempre o preço cheio** |

### 17.2 Regras

- **Uma função** (`src/modules/partners/partner-price.ts`, pura): `partnerPrice` usa o MESMO `percentOf` do motor; nenhuma tela faz conta de %.
- **Centavos (decisão da coordenação):** o motor calcula o % uma vez, sobre o subtotal. No carrinho, checkout e pedido, `splitDiscount` reparte o
  desconto **já calculado** entre as linhas (os centavos que sobram vão para as maiores frações), e a soma das linhas é sempre o total dos produtos. Com
  um produto só, a linha é igual à página do produto. Com vários, uma linha pode diferir em **no máximo 1 centavo**.
- **Quantidade:** o desconto é sobre o total da quantidade. O valor "por pacote" sai desse total e ganha "≈" quando não divide exato.
- **Promoção:** o % incide no preço promocional. O riscado é o preço que a pessoa pagaria **sem a parceria** (o promocional), e o "de" da promoção
  some: nunca há dois riscados, e a diferença mostrada é só a da parceria. No produto, a etiqueta passa a dizer "Promoção −X%".
- **Cupom digitado valendo no lugar, ou frete grátis à espera da entrega:** todas as telas voltam ao preço cheio, sem riscado, e a faixa explica. Quem decide
  é o carrinho atual, pela mesma `resolveOrderDiscount`.
- **Sob consulta, exemplo, item fora do total:** sem riscado e sem selo. Parceiro pausado ou vencido: `currentPartner()` é `null`, tudo cheio.
- **Leitor de tela:** "de R$ X por R$ Y". O selo lê "Infinity em parceria com RGBTech"; nos cartões é decorativo, porque o texto ao lado já diz.
- **Painel:** posição nova "Preço nos cartões"; "Página do produto" passa a ligar o preço riscado de lá. O selo tem uma caixa por lugar (faixa, cartões,
  produto, carrinho, checkout). Tudo **ligado por padrão**, então o cadastro de produção funciona sem salvar de novo. Sem logo, o selo mostra o nome.

### 17.3 Impacto e cenários de falha

- **Sem o cookie:** nenhum componente recebe parceiro; HTML, preço, JSON-LD, metadados, feed e sitemap iguais aos de hoje.
- **Cache:** o desconto é aplicado na renderização da página, depois da leitura do catálogo; não entra em leitura nem chave compartilhada. As páginas da loja
  são `force-dynamic` (`Cache-Control` privado, sem armazenar). A API de sugestões e a de preço continuam devolvendo só o preço cheio.
- **Mostrado × cobrado:** o pedido continua conferindo `expected` e recusando se algo mudou. A tela não manda preço com desconto ao servidor.
- **Página aberta há tempo** (pausa, % ou promoção mudaram): a navegação seguinte lê de novo; o carrinho e o pedido refazem a conta.
- **Cupom fixo que vence só com o carrinho pequeno:** o cartão decide pelo carrinho atual; ao mudar a quantidade, tudo é relido.
- **Logo que não carrega:** o selo mostra o nome.
- **Pedido antigo:** usa o nome e os valores gravados; mudar o % hoje não muda o pedido.

**Rollback:** `infinity-atualizar` para o commit anterior. Sem migration nem dado obrigatório: o código antigo ignora a posição e as caixas novas de
`display`. Freio imediato, sem servidor: desligar "Preço nos cartões" e "Página do produto" no painel, ou pausar o parceiro.

## 18. Autorrevisão e revisão r252 do PR 3 (Arq 49, 21/12) — a autorrevisão não substitui a revisão independente

**Corrigido depois da r252** (testes escritos antes: falharam no `a209795f`, passam agora — `docs/evidence/arq49-preco-parceria/`)
- **P-1:** na página do produto, em tablet e computador, o botão do WhatsApp fica acima do aviso de estatística/cookies (mesmo canto).
- **P-2:** ao mudar a quantidade, "por pacote" e "por unidade" usam a quantidade **do preço mostrado**, não a recém-digitada.

**Pego pelos testes e pelas capturas**
- Em celular de 320 px, a barra de compra com o preço cortado crescia e encostava no WhatsApp. Com o link, ela informa a própria altura
  (`--st-buybar-h`); sem o link, vale a altura de sempre.
- A 20 px, o nome dentro da logo da RGBTech sumia. A logo passou a 28 px nos lugares pequenos e a 32–36 px na faixa; na barra do celular, o nome
  fica ao lado dela.

**Depois de instalar:** enviar a logo em Painel › Parceiros › RGBTech. Sem ela, o selo mostra o nome.

**Pendências anotadas (não pedem mudança antes de juntar)**
- P-3: a faixa vem do layout e não é relida ao trocar de página por clique. Se o parceiro for pausado durante a visita, ela só atualiza ao
  recarregar ou mexer no carrinho; os preços e o pedido já fazem a conta certa.
- P-4: salvar o formulário entre o #251 e este PR grava "produto" e "carrinho" desligados no selo. Instalar os dois juntos, ou conferir as caixas.
- P-6: o parceiro é lido do banco algumas vezes por página (só para quem tem o link).
- P-7: cupom fixo pequeno que vence só naquele carrinho deixa os outros produtos com o preço cheio (promete a menos, nunca a mais).
- Da r251: N-2 e os comentários antigos da N-6.

## 19. Prévia ao vivo no editor (dono, 21/12; Arq 49)

Pedido: "eu gostaria de ter um preview de como ficaria cada cor assim que eu altero ela a mesma coisa para nome, logo e etc".

**Como funciona**
- `partner-preview.ts` (puro) leva o que está na tela aos componentes da loja pelas mesmas funções (`partnerLook`, `partnerPrice`, `partnerLines`,
  `partnerForPrice`). Não há regra de preço nova. Produtos inventados, com "exemplo" no nome.
- Componentes da loja reutilizados: `PartnerWelcome`, `TileGrid`, `PartnerPriceTag`, `PartnerNote`, `SavingsBadge`. Dois trechos saíram das telas para a
  loja e a prévia usarem o mesmo código, sem mudar o que aparece: `ProductPartnerNote` (produto) e `CartTotalRows` (resumo do carrinho). A moldura do
  produto e do carrinho na prévia é simplificada: não é a página inteira.
- `partner-preview-frame.tsx`: um `<iframe>` vazio da própria página, com cópia dos estilos. A largura de dentro é a do aparelho escolhido, e o tema é
  trocado só nessa cópia. O conteúdo é `inert`: nenhum link ou botão da prévia funciona.
- Logo antes do envio: endereço local (`blob:`), que só este navegador vê. **A CSP não mudou**: `img-src` já aceitava `blob:`. O servidor continua
  conferindo tipo, tamanho e permissão no envio.

**Impacto e rollback.** Só o painel ganha tela nova. Não muda preço, desconto, pedido, banco, permissão nem o envio da logo. Na loja, só os dois trechos
movidos. Rollback: voltar o PR (sem banco).

**Limites.** Na página "Novo parceiro" a prévia mostra o nome no lugar da logo: a logo só pode ser escolhida depois de criar. Cor ilegível aparece na prévia
(para ele ver), com o aviso de contraste, e o servidor continua recusando salvar.

**Autorrevisão (não substitui a revisão independente).** Testes em `docs/evidence/arq49-previa-parceiro/`. Defeitos meus pegos pelos testes e corrigidos:
ao trocar a logo, o navegador aplicava a escala da imagem anterior; e, ao fechar a prévia, o foco não voltava ao botão. O teste confere que nenhum envio sai
do navegador enquanto se mexe na prévia, que a CSP não acusa nada e que recarregar a página traz de volta o que estava salvo.

**Revisão independente r253 (sobre `5f005d6a`): aprovado com ressalvas; tratadas no mesmo PR.**

| Achado | O que foi feito |
|---|---|
| F-1 (média): recusado, o formulário voltava às escolhas antigas e a prévia seguia nas novas | `useKeepForm`, a solução comum do R-222. Teste: recusar, reenviar sem tocar, comparar os dois envios |
| F-2 (baixa): menu lateral recolhido por cima da prévia ampliada | a área da prévia sobe de camada enquanto está ampliada. Teste a 1366 px |
| N-1: nome de 60 letras sem espaço criava rolagem a 320 px | o nome quebra a linha |
| N-2: arquivo que não é imagem dizia "Com a logo escolhida" | a tela abre a imagem antes e avisa quando não abre |
| N-3: logo acima de 4.000 px só era recusada no envio | avisa ao escolher; o servidor continua conferindo |
| N-4: botão "Ver prévia" cobre parte do texto no celular | fica: rolando, tudo aparece |
| N-5: faltava teste de recusa e de menu recolhido | testes novos em `parceiro-previa.spec.ts` |
