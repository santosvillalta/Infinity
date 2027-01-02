import { crc32 } from "node:zlib";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { photoVariants } from "@config/photo-variants";
import { squareFrom } from "../square";

/**
 * Foto quadrada para o Google (Arq 43; docs/03-funcionalidades/FOTO_QUADRADA_NO_GOOGLE.md): a regra do desenho, com sharp de verdade e imagens
 * montadas aqui. Tudo que não é claro, é transparente, minúsculo, comprido demais, em branco ou quase branco sobre branco → `keep` (fica a original).
 */
const SIZE = photoVariants.square.size;
const WHITE = { r: 255, g: 255, b: 255 };

/** Tela `w`×`h` de `bg` com um retângulo `pw`×`ph` de `color` no centro (ou em `at`). */
async function tela(w: number, h: number, pw: number, ph: number, opts: { bg?: string | { r: number; g: number; b: number; alpha?: number }; color?: string; at?: [number, number]; channels?: 3 | 4; fmt?: "png" | "jpeg" } = {}) {
  const { bg = WHITE, color = "#cc1e3c", at = [Math.floor((w - pw) / 2), Math.floor((h - ph) / 2)], channels = 3, fmt = "png" } = opts;
  const p = sharp({ create: { width: w, height: h, channels, background: bg } })
    .composite([{ input: await sharp({ create: { width: pw, height: ph, channels: 3, background: color } }).png().toBuffer(), left: at[0], top: at[1] }]);
  return fmt === "png" ? p.png().toBuffer() : p.jpeg({ quality: 92 }).toBuffer();
}

/** Onde está o produto (pixels que não são branco) na imagem final: { left, right, top, bottom } = a margem branca de cada lado. */
async function margens(buf: Buffer) {
  const { data, info } = await sharp(buf).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  let x0 = info.width, x1 = -1, y0 = info.height, y1 = -1;
  for (let y = 0; y < info.height; y++) for (let x = 0; x < info.width; x++) {
    const i = (y * info.width + x) * 3;
    if (255 - Math.min(data[i], data[i + 1], data[i + 2]) > 40) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  }
  return { left: x0, right: info.width - 1 - x1, top: y0, bottom: info.height - 1 - y1, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}
const near = (a: number, b: number, tol: number) => Math.abs(a - b) <= tol;
const quadrada = async (buf: Buffer) => {
  const r = await squareFrom(buf, sharp);
  if (r.kind !== "square") throw new Error(`esperava quadrada, veio keep: ${r.reason}`);
  return r.data;
};

describe("squareFrom: vira quadrada 1200×1200 com o produto inteiro", { timeout: 30_000 }, () => {
  it("foto LARGA em fundo branco: JPEG 1200×1200, produto inteiro, centralizado, margem igual dos lados e mínimo de 5 %", async () => {
    const out = await quadrada(await tela(1600, 900, 1000, 400));
    const m = await sharp(out).metadata();
    expect([m.format, m.width, m.height]).toEqual(["jpeg", SIZE, SIZE]);
    const g = await margens(out);
    expect(near(g.left, g.right, 2)).toBe(true);
    expect(near(g.top, g.bottom, 2)).toBe(true);
    expect(g.left).toBeGreaterThanOrEqual(Math.floor(SIZE * 0.05) - 2);
    expect(near(g.w, SIZE * 0.9, 4)).toBe(true);                         // o lado comprido usa a caixa inteira (1080 px)
    expect(near(g.h / g.w, 400 / 1000, 0.01)).toBe(true);                // a proporção do produto não muda (nada esticado)
  });

  it("foto ALTA: o produto cabe na altura e sobra margem nas laterais, igual dos dois lados", async () => {
    const out = await quadrada(await tela(900, 1400, 500, 1000));
    const g = await margens(out);
    expect(near(g.h, SIZE * 0.9, 4)).toBe(true);
    expect(near(g.left, g.right, 2)).toBe(true);
    expect(near(g.top, g.bottom, 2)).toBe(true);
    expect(g.left).toBeGreaterThan(g.top);                               // a folga está nas laterais
  });

  it("a borda branca é APARADA: um produto pequeno dentro de muito branco sai do mesmo tamanho de um que enche a foto", async () => {
    const cheia = await margens(await quadrada(await tela(1000, 1000, 900, 900)));
    const aparada = await margens(await quadrada(await tela(2400, 2400, 900, 900)));
    expect(near(aparada.w, cheia.w, 4)).toBe(true);
    expect(near(aparada.left, cheia.left, 3)).toBe(true);
  });

  it("produto que NÃO está no centro da foto também sai centralizado", async () => {
    const out = await quadrada(await tela(1600, 1200, 600, 600, { at: [50, 40] }));
    const g = await margens(out);
    expect(near(g.left, g.right, 2)).toBe(true);
    expect(near(g.top, g.bottom, 2)).toBe(true);
  });

  it("foto JPEG (ruído de compressão perto do branco) também vira quadrada; cantos continuam brancos", async () => {
    const out = await quadrada(await tela(1500, 1000, 900, 500, { fmt: "jpeg" }));
    const { data } = await sharp(out).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    for (const [x, y] of [[0, 0], [SIZE - 1, 0], [0, SIZE - 1], [SIZE - 1, SIZE - 1]]) expect(data[(y * SIZE + x) * 3]).toBeGreaterThanOrEqual(250);
  });

  it("fundo claro que não é branco puro (cinza 245) ainda vale; o quadrado final é branco", async () => {
    const out = await quadrada(await tela(1600, 900, 1000, 400, { bg: { r: 245, g: 245, b: 245 } }));
    const g = await margens(out);
    expect(near(g.left, g.right, 2)).toBe(true);
  });

  it("PNG com canal alfa mas TODO opaco (como o cabo flat do catálogo) vale como qualquer outro", async () => {
    const produto = await sharp({ create: { width: 500, height: 900, channels: 3, background: "#884488" } }).png().toBuffer();
    const png = await sharp({ create: { width: 900, height: 1100, channels: 4, background: { r: 255, g: 255, b: 255, alpha: 1 } } }).composite([{ input: produto, left: 200, top: 100 }]).png().toBuffer();
    expect((await sharp(png).metadata()).hasAlpha).toBe(true);
    const g = await margens(await quadrada(png));
    expect(near(g.h, SIZE * 0.9, 4)).toBe(true);
  });
});

describe("squareFrom: na dúvida fica a ORIGINAL (keep)", { timeout: 30_000 }, () => {
  const keep = async (buf: Buffer) => { const r = await squareFrom(buf, sharp); expect(r.kind).toBe("keep"); return (r as { kind: "keep"; reason: string }).reason; };

  it("fundo escuro", async () => { expect(await keep(await tela(1600, 900, 1000, 400, { bg: "#101418", color: "#dddddd" }))).toBe("fundo-nao-claro"); });
  it("fundo colorido (azul)", async () => { expect(await keep(await tela(1600, 900, 1000, 400, { bg: "#0033cc" }))).toBe("fundo-nao-claro"); });
  it("foto em que o produto enche a imagem até a borda (não há fundo para aparar)", async () => { expect(await keep(await tela(1200, 800, 1200, 800))).toBe("fundo-nao-claro"); });

  it("transparente (PNG com fundo vazado): a original, que a loja já mostra do jeito do dono", async () => {
    const vazada = await sharp({ create: { width: 1200, height: 800, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
      .composite([{ input: await sharp({ create: { width: 600, height: 400, channels: 4, background: { r: 200, g: 30, b: 60, alpha: 1 } } }).png().toBuffer(), left: 300, top: 200 }]).png().toBuffer();
    expect(await keep(vazada)).toBe("transparente");
  });

  it("minúscula (lado maior abaixo de 600 px)", async () => { expect(await keep(await tela(500, 300, 300, 150))).toBe("pequena"); });
  it("produto pequeno demais depois de aparado (abaixo de 500 px): ampliar borraria", async () => { expect(await keep(await tela(2000, 2000, 300, 300))).toBe("pequena"); });

  it("comprida demais (mais de 3 para 1)", async () => {
    expect(await keep(await tela(1800, 900, 1600, 400))).toBe("comprida");
    expect(await keep(await tela(900, 1800, 400, 1600))).toBe("comprida");
  });

  it("em branco", async () => { expect(await keep(await sharp({ create: { width: 1200, height: 800, channels: 3, background: WHITE } }).png().toBuffer())).toBe("sem-produto"); });
  it("produto quase branco sobre branco (aparar cortaria o produto)", async () => { expect(await keep(await tela(1200, 900, 700, 500, { color: "#f6f6f6" }))).toBe("sem-produto"); });

  it("foto estragada: o sharp falha (a rota responde a original)", async () => { await expect(squareFrom(Buffer.from("não é imagem"), sharp)).rejects.toThrow(); });
  it("foto cortada pelo meio (arquivo truncado): falha, nunca imagem pela metade", async () => {
    const boa = await tela(1600, 900, 1000, 400);
    await expect(squareFrom(boa.subarray(0, Math.floor(boa.length / 3)), sharp)).rejects.toThrow();
  });
});

/** PNG com um trecho de texto (tEXt) logo depois do cabeçalho, como as fotos geradas por IA trazem o código IPTC no manifesto C2PA/XMP: a regra só procura o código nos bytes. */
function comTexto(png: Buffer, texto: string): Buffer {
  const data = Buffer.from(`Comment\0${texto}`, "latin1");
  const tipo = Buffer.from("tEXt");
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(Buffer.concat([tipo, data])) >>> 0);
  const fimIhdr = 8 + 4 + 4 + 13 + 4;                                      // assinatura + (tamanho, tipo, 13 bytes, crc) do IHDR
  return Buffer.concat([png.subarray(0, fimIhdr), len, tipo, data, crc, png.subarray(fimIhdr)]);
}
const xmpDe = async (jpeg: Buffer) => (await sharp(jpeg).metadata()).xmp?.toString("utf8") ?? "";

describe("squareFrom: a marca de imagem gerada por IA (IPTC DigitalSourceType) passa do original para a quadrada", { timeout: 30_000 }, () => {
  const IPTC = "http://cv.iptc.org/newscodes/digitalsourcetype/";
  it("original com a marca trainedAlgorithmicMedia (como 18 das 23 fotos do catálogo): a quadrada leva o mesmo código em XMP", async () => {
    const png = comTexto(await tela(1600, 900, 1000, 400), "c2pa action digitalSourceType trainedAlgorithmicMedia OpenAI");
    const xmp = await xmpDe(await quadrada(png));
    expect(xmp).toContain(`Iptc4xmpExt:DigitalSourceType="${IPTC}trainedAlgorithmicMedia"`);
  });
  it("outros códigos do IPTC também passam (composição com mídia gerada; composição sintética)", async () => {
    expect(await xmpDe(await quadrada(comTexto(await tela(1600, 900, 1000, 400), "compositeWithTrainedAlgorithmicMedia")))).toContain(`${IPTC}compositeWithTrainedAlgorithmicMedia`);
    expect(await xmpDe(await quadrada(comTexto(await tela(1600, 900, 1000, 400), "compositeSynthetic")))).toContain(`${IPTC}compositeSynthetic`);
  });
  it("foto comum (sem a marca): a quadrada sai sem XMP, nada inventado", async () => {
    expect(await xmpDe(await quadrada(await tela(1600, 900, 1000, 400)))).toBe("");
  });
  it("a marca NÃO muda a decisão: foto escura com a marca continua sendo keep", async () => {
    const r = await squareFrom(comTexto(await tela(1600, 900, 1000, 400, { bg: "#101418" }), "trainedAlgorithmicMedia"), sharp);
    expect(r.kind).toBe("keep");
  });
});

describe("config: a quadrada usa os mesmos limites de segurança das outras variantes", () => {
  it("tamanho 1200, margem de 5 %, JPEG, teto de 500 KB, token 'sq' diferente de 'og'", () => {
    expect(photoVariants.square).toMatchObject({ token: "sq", size: 1200, marginPct: 5, type: "image/jpeg", maxBytes: 500_000 });
    expect(photoVariants.square.token).not.toBe(photoVariants.share.token);
  });
});
