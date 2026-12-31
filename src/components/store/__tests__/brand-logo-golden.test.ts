/**
 * Foto do HTML do componente `BrandLogo` (marca, passo 7), tirada na `main` antes de a tinta reserva vir de `config/brand-visual.ts`:
 * o SVG em linha de cada variação, do jeito que sai no servidor, vira um hash. `BRAND_LOGO_UPDATE=1` regrava (só se a logo mudar DE PROPÓSITO).
 */
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { BrandLogo } from "../brand";
import { BRAND_VARIANTS, type BrandVariantName } from "../brand-data";

const FILE = path.join(__dirname, "brand-logo-golden.json");
const html = (variant: BrandVariantName, className?: string, label?: string) => renderToStaticMarkup(createElement(BrandLogo, { variant, className, label }));

function now() {
  const out: Record<string, string> = {};
  for (const v of Object.keys(BRAND_VARIANTS) as BrandVariantName[]) {
    const h = html(v);
    out[v] = `${h.length}:${createHash("sha256").update(h).digest("hex")}`;
  }
  out["simbolo-com-classe-e-rotulo"] = createHash("sha256").update(html("simbolo", "h-auto w-1/2", "")).digest("hex");
  return out;
}

describe("BrandLogo (foto da main)", () => {
  it("o HTML de cada variação é igual à foto guardada", () => {
    const cur = now();
    if (process.env.BRAND_LOGO_UPDATE) { writeFileSync(FILE, JSON.stringify(cur, null, 1) + "\n"); return; }
    expect(cur).toEqual(JSON.parse(readFileSync(FILE, "utf8")));
  });
  it("a foto tem conteúdo: as cores da marca e a tinta reserva aparecem no HTML", () => {
    const h = html("compacta").toLowerCase();
    for (const c of ["#ff3355", "#1fe07a", "#2d6bff", "var(--brand-ink, #0b1220)"]) expect(h, c).toContain(c);
  });
});
