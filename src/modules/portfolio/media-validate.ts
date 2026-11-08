/**
 * ARQUIVO ENVIADO NA TELA TRABALHOS — validação PURA, antes de qualquer gravação (TRABALHOS_E_MANUTENCAO.md §4):
 *  - tipo decidido pelo CONTEÚDO (assinatura), nunca pela extensão ou pelo tipo declarado; estes só podem CONFIRMAR o detectado;
 *  - foto: JPEG/PNG/WebP percorrido e sem EXIF/GPS (`sanitizeImage`, o mesmo das fotos de clientes); vídeo: MP4/H.264 limpo
 *    (`inspectAndCleanMp4`) + capa obrigatória, tratada como foto;
 *  - SVG, HTML, GIF, HEIC, PDF e o resto: recusados. O nome do arquivo nunca é guardado (a chave é gerada no servidor).
 * Mesma regra de assinatura do `validateSupportFile` (atendimento); unificar quando o V-68 (upload de foto de produto) entrar.
 */
import { DomainError } from "@/lib/errors";
import { detectImageType, InvalidImageError, sanitizeImage, type SanitizedImage } from "@/modules/quotes/image-sanitize";
import { portfolioLimits as L } from "@config/portfolio";
import { imageSize } from "./image-size";
import { InvalidVideoError, inspectAndCleanMp4 } from "./mp4-inspect";

export class InvalidPortfolioFileError extends DomainError {
  constructor(message: string) { super(message, "invalid_file", "file"); this.name = "InvalidPortfolioFileError"; }
}

export type PortfolioImage = { contentType: SanitizedImage["type"]; ext: SanitizedImage["ext"]; data: Buffer; width: number; height: number };
export type PortfolioUpload =
  | ({ kind: "image" } & PortfolioImage)
  | { kind: "video"; contentType: "video/mp4"; ext: "mp4"; data: Buffer; width: number; height: number; durationMs: number; poster: PortfolioImage };

const IMAGE_EXT: Record<SanitizedImage["type"], string[]> = { "image/jpeg": ["jpg", "jpeg"], "image/png": ["png"], "image/webp": ["webp"] };
const VIDEO_EXT = ["mp4", "m4v", "mov"];
const VIDEO_DECLARED = ["video/mp4", "video/quicktime", "video/x-m4v"];
const mb = (n: number) => Math.round(n / 1024 / 1024);
const fail = (msg: string) => new InvalidPortfolioFileError(msg);

function cleanImage(bytes: Buffer, broken: string): PortfolioImage {
  try {
    const img = sanitizeImage(bytes);
    return { contentType: img.type, ext: img.ext, data: img.data, ...imageSize(img.data, img.type) };
  } catch (e) { if (e instanceof InvalidImageError) throw fail(broken); throw e; }
}

const NO_POSTER = "Falta a capa do vídeo. Escolha um quadro do vídeo ou uma foto para capa.";
/**
 * CAPA de vídeo (no envio do vídeo e no "Trocar capa" — TRABALHOS_E_MANUTENCAO.md §12): foto JPG/PNG/WebP decidida pelo CONTEÚDO, até
 * `posterMaxBytes`, percorrida e sem EXIF/GPS (a mesma limpeza das fotos). SVG, HTML, GIF e o resto: recusados.
 */
export function validatePortfolioPoster(poster: Buffer): PortfolioImage {
  if (!poster.length) throw fail(NO_POSTER);
  if (poster.length > L.posterMaxBytes) throw fail(`A capa do vídeo pode ter até ${mb(L.posterMaxBytes)} MB.`);
  if (!detectImageType(poster)) throw fail("A capa do vídeo precisa ser uma foto JPG, PNG ou WebP.");
  return cleanImage(poster, "A capa do vídeo está corrompida. Escolha outro quadro ou uma foto para capa.");
}

export function validatePortfolioFile(f: { bytes: Buffer; name?: string | null; declaredType?: string | null; poster?: Buffer | null }): PortfolioUpload {
  if (!f.bytes.length) throw fail("Arquivo vazio.");
  const nameExt = /\.([a-z0-9]{1,8})$/i.exec(String(f.name ?? ""))?.[1]?.toLowerCase();
  const declared = String(f.declaredType ?? "").toLowerCase().split(";")[0].trim();
  const declaredOk = (accepted: string[]) => declared === "" || declared === "application/octet-stream" || accepted.includes(declared);

  const imageType = detectImageType(f.bytes);
  if (imageType) {
    if (f.bytes.length > L.photoMaxBytes) throw fail(`Cada foto pode ter até ${mb(L.photoMaxBytes)} MB.`);
    if (nameExt && !IMAGE_EXT[imageType].includes(nameExt)) throw fail("A extensão do arquivo não corresponde ao conteúdo.");
    if (!declaredOk(imageType === "image/jpeg" ? [imageType, "image/jpg", "image/pjpeg"] : [imageType])) throw fail("O tipo do arquivo não corresponde ao conteúdo.");
    return { kind: "image", ...cleanImage(f.bytes, "Esta foto está corrompida ou incompleta. Tente outra.") };
  }

  if (f.bytes.length >= 12 && f.bytes.toString("latin1", 4, 8) === "ftyp") {
    if (f.bytes.length > L.videoMaxBytes) throw fail(`Cada vídeo pode ter até ${mb(L.videoMaxBytes)} MB.`);
    if (nameExt && !VIDEO_EXT.includes(nameExt)) throw fail("A extensão do arquivo não corresponde ao conteúdo.");
    if (!declaredOk(VIDEO_DECLARED)) throw fail("O tipo do arquivo não corresponde ao conteúdo.");
    let v;
    try { v = inspectAndCleanMp4(f.bytes, { maxMs: L.videoMaxMs }); }
    catch (e) { if (e instanceof InvalidVideoError) throw fail(e.message); throw e; }
    if (!f.poster?.length) throw fail(NO_POSTER);
    return { kind: "video", contentType: "video/mp4", ext: "mp4", data: v.data, width: v.width, height: v.height, durationMs: v.durationMs,
      poster: validatePortfolioPoster(f.poster) };
  }

  throw fail("Tipo de arquivo não aceito. Envie foto JPG, PNG ou WebP, ou vídeo MP4.");
}
