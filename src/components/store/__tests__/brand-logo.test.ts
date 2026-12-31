/**
 * Identidade visual (docs/03-funcionalidades/IDENTIDADE_VISUAL.md): a loja desenha o MESMO vetor do logo oficial do dono. Guarda:
 * cada variação existe em `public/brand/` nos dois fundos; o neutro (tinta/cinza) é o único que muda entre claro e escuro; o
 * componente tem nome acessível "Infinity Technology" e a tinta vem do tema (variável CSS), com as 3 cores da marca fixas.
 */
import { existsSync, readFileSync } from "node:fs";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { BRAND_COLORS, BRAND_VARIANTS, type BrandVariantName } from "../brand-data";

const read = (p: string) => readFileSync(p, "utf8").replace(/\r\n/g, "\n");
const VARIANTS = Object.keys(BRAND_VARIANTS) as BrandVariantName[];
const FILE: Record<BrandVariantName, string> = { horizontal: "horizontal", compacta: "compacta", empilhado: "empilhado", nome: "nome", simbolo: "simbolo" };

describe("logo oficial: arquivos em public/brand", () => {
  it.each(VARIANTS)("%s existe para fundo claro e escuro, com nome acessível", (v) => {
    for (const suf of ["claro", "escuro"]) {
      const f = `public/brand/infinity-${FILE[v]}-${suf}.svg`;
      expect(existsSync(f), f).toBe(true);
      const svg = read(f);
      expect(svg).toContain('aria-label="Infinity Technology"');
      expect(svg).toContain("<title>Infinity Technology</title>");
      for (const c of Object.values(BRAND_COLORS)) expect(svg.toUpperCase(), `${f} ${c}`).toContain(c);
    }
  });
  it("só o neutro muda entre claro e escuro: tinta #0B1220 → branco, cinza #5B6475 → cinza-claro", () => {
    const claro = read("public/brand/infinity-horizontal-claro.svg"), escuro = read("public/brand/infinity-horizontal-escuro.svg");
    expect(claro).toContain("#0B1220"); expect(claro).toContain("#5B6475"); expect(claro).not.toContain("#FFFFFF");
    expect(escuro).not.toContain("#0B1220"); expect(escuro).not.toContain("#5B6475"); expect(escuro).toContain("#FFFFFF");
  });
  it("ícones, imagem de compartilhamento e selo do e-mail são PNG de verdade, nos tamanhos pedidos", () => {
    const png = (f: string) => { const b = readFileSync(f); expect(b.subarray(1, 4).toString(), f).toBe("PNG"); return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) }; };
    expect(png("public/brand/icon-192.png")).toEqual({ w: 192, h: 192 });
    expect(png("public/brand/icon-512.png")).toEqual({ w: 512, h: 512 });
    expect(png("public/brand/og-infinity.png")).toEqual({ w: 1200, h: 630 });
    expect(png("src/app/apple-icon.png")).toEqual({ w: 180, h: 180 });
    expect(png("src/app/icon.png")).toEqual({ w: 192, h: 192 });
    expect(png("public/email/infinity-mark.png")).toEqual({ w: 80, h: 50 });    // 2x do 40×25 do e-mail
  });
  it("favicon.ico é um .ico de verdade com 16, 32 e 48 px", () => {
    const b = readFileSync("src/app/favicon.ico");
    expect([b.readUInt16LE(0), b.readUInt16LE(2), b.readUInt16LE(4)]).toEqual([0, 1, 3]);
    expect([0, 1, 2].map((i) => b[6 + i * 16])).toEqual([16, 32, 48]);
  });
});

describe("componente BrandLogo", () => {
  it.each(VARIANTS)("%s: svg com role=img e nome acessível; tinta do tema, cores da marca fixas", async (v) => {
    (globalThis as { React?: unknown }).React = React;   // o Vitest compila o JSX no modo clássico; o Next usa o automático
    const { BrandLogo } = await import("../brand");
    const html = renderToStaticMarkup(React.createElement(BrandLogo, { variant: v }));
    expect(html).toContain('role="img"');
    expect(html).toContain('aria-label="Infinity LED"');          // nome da loja (config/store.ts), não mais "Infinity Technology" (Merchant, 18/11/2026)
    expect(html).not.toContain("Infinity Technology");
    expect(renderToStaticMarkup(React.createElement(BrandLogo, { variant: v, label: "Loja X" }))).toContain('aria-label="Loja X"');   // o rodapé passa o nome configurado no painel
    expect(html).toContain(`viewBox="${BRAND_VARIANTS[v].viewBox}"`);
    expect(html).toMatch(/var\(--brand-ink, #0b1220\)/);
    if (v === "compacta" || v === "horizontal") for (const c of Object.values(BRAND_COLORS)) expect(html.toUpperCase()).toContain(c);
  });
  it("o tema define a tinta: escura no claro, branca no escuro (com contraste ≥ 4,5:1 do cinza sobre o fundo da loja)", () => {
    const css = read("src/app/globals.css");
    expect(css).toMatch(/:root \{ --brand-ink: #0b1220; --brand-tech: #5b6475; \}/);
    expect(css).toMatch(/prefers-color-scheme: dark\) \{ :root \{ --brand-ink: #ffffff; --brand-tech: #a9b2c3; \} \}/);
    const lum = (hex: string) => { const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
    const ratio = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
    expect(ratio("#5b6475", "#f6f6f3")).toBeGreaterThanOrEqual(4.5);   // technology no claro (fundo da loja)
    expect(ratio("#a9b2c3", "#0f1013")).toBeGreaterThanOrEqual(4.5);   // technology no escuro
    expect(ratio("#0b1220", "#f6f6f3")).toBeGreaterThanOrEqual(7);
    expect(ratio("#ffffff", "#0f1013")).toBeGreaterThanOrEqual(7);
  });
  it("topo, rodapé, 404 e entrada do painel usam o logo novo; o símbolo antigo (gradiente) saiu", () => {
    for (const f of ["src/components/store/site-header.tsx", "src/app/(storefront)/layout.tsx", "src/app/not-found.tsx", "src/components/admin/login-shell.tsx", "src/components/admin/shell.tsx"])
      expect(read(f), f).toContain("<BrandLogo");
    expect(read("src/components/store/brand.tsx")).not.toMatch(/linearGradient|BrandMark|BrandName/);
  });
});

describe("cores de interface (verde da marca só na logo)", () => {
  const css = read("src/app/globals.css");
  const lum = (hex: string) => { const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
  const ratio = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  it("--st-g-ui: ≥ 3:1 (elemento gráfico) e ✓ branco ≥ 4,5:1 no claro; ≥ 3:1 no escuro; o verde vivo não serve (1,75:1)", () => {
    expect(css).toMatch(/--st-g-ui: #0f7a4f;/); expect(css).toMatch(/--st-g-ui: #1fe07a;/);
    expect(ratio("#0f7a4f", "#ffffff")).toBeGreaterThanOrEqual(4.5); expect(ratio("#0f7a4f", "#f6f6f3")).toBeGreaterThanOrEqual(3);
    expect(ratio("#1fe07a", "#16171b")).toBeGreaterThanOrEqual(3);
    expect(ratio("#1fe07a", "#ffffff")).toBeLessThan(3);
  });
  it("nenhum indicador de interface usa o verde vivo (--st-g) direto: etapas, ✓, ponto \"Disponível\", ícones de sucesso", () => {
    for (const f of ["src/components/store/account/order-ui.tsx", "src/components/store/checkout/checkout-flow.tsx", "src/components/store/guided-form.tsx", "src/components/store/maintenance/maintenance-wizard.tsx",
      "src/components/store/product/purchase-panel.tsx", "src/components/store/product-tile.tsx", "src/components/store/quote/quote-request-wizard.tsx", "src/app/(storefront)/carrinho/page.tsx"])
      expect(read(f), f).not.toMatch(/var\(--st-g\)/);
  });
  it("e-mails na paleta da marca (as cores vêm de config/brand-visual.ts; o HTML é fixado pela foto dourada dos e-mails)", () => {
    const src = read("src/modules/notifications/email-layout.ts");
    expect(src).toContain("r: brandColors.r.toLowerCase(), g: brandColors.g.toLowerCase(), b: brandColors.b.toLowerCase()");
    expect(src).not.toMatch(/#ff3355|#1fe07a|#2d6bff/i);
  });
});
