/**
 * Fotografa cada e-mail da caixa de saída de teste (`/dev/caixa-de-saida/<id>`) em computador e celular, claro e escuro.
 *   node scripts/dev/email-screenshots.mjs <indice.json> <url-base-do-servidor> <pasta-de-saida> [nome-da-subpasta]
 * Saída: <pasta>/<NN-nome>/<subpasta, padrão "depois">/{computador,celular}-{claro,escuro}.png e texto.txt (versão texto).
 * `<indice.json>` vem de `scripts/dev/email-previews.ts`. Só desenvolvimento/prévia (o servidor precisa de EMAIL_TRANSPORT=outbox).
 */
import { chromium } from "@playwright/test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const [indexFile, base, outDir, sub = "depois"] = process.argv.slice(2);
if (!indexFile || !base || !outDir) { console.error("uso: node scripts/dev/email-screenshots.mjs <indice.json> <url-base> <pasta-de-saida> [subpasta]"); process.exit(1); }
const index = JSON.parse(readFileSync(indexFile, "utf8"));
const devices = [
  { name: "computador", viewport: { width: 900, height: 900 }, deviceScaleFactor: 1 },
  { name: "celular", viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
];
const schemes = [{ name: "claro", scheme: "light" }, { name: "escuro", scheme: "dark" }];

const browser = await chromium.launch();
try {
  for (const d of devices) for (const s of schemes) {
    const ctx = await browser.newContext({ viewport: d.viewport, deviceScaleFactor: d.deviceScaleFactor, isMobile: d.isMobile, hasTouch: d.hasTouch, colorScheme: s.scheme });
    const page = await ctx.newPage();
    page.setDefaultTimeout(120_000);                 // o servidor de desenvolvimento compila a rota no 1º acesso (e divide a máquina com os testes)
    for (const e of index) {
      const dir = path.join(outDir, e.name, sub);
      mkdirSync(dir, { recursive: true });
      if (e.text) writeFileSync(path.join(dir, "texto.txt"), `Assunto: ${e.subject}

${e.text}
`);      // versão texto, como ela vai
      const res = await page.goto(`${base.replace(/\/$/, "")}/dev/caixa-de-saida/${e.id}`, { waitUntil: "load" });
      if (!res || res.status() !== 200) throw new Error(`${e.name}: HTTP ${res?.status()}`);
      await page.evaluate(() => Promise.all([...document.images].map((i) => (i.complete ? null : new Promise((r) => { i.onload = r; i.onerror = r; })))));
      await page.screenshot({ path: path.join(dir, `${d.name}-${s.name}.png`), fullPage: true });
    }
    await ctx.close();
  }
  console.log(`${index.length} e-mails × ${devices.length} aparelhos × ${schemes.length} temas em ${outDir}`);
} finally { await browser.close(); }
