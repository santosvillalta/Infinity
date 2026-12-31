/**
 * Cores e tintas da marca num lugar só (Etapa 1 da marca, passo 7). São os valores da logo oficial de hoje, letra por letra:
 * mudar a marca é editar aqui, trocar o SVG oficial (`scripts/dev/brand-source/`) e rodar o gerador (`docs/03-funcionalidades/IDENTIDADE_VISUAL.md`).
 * Puro (sem importar nada): serve ao navegador, ao servidor e ao gerador de imagens (`pnpm exec tsx scripts/dev/generate-brand-assets.mjs`).
 *
 * Quem lê daqui: o gerador de imagens, o layout dos e-mails, a animação da página inicial e a tinta reserva do componente `BrandLogo`.
 * O CSS (`src/app/globals.css`) não lê TypeScript: repete os mesmos valores e `config/__tests__/brand-visual-parity.test.ts` falha se divergirem.
 * Os arquivos de imagem ficam em `public/` (caminhos em `config/store.ts › storeBrandFiles` e abaixo).
 */

/** As três cores da marca (a linha RGB, o contorno do símbolo e os pingos). Maiúsculas, como no SVG oficial. */
export const brandColors = { r: "#FF3355", g: "#1FE07A", b: "#2D6BFF" } as const;

/** Tinta do nome ("infinity") e cinza do "technology": uma para fundo claro e outra para fundo escuro. */
export const brandTones = {
  light: { ink: "#0B1220", tech: "#5B6475" },
  dark: { ink: "#FFFFFF", tech: "#A9B2C3" },
} as const;

/** Caminhos (a partir do site) de arquivos de marca que não vêm de `storeBrandFiles`. O do selo do e-mail NÃO muda: o Nginx libera só `/email/*.png` e o teste R-112 o confere. */
export const brandVisualFiles = {
  /** selo do e-mail (80×50, gerado) */ emailMark: "/email/infinity-mark.png",
  /** logo quadrada do Google (JSON-LD Organization quando o painel não define outra) */ organizationLogo: "/brand/icon-512.png",
} as const;

/** "#2D6BFF" → "45,107,255" (para `rgba(…)` do canvas e do CSS). */
export function rgbTriplet(hex: string): string {
  const n = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!n) throw new Error(`cor inválida: ${hex}`);
  const v = parseInt(n[1]!, 16);
  return `${(v >> 16) & 255},${(v >> 8) & 255},${v & 255}`;
}
