/**
 * Folha de conferência da imagem do link (R-232): gera o cartão com fotos INVENTADAS (nenhum produto real) e mostra, ao lado, o que o
 * WhatsApp do celular exibe — o quadrado do meio reduzido a 110 px. Sem banco e sem rede.
 * Uso: `pnpm exec tsx --tsconfig tsconfig.json scripts/dev/share-card-shots.ts <pasta de saída>`
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import * as React from "react";
import sharp, { type OverlayOptions } from "sharp";
import { assertNotProduction } from "@/lib/runtime-guard";

(globalThis as { React?: unknown }).React = React;   // o JSX do cartão, fora do Next
const out = process.argv[2];
if (!out) throw new Error("diga a pasta de saída");
const uploads = mkdtempSync(path.join(tmpdir(), "cartao-"));
process.env.UPLOAD_DIR = uploads;

const art = (w: number, h: number, body: string) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="${w}" height="${h}" fill="#fff"/>${body}</svg>`);
const PHOTOS: Record<string, Buffer> = {
  cabo: art(800, 800, `<path d="M170 560 C200 200 640 180 620 420 S300 620 330 380" fill="none" stroke="#c0182b" stroke-width="34"/><path d="M190 600 C260 260 660 240 650 460 S340 660 370 430" fill="none" stroke="#17171c" stroke-width="34"/><rect x="140" y="560" width="110" height="80" fill="#d9d4c8"/>`),
  fonte: art(800, 800, `<rect x="180" y="230" width="440" height="340" rx="18" fill="#b9bec6"/><rect x="220" y="270" width="260" height="60" fill="#eef0f3"/>${Array.from({ length: 24 }, (_, i) => `<rect x="${220 + (i % 8) * 46}" y="${380 + Math.floor(i / 8) * 56}" width="30" height="34" rx="6" fill="#6b7280"/>`).join("")}`),
  modulo: art(800, 800, `<rect x="160" y="160" width="480" height="480" rx="14" fill="#14532d"/>${Array.from({ length: 64 }, (_, i) => `<circle cx="${210 + (i % 8) * 54}" cy="${210 + Math.floor(i / 8) * 54}" r="17" fill="${["#ef4444", "#22c55e", "#3b82f6"][i % 3]}"/>`).join("")}`),
  placa: art(800, 800, `<rect x="140" y="260" width="520" height="280" rx="12" fill="#1d4ed8"/><rect x="330" y="340" width="130" height="120" fill="#17171c"/>${Array.from({ length: 18 }, (_, i) => `<rect x="${165 + i * 27}" y="505" width="14" height="60" fill="#d4a017"/>`).join("")}`),
  fita: art(800, 800, `<circle cx="400" cy="420" r="230" fill="none" stroke="#9ca3af" stroke-width="110"/><circle cx="400" cy="420" r="285" fill="none" stroke="#9d174d" stroke-width="20"/><rect x="330" y="120" width="190" height="90" fill="#17171c"/>`),
  lampada: art(800, 800, `<circle cx="400" cy="340" r="170" fill="#fbbf24"/><rect x="320" y="500" width="160" height="150" rx="14" fill="#374151"/>`),
  larga: art(1400, 500, `<rect x="120" y="190" width="1160" height="120" rx="30" fill="#0f766e"/><rect x="180" y="220" width="200" height="60" fill="#fde68a"/>`),
  alta: art(500, 1400, `<rect x="190" y="120" width="120" height="1160" rx="30" fill="#7c2d12"/><rect x="220" y="180" width="60" height="200" fill="#fde68a"/>`),
};
const CASES: [string, (string | null)[]][] = [
  ["1 produto", ["cabo"]], ["2 produtos", ["cabo", "fonte"]], ["3 produtos", ["cabo", "fonte", "modulo"]], ["4 produtos", ["cabo", "fonte", "modulo", "placa"]],
  ["5 produtos", ["cabo", "fonte", "modulo", "placa", "fita"]], ["12 produtos", ["cabo", "fonte", "modulo", "placa", "fita", "lampada", "cabo", "fonte", "modulo", "placa", "fita", "lampada"]],
  ["foto larga e alta", ["larga", "alta"]], ["4 produtos, 1 sem foto", ["cabo", null, "modulo", "placa"]],
];

async function main() {
  assertNotProduction("scripts/dev/share-card-shots.ts");   // guarda padrão dos scripts de demo (tests/db/ops.test.ts)
  const card = await import("@/modules/shared-cart/share-card");
  mkdirSync(path.join(uploads, "products", "exemplo"), { recursive: true });
  for (const [k, svg] of Object.entries(PHOTOS)) writeFileSync(path.join(uploads, "products", "exemplo", `${k}.png`), await sharp(svg).png().toBuffer());
  mkdirSync(out, { recursive: true });
  const items = (keys: (string | null)[]) => keys.map((k, i) => ({ name: `Produto de exemplo número ${i + 1} com nome comprido`, amount: `${i + 1} unidades`, imageUrl: k ? `/uploads/products/exemplo/${k}.png` : null }));
  const cards: [string, Buffer][] = [];
  for (const [label, keys] of CASES) cards.push([label, (await card.renderPhotoCard(items(keys)))!]);
  cards.push(["reserva: só nomes", await card.renderNamesCard(items([null, null, null, null, null]))]);
  cards.push(["reserva: imagem fixa", await card.renderReserveArt()]);

  const ROW = 345;
  const layers: OverlayOptions[] = [];
  for (const [n, [label, jpeg]] of cards.entries()) {
    const square = await sharp(jpeg).extract({ left: 285, top: 0, width: 630, height: 630 }).toBuffer();
    const top = n * ROW + 30;
    layers.push({ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="900" height="26"><text x="0" y="19" font-family="sans-serif" font-size="18" fill="#111">${label} (${Math.round(jpeg.length / 1024)} KB)</text></svg>`), left: 20, top: top - 27 });
    layers.push({ input: await sharp(jpeg).resize(600, 315).toBuffer(), left: 20, top });
    layers.push({ input: await sharp(square).resize(220, 220).toBuffer(), left: 650, top });
    layers.push({ input: await sharp(square).resize(110, 110).toBuffer(), left: 900, top });
  }
  await sharp({ create: { width: 1040, height: cards.length * ROW + 10, channels: 3, background: "#f4f4f1" } }).composite(layers).png().toFile(path.join(out, "folha.png"));
  for (const [n, [, jpeg]] of cards.entries()) writeFileSync(path.join(out, `cartao-${String(n + 1).padStart(2, "0")}.jpg`), jpeg);
  console.log("tamanhos (KB):", cards.map(([, j]) => Math.round(j.length / 1024)).join(" "));
}
main().finally(() => rmSync(uploads, { recursive: true, force: true }));
