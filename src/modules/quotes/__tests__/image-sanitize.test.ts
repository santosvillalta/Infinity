import { describe, expect, it } from "vitest";
import { detectImageType, InvalidImageError, sanitizeImage } from "../image-sanitize";

const seg = (marker: number, payload: Buffer) => { const h = Buffer.alloc(4); h[0] = 0xff; h[1] = marker; h.writeUInt16BE(payload.length + 2, 2); return Buffer.concat([h, payload]); };
/** JPEG mínimo: SOI, APP0 (JFIF), APP1 (EXIF com "GPS"), COM, SOS + dados, EOI. */
function jpegWithExif() {
  return Buffer.concat([Buffer.from([0xff, 0xd8]), seg(0xe0, Buffer.from("JFIF\0\x01\x01", "latin1")), seg(0xe1, Buffer.from("Exif\0\0GPS-23.55,-46.63", "latin1")),
    seg(0xfe, Buffer.from("comentario secreto")), seg(0xda, Buffer.from([1, 2, 3])), Buffer.from([0x11, 0x22, 0x33]), Buffer.from([0xff, 0xd9])]);
}
const chunk = (type: string, data: Buffer) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); return Buffer.concat([len, Buffer.from(type, "latin1"), data, Buffer.alloc(4)]); };
const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
/** IHDR com largura × altura (o resto zerado). */
const ihdr = (w: number, h: number) => { const d = Buffer.alloc(13); d.writeUInt32BE(w, 0); d.writeUInt32BE(h, 4); return chunk("IHDR", d); };
const png = (w: number, h: number) => Buffer.concat([PNG_SIG, ihdr(w, h), chunk("IDAT", Buffer.from([1, 2])), chunk("IEND", Buffer.alloc(0))]);
/** SOF0: precisão, altura, largura, 1 componente. */
const sof = (w: number, h: number) => { const d = Buffer.alloc(9); d[0] = 8; d.writeUInt16BE(h, 1); d.writeUInt16BE(w, 3); d[5] = 1; return seg(0xc0, d); };
const jpegCom = (...segs: Buffer[]) => Buffer.concat([Buffer.from([0xff, 0xd8]), seg(0xe0, Buffer.from("JFIF\0\x01\x01", "latin1")), ...segs,
  seg(0xda, Buffer.from([1, 2, 3])), Buffer.from([0x11, 0x22]), Buffer.from([0xff, 0xd9])]);
/**
 * APP1 EXIF de verdade (TIFF), como o do celular: IFD0 com ImageDescription (texto com "GPS" e nome), Orientation e o ponteiro
 * do GPS IFD, que traz latitude. `le` = Intel (II), senão Motorola (MM).
 */
function exifApp1(orientation: number, le: boolean) {
  const t = Buffer.alloc(120); const w16 = (o: number, v: number) => (le ? t.writeUInt16LE(v, o) : t.writeUInt16BE(v, o));
  const w32 = (o: number, v: number) => (le ? t.writeUInt32LE(v, o) : t.writeUInt32BE(v, o));
  t.write(le ? "II" : "MM", 0, "latin1"); w16(2, 42); w32(4, 8); w16(8, 3);
  const entry = (k: number, tag: number, type: number, count: number, value: number, short = false) => {
    const e = 10 + k * 12; w16(e, tag); w16(e + 2, type); w32(e + 4, count); if (short) w16(e + 8, value); else w32(e + 8, value); };
  entry(0, 0x010e, 2, 25, 60); entry(1, 0x0112, 3, 1, orientation, true); entry(2, 0x8825, 4, 1, 90); w32(46, 0);
  t.write("GPS -23.55 Fulano de Tal\0", 60, "latin1");
  w16(90, 1); w16(92, 0x0002); w16(94, 5); w32(96, 3); w32(100, 108); w32(104, 0); t.write("GPSLat", 108, "latin1");   // GPS IFD
  return seg(0xe1, Buffer.concat([Buffer.from("Exif\0\0", "latin1"), t]));
}
/** Orientation lida do 1º APP1 EXIF da saída (null se não houver). Leitor próprio do teste, independente do código. */
function orientacaoDe(jpg: Buffer): number | null {
  const at = jpg.indexOf("Exif\0\0", 0, "latin1"); if (at < 0) return null;
  const t = jpg.subarray(at + 6); const le = t.toString("latin1", 0, 2) === "II";
  const r16 = (o: number) => (le ? t.readUInt16LE(o) : t.readUInt16BE(o)); const ifd = le ? t.readUInt32LE(4) : t.readUInt32BE(4);
  for (let k = 0; k < r16(ifd); k++) { const e = ifd + 2 + k * 12; if (r16(e) === 0x0112) return r16(e + 8); }
  return null;
}
const riff = (...chunks: Buffer[]) => { const body = Buffer.concat([Buffer.from("WEBP", "latin1"), ...chunks]); const h = Buffer.alloc(8); h.write("RIFF", 0, "latin1"); h.writeUInt32LE(body.length, 4); return Buffer.concat([h, body]); };
const wchunk = (id: string, d: Buffer) => { const h = Buffer.alloc(8); h.write(id, 0, "latin1"); h.writeUInt32LE(d.length, 4); return Buffer.concat([h, d, Buffer.alloc(d.length % 2)]); };
/** VP8L: assinatura 0x2f + 14 bits (largura-1) + 14 bits (altura-1). */
const vp8l = (w: number, h: number) => { const d = Buffer.alloc(6); d[0] = 0x2f; d.writeUInt32LE(((w - 1) & 0x3fff) | (((h - 1) & 0x3fff) << 14), 1); return wchunk("VP8L", d); };
/** VP8X: flags + reservado + (largura-1) e (altura-1) em 24 bits. */
const vp8x = (w: number, h: number) => { const d = Buffer.alloc(10); d.writeUIntLE(w - 1, 4, 3); d.writeUIntLE(h - 1, 7, 3); return wchunk("VP8X", d); };

function pngWithText() {
  return Buffer.concat([PNG_SIG, ihdr(1, 1), chunk("tEXt", Buffer.from("Author\0Fulano de Tal", "latin1")), chunk("eXIf", Buffer.from("GPS")), chunk("IDAT", Buffer.from([1, 2])), chunk("IEND", Buffer.alloc(0))]);
}

describe("fotos — tipo pelo conteúdo e remoção de metadados", () => {
  it("JPEG: remove EXIF/GPS e comentário, mantém a imagem", () => {
    const out = sanitizeImage(jpegWithExif());
    expect(out.type).toBe("image/jpeg");
    const s = out.data.toString("latin1");
    expect(s).not.toContain("GPS"); expect(s).not.toContain("Exif"); expect(s).not.toContain("secreto");
    expect(s).toContain("JFIF");
    expect(out.data.subarray(-2).equals(Buffer.from([0xff, 0xd9]))).toBe(true);
  });
  it("PNG: remove textos e eXIf, exige IEND", () => {
    const out = sanitizeImage(pngWithText());
    expect(out.type).toBe("image/png");
    expect(out.data.toString("latin1")).not.toContain("Fulano");
    expect(out.data.toString("latin1")).not.toContain("GPS");
    expect(() => sanitizeImage(pngWithText().subarray(0, 40))).toThrow(InvalidImageError);   // sem IEND
  });
  it("SVG, HTML e arquivo renomeado são recusados (a extensão não importa)", () => {
    expect(() => sanitizeImage(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'))).toThrow(InvalidImageError);
    expect(() => sanitizeImage(Buffer.from("<html><body>oi</body></html>"))).toThrow(InvalidImageError);
    expect(() => sanitizeImage(Buffer.from("MZ\x90\x00 executavel.jpg", "latin1"))).toThrow(InvalidImageError);
    expect(detectImageType(Buffer.from("GIF89a"))).toBeNull();
  });
  it("JPEG truncado/malformado é recusado", () => {
    expect(() => sanitizeImage(jpegWithExif().subarray(0, 12))).toThrow(InvalidImageError);
    expect(() => sanitizeImage(jpegWithExif().subarray(0, -2))).toThrow(InvalidImageError);   // sem EOI
  });
  it("JPEG: o que vem DEPOIS do EOI sai (2ª imagem com EXIF/GPS, Motion Photo, trailer de fabricante — R-10)", () => {
    const emendado = Buffer.concat([jpegWithExif(), jpegWithExif(), Buffer.from("\0\0\0\x18ftypmp42 video com GPS", "latin1")]);
    const out = sanitizeImage(emendado);
    const s = out.data.toString("latin1");
    expect(s).not.toContain("GPS"); expect(s).not.toContain("Exif"); expect(s).not.toContain("ftyp");
    expect(out.data.subarray(-2).equals(Buffer.from([0xff, 0xd9]))).toBe(true);
  });
  it("JPEG: dados comprimidos com FF00, RST e vários SOS (progressivo) ficam inteiros", () => {
    const scan = Buffer.from([0x10, 0xff, 0x00, 0x20, 0xff, 0xd0, 0x30]);
    const jpg = Buffer.concat([Buffer.from([0xff, 0xd8]), seg(0xda, Buffer.from([1, 2, 3])), scan, seg(0xc4, Buffer.from([9, 9])),
      seg(0xda, Buffer.from([4, 5, 6])), scan, Buffer.from([0xff, 0xd9])]);
    expect(sanitizeImage(jpg).data.equals(jpg)).toBe(true);
  });
});

describe("fotos — orientação EXIF preservada sem o resto (ressalva MÉDIA da revisão do #126)", () => {
  for (const [le, o] of [[true, 6], [false, 6], [true, 8], [false, 3]] as const) {
    it(`foto de celular ${le ? "II" : "MM"} com Orientation=${o} e GPS → sai com Orientation=${o}, sem GPS, texto nem nome`, () => {
      const entrada = jpegCom(exifApp1(o, le), sof(4000, 3000));
      expect(orientacaoDe(entrada)).toBe(o);
      const s = sanitizeImage(entrada).data;
      expect(orientacaoDe(s)).toBe(o);
      const txt = s.toString("latin1");
      expect(txt).not.toContain("GPS"); expect(txt).not.toContain("Fulano"); expect(txt).not.toContain("-23.55");
      expect(s.length).toBeLessThan(entrada.length - 80);   // só um EXIF mínimo (36 bytes), não o original (130)
    });
  }
  it("Orientation=1 (normal), valor fora de 1–8 ou EXIF ilegível → nenhum EXIF na saída, a foto continua aceita", () => {
    for (const app1 of [exifApp1(1, true), exifApp1(9, true), seg(0xe1, Buffer.from("Exif\0\0XX lixo GPS", "latin1"))]) {
      const s = sanitizeImage(jpegCom(app1, sof(10, 10))).data.toString("latin1");
      expect(s).not.toContain("Exif"); expect(s).not.toContain("GPS");
    }
  });
});

describe("fotos — dimensões (baixas da revisão do #126): 0 e acima de 12000 px por lado são recusados", () => {
  it("PNG: 1×1 e 12000×12000 aceitos; 0×0, 0×10 e 12001×1 recusados", () => {
    expect(sanitizeImage(png(1, 1)).type).toBe("image/png");
    expect(sanitizeImage(png(12000, 12000)).type).toBe("image/png");
    for (const [w, h] of [[0, 0], [0, 10], [12001, 1], [1, 12001], [0xffffffff, 1]]) expect(() => sanitizeImage(png(w, h))).toThrow(InvalidImageError);
  });
  it("PNG: o 1º chunk precisa ser o IHDR", () => {
    expect(() => sanitizeImage(Buffer.concat([PNG_SIG, chunk("IDAT", Buffer.from([1])), ihdr(1, 1), chunk("IEND", Buffer.alloc(0))]))).toThrow(InvalidImageError);
  });
  it("JPEG: SOF 4000×3000 aceito; altura 0, largura 0 ou 13000 recusados", () => {
    expect(sanitizeImage(jpegCom(sof(4000, 3000))).type).toBe("image/jpeg");
    for (const [w, h] of [[4000, 0], [0, 3000], [13000, 10], [10, 12001]]) expect(() => sanitizeImage(jpegCom(sof(w, h)))).toThrow(InvalidImageError);
  });
  it("WebP: VP8L 100×100 aceito; VP8L 12001 e VP8X 20000 recusados", () => {
    expect(sanitizeImage(riff(vp8l(100, 100))).type).toBe("image/webp");
    expect(() => sanitizeImage(riff(vp8l(12001, 10)))).toThrow(InvalidImageError);
    expect(() => sanitizeImage(riff(vp8x(20000, 10), vp8l(100, 100)))).toThrow(InvalidImageError);
  });
});
