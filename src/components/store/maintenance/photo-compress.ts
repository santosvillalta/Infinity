/**
 * Compressão no navegador ANTES do envio (celular com dados móveis): lado maior ≤ 1600 px, JPEG 0,85.
 * Reencodar pelo canvas também descarta EXIF/GPS. O servidor NÃO confia nisto — valida e limpa de novo.
 */
const ACCEPTED = ["image/jpeg", "image/png", "image/webp"];
const MAX_SIDE = 1600;

export class PhotoError extends Error {}

export async function compressPhoto(file: File): Promise<Blob> {
  if (!ACCEPTED.includes(file.type)) throw new PhotoError("Formato não aceito. Use foto JPG, PNG ou WebP.");
  let bitmap: ImageBitmap;
  try { bitmap = await createImageBitmap(file); } catch { throw new PhotoError("Não conseguimos ler esta foto. Tente outra."); }
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(1, Math.round(bitmap.width * scale)); const h = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement("canvas"); canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext("2d"); if (!ctx) throw new PhotoError("Não conseguimos preparar a foto.");
  ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, w, h);               // PNG transparente vira fundo branco
  ctx.drawImage(bitmap, 0, 0, w, h); bitmap.close();
  const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, "image/jpeg", 0.85));
  if (!blob) throw new PhotoError("Não conseguimos preparar a foto.");
  return blob;
}
