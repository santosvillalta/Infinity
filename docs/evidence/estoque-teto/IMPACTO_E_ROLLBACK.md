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

**Consequência (aceita, a mais segura):** acima do teto o navegador não conhece o estoque real, então o "+" não para sozinho. Quem digitar mais que o real recebe a recusa de
sempre do servidor (`assertAddable`: "Só temos estoque para N…" — a mensagem de recusa ainda traz o número real para quem insistir passar do estoque; é uma tentativa ativa,
não aparece na navegação normal). Para não gerar surpresas: o carrinho só ajusta sozinho quando o estoque cai para o regime "pouco"; item com quantidade acima do estoque real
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
