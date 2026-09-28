/**
 * ANEXOS DO ATENDIMENTO — validação PURA, antes de qualquer gravação.
 *  - tipo decidido pelo CONTEÚDO (assinatura/estrutura), nunca pela extensão ou pelo tipo declarado pelo navegador;
 *    extensão e tipo declarado só podem CONFIRMAR o detectado (divergência = recusado);
 *  - imagens: `sanitizeImage` (JPEG/PNG/WebP percorridos; EXIF/GPS/XMP/comentários removidos);
 *  - PDF: cabeçalho + fim de arquivo + recusa de conteúdo ativo (JavaScript, ação automática, arquivo embutido,
 *    formulário XFA, mídia). NÃO é antivírus: PDF com objetos comprimidos pode esconder conteúdo — mitigado por
 *    armazenamento privado, download como anexo (nunca inline), `nosniff` e CSP sandbox. Scanner = melhoria futura.
 *  - nome só para EXIBIÇÃO (saneado, curto); a chave no armazenamento é gerada no servidor.
 */
import { InvalidImageError, sanitizeImage } from "@/modules/quotes/image-sanitize";
import { supportConfig } from "@config/support";

export type SupportFileType = "image/jpeg" | "image/png" | "image/webp" | "application/pdf";
export type ValidatedFile = { type: SupportFileType; ext: string; data: Buffer; fileName: string };
export class InvalidAttachmentError extends Error { constructor(msg: string) { super(msg); this.name = "InvalidAttachmentError"; } }

const PDF_ACTIVE = /\/(JavaScript|JS|Launch|EmbeddedFile|EmbeddedFiles|OpenAction|AA|RichMedia|XFA|SubmitForm|ImportData)\b/;

export function checkPdf(b: Buffer): Buffer {
  if (b.length < 64 || b.toString("latin1", 0, 5) !== "%PDF-") throw new InvalidAttachmentError("PDF inválido.");
  const tail = b.toString("latin1", Math.max(0, b.length - 2048));
  if (!tail.includes("%%EOF")) throw new InvalidAttachmentError("PDF incompleto ou corrompido.");
  if (PDF_ACTIVE.test(b.toString("latin1"))) throw new InvalidAttachmentError("Este PDF tem conteúdo ativo (script, ação automática ou arquivo embutido) e não pode ser enviado. Salve como PDF simples ou envie uma foto.");
  return b;
}

/** Nome para exibir: só o nome-base, sem caminho/controle/bidi, curto, com a extensão do tipo REAL. */
export function displayName(raw: string | null | undefined, ext: string): string {
  const base = String(raw ?? "").split(/[\\/]/).pop() ?? "";
  const clean = base.replace(/[\u0000-\u001f\u007f​-‏‪-‮⁦-⁩"<>|*?:]/g, "").replace(/\s+/g, " ").trim();
  const stem = clean.replace(/\.[^.]*$/, "").slice(0, supportConfig.attachments.fileNameMax - ext.length - 1).trim();
  return `${stem || "anexo"}.${ext}`;
}

const DECLARED_OK = (declared: string, detected: SupportFileType) => {
  const d = declared.toLowerCase().split(";")[0].trim();
  return d === "" || d === "application/octet-stream" || d === detected || (detected === "image/jpeg" && (d === "image/jpg" || d === "image/pjpeg"));
};

export function validateSupportFile(f: { bytes: Buffer; name?: string | null; declaredType?: string | null }): ValidatedFile {
  if (!f.bytes.length) throw new InvalidAttachmentError("Arquivo vazio.");
  if (f.bytes.length > supportConfig.attachments.maxBytes) throw new InvalidAttachmentError(`Cada arquivo pode ter até ${Math.round(supportConfig.attachments.maxBytes / 1024 / 1024)} MB.`);
  let type: SupportFileType; let data: Buffer; let ext: string;
  if (f.bytes.toString("latin1", 0, 5) === "%PDF-") { type = "application/pdf"; data = checkPdf(f.bytes); ext = "pdf"; }
  else {
    try { const img = sanitizeImage(f.bytes); type = img.type; data = img.data; ext = img.ext; }
    catch (e) { if (e instanceof InvalidImageError) throw new InvalidAttachmentError("Tipo de arquivo não aceito. Envie JPG, PNG, WebP ou PDF."); throw e; }
  }
  const allowed = supportConfig.attachments.extensions[type] ?? [];
  const nameExt = /\.([a-z0-9]{1,8})$/i.exec(String(f.name ?? ""))?.[1]?.toLowerCase();
  if (nameExt && !allowed.includes(nameExt)) throw new InvalidAttachmentError("A extensão do arquivo não corresponde ao conteúdo.");
  if (f.declaredType && !DECLARED_OK(f.declaredType, type)) throw new InvalidAttachmentError("O tipo do arquivo não corresponde ao conteúdo.");
  return { type, ext, data, fileName: displayName(f.name, nameExt && allowed.includes(nameExt) ? nameExt : ext) };
}
