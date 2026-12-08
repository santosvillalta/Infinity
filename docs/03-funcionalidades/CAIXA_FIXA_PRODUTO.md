# Caixa de compra fixa: o topo nunca fica cortado (Arquiteto 46, 07/12/2026)

> [Índice da documentação](../README.md) › **Funcionalidades**

> Só tela (computador/tablet). Sem migration, sem risco novo (R-xx), sem mudança de preço, estoque, frete, carrinho, checkout ou pagamento
> (a compra continua sendo o mesmo formulário e o mesmo servidor). **Opção B escolhida pelo dono em 07/12/2026** (ver §3).
> Merge só com a revisão independente e o "sim" visual do dono.

## 1. O defeito (visto pelo dono no PCB-P29, computador, tema escuro, produção `06e5eabb`)

Ao rolar a página, a caixa de compra da direita ficava com o **topo cortado**: o título de 3 linhas perdia a 1ª linha por cima da borda da
janela (foto do antes: `coordenacao/portfolio/2026-12-07-caixa-fixa/antes-dono.png`).

**Causa** (`src/components/store/product/sticky-box.tsx`, função `byEssential`, igual desde `2b119ab7`): a caixa gruda com
`top = min(headBottom, innerHeight - essencial - 16)`, onde *essencial* é a altura do topo da caixa até os botões de compra. Com título de 3
linhas + selo de retirada expressa + quantidade, o essencial passa da altura útil da tela (~780 px) e o `top` fica **negativo**: a caixa
cola "para cima", e o topo (título) sai da janela. A regra antiga do R-212 ("só quando nem o essencial cabe, alinha o fim da compra ao pé da
tela") aceitava esse corte; o dono não aceita.

## 2. O que existe agora

1. **Título com no máximo 2 linhas dentro da caixa a partir do tablet** (`md:line-clamp-2` no `<h1 id="produto-nome">`). O texto inteiro
   continua no DOM (leitor de tela, busca da página, SEO) e no atributo `title`. **No celular nada muda** (a classe só vale a partir de `md`).
2. **A caixa inteira cabe na tela** (ex.: 1920×1080): **nada muda** — continua grudada inteira logo abaixo do cabeçalho.
3. **A caixa inteira NÃO cabe** (notebook baixo, título comprido, retirada expressa; `stickyTop` = `null`): a caixa inteira **rola normal**
   (`position: static`, nunca `top` negativo) e, **assim que os botões dela deixam de aparecer inteiros por cima** (o topo de um deles passa para
   baixo do cabeçalho), aparece a **versão COMPACTA**, colada logo abaixo do cabeçalho e acompanhando a rolagem. A parte de baixo da caixa
   inteira (estoque, orçamento, dúvida, frete, devolução) segue aparecendo embaixo dela. Ela mostra só o necessário para comprar: **nome em 1 linha com reticências, preço, a escolha atual
   (pacote × quantidade), "Alterar" e os dois botões** ("Comprar agora" e "Adicionar").
4. O cálculo vive em `src/components/store/product/sticky-box-math.ts` (funções puras `stickyTop`, `essentialFits`, `boxMode`, `compactShown`),
   com teste unitário.

Regras (todas testadas):
- **o topo da caixa grudada nunca fica acima do fim do cabeçalho**; nada fica cortado no topo;
- **"botões sempre visíveis": em qualquer posição de rolagem há exatamente um par de botões na tela** — o da caixa inteira (inteiros, abaixo do
  cabeçalho) ou o da compacta. Nunca dois pares, nunca nenhum depois que os botões da caixa inteira chegaram à tela (`compactShown`:
  `topo do botão mais alto < fim do cabeçalho`). *Exceção natural:* no começo da página, enquanto os botões da caixa inteira ainda estão abaixo da
  dobra (1366×768: rolagem 0 a ~280 px), ainda não há par na tela — como sempre foi, rola-se até eles;
- **como funciona:** a compacta mora em um "slot" que é o **1º filho da coluna** (sticky sob o cabeçalho, altura reservada = a **altura real da compacta**, medida por `ResizeObserver` e informada pelo `PurchasePanel` — 176 px de início; cresce com "Adicionado"/erro, `pointer-events:
  none`; a caixa inteira sobe pela mesma margem negativa, então o slot não ocupa lugar) e há um espaço dessa altura no fim da coluna, para a compacta
  chegar ao fim da seção sem cobrir a parte de baixo da caixa; ela fica por cima da parte de baixo da caixa inteira (sem botões) enquanto a pessoa rola;
- **mesmo estado, mesma compra:** a compacta é desenhada pelo `PurchasePanel` por portal (`createPortal`) no slot, e seus botões são
  `type="submit" form="form-carrinho"` (o mesmo formulário da caixa inteira e da barra do celular): pack, quantidade, preço e a revalidação do
  servidor são exatamente os de sempre; "Alterar" leva de volta ao pack escolhido (ou à quantidade) na caixa inteira e dá o foco ali;
- **sem ids/rótulos repetidos:** a compacta usa `data-testid` próprios (`caixa-compacta`, `comprar-agora-compacta`, `adicionar-carrinho-compacta`),
  não tem `id` e só existe no DOM enquanto está à mostra (não duplica texto nem rótulos nos outros testes);
- **teclado e leitor de tela:** a compacta é uma região "Resumo da compra"; os botões são botões nativos na ordem do DOM (antes da caixa
  inteira, que é onde o slot está); item focado na parte de baixo da caixa nunca fica escondido atrás da compacta (a página rola até ele ficar abaixo dela; só para foco de TECLADO (`:focus-visible`; o foco que o clique do mouse dá a botão/rádio nunca rola a página — senão o botão se mexeria entre apertar e soltar e a compra se perderia, r245-b M-1); também item atrás do cabeçalho com a compacta escondida — Shift+Tab de "Comprar agora" para a quantidade — é rolado, r245 M-2); mensagem de sucesso/erro também na compacta, só visual (quem anuncia é a caixa inteira). **Sem foco preso:** se a compacta some (a pessoa rolou de volta)
  com o foco dentro dela, o foco passa antes para o mesmo botão da caixa inteira;
- **"tablet" = o mesmo critério do `md:` do Tailwind v4** (`matchMedia("(min-width: 48rem)")`; r245 M-1): com a fonte do navegador aumentada, o `md` só começa acima de 768 px e o JS não pode achar que já é tablet (a margem negativa cobriria a galeria no celular). A margem só existe quando a compacta existe (`tight`), que exige botões de compra na caixa;
- **leitor de tela:** só a caixa inteira (sempre montada) tem `aria-live`/`role=alert`; a compacta mostra a mesma mensagem **só visual** (r245 B-1) — senão seria lida duas vezes;
- **foco que volta:** `compacta → caixa inteira` leva ao botão correspondente ("Adicionar" → "Adicionar ao carrinho"; os demais → "Comprar agora");
- **rolagem sem custo fora do modo compacta:** o estado (`tightNow`) só muda em `fit()`; no celular e em 1920×1080 a rolagem não mede layout (r245 B-3);
- **movimento reduzido:** a compacta não tem animação própria; "Alterar" rola direto quando `prefers-reduced-motion`;
- **celular:** nada muda (a compacta e o slot só existem a partir de `md`; a barra fixa de baixo do celular continua como está).

**Teclado (r218 M-2, mantido):** com a caixa inteira grudada, foco num item abaixo da tela (frete por CEP, dúvida, devolução) cola a caixa pelo
fim da caixa inteira para o item aparecer (aqui o topo pode sair da janela enquanto o foco estiver ali — deliberado e temporário). Com a caixa solta, o
navegador rola até o item focado.

## 3. A escolha do dono (07/12/2026)

A 1ª versão deste PR só impedia o corte (título em 2 linhas; sem espaço, a caixa rolava solta). O dono viu nas capturas
(`depois-*-1366x768-rolagem900`) que, nessas telas, os botões saíam da tela ao rolar, e escolheu a **opção B**: em vez de deixar a caixa solta,
mostrar uma **versão compacta** que acompanha a rolagem. A opção A era só a caixa solta; a C, encurtar o essencial da caixa inteira (não feita).

**Ajuste (Coord 12, mesmo dia):** a 1ª implementação da B só mostrava a compacta quando a caixa inteira saía da tela e deixava ~600 px de rolagem
sem nenhum botão (rolagem 900 em 1366×768), contra a regra do dono "botões sempre visíveis". Agora a compacta aparece assim que os botões da
caixa inteira saem por cima; só a parte de baixo da caixa (sem botões) fica visível por trás/embaixo dela.

Consequências a saber:
- **A compacta cobre a parte de cima da cauda da caixa inteira** (~168 px logo abaixo do cabeçalho) enquanto a pessoa rola; o conteúdo continua
  alcançável rolando e o foco do teclado nunca fica atrás dela. Um fio de ~16 px da caixa inteira aparece entre o cabeçalho e a compacta.
- **Espaço no fim da coluna:** em tela apertada (só quando a compacta existe), a coluna de compra ganha a altura da compacta (~176 px) no fim (o espaço onde a compacta pousa);
  com a coluna da esquerda mais alta (normal: foto + descrição), a altura da página não muda.
- O **nome inteiro** só aparece em 2 linhas na caixa inteira (+ `title`) e em 1 linha na compacta; se o dono quiser o nome completo visível em
  outro lugar da página, é outro ajuste.

### Pontos conhecidos que ficaram como estão (r245, baixas não feitas)
- **B-4(b):** no limite de caber, a mensagem "Adicionado"/erro (dentro do trecho essencial) pode trocar a caixa de grudada para solta + compacta logo após o clique (salto visual). Histerese fica para um ajuste à parte; hoje a troca é correta, só brusca.
- **B-5:** em `comprar-agora.spec.ts` (R-212, tablet 1024×768) as asserções seguem condicionais (`if (!solta)`); o novo e2e da caixa fixa cobre 1024×768, 1366×768 e 1440×800 sem condicional. Tablet em pé (768×1024) não é varrido.
- **B-6:** o título com no máximo 2 linhas vale a partir do tablet, inclusive em 1920×1080 ("nada muda" vale para a caixa, não para o título); o nome completo fica no `title` (tooltip, depende de hover) e na linha da compacta (1 linha). Se o dono quiser o nome inteiro à vista, é outro ajuste (por exemplo no começo da descrição).

## 4. Análise de impacto

- **Quem usa:** só a página do produto, a partir de 768 px (`md`). `StickyBox` só é usado em `product-view.tsx`.
- **O que NÃO toca:** botões e formulário da caixa inteira, preço, estoque, carrinho, checkout, pagamento, banco, schema, integrações, segurança. A
  compacta só **reenvia o mesmo formulário** (`form="form-carrinho"`): as ações `addToCartAction` e `buyNowAction` e a revalidação do servidor são as mesmas.
- **Clique duplo / reenvio:** os botões da compacta e da caixa inteira compartilham `busy` (adicionando/comprando) e ficam desativados juntos (R-211);
  "Comprar agora" repetido não soma (R-211, no servidor).
- **Risco de "botão sumir":** depois que os botões da caixa inteira chegam à tela, há sempre um par visível (caixa inteira ou compacta) — varredura no unitário e e2e a cada 50 px em 1366×768 e 1440×800; grudada inteira, o essencial inteiro já cabia na tela.
- **Risco de a compacta tapar clique:** o slot é `pointer-events: none` (só a compacta aceita clique); a compacta cobre ~168 px da cauda da caixa inteira (sem botões); item focado pelo teclado é rolado para baixo dela.
- **Risco de laço do `ResizeObserver`:** soltar/grudar muda `position`, não a altura da caixa nem do essencial; a compacta fica fora da caixa observada → sem laço.
- **Cenários de falha pensados:** título gigante sem espaços (`overflow-wrap:anywhere` + clamp; nome da compacta com `truncate`); nome vazio;
  cabeçalho não fixo (`headBottom` = 16); troca de pack/erro que aumenta a caixa (o observador recalcula); erro do servidor ao comprar pela
  compacta (aparece na própria compacta); foco do teclado na compacta que some (foco vai à caixa inteira); redimensionar/girar a tela
  (recalcula); passar de tablet para celular no meio (`matchMedia` ouvido; a compacta some); JS desligado (sem compacta; cai no `md:top-28` de antes);
  produto sem compra possível (sem botões de compra: não há compacta).

## 5. Plano de rollback

Reverter o commit do PR (código: `sticky-box.tsx`, `sticky-box-math.ts`, `sticky-box-context.ts`, `compact-buy-bar.tsx`, `purchase-panel.tsx` e
`product-view.tsx`; o resto é teste e doc). Sem migration e sem dado a desfazer: o comportamento volta ao de `06e5eabb` na hora do deploy.
Rollback do deploy (imagem): voltar para a versão `06e5eabb`.

## 6. Testes

- **Unitário** `src/components/store/__tests__/sticky-box.test.ts`: reproduz o defeito (fórmula antiga → top negativo), limites (cabe / cabe por
  pouco / 1 px além), varredura de telas e cabeçalhos (topo nunca acima do cabeçalho), sem cabeçalho fixo, teclado baixo, **modo "compacta" × "inteira"
  e quando a compacta aparece (`compactShown`), exclusividade, 1920×1080 sem compacta**, e travas de código (sem a fórmula antiga; slot/contexto/portal;
  sem `id`/`data-testid` repetidos; botões com `form="form-carrinho"`; sem animação própria; foco; título `md:line-clamp-2` + `title`).
- **E2E** `tests/e2e/caixa-fixa-produto.spec.ts` (**roda no CI**; 1366×768, 1440×800, 1920×1080, 390), com o título do PCB-P29 (3 linhas) e o selo de
  retirada expressa injetados na tela: título em 2 linhas com o texto inteiro no DOM; ao rolar (10 posições) a caixa inteira fica solta, em 1366×768 e 1440×800 (de 50 em 50 px)
  **há sempre exatamente um par de botões inteiro na tela (caixa inteira ou compacta), nunca os dois, nunca nenhum depois de os botões chegarem à tela**; a compacta
  tem o topo sob o cabeçalho, nome em 1 linha e os dois botões inteiros; a cauda da caixa inteira aparece sob a compacta; o espaço reservado não pega clique;
  teclado no frete (summary) não fica atrás da compacta; "Adicionar" da compacta põe o
  item no carrinho (mesmo pack) e "Comprar agora" leva ao checkout; sem ids repetidos; "Alterar" volta ao pack com foco (movimento reduzido); sem foco
  preso; 1920×1080 grudada e sem compacta; celular sem slot e sem compacta. `comprar-agora.spec.ts` (R-212, tablet 1024×768) continua verde.
- **Também no `caixa-fixa-produto.spec.ts` (r245-b / r245-c):**
  - **1024×768** (tablet): a mesma bateria de 1366×768 e 1440×800 roda também nessa tela, acima do breakpoint de 48 rem.
  - **Pack de 500 × 2** (500 unidades × 2 pacotes — não é tamanho de tela): a compacta mostra e manda a MESMA escolha da caixa inteira (texto e preço iguais; o carrinho recebe 500 unidades × 2), e "Comprar agora" da compacta leva ao checkout com 500 × 2.
  - **Erro do servidor** (formulário adulterado com quantidade 99999, que o servidor recusa): a mensagem aumenta a compacta, o espaço reservado acompanha a altura real, só a caixa inteira anuncia (1 alerta) e o item focado pelo teclado fica abaixo da compacta.
  - **Shift+Tab / Tab:** item focado atrás do cabeçalho (compacta escondida) é rolado para baixo dele — Shift+Tab de "Comprar agora" para a quantidade, Tab da compacta para o pack; só foco de TECLADO (`:focus-visible`) rola a página.
  - **Clique do mouse** perto da transição da compacta: o foco do mouse não rola a página entre apertar e soltar, então o 1º clique em "Comprar agora" envia a compra (r245-c).
- **Capturas** (claro e escuro; 1366×768, 1440×800, 1920×1080 e celular): `coordenacao/portfolio/2026-12-07-caixa-fixa/` (`antes/`, `depois/` = 1ª
  versão, `depois-v2/` = opção B).
