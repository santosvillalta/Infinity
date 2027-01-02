/**
 * Gera TODOS os arquivos da marca a partir do SVG oficial do dono (`scripts/dev/brand-source/infinity-horizontal-fundo-claro.svg`):
 *   - public/brand/infinity-<horizontal|compacta|empilhado|nome|simbolo>-<claro|escuro>.svg e infinity-nome-<claro|escuro>.png
 *   - public/brand/icon-192.png, icon-512.png, favicon-32.png, og-infinity.png (1200×630)
 *   - src/app/favicon.ico (16/32/48), src/app/icon.png (192), src/app/apple-icon.png (180)
 *   - public/email/infinity-mark.png (80×50 = 2× de 40×25: selo escuro com o ∞, legível no e-mail claro e no escuro)
 *   - src/components/store/brand-data.ts (os mesmos números que o componente `BrandLogo` desenha)
 * A marca NÃO é redesenhada: só se recompõem os grupos do oficial e se troca o neutro (tinta/cinza) no fundo escuro.
 * Só precisa rodar de novo se a marca mudar:  pnpm exec tsx scripts/dev/generate-brand-assets.mjs
 * (as cores e as tintas vêm de `config/brand-visual.ts`; o `tsx` deixa o gerador importar esse arquivo TypeScript.
 * Usa o Chromium do Playwright, o mesmo do E2E; nenhuma dependência nova.)
 * Opções: `--out <pasta>` escreve numa pasta (sem tocar o projeto); `--only=text` gera só o que é texto (SVG e `brand-data.ts`), sem abrir navegador.
 * `config/__tests__/brand-generator.test.ts` roda `--out <pasta temporária> --only=text` e compara com os arquivos do projeto.
 */
import { chromium } from "@playwright/test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { brandColors, brandTones } from "../../config/brand-visual.ts";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const args = process.argv.slice(2);
const outArg = args.indexOf("--out");
if (outArg >= 0 && (!args[outArg + 1] || args[outArg + 1].startsWith("--"))) {   // sem pasta, escreveria na pasta de quem rodou (ou numa chamada "--only=text")
  console.error("--out precisa de uma pasta (ex.: --out ./saida). Nada foi escrito.");
  process.exit(2);
}
const DEST = outArg >= 0 ? resolve(args[outArg + 1] ?? "") : ROOT;   // onde escrever (a fonte do SVG oficial é sempre a do projeto)
const ONLY_TEXT = args.includes("--only=text");
const OUT = join(DEST, "public", "brand");
mkdirSync(OUT, { recursive: true }); mkdirSync(join(DEST, "public", "email"), { recursive: true }); mkdirSync(join(DEST, "src/components/store"), { recursive: true }); mkdirSync(join(DEST, "src/app"), { recursive: true });
const src = readFileSync(join(ROOT, "scripts/dev/brand-source/infinity-horizontal-fundo-claro.svg"), "utf8");

const COLORS = { ...brandColors };
const TONES = { light: { ...brandTones.light }, dark: { ...brandTones.dark } };
// cor do SVG oficial → chave do vetor (o oficial usa as mesmas cores e a tinta do fundo claro)
const TOKEN = { [COLORS.r]: "r", [COLORS.g]: "g", [COLORS.b]: "b", [TONES.light.ink]: "ink", [TONES.light.tech]: "tech" };
const round = (d) => d.replace(/-?\d+\.\d+/g, (n) => String(Math.round(parseFloat(n) * 1000) / 1000));

// ---- partes do oficial: grupo 0 = símbolo (3 contornos coloridos + 1 de tinta), 1 = "infinity", 2 = "technology"
const groups = [...src.matchAll(/<g transform="([^"]+)">([\s\S]*?)<\/g>/g)];
const symbolEls = [...groups[0][2].matchAll(/<path ([^>]*?)\/>/g)].map((m) => {
  const a = m[1];
  return { t: /transform="translate\(([^)]+)\)"/.exec(a)?.[1], d: round(/(?:^| )d="([^"]+)"/.exec(a)[1]), c: TOKEN[/stroke="(#[0-9A-F]+)"/.exec(a)[1]], w: Number(/stroke-width="([\d.]+)"/.exec(a)[1]) };
});
const fillEls = (inner) => [...inner.matchAll(/<path fill="(#[0-9A-F]+)" d="([^"]+)"\/>/g)].map((m) => {
  // o oficial desenha a letra inteira em cor e a letra em tinta POR CIMA; aqui a cor fica só com o pingo (2º contorno): sem franja colorida na borda
  const c = TOKEN[m[1]]; const d = ["r", "g", "b"].includes(c) ? m[2].slice(m[2].indexOf("Z") + 1) : m[2];
  return { d: round(d), c };
});
const PARTS = { symbol: symbolEls, word: fillEls(groups[1][2]), tech: fillEls(groups[2][2]) };

// ---- composições (coordenadas medidas no oficial: símbolo ±72×±24,25; "infinity" x 1–151,25, y −34…+9,75; "technology" x 0–71,25)
const VARIANTS = {
  horizontal: { viewBox: "14 8 330 68", placed: [["symbol", 90, 42.32, 0.53571], ["word", 188.86, 45.84], ["tech", 189.83, 70.14]] },
  compacta: { viewBox: "14 14 330 57", placed: [["symbol", 90, 42.32, 0.53571], ["word", 188.86, 54.3]] },
  empilhado: { viewBox: "20 0 160 126", placed: [["symbol", 100, 28, 0.53571], ["word", 23.9, 96], ["tech", 64.4, 120.3]] },
  nome: { viewBox: "186 10 158 65", placed: [["word", 188.86, 45.84], ["tech", 189.83, 70.14]] },
  simbolo: { viewBox: "4 2 152 56", placed: [["symbol", 80, 30, 0.53571]] },
};

const col = (c, tone) => COLORS[c] ?? TONES[tone][c];
function partSvg(part, tone) {
  if (part === "symbol") return PARTS.symbol.map((e) => `<path${e.t ? ` transform="translate(${e.t})"` : ""} d="${e.d}" fill="none" stroke="${col(e.c, tone)}" stroke-width="${e.w}" stroke-linecap="round"/>`).join("");
  return PARTS[part].map((e) => `<path fill="${col(e.c, tone)}" d="${e.d}"/>`).join("");
}
function variantSvg(name, tone, size) {
  const v = VARIANTS[name];
  const [, , w, h] = v.viewBox.split(" ").map(Number);
  const dim = size ?? `width="${Math.round(w * 4)}" height="${Math.round(h * 4)}"`;
  const body = v.placed.map(([p, x, y, s]) => `<g transform="translate(${x} ${y})${s ? ` scale(${s})` : ""}">${partSvg(p, tone)}</g>`).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" ${dim} viewBox="${v.viewBox}" role="img" aria-label="Infinity Technology"><title>Infinity Technology</title>${body}</svg>`;
}

// ---- rasterização com o Chromium: caixa W×H (fundo/raio opcionais) com o logo centralizado na largura `logoW`
const browser = ONLY_TEXT ? null : await chromium.launch();
async function raster({ w, h, scale = 1, bg = "transparent", radius = 0, logo, logoW }) {
  const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: scale });
  const inner = logo ? variantSvg(logo.name, logo.tone, `width="${logoW}"`) : "";
  await page.setContent(`<!doctype html><html><body style="margin:0;background:transparent"><div style="width:${w}px;height:${h}px;background:${bg};border-radius:${radius}px;display:flex;align-items:center;justify-content:center;overflow:hidden">${inner}</div></body></html>`);
  const png = await page.screenshot({ omitBackground: true, clip: { x: 0, y: 0, width: w, height: h } });
  await page.close();
  return png;
}
const put = (file, data) => writeFileSync(file, data);

try {
  // 1) SVGs
  for (const k of Object.keys(VARIANTS)) for (const [tone, suf] of [["light", "claro"], ["dark", "escuro"]]) put(join(OUT, `infinity-${k}-${suf}.svg`), variantSvg(k, tone));

  // 2) dados do componente
  put(join(DEST, "src/components/store/brand-data.ts"), `/** GERADO por scripts/dev/generate-brand-assets.mjs a partir do SVG oficial da marca (scripts/dev/brand-source). Não editar à mão: rode o gerador. */
export type BrandTone = "r" | "g" | "b" | "ink" | "tech";
export type BrandPath = { d: string; c: BrandTone; t?: string; w?: number };
export const BRAND_COLORS = ${JSON.stringify(COLORS)} as const;
export const BRAND_PARTS: Record<"symbol" | "word" | "tech", BrandPath[]> = ${JSON.stringify(PARTS)};
export type BrandVariantName = ${Object.keys(VARIANTS).map((k) => `"${k}"`).join(" | ")};
export const BRAND_VARIANTS: Record<BrandVariantName, { viewBox: string; placed: [part: "symbol" | "word" | "tech", x: number, y: number, scale?: number][] }> = ${JSON.stringify(VARIANTS)};
`);

  if (ONLY_TEXT) { console.log("marca (só texto) gerada em " + DEST); process.exit(0); }
  // 3) ícones: fundo escuro + símbolo na versão escura
  const sym = { name: "simbolo", tone: "dark" };
  const icon = (size, { radius = 0.22, fill = 0.8 } = {}) => raster({ w: size, h: size, bg: TONES.light.ink, radius: Math.round(size * radius), logo: sym, logoW: Math.round(size * fill) });
  const imgs = [[16, await icon(16, { fill: 0.9, radius: 0.2 })], [32, await icon(32, { fill: 0.88, radius: 0.2 })], [48, await icon(48, { fill: 0.86 })]];
  const head = Buffer.alloc(6); head.writeUInt16LE(1, 2); head.writeUInt16LE(imgs.length, 4);   // .ico com PNGs embutidos
  let off = 6 + imgs.length * 16; const dirs = [];
  for (const [s, b] of imgs) { const d = Buffer.alloc(16); d[0] = s; d[1] = s; d.writeUInt16LE(1, 4); d.writeUInt16LE(32, 6); d.writeUInt32LE(b.length, 8); d.writeUInt32LE(off, 12); off += b.length; dirs.push(d); }
  put(join(DEST, "src/app/favicon.ico"), Buffer.concat([head, ...dirs, ...imgs.map(([, b]) => b)]));
  put(join(DEST, "src/app/icon.png"), await icon(192));
  put(join(DEST, "src/app/apple-icon.png"), await icon(180, { radius: 0, fill: 0.74 }));        // o iOS arredonda sozinho
  put(join(OUT, "icon-192.png"), await icon(192, { radius: 0, fill: 0.62 }));                    // zona segura de ícone "maskable"
  put(join(OUT, "icon-512.png"), await icon(512, { radius: 0, fill: 0.62 }));
  put(join(OUT, "favicon-32.png"), imgs[1][1]);

  // 4) selo do e-mail (40×25 a 2×)
  put(join(DEST, "public/email/infinity-mark.png"), await raster({ w: 40, h: 25, scale: 2, bg: TONES.light.ink, radius: 6, logo: sym, logoW: 34 }));

  // 5) imagem de compartilhamento
  put(join(OUT, "og-infinity.png"), await raster({ w: 1200, h: 630, bg: TONES.light.ink, logo: { name: "horizontal", tone: "dark" }, logoW: 760 }));

  // 6) "só o nome" em PNG (assinatura de e-mail, NF): 632×260
  for (const [tone, suf] of [["light", "claro"], ["dark", "escuro"]]) put(join(OUT, `infinity-nome-${suf}.png`), await raster({ w: 158, h: 65, scale: 4, logo: { name: "nome", tone }, logoW: 158 }));
  console.log("marca gerada em public/brand, public/email, src/app e src/components/store/brand-data.ts");
} finally { await browser?.close(); }
