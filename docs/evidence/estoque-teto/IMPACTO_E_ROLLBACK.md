# Estoque na loja: número só quando é pouco, "Em estoque" quando é muito (Arquiteto 15, 01/11/2026)

**Pedido do dono (31/10):** ele cadastra a revenda com um número alto fictício (não sabe quanto o fornecedor tem) e a página passou a mostrar "9.999 unidades
disponíveis". Regra aprovada: número exato só quando o disponível for pequeno (teto configurável, padrão 20); acima disso, só "Em estoque"; o "+" continua
parando no máximo real; a validação do servidor não muda.

## O que muda
- `publicStockView(realMax, teto)` (`offer-availability.ts`): até o teto → o número real; acima → **sem número** (`maxQuantity` null, `plentyInStock` true). Sem teto de
  compra (encomenda) → nem número nem "Em estoque".
- **Página do produto** (`PublicOffer.plentyInStock`) e **carrinho** (`CartLine.plentyInStock`) usam a MESMA regra: "3 unidades disponíveis" (pouco) ou "Em estoque" (muito).
  O "+" para no máximo real quando o número é conhecido (≤ teto).
- **Teto configurável** em Painel → Estoque (`store.stock_display_threshold`, padrão 20, 0 = nunca mostrar o número; `settings.write`, auditado, sem migration —
  a 1ª gravação cria a linha em produção). Ação `stock.display_threshold` com painel de impacto.

## Decisão: o `maxQuantity` do DTO público foi SUBSTITUÍDO?
Sim, no que importa: **o número real não vai ao navegador quando o estoque é grande** (nem no DTO da página, nem nas props do carrinho, nem no JSON do RSC). Só sai
o número quando é pequeno (≤ teto) — e aí ele é justamente o que o cliente precisa para o "+" parar. Alternativas descartadas:
- *Mandar sempre o número real e só esconder o texto*: o número fictício ficaria visível no código da página (inspecionar) — não resolve o problema.
- *Mandar um teto "arredondado/em faixas"*: ainda vaza uma ordem de grandeza e complica; o dono pediu "Em estoque".

**Consequência (aceita, a mais segura):** acima do teto o navegador não conhece o estoque real, então o "+" não para sozinho. Quem digitar mais que o real recebe a recusa do
servidor — e, acima do teto, a recusa também NÃO diz o número ("Não temos essa quantidade disponível agora…"; ver a seção "Revisão do #196" abaixo). Só quem tenta valores
altos e observa as recusas consegue estimar o estoque por tentativa e erro (limite conhecido, aceito). Para não gerar surpresas: o carrinho só ajusta sozinho quando o estoque cai para o regime "pouco"; item com quantidade acima do estoque real
em regime "muito" fica com o aviso de sempre do carrinho e o botão "Ajustar para N".

## Impacto e lado seguro
- Só leitura/apresentação + 1 configuração; nenhuma regra de preço, pedido, pagamento ou reserva muda. O servidor continua a defesa final.
- Antes (PR #173) o DTO tinha o número sempre; agora, só quando ≤ teto. Isto REDUZ o que o público vê.

## Cenários (`tests/db/arq15-estoque-teto.test.ts`, 8) e unitários
estoque 5 → número; estoque fictício 9.999 → "em estoque", sem o número em nenhum dado da página/carrinho (JSON conferido); servidor recusa acima do real e aceita no limite; teto
configurável (10.000 mostra, 3 esconde); estoque volta a ser pequeno → número e teto do "+" voltam; encomenda → nada; criação da linha, auditoria, validação (negativo, decimal,
texto, > 100.000, vazio) e permissão. `publicStockView` e `stockLabel` com testes unitários.

## Rollback
Reverter o commit: volta a mostrar o número sempre (como no #173). A linha `store.stock_display_threshold` fica no banco, sem uso (inofensiva).

## Revisão do #196 (correção obrigatória) — o que foi corrigido
- **B-1 (bloqueante):** a recusa do servidor (`assertAddable`, usada ao adicionar e ao alterar a quantidade) NÃO diz mais o número acima do teto: "Não temos essa quantidade disponível agora. Peça uma quantidade menor ou fale com a equipe." Até o teto continua com o número ("Só temos estoque para N…").
- **A-1:** o mesmo no carrinho montado (`getCart`): acima do teto a mensagem é a genérica e **não há** "Ajustar para N" (nem sugestão que revele o máximo). Abaixo do teto, com número e sugestão como no #173.
- **A-2 (decisão):** "pouco/muito" é do PRODUTO, em **unidades base** (o que o dono cadastrou), igual para todas as ofertas (`showStockNumber(disponível em unidades, teto)`). Com 9.999 un., a oferta de 1.000 não mostra "9 pacotes" nem a de 500 "19 pacotes": nenhuma número derivado sai. O teto no painel passa a dizer "unidades do produto".
- **M-1:** as mensagens do `checkout.service` (linhas ~436 e ~481) estão em `placeOrderFromQuote`, a conversão de orçamento feita pela EQUIPE no painel — não chegam ao cliente. O checkout do cliente (`placeOrder`) usa texto genérico. Não mexi (e evitei tocar em checkout.service com o #188 em curso).
- **M-2 (documentado):** o selo "Poucas unidades" segue a regra própria dele (`max(estoque mínimo, 3)`); com o teto abaixo disso (ex.: 0) a página pode mostrar "Em estoque" ao lado do selo. É coerente com o pedido ("0 = nunca mostrar o número"); o painel avisa no texto do campo.
- **L-1** gravação com `upsert` (duas primeiras gravações simultâneas não colidem). **L-3** sem `settings.write` o painel mostra só o valor atual, sem o formulário. **L-4 (limite conhecido):** quem tenta quantidades altas descobre o estoque aproximado por tentativa e erro (busca binária pelas recusas, que agora são genéricas). Isso é inerente a "o servidor recusa o excesso"; aceito.
- **M-3:** testes novos em `tests/db/arq15-estoque-teto.test.ts` (12): oferta em pacote com 9.999 un.; recusas sem número (adicionar e alterar); aviso e sugestão do carrinho sem número acima do teto e COM número abaixo; unitários da regra por unidades base. CI ainda por rodar.
