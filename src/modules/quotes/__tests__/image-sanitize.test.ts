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
function pngWithText() {
  return Buffer.concat([PNG_SIG, chunk("IHDR", Buffer.alloc(13)), chunk("tEXt", Buffer.from("Author\0Fulano de Tal", "latin1")), chunk("eXIf", Buffer.from("GPS")), chunk("IDAT", Buffer.from([1, 2])), chunk("IEND", Buffer.alloc(0))]);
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
