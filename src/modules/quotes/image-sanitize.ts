/**
 * Fotos enviadas por clientes (24A.4) — puro, sem dependência.
 *  - tipo detectado pelo CONTEÚDO (assinatura), nunca pela extensão ou pelo tipo declarado pelo navegador;
 *  - a estrutura inteira é percorrida: arquivo truncado/malformado é recusado;
 *  - metadados removidos: EXIF (inclui GPS), XMP, IPTC/Photoshop, comentários e textos embutidos — do EXIF fica SÓ a orientação;
 *  - dimensões conferidas: de 1 a `MAX_IMAGE_SIDE` px por lado (sem imagem vazia nem "bomba" de pixels para quem a decodificar).
 * O que não é JPEG/PNG/WebP válido (SVG, HTML, PDF, executável renomeado…) é recusado.
 */
export type SanitizedImage = { type: "image/jpeg" | "image/png" | "image/webp"; ext: "jpg" | "png" | "webp"; data: Buffer };

export class InvalidImageError extends Error { constructor(msg = "Arquivo não é uma imagem válida (use JPG, PNG ou WebP).") { super(msg); this.name = "InvalidImageError"; } }

/** Lado máximo aceito, em pixels (revisão do #126). Foto de celular comum: até ~8000 px. */
export const MAX_IMAGE_SIDE = 12000;
/** A imagem é válida, mas maior que o limite de quem chamou (ex.: logo do parceiro, r251 L-1). */
export class ImageTooLargeError extends InvalidImageError { constructor(max: number) { super(`A imagem tem mais de ${max.toLocaleString("pt-BR")} pixels de lado.`); this.name = "ImageTooLargeError"; } }

function checkSize(w: number, h: number, seen: (side: number) => void) {
  seen(Math.max(w, h));
  if (!(w >= 1 && h >= 1 && w <= MAX_IMAGE_SIDE && h <= MAX_IMAGE_SIDE)) throw new InvalidImageError(`Imagem com dimensões inválidas (de 1 a ${MAX_IMAGE_SIDE} px por lado).`);
}

/**
 * Do APP1 EXIF fica SÓ a orientação (tag 0x0112 do IFD0, 2–8): sem ela a foto de celular em pé aparece deitada. Devolve um APP1
 * mínimo novo (TIFF Intel com 1 entrada), nunca bytes do original; EXIF ilegível ou Orientation 1/ausente/inválida → null.
 */
function orientationOnly(payload: Buffer): Buffer | null {
  try {
    if (payload.toString("latin1", 0, 6) !== "Exif\0\0") return null;
    const t = payload.subarray(6); const order = t.toString("latin1", 0, 2);
    if (order !== "II" && order !== "MM") return null;
    const le = order === "II";
    const u16 = (o: number) => (le ? t.readUInt16LE(o) : t.readUInt16BE(o)); const u32 = (o: number) => (le ? t.readUInt32LE(o) : t.readUInt32BE(o));
    if (u16(2) !== 42) return null;
    const ifd = u32(4); const n = u16(ifd);
    for (let k = 0; k < n; k++) {
      const e = ifd + 2 + k * 12;
      if (u16(e) !== 0x0112) continue;
      const v = u16(e + 2) === 3 && u32(e + 4) === 1 ? u16(e + 8) : 0;
      if (v < 2 || v > 8) return null;
      const tiff = Buffer.from([0x49, 0x49, 0x2a, 0, 8, 0, 0, 0, 1, 0, 0x12, 0x01, 3, 0, 1, 0, 0, 0, v, 0, 0, 0, 0, 0, 0, 0]);
      const body = Buffer.concat([Buffer.from("Exif\0\0", "latin1"), tiff]);
      const head = Buffer.from([0xff, 0xe1, 0, 0]); head.writeUInt16BE(body.length + 2, 2);
      return Buffer.concat([head, body]);
    }
    return null;
  } catch { return null; }                                                       // EXIF malformado: a foto segue, sem EXIF
}

export function detectImageType(b: Buffer): SanitizedImage["type"] | null {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.length >= 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (b.length >= 12 && b.toString("latin1", 0, 4) === "RIFF" && b.toString("latin1", 8, 12) === "WEBP") return "image/webp";
  return null;
}

/**
 * JPEG: copia segmentos, descartando APP1 (EXIF/XMP — do EXIF fica só a orientação, no mesmo lugar), APP12, APP13 (IPTC) e COM;
 * o resto (APP0, ICC, tabelas, imagem) fica. Todo SOF tem as dimensões conferidas.
 */
function stripJpeg(b: Buffer, seen: (side: number) => void): Buffer {
  const out: Buffer[] = [b.subarray(0, 2)];
  let i = 2; let oriented = false;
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
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      if (len < 7) throw new InvalidImageError();
      checkSize(b.readUInt16BE(i + 7), b.readUInt16BE(i + 5), seen);                    // SOFn: precisão, altura, largura
    }
    if (marker === 0xe1 && !oriented) { const o = orientationOnly(seg.subarray(4)); if (o) { out.push(o); oriented = true; } }
    const drop = marker === 0xe1 || marker === 0xec || marker === 0xed || marker === 0xfe;
    if (!drop) out.push(seg);
    i += 2 + len;
  }
  throw new InvalidImageError();
}

/** PNG: percorre chunks (tamanho conferido), descarta tEXt/zTXt/iTXt/eXIf/tIME; exige IHDR primeiro (dimensões conferidas) e IEND. */
function stripPng(b: Buffer, seen: (side: number) => void): Buffer {
  const out: Buffer[] = [b.subarray(0, 8)];
  let i = 8; let ended = false;
  while (i + 12 <= b.length) {
    const len = b.readUInt32BE(i); const type = b.toString("latin1", i + 4, i + 8);
    if (!/^[A-Za-z]{4}$/.test(type) || i + 12 + len > b.length) throw new InvalidImageError();
    if ((i === 8) !== (type === "IHDR")) throw new InvalidImageError();
    if (type === "IHDR") { if (len !== 13) throw new InvalidImageError(); checkSize(b.readUInt32BE(i + 8), b.readUInt32BE(i + 12), seen); }
    const chunk = b.subarray(i, i + 12 + len);
    if (!["tEXt", "zTXt", "iTXt", "eXIf", "tIME"].includes(type)) out.push(chunk);
    i += 12 + len;
    if (type === "IEND") { ended = true; break; }
  }
  if (!ended) throw new InvalidImageError();
  return Buffer.concat(out);
}

/** WebP (RIFF): descarta chunks EXIF/XMP, zera as flags correspondentes do VP8X e recalcula o tamanho; VP8X/VP8/VP8L com dimensões conferidas. */
function stripWebp(b: Buffer, seen: (side: number) => void): Buffer {
  const riffSize = b.readUInt32LE(4);
  if (riffSize + 8 > b.length || riffSize < 4) throw new InvalidImageError();
  const chunks: Buffer[] = [];
  let i = 12; let hasImage = false;
  while (i + 8 <= riffSize + 8) {
    const id = b.toString("latin1", i, i + 4); const len = b.readUInt32LE(i + 4); const padded = len + (len % 2);
    if (i + 8 + len > b.length) throw new InvalidImageError();
    let chunk = b.subarray(i, i + 8 + padded > b.length ? i + 8 + len : i + 8 + padded);
    if (id === "VP8 " || id === "VP8L" || id === "ANIM") hasImage = true;
    const d = i + 8;                                                             // início dos dados do chunk
    if (id === "VP8X") checkSize(b.readUIntLE(d + 4, 3) + 1, b.readUIntLE(d + 7, 3) + 1, seen);
    if (id === "VP8 ") checkSize(b.readUInt16LE(d + 6) & 0x3fff, b.readUInt16LE(d + 8) & 0x3fff, seen);
    if (id === "VP8L") { const bits = b.readUInt32LE(d + 1); checkSize((bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1, seen); }
    if (id === "VP8X") { chunk = Buffer.from(chunk); chunk[8] &= ~(0x08 | 0x04); }  // flags EXIF (bit 3) e XMP (bit 2)
    if (id !== "EXIF" && id !== "XMP ") chunks.push(chunk);
    i += 8 + padded;
  }
  if (!hasImage) throw new InvalidImageError();
  const body = Buffer.concat(chunks);
  const header = Buffer.alloc(12); header.write("RIFF", 0, "latin1"); header.writeUInt32LE(body.length + 4, 4); header.write("WEBP", 8, "latin1");
  return Buffer.concat([header, body]);
}

/** `maxSide`: limite menor que o geral, para quem precisa (logo do parceiro). Sem ele, nada muda. */
export function sanitizeImage(input: Buffer, { maxSide }: { maxSide?: number } = {}): SanitizedImage {
  const type = detectImageType(input);
  const seen = (side: number) => { if (maxSide && side > maxSide) throw new ImageTooLargeError(maxSide); };
  try {
    if (type === "image/jpeg") return { type, ext: "jpg", data: stripJpeg(input, seen) };
    if (type === "image/png") return { type, ext: "png", data: stripPng(input, seen) };
    if (type === "image/webp") return { type, ext: "webp", data: stripWebp(input, seen) };
  } catch (e) { if (e instanceof InvalidImageError) throw e; throw new InvalidImageError(); }
  throw new InvalidImageError();
}
