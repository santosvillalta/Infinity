/**
 * Fotos enviadas por clientes (24A.4) — puro, sem dependência.
 *  - tipo detectado pelo CONTEÚDO (assinatura), nunca pela extensão ou pelo tipo declarado pelo navegador;
 *  - a estrutura inteira é percorrida: arquivo truncado/malformado é recusado;
 *  - metadados removidos: EXIF (inclui GPS), XMP, IPTC/Photoshop, comentários e textos embutidos.
 * O que não é JPEG/PNG/WebP válido (SVG, HTML, PDF, executável renomeado…) é recusado.
 */
export type SanitizedImage = { type: "image/jpeg" | "image/png" | "image/webp"; ext: "jpg" | "png" | "webp"; data: Buffer };

export class InvalidImageError extends Error { constructor(msg = "Arquivo não é uma imagem válida (use JPG, PNG ou WebP).") { super(msg); this.name = "InvalidImageError"; } }

export function detectImageType(b: Buffer): SanitizedImage["type"] | null {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.length >= 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (b.length >= 12 && b.toString("latin1", 0, 4) === "RIFF" && b.toString("latin1", 8, 12) === "WEBP") return "image/webp";
  return null;
}

/** JPEG: copia segmentos, descartando APP1 (EXIF/XMP), APP12, APP13 (IPTC) e COM; o resto (APP0, ICC, tabelas, imagem) fica. */
function stripJpeg(b: Buffer): Buffer {
  const out: Buffer[] = [b.subarray(0, 2)];
  let i = 2;
  while (i < b.length) {
    if (b[i] !== 0xff) throw new InvalidImageError();
    const marker = b[i + 1];
    if (marker === 0xff) { i += 1; continue; }                                   // preenchimento
    if (marker === 0xd9) { out.push(b.subarray(i, i + 2)); return Buffer.concat(out); }
    if (marker >= 0xd0 && marker <= 0xd7) { out.push(b.subarray(i, i + 2)); i += 2; continue; }
    if (i + 4 > b.length) throw new InvalidImageError();
    const len = b.readUInt16BE(i + 2);
    if (len < 2 || i + 2 + len > b.length) throw new InvalidImageError();
    const seg = b.subarray(i, i + 2 + len);
    if (marker === 0xda) {
      // SOS: cabeçalho + dados comprimidos até o próximo marcador (FF00 e RST0–7 fazem parte dos dados; o progressivo tem
      // vários SOS). Corta no EOI: o que vem depois (2ª imagem com EXIF/GPS, Motion Photo, trailer do fabricante) sai (R-10).
      const start = i; i += 2 + len;
      while (i < b.length && !(b[i] === 0xff && i + 1 < b.length && b[i + 1] !== 0x00 && !(b[i + 1] >= 0xd0 && b[i + 1] <= 0xd7))) i += 1;
      out.push(b.subarray(start, i));
      continue;
    }
    const drop = marker === 0xe1 || marker === 0xec || marker === 0xed || marker === 0xfe;
    if (!drop) out.push(seg);
    i += 2 + len;
  }
  throw new InvalidImageError();
}

/** PNG: percorre chunks (tamanho conferido), descarta tEXt/zTXt/iTXt/eXIf/tIME; exige IEND. */
function stripPng(b: Buffer): Buffer {
  const out: Buffer[] = [b.subarray(0, 8)];
  let i = 8; let ended = false;
  while (i + 12 <= b.length) {
    const len = b.readUInt32BE(i); const type = b.toString("latin1", i + 4, i + 8);
    if (!/^[A-Za-z]{4}$/.test(type) || i + 12 + len > b.length) throw new InvalidImageError();
    const chunk = b.subarray(i, i + 12 + len);
    if (!["tEXt", "zTXt", "iTXt", "eXIf", "tIME"].includes(type)) out.push(chunk);
    i += 12 + len;
    if (type === "IEND") { ended = true; break; }
  }
  if (!ended) throw new InvalidImageError();
  return Buffer.concat(out);
}

/** WebP (RIFF): descarta chunks EXIF/XMP, zera as flags correspondentes do VP8X e recalcula o tamanho. */
function stripWebp(b: Buffer): Buffer {
  const riffSize = b.readUInt32LE(4);
  if (riffSize + 8 > b.length || riffSize < 4) throw new InvalidImageError();
  const chunks: Buffer[] = [];
  let i = 12; let hasImage = false;
  while (i + 8 <= riffSize + 8) {
    const id = b.toString("latin1", i, i + 4); const len = b.readUInt32LE(i + 4); const padded = len + (len % 2);
    if (i + 8 + len > b.length) throw new InvalidImageError();
    let chunk = b.subarray(i, i + 8 + padded > b.length ? i + 8 + len : i + 8 + padded);
    if (id === "VP8 " || id === "VP8L" || id === "ANIM") hasImage = true;
    if (id === "VP8X") { chunk = Buffer.from(chunk); chunk[8] &= ~(0x08 | 0x04); }  // flags EXIF (bit 3) e XMP (bit 2)
    if (id !== "EXIF" && id !== "XMP ") chunks.push(chunk);
    i += 8 + padded;
  }
  if (!hasImage) throw new InvalidImageError();
  const body = Buffer.concat(chunks);
  const header = Buffer.alloc(12); header.write("RIFF", 0, "latin1"); header.writeUInt32LE(body.length + 4, 4); header.write("WEBP", 8, "latin1");
  return Buffer.concat([header, body]);
}

export function sanitizeImage(input: Buffer): SanitizedImage {
  const type = detectImageType(input);
  try {
    if (type === "image/jpeg") return { type, ext: "jpg", data: stripJpeg(input) };
    if (type === "image/png") return { type, ext: "png", data: stripPng(input) };
    if (type === "image/webp") return { type, ext: "webp", data: stripWebp(input) };
  } catch (e) { if (e instanceof InvalidImageError) throw e; throw new InvalidImageError(); }
  throw new InvalidImageError();
}
