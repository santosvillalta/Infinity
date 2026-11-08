import { describe, expect, it } from "vitest";
import { imageSize } from "../image-size";
import { InvalidPortfolioFileError, validatePortfolioFile, validatePortfolioPoster } from "../media-validate";
import { GPS, jpeg, jpegWithTail, phoneVideo, TAIL_VIDEO } from "./mp4-fixture";
import { portfolioLimits } from "@config/portfolio";

const crc = () => Buffer.alloc(4);
const chunk = (type: string, data: Buffer) => { const l = Buffer.alloc(4); l.writeUInt32BE(data.length); return Buffer.concat([l, Buffer.from(type, "latin1"), data, crc()]); };
const png = (w: number, h: number) => { const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", Buffer.from([1, 2])), chunk("IEND", Buffer.alloc(0))]); };
const riff = (fourcc: string, payload: Buffer) => { const c = Buffer.alloc(8); c.write(fourcc, 0, "latin1"); c.writeUInt32LE(payload.length, 4);
  const body = Buffer.concat([Buffer.from("WEBP", "latin1"), c, payload, payload.length % 2 ? Buffer.alloc(1) : Buffer.alloc(0)]);
  const h = Buffer.alloc(8); h.write("RIFF", 0, "latin1"); h.writeUInt32LE(body.length, 4); return Buffer.concat([h, body]); };
const webpX = (w: number, h: number) => { const p = Buffer.alloc(10); p.writeUIntLE(w - 1, 4, 3); p.writeUIntLE(h - 1, 7, 3); return riff("VP8X", p); };
const webpLossy = (w: number, h: number) => { const p = Buffer.alloc(10); p[3] = 0x9d; p[4] = 0x01; p[5] = 0x2a; p.writeUInt16LE(w, 6); p.writeUInt16LE(h, 8); return riff("VP8 ", p); };

describe("tamanho da imagem lido do cabeçalho", () => {
  it("JPEG, PNG e WebP (VP8X e VP8)", () => {
    expect(imageSize(jpeg(1600, 900), "image/jpeg")).toEqual({ width: 1600, height: 900 });
    expect(imageSize(png(800, 600), "image/png")).toEqual({ width: 800, height: 600 });
    expect(imageSize(webpX(1200, 675), "image/webp")).toEqual({ width: 1200, height: 675 });
    expect(imageSize(webpLossy(320, 240), "image/webp")).toEqual({ width: 320, height: 240 });
  });
  it("sem dimensão legível, zero ou absurda = recusado", () => {
    expect(() => imageSize(Buffer.from([0xff, 0xd8, 0xff, 0xd9]), "image/jpeg")).toThrow();
    expect(() => imageSize(png(0, 10), "image/png")).toThrow();
    expect(() => imageSize(png(50_000, 10), "image/png")).toThrow();
  });
});

describe("arquivo enviado na tela Trabalhos", () => {
  it("foto: tipo pelo conteúdo, sem EXIF/GPS, com largura e altura", () => {
    const r = validatePortfolioFile({ bytes: jpeg(), name: "IMG_1.JPG", declaredType: "image/jpeg" });
    expect(r).toMatchObject({ kind: "image", contentType: "image/jpeg", ext: "jpg", width: 640, height: 480 });
    expect(r.data.toString("latin1")).not.toContain(GPS);
  });

  it("M-1: foto e capa com 2ª imagem (GPS) e vídeo emendados depois do fim → guardadas só até o fim da 1ª imagem", () => {
    const foto = validatePortfolioFile({ bytes: jpegWithTail(), name: "IMG_3.JPG", declaredType: "image/jpeg" }).data.toString("latin1");
    expect(foto).not.toContain(GPS);
    expect(foto).not.toContain(TAIL_VIDEO);
    expect(foto.endsWith("\xff\xd9")).toBe(true);
    const v = validatePortfolioFile({ bytes: phoneVideo(), name: "painel.mp4", declaredType: "video/mp4", poster: jpegWithTail(640, 360) });
    if (v.kind !== "video") throw new Error("esperava vídeo");
    expect(v.poster.data.toString("latin1")).not.toContain(GPS);
    expect(v.poster.data.toString("latin1")).not.toContain(TAIL_VIDEO);
  });

  it("vídeo: MP4 limpo + capa limpa obrigatória", () => {
    const r = validatePortfolioFile({ bytes: phoneVideo(), name: "painel.mp4", declaredType: "video/mp4", poster: jpeg(640, 360) });
    expect(r.kind).toBe("video");
    if (r.kind !== "video") return;
    expect(r).toMatchObject({ contentType: "video/mp4", ext: "mp4", durationMs: 12_000, width: 640, height: 360 });
    expect(r.data.toString("latin1")).not.toContain(GPS);
    expect(r.poster).toMatchObject({ contentType: "image/jpeg", ext: "jpg", width: 640, height: 360 });
    expect(r.poster.data.toString("latin1")).not.toContain(GPS);
    expect(() => validatePortfolioFile({ bytes: phoneVideo(), name: "painel.mp4" })).toThrow(/capa/);
    expect(validatePortfolioFile({ bytes: phoneVideo(), name: "IMG_2041.MOV", declaredType: "video/quicktime", poster: jpeg() }).kind).toBe("video");
  });

  it("recusa SVG, HTML, GIF, PDF e executável renomeado", () => {
    const bad = [Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'><script>alert(1)</script></svg>"), Buffer.from("<html><script>x</script></html>"),
      Buffer.from("GIF89a\x01\0\x01\0", "latin1"), Buffer.from("%PDF-1.7\n", "latin1"), Buffer.from("MZ\x90\0", "latin1")];
    for (const b of bad) expect(() => validatePortfolioFile({ bytes: b, name: "foto.jpg" })).toThrow(InvalidPortfolioFileError);
  });

  it("extensão ou tipo declarado que não bate com o conteúdo = recusado", () => {
    expect(() => validatePortfolioFile({ bytes: jpeg(), name: "foto.png" })).toThrow(/extensão/);
    expect(() => validatePortfolioFile({ bytes: jpeg(), name: "foto.jpg", declaredType: "image/png" })).toThrow(/tipo/);
    expect(() => validatePortfolioFile({ bytes: phoneVideo(), name: "video.jpg", poster: jpeg() })).toThrow(/extensão/);
    expect(() => validatePortfolioFile({ bytes: jpeg(), name: "foto.svg" })).toThrow(/extensão/);
  });

  it("limites de tamanho e arquivo vazio", () => {
    expect(() => validatePortfolioFile({ bytes: Buffer.alloc(0), name: "x.jpg" })).toThrow(/vazio/);
    const big = Buffer.concat([jpeg(), Buffer.alloc(portfolioLimits.photoMaxBytes)]);
    expect(() => validatePortfolioFile({ bytes: big, name: "x.jpg" })).toThrow(/8 MB/);
    const bigPoster = Buffer.concat([jpeg(), Buffer.alloc(portfolioLimits.posterMaxBytes)]);
    expect(() => validatePortfolioFile({ bytes: phoneVideo(), name: "v.mp4", poster: bigPoster })).toThrow(/capa/);
  });

  it("capa precisa ser foto de verdade", () => {
    expect(() => validatePortfolioFile({ bytes: phoneVideo(), name: "v.mp4", poster: Buffer.from("<svg/>") })).toThrow(/capa/);
  });
});

describe("validatePortfolioPoster — a capa do \"Trocar capa\" e do envio do vídeo (§12)", () => {
  it("aceita JPG/PNG da capa tirada no navegador; mede a imagem e tira EXIF/GPS e o que vem depois do fim do JPEG", () => {
    const p = validatePortfolioPoster(jpegWithTail(1280, 720));
    expect(p).toMatchObject({ contentType: "image/jpeg", ext: "jpg", width: 1280, height: 720 });
    expect(p.data.toString("latin1")).not.toContain(GPS);
    expect(p.data.toString("latin1")).not.toContain(TAIL_VIDEO);
  });
  it("recusa vazio, grande demais, SVG, HTML, GIF e PDF — sempre pelo CONTEÚDO", () => {
    expect(() => validatePortfolioPoster(Buffer.alloc(0))).toThrow(/Falta a capa/);
    expect(() => validatePortfolioPoster(Buffer.concat([jpeg(), Buffer.alloc(portfolioLimits.posterMaxBytes)]))).toThrow(/2 MB/);
    for (const b of [Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'><script>alert(1)</script></svg>"), Buffer.from("<html><script>x</script></html>"),
      Buffer.from("GIF89a\x01\0\x01\0", "latin1"), Buffer.from("%PDF-1.7\n", "latin1")]) expect(() => validatePortfolioPoster(b)).toThrow(InvalidPortfolioFileError);
  });
  it("JPEG quebrado (cabeçalho certo, corpo truncado) = recusado com a dica de escolher outro quadro", () => {
    expect(() => validatePortfolioPoster(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16]))).toThrow(/corrompida|capa/);
  });
});
