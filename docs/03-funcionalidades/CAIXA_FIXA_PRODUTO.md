# Caixa de compra fixa: o topo nunca fica cortado (Arquiteto 46, 07/12/2026)

> [Índice da documentação](../README.md) › **Funcionalidades**

> Só tela (computador/tablet). Sem migration, sem risco novo (R-xx), sem mudança de preço, estoque, frete, carrinho, checkout ou pagamento.
> **A decisão final do aspecto é do dono** (merge só com o "sim" visual).

## 1. O defeito (visto pelo dono no PCB-P29, computador, tema escuro, produção `06e5eabb`)

Ao rolar a página, a caixa de compra da direita ficava com o **topo cortado**: o título de 3 linhas perdia a 1ª linha por cima da borda da
janela (foto do antes: `coordenacao/portfolio/2026-12-07-caixa-fixa/antes-dono.png`).

**Causa** (`src/components/store/product/sticky-box.tsx`, função `byEssential`, igual desde `2b119ab7`): a caixa gruda com
`top = min(headBottom, innerHeight - essencial - 16)`, onde *essencial* é a altura do topo da caixa até os botões de compra. Com título de 3
linhas + selo de retirada expressa + quantidade, o essencial passa da altura útil da tela (~780 px) e o `top` fica **negativo**: a caixa
cola "para cima", e o topo (título) sai da janela. A regra antiga do R-212 ("só quando nem o essencial cabe, alinha o fim da compra ao pé da
tela") aceitava esse corte; o dono não aceita.

## 2. O que mudou

1. **Título com no máximo 2 linhas dentro da caixa a partir do tablet** (`md:line-clamp-2` no `<h1 id="produto-nome">`). O texto inteiro
   continua no DOM (leitor de tela, busca da página, SEO) e no atributo `title` (dica ao passar o mouse). **No celular nada muda** (a classe só vale a
   partir de `md`).
2. **Se o essencial ainda não couber na tela, a caixa NÃO gruda**: rola junto com a página (`position: static` inline) em vez de ficar com
   `top` negativo. Os botões continuam alcançáveis rolando; nada rola por dentro da caixa.
3. O cálculo saiu do componente para `src/components/store/product/sticky-box-math.ts` (função pura `stickyTop` + `essentialFits`),
   com teste unitário.

Regra de ouro (testada): **o topo da caixa grudada nunca fica acima do fim do cabeçalho**. Essencial cabe → gruda logo abaixo do cabeçalho
(igual a hoje); cabe por pouco → desce só o necessário; não cabe → solta.

**Teclado (r218 M-2, mantido):** foco num item abaixo da tela (frete por CEP, dúvida, devolução), com o essencial cabendo, cola a caixa pelo fim da caixa
inteira para o item aparecer (aqui o topo pode sair da janela enquanto o foco estiver ali — comportamento deliberado e temporário). Com o essencial
não cabendo, a caixa está solta e o navegador rola a página até o item focado.

## 3. Consequência a saber (decisão do dono)

Em telas baixas (ex.: notebook 1366×768) com título comprido + retirada expressa, mesmo com 2 linhas o essencial pode não caber: nesses
casos a caixa **deixa de acompanhar a rolagem** (antes acompanhava, mas cortada). Se o dono preferir manter a caixa sempre fixa, o caminho
é encurtar o essencial (ex.: tirar a linha do "Código" da caixa, ou o selo ficar numa linha só) — pedido à parte.
O **nome inteiro** só aparece na tela em 2 linhas + `title`: se o dono quiser o nome completo visível em outro lugar da página, é outro ajuste.

## 4. Análise de impacto

- **Quem usa:** só a página do produto, a partir de 768 px (`md`). `StickyBox` só é usado em `product-view.tsx`.
- **O que NÃO toca:** `PurchasePanel`, botões, preço, estoque, carrinho, checkout, pagamento, banco, schema, integrações, segurança.
- **Risco de "botão sumir":** a caixa solta mantém os dois botões na página (alcançáveis ao rolar); grudada, o essencial inteiro já cabia na tela.
  Antes (corte) era pior: o topo era perdido, não os botões.
- **Risco de laço do `ResizeObserver`:** soltar/grudar muda `position`, não a altura da caixa nem do essencial → sem laço.
- **Cenários de falha pensados:** título gigante sem espaços (`overflow-wrap:anywhere` + clamp); nome vazio; cabeçalho não fixo
  (`headBottom` = 16); troca de pack/erro que aumenta a caixa (o observador recalcula); foco do teclado em item baixo (mantido);
  JS desligado (sem `top`: cai no `md:top-28` de antes); redimensionar a janela (recalcula no `resize`).

## 5. Plano de rollback

Reverter o commit do PR (3 arquivos de código: `sticky-box.tsx`, `sticky-box-math.ts`, `product-view.tsx`; o resto é teste e doc). Sem migration e sem dado
a desfazer: o comportamento volta ao de `06e5eabb` na hora do deploy. Rollback do deploy (imagem): voltar para a versão `06e5eabb`.

## 6. Testes

- **Unitário** `src/components/store/__tests__/sticky-box.test.ts`: reproduz o defeito (fórmula antiga → top negativo; a nova → não gruda), os limites
  (cabe / cabe por pouco / 1 px além), varredura de telas e cabeçalhos (topo nunca acima do cabeçalho), sem cabeçalho fixo, teclado baixo, e
  travas de código (sem a fórmula antiga; `position: static` inline; título `md:line-clamp-2` e `title`, sem clamp no celular).
- **E2E** `tests/e2e/caixa-fixa-produto.spec.ts` (**roda no CI**): 1366×768 e 1440×800 com o título do PCB-P29 (3 linhas) e o selo de retirada expressa
  injetados na tela (o banco de teste não tem esse produto); confere título em 2 linhas com o texto inteiro no DOM, o topo da caixa nunca acima do
  cabeçalho em 6 posições de rolagem, botões alcançáveis e inteiros; 1920×1080 (o essencial cabe) continua grudada logo abaixo do cabeçalho; 390 px sem mudança. Rodado no build ANTIGO ele falha 4 de 8 (`top` -108 px em 1366×768 e -76 px em 1440×800; título com 4 linhas); no novo passa 8/8 (provado localmente, com o Docker ligado só para isso).
  Medida local (produto de teste, 3 packs, título de 3 linhas + selo): cabeçalho 105 px; o essencial não cabe em 1366×768 nem em 1440×800 (a caixa solta), cabe em 1920×1080 (`top: 121px`). `comprar-agora.spec.ts` (R-212, tablet 1024×768) passou a aceitar a caixa solta.
- **Capturas** antes/depois (claro e escuro, computador e celular): `coordenacao/portfolio/2026-12-07-caixa-fixa/`.
