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
  atalhos de busca no hero (< 640 px; a busca está no topo); sem a arte animada do topo (`HERO_ART_ON_PHONE = false`; `true` devolve a faixa
  baixa de 01/11); categorias viram **fichas** de 44 px numa fileira que rola de lado ("Todos os produtos" na frente, "Manutenção de
  painéis" no fim); o cabeçalho visual das seções Categorias/Produtos some (o `h2` fica só para leitor de tela).
- **Vitrine:** `storefrontHome.productsMobile = 12` (abaixo de `lg`) e `products = 8` (a partir de `lg`); `homeData()` busca 12 novidades.
  `tileVisibilityClass` (em `tile-model.ts`) esconde por estilo os excedentes; **todos os cartões vão no HTML** (mesmo HTML para todo aparelho).
- **Cartão (`product-tile.tsx`):** botão "Ver produto" de 44 px abaixo de `lg` (`aria-hidden`, só aparência; o cartão inteiro continua UM link);
  nome em até 3 linhas abaixo de `lg`. A partir de `lg` o cartão é o de sempre (faixa de hover).
- **Ordem:** Hero → Categorias → Produtos → **Retirada expressa** → Manutenção → Ajuda → Trabalhos → Confiança (a Retirada desceu no celular E
  no computador, para a ordem do teclado ser a da tela). A faixa amarela "Precisa hoje?" do layout continua em todas as páginas.
- **Computador (≥ 1024 px):** igual a antes (hero completo, 8 produtos), exceto a Retirada depois dos produtos.

## Resultado medido (ambiente local de teste, mesmo método)
1º produto a **381 px** (antes 2.122 px) em 390 e em 360; o 1º cartão com preço e botão cabe na 1ª tela. (O LCP medido em `next dev` não é
comparável; medir em build de produção no checkpoint final.) Capturas: `...\depois\`.

## SEO e acessibilidade
Um só H1, o mesmo, sempre visível. Nenhum texto some só para o Google (HTML igual; muda estilo por largura). Sem redirecionar nem servir
conteúdo por aparelho. Alvos de toque ≥ 44 px nos itens novos; nada essencial depende de hover; JSON-LD, canonical, cookies/medição inalterados.

## Falhas consideradas
Catálogo com menos de 12 produtos (mostra os que existem); sem produto publicado (a seção some em produção, como antes); categoria sem produto
(fica de fora da fileira, como na grade); demonstração (só em desenvolvimento, continua marcada "Exemplo"); tema escuro (tokens já existentes);
Retirada desligada (nada aparece); JS desligado (tudo é HTML/CSS; a fileira de fichas rola por toque).

## Testes
`src/components/store/__tests__/home-celular-vitrine.test.ts` (limites 12/8, HTML completo, botão/clamp do cartão),
`hero-logo-light.test.ts` (arte some no celular), E2E `tests/e2e/home-celular-vitrine.spec.ts` (360/390: 1º produto na 1ª tela, botão ≥ 44 px,
fichas, Retirada depois dos produtos, ≤ 12 cartões; 1440: hero completo, ≤ 8, sem botão no cartão).

## Próximos checkpoints (com "sim" do dono)
2) catálogo `/c` no celular (fichas de categoria no topo, sem busca repetida, topo mais curto); 3) WhatsApp flutuante que não cobre o cartão,
cabeçalho que encolhe ao rolar e faixa de cookies mais curta — só combinado com a coordenação (cabeçalho/cookies de outros arquitetos).
