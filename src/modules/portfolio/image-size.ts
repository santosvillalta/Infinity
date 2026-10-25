/**
 * Largura e altura lidas do CABEÇALHO da imagem (puro, sem dependência) — a loja reserva o espaço certo e a página não "pula".
 * Recebe a imagem já validada por `sanitizeImage` (tipo pelo conteúdo). Sem dimensão legível, zero ou absurda = recusada.
 */
import { InvalidImageError, type SanitizedImage } from "@/modules/quotes/image-sanitize";

const MAX_SIDE = 20_000;
const SOF = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);

function jpegSize(b: Buffer) {
  let i = 2;
  while (i + 9 <= b.length) {
    if (b[i] !== 0xff) return null;
    const m = b[i + 1];
    if (m === 0xff) { i += 1; continue; }
    if (m === 0xd8 || (m >= 0xd0 && m <= 0xd7)) { i += 2; continue; }
    if (m === 0xd9 || m === 0xda) return null;                              // fim ou dados da imagem antes do SOF
    if (SOF.has(m)) return { height: b.readUInt16BE(i + 5), width: b.readUInt16BE(i + 7) };
    i += 2 + b.readUInt16BE(i + 2);
  }
  return null;
}
function webpSize(b: Buffer) {
  const id = b.toString("latin1", 12, 16); const d = 20;
  if (id === "VP8X" && b.length >= d + 10) return { width: 1 + b.readUIntLE(d + 4, 3), height: 1 + b.readUIntLE(d + 7, 3) };
  if (id === "VP8 " && b.length >= d + 10) return { width: b.readUInt16LE(d + 6) & 0x3fff, height: b.readUInt16LE(d + 8) & 0x3fff };
  if (id === "VP8L" && b.length >= d + 5) {
    const [b0, b1, b2, b3] = [b[d + 1], b[d + 2], b[d + 3], b[d + 4]];
    return { width: 1 + (((b1 & 0x3f) << 8) | b0), height: 1 + (((b3 & 0x0f) << 10) | (b2 << 2) | ((b1 & 0xc0) >> 6)) };
  }
  return null;
}

export function imageSize(b: Buffer, type: SanitizedImage["type"]): { width: number; height: number } {
  const s = type === "image/jpeg" ? jpegSize(b)
    : type === "image/png" ? (b.length >= 24 && b.toString("latin1", 12, 16) === "IHDR" ? { width: b.readUInt32BE(16), height: b.readUInt32BE(20) } : null)
    : webpSize(b);
  if (!s || s.width < 1 || s.height < 1 || s.width > MAX_SIDE || s.height > MAX_SIDE) throw new InvalidImageError();
  return s;
}
