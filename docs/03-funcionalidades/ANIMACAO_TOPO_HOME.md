# Animação do topo da página inicial — "três cores se encaixam" (R-239)

Só decoração: nada da página depende dela. Código em `src/components/store/hero-logo/`.

## O que aparece (computador e tablet, a partir de 768 px)

1. O vermelho, o verde e o azul chegam separados e se encaixam no ∞ da marca (cerca de 3 s).
2. O ∞ fica montado, com o mesmo desenho e as mesmas cores do SVG oficial (`BRAND_PARTS.symbol`).
3. A cada 9 s as cores se abrem um pouco e voltam; um reflexo passa de leve. Com o mouse em cima, a figura inclina.

Regra do dono (28/12/2026): o símbolo do infinito fica sempre na tela.

No celular (< 768 px) a arte não aparece e o desenho não é baixado (`HERO_ART_ON_PHONE = false`, decisão de 19/11/2026).

## Proteções

- Botão "Pausar animação" / "Retomar animação"; em pausa o ∞ fica montado e parado.
- "Reduzir movimento": logo montada e parada, sem botão e sem quadros agendados.
- Para fora da tela e com a aba escondida; em repouso não redesenha.
- O desenho é baixado só quando o navegador fica ocioso; se o download falhar, fica a logo parada.
- Sem biblioteca nova, sem consulta nova, sem mudança em textos, título, JSON-LD, sitemap ou feed.

## Testes

`src/components/store/__tests__/hero-logo-light.test.ts`: desenho oficial em repouso, ∞ inteiro e com folga para o brilho em qualquer
instante (inclusive com o mouse inclinando), pausa, "reduzir movimento", parar fora da tela, celular e limpeza ao desmontar.

## Desfazer

Reverter o PR (`git revert` do merge) e instalar de novo pelo caminho de sempre. Não há migration, dado, variável de ambiente nem
configuração nova: a animação anterior volta inteira.
