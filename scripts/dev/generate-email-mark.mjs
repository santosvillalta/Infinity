/**
 * Gera `public/email/infinity-mark.png`: o símbolo ∞ da marca (mesmo traço de `src/components/store/brand.tsx`) em PNG com
 * fundo transparente, 4× (160×100 para 40×25 px no e-mail). E-mail não mostra SVG nem `data:` no Gmail: a marca vai como
 * imagem pública do PRÓPRIO site. Só precisa rodar de novo se a marca mudar:  node scripts/dev/generate-email-mark.mjs
 */
import { chromium } from "@playwright/test";
import { mkdirSync } from "node:fs";

const out = "public/email/infinity-mark.png";
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 20" width="40" height="25">
<defs><linearGradient id="g" x1="0" x2="1" y1="0" y2="0"><stop offset="0" stop-color="#ff4a5a"/><stop offset="0.5" stop-color="#19c37d"/><stop offset="1" stop-color="#3b7bff"/></linearGradient></defs>
<path d="M16 10c-2.6-3.4-5.2-5.5-8-5.5a5.5 5.5 0 0 0 0 11c2.8 0 5.4-2.1 8-5.5Zm0 0c2.6 3.4 5.2 5.5 8 5.5a5.5 5.5 0 0 0 0-11c-2.8 0-5.4 2.1-8 5.5Z" fill="none" stroke="url(#g)" stroke-width="2.6" stroke-linecap="round"/></svg>`;

mkdirSync("public/email", { recursive: true });
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 40, height: 25 }, deviceScaleFactor: 4 });
  await page.setContent(`<!doctype html><html><body style="margin:0;background:transparent">${svg}</body></html>`);
  await page.screenshot({ path: out, omitBackground: true, clip: { x: 0, y: 0, width: 40, height: 25 } });
  console.log(`gerado: ${out}`);
} finally { await browser.close(); }
