# Home no celular: a vitrine de produtos vem primeiro (Arquiteto 42)

> [Índice da documentação](../README.md) › **Funcionalidades**

Pedido do dono, 19/11/2026: "a maioria das visualizações no meu site são feitas pelo celular [...] pelo menos no celular a loja tem que abrir
primeiro o catálogo de produtos, o foco tem que ser os produtos". Decisões do dono (19/11, "sim aos 4"): Opção A (vitrine no topo, só no
celular, mesma página); Retirada expressa desce para depois dos produtos; 12 produtos no celular + "Ver todos"; botão "Ver produto" no
cartão (o "Adicionar ao carrinho" no cartão fica para depois, com revisão financeira). **Só interface**: sem migration, sem risco novo,
sem tocar em carrinho, checkout, pagamento, estoque, preço nem dado de produto. Rollback = reverter o PR.

## Medição antes (site no ar, celular 390×844, 19/11/2026)
Página inicial com 7.167 px; o 1º produto começava a **2.122 px** (3ª tela): hero 722 px + Retirada 566 px + categorias 480 px antes da
vitrine. Cartão sem botão; nome cortado em 2 linhas; cabeçalho fixo de 123 px (+ faixa amarela 53 px). Capturas e métricas:
`coordenacao\portfolio\2026-11-19-celular-catalogo\antes\`.

## O que mudou (Checkpoint 1 — página inicial)
- **Celular (< 768 px):** H1 menor e texto de apoio em 2 linhas (por estilo: o texto continua no HTML); sem os botões grandes e sem os
  atalhos de busca no hero (corte único em **768 px** = `md`; r238 B1 alinhou o que antes era 640 px; a busca está no topo); sem a arte animada do topo (`HERO_ART_ON_PHONE = false`; `true` devolve a faixa
  baixa de 01/11); categorias viram **fichas** de 44 px numa fileira que rola de lado ("Todos os produtos" na frente, "Manutenção de
  painéis" no fim); o cabeçalho visual das seções Categorias/Produtos some (o `h2` fica só para leitor de tela).
- **Vitrine:** `storefrontHome.productsMobile = 12` (abaixo de `lg`) e `products = 8` (a partir de `lg`); `homeData()` busca 12 novidades.
  `tileVisibilityClass` (em `tile-model.ts`) esconde por estilo os excedentes; **todos os cartões vão no HTML** (mesmo HTML para todo aparelho).
- **Cartão (`product-tile.tsx`):** botão "Ver produto" de 44 px abaixo de `lg` (`aria-hidden`, só aparência; o cartão inteiro continua UM link);
  nome em até 3 linhas abaixo de `lg`. A partir de `lg` o cartão é o de sempre (faixa de hover).
- **Ordem:** Hero → Categorias → Produtos → **Retirada expressa** → Manutenção → Ajuda → Trabalhos → Confiança (a Retirada desceu no celular E
  no computador, para a ordem do teclado ser a da tela). A faixa amarela "Precisa hoje?" do layout continua em todas as páginas.
- **Corte:** o pedido do dono é "celular" = **< 768 px**. Hero compacto, arte do topo, botões/atalhos do hero e fichas de categoria usam todos `md:`/`max-md:`
  (e `PHONE_QUERY` da arte = 767 px). Já o cartão (botão "Ver produto", nome em 3 linhas) e a quantidade de produtos (12/8) seguem `lg` (1024 px), porque o
  cartão com hover só faz sentido a partir daí e o tablet não tem hover.
- **Computador (≥ 1024 px):** igual a antes (hero completo, 8 produtos), exceto a Retirada depois dos produtos.

## Resultado medido (ambiente local de teste, mesmo método)
1º produto a **381 px** (antes 2.122 px) em 390 e em 360; o 1º cartão com preço e botão cabe na 1ª tela. (O LCP de `next dev` foi descartado: não é comparável.)

### LCP em build de produção (r238 M2)
`next build` + `next start` local, 12 fotos reais de produto, celular 390×844, 4G lento (1,6 Mbps/150 ms) e CPU 4× mais lenta, 2 rodadas: **LCP 1,8 e 2,0 s**
(o elemento LCP continua sendo texto, não a foto). Antes (site no ar, 1 rodada, mesma emulação): 2,6 s. Ambientes diferentes — serve para dizer que o LCP
não piorou, não para medir ganho. **Mas o peso de imagem da 1ª tela sobe de ~0,4 MB para ~3 MB**: várias fotos reais são PNG de 1,5 a 2,8 MB, servidas inteiras.
Recomendação (fora deste PR): reduzir/gerar variantes WebP das fotos no upload. Números em `metricas-depois.json`. Capturas: `...\depois\`.

## Foto do 1º cartão (r238 M1)
O 1º e o 2º cartão da vitrine carregam a foto já (`priority`: `loading="eager"` + `fetchPriority="high"`; `storefrontHome.productsPriority = 2`); o resto
continua lazy. Não há `sizes`: a foto é servida inteira por `/uploads` (sem `srcset`/variantes), então `sizes` não teria efeito. **Achado:** várias fotos reais
são PNG de 1,5 a 2,8 MB (sem redução); gerar versões menores é trabalho de upload/imagem, fora deste PR — ver a seção de LCP abaixo.

## SEO e acessibilidade
Um só H1, o mesmo, sempre visível. Nenhum texto some só para o Google (HTML igual; muda estilo por largura). Sem redirecionar nem servir
conteúdo por aparelho. Alvos de toque ≥ 44 px nos itens novos; nada essencial depende de hover; JSON-LD, canonical, cookies/medição inalterados.

## Falhas consideradas
Catálogo com menos de 12 produtos (mostra os que existem); sem produto publicado (a seção some em produção, como antes); categoria sem produto
(fica de fora da fileira, como na grade); demonstração (só em desenvolvimento, continua marcada "Exemplo"); tema escuro (tokens já existentes);
Retirada desligada (nada aparece); JS desligado (tudo é HTML/CSS; a fileira de fichas rola por toque).

## Testes
`src/components/store/__tests__/home-celular-vitrine.test.ts` (limites 12/8, HTML completo, botão/clamp do cartão),
`hero-logo-light.test.ts` (arte some abaixo de 768 px), `home-ordem-secoes.test.ts` (ordem das seções na marcação, inclusive a Retirada depois dos produtos — o E2E roda com ela desligada), foto prioritária só nos 2 primeiros cartões, E2E `tests/e2e/home-celular-vitrine.spec.ts` (360/390: 1º produto na 1ª tela, botão ≥ 44 px,
fichas, Retirada depois dos produtos, ≤ 12 cartões; 1440: hero completo, ≤ 8, sem botão no cartão).

## Próximos checkpoints (com "sim" do dono)
2) catálogo `/c` no celular (fichas de categoria no topo, sem busca repetida, topo mais curto); 3) WhatsApp flutuante que não cobre o cartão,
cabeçalho que encolhe ao rolar e faixa de cookies mais curta — só combinado com a coordenação (cabeçalho/cookies de outros arquitetos).
