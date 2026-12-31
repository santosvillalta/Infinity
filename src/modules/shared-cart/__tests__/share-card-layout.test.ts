/**
 * Imagem do link no WhatsApp, desenho "B" (dono, 30/12): o celular corta o quadrado do meio (630×630) e reduz a ~110 px. Fotos inventadas.
 */
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => {
  const dir = `${process.env.TMPDIR ?? process.env.TEMP ?? "/tmp"}/cartao-teste-${process.pid}`;
  process.env.UPLOAD_DIR = dir;
  return { dir };
});
const card = await import("../share-card");

const BG = [14, 14, 20];
const url = "/uploads/products/exemplo/foto.png";
const items = (total: number, withPhoto = total) => Array.from({ length: total }, (_, i) => ({ name: `Produto de exemplo ${i + 1} com nome comprido`, amount: "2 unidades", imageUrl: i < withPhoto ? url : null }));

async function pixels(jpeg: Buffer) {
  const { data, info } = await sharp(jpeg).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const at = (x: number, y: number) => Array.from(data.subarray((y * info.width + x) * 3, (y * info.width + x) * 3 + 3));
  return { at, width: info.width, height: info.height };
}
const near = (p: number[], c: number[]) => p.every((v, i) => Math.abs(v - c[i]!) <= 12);
/** fora do quadrado do meio não sobra nada: só o fundo */
async function sidesAreEmpty(jpeg: Buffer) {
  const { at } = await pixels(jpeg);
  for (let y = 4; y < 630; y += 6) for (const x of [4, 60, 140, 220, 278, 922, 980, 1060, 1140, 1194]) if (!near(at(x, y), BG)) return false;
  return true;
}

beforeAll(async () => {
  mkdirSync(path.join(h.dir, "products", "exemplo"), { recursive: true });
  // quadrado vermelho pequeno no meio de muita borda branca: a borda é aparada
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="800"><rect width="800" height="800" fill="#fff"/><rect x="300" y="300" width="200" height="200" fill="#c0182b"/></svg>`;
  writeFileSync(path.join(h.dir, "products", "exemplo", "foto.png"), await sharp(Buffer.from(svg)).png().toBuffer());
});
afterAll(() => rmSync(h.dir, { recursive: true, force: true }));

describe("quantas fotos e quanto falta", () => {
  it("até 4 com foto boa: todas; mais que 4: três e '+N'; sem foto boa conta no '+N'", () => {
    expect(card.tilePlan(1, 1)).toEqual({ photos: 1, more: 0 });
    expect(card.tilePlan(4, 4)).toEqual({ photos: 4, more: 0 });
    expect(card.tilePlan(5, 5)).toEqual({ photos: 3, more: 2 });
    expect(card.tilePlan(12, 3)).toEqual({ photos: 3, more: 9 });
    expect(card.tilePlan(4, 3)).toEqual({ photos: 3, more: 1 });
    expect(card.tilePlan(6, 2)).toEqual({ photos: 2, more: 4 });
    expect(card.tilePlan(2, 1)).toEqual({ photos: 1, more: 1 });
  });
  it("de 1 a 4 quadros, sempre dentro do quadrado do meio, sem um por cima do outro e sem buraco", () => {
    for (const n of [1, 2, 3, 4]) {
      const t = card.tileBoxes(n);
      expect(t).toHaveLength(n);
      for (const a of t) {
        expect(a.left).toBeGreaterThanOrEqual(285); expect(a.left + a.width).toBeLessThanOrEqual(915);
        expect(a.top).toBeGreaterThanOrEqual(0); expect(a.top + a.height).toBeLessThanOrEqual(630);
        for (const b of t) if (a !== b) expect(a.left < b.left + b.width && b.left < a.left + a.width && a.top < b.top + b.height && b.top < a.top + a.height).toBe(false);
      }
      expect(t.reduce((s, a) => s + a.width * a.height, 0)).toBeGreaterThan(0.9 * 614 * 614);
    }
  });
});

describe("a imagem pronta", () => {
  it("um produto: foto grande, com a borda branca aparada", async () => {
    const { at } = await pixels((await card.renderPhotoCard(items(1)))!);
    expect(at(600, 315)[0]).toBeGreaterThan(150);
    expect(near(at(340, 315), [192, 24, 43])).toBe(true);   // o quadrado vermelho cresceu até quase a borda do quadro
  });
  it("quatro produtos: quatro quadros; nome, quantidade e preço não aparecem no meio", async () => {
    const jpeg = (await card.renderPhotoCard(items(4)))!;
    const { at } = await pixels(jpeg);
    for (const [x, y] of [[443, 158], [757, 158], [443, 472], [757, 472]] as const) expect(near(at(x, y), [192, 24, 43]), `${x},${y}`).toBe(true);
    expect(near(at(600, 315), BG)).toBe(true);
  });
  it("abaixo de 300 KB com 12 produtos", async () => {
    expect((await card.renderPhotoCard(items(12)))!.length).toBeLessThan(300_000);
  });
  it("as duas reservas (só nomes e imagem fixa) cabem no quadrado do meio", async () => {
    expect(await sidesAreEmpty(await card.renderNamesCard(items(5, 0)))).toBe(true);
    expect(await sidesAreEmpty(await card.renderReserveArt())).toBe(true);
    expect(await sidesAreEmpty(await card.reserveCard())).toBe(true);   // o arquivo guardado no projeto
  });
});
