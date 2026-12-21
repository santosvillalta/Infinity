/**
 * ENVIO da LOGO de um parceiro pelo painel (`POST /api/painel/parceiros/[id]/logo` — Arq 51, PR 2, docs/03-funcionalidades/LINK_PARCEIRO.md §14).
 * Molde: `product-image-upload-route.ts` (a foto de produto), com as MESMAS defesas e na mesma ordem, ANTES de ler o corpo: as comuns do painel
 * (`guardPanelUpload`: mesma origem, tamanho declarado, `coupons.write`, multipart, limite por pessoa) → parceiro existe. Depois: tamanho real →
 * tipo pelo CONTEÚDO e metadados fora (`sanitizeImage`, R-10: só PNG, JPEG ou WebP; SVG, HTML ou executável renomeado são recusados) →
 * armazenamento → `setPartnerLogo` (trava a linha; auditoria `partner.logo.updated`). Sem código do aplicativo: a logo não dá desconto (como a
 * foto de produto). A loja mostra a versão leve (`/fotos/<v>/320/partners/…`), só para quem tem o cookie do parceiro ativo.
 */
import { db } from "@/lib/db";
import { createRateLimiter } from "@/lib/rate-limit";
import { guardPanelUpload, isUploadFile, panelJson as json } from "@/lib/panel-upload-guard";
import type { SessionUser } from "@/modules/auth/rbac";
import { setPartnerLogo } from "@/modules/partners/partners-admin.service";
import { getFileStorage } from "@/modules/storage/storage.service";
import { ImageTooLargeError, InvalidImageError, sanitizeImage } from "@/modules/quotes/image-sanitize";
import { partnersConfig as P } from "@config/partners";

/** envios por pessoa do painel: a logo muda raramente */
export const PARTNER_LOGO_RATE = { max: 20, windowMs: 10 * 60_000 };
const limiter = createRateLimiter(PARTNER_LOGO_RATE);
const MB = (n: number) => `${Math.round(n / 1024 / 1024)} MB`;
const TOO_BIG = `A logo tem mais de ${MB(P.logoMaxBytes)}. Diminua a imagem (ou exporte em PNG menor) e envie de novo.`;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function handlePartnerLogoUpload(req: Request, user: SessionUser, partnerId: string): Promise<Response> {
  const recusa = guardPanelUpload(req, user, { permission: "coupons.write", requestMaxBytes: P.logoMaxBytes + 64 * 1024, tooBig: TOO_BIG,
    forbidden: "Sem permissão para mudar parceiros.", limiter, rateKey: "parceiro-logo" });
  if (recusa) return recusa;
  // o id vira a pasta no armazenamento: parceiro inexistente não deixa arquivo órfão
  if (!UUID.test(partnerId) || !(await db.partner.findUnique({ where: { id: partnerId }, select: { id: true } }))) return json(404, { error: "Parceiro não encontrado." });

  let form: FormData;
  try { form = await req.formData(); } catch { return json(400, { error: "Não foi possível ler o envio." }); }
  const files = form.getAll("file").filter(isUploadFile).filter((f) => f.size > 0);
  if (files.length !== 1) return json(400, { error: files.length ? "Envie uma logo por vez." : "Escolha o arquivo da logo." });
  const file = files[0];
  if (file.size > P.logoMaxBytes) return json(413, { error: TOO_BIG });
  try {
    const img = sanitizeImage(Buffer.from(await file.arrayBuffer()), { maxSide: P.logoMaxSidePx });
    const { url } = await getFileStorage().put(`partners/${partnerId}/${crypto.randomUUID()}.${img.ext}`, img.data, img.type);
    await setPartnerLogo(user, partnerId, { url });
    return json(200, { ok: true });
  } catch (e) {
    if (e instanceof ImageTooLargeError) return json(400, { error: `${e.message} Diminua a imagem e envie de novo.` });
    if (e instanceof InvalidImageError) return json(400, { error: `A logo precisa ser PNG, JPEG ou WebP (SVG não é aceito). ${e.message}` });
    console.error("[parceiro:logo]", (e as Error).name);                       // sem conteúdo, nome de arquivo nem caminho
    return json(500, { error: "Não foi possível enviar agora. Tente de novo em instantes." });
  }
}
