/**
 * ENVIO de UM vídeo de PRODUTO pelo painel (`POST /api/painel/produtos/[id]/videos` — fora do middleware do `/admin`, que corta o corpo em
 * 10 MB; Server Actions limitam a 1 MB). Molde: `portfolio-upload-route.ts` e `product-image-upload-route.ts`.
 * Defesas ANTES de ler o corpo: as comuns do painel (`guardPanelUpload`: mesma origem (CSRF) → tamanho declarado (sem ele, recusa) →
 * `products.write` → multipart → limite por pessoa) → produto existe. Depois: tamanho real de cada parte → tipo pelo CONTEÚDO e limpeza
 * (`validateProductVideo`) → serviço (trava, tetos, nada órfão). Um arquivo por envio.
 */
import { db } from "@/lib/db";
import { DomainError, NotFoundError } from "@/lib/errors";
import { guardPanelUpload, isUploadFile, panelJson as json } from "@/lib/panel-upload-guard";
import { createRateLimiter } from "@/lib/rate-limit";
import type { SessionUser } from "@/modules/auth/rbac";
import { validateProductVideo } from "@/modules/product-videos/product-video-validate";
import { addVideo } from "@/modules/product-videos/product-videos.service";
import { uuid } from "@/modules/products/products.schema";
import { productVideoLimits as L } from "@config/product-videos";

const limiter = createRateLimiter(L.uploadRate);
const TOO_BIG = "Arquivo grande demais. O vídeo pode ter até 20 MB.";

export async function handleProductVideoUpload(req: Request, user: SessionUser, productId: string): Promise<Response> {
  const recusa = guardPanelUpload(req, user, { permission: "products.write", requestMaxBytes: L.requestMaxBytes, tooBig: TOO_BIG,
    forbidden: "Sem permissão para cadastrar vídeos de produto.", limiter, rateKey: "produto-video" });
  if (recusa) return recusa;
  // o id vira prefixo da chave no armazenamento; produto inexistente não deixa arquivo órfão
  if (!uuid.safeParse(productId).success || !(await db.product.findFirst({ where: { id: productId, deletedAt: null }, select: { id: true } }))) {
    return json(404, { error: "Produto não encontrado." });
  }
  let form: FormData;
  try { form = await req.formData(); } catch { return json(400, { error: "Não foi possível ler o envio." }); }
  const file = form.get("file"); const poster = form.get("poster");
  if (!isUploadFile(file) || file.size === 0) return json(400, { error: "Escolha um vídeo.", field: "file" });
  if (file.size > L.videoMaxBytes) return json(413, { error: TOO_BIG, field: "file" });
  if (isUploadFile(poster) && poster.size > L.posterMaxBytes) return json(413, { error: "A capa do vídeo é grande demais.", field: "file" });
  try {
    const upload = validateProductVideo({ bytes: Buffer.from(await file.arrayBuffer()), name: file.name, declaredType: file.type,
      poster: isUploadFile(poster) && poster.size ? Buffer.from(await poster.arrayBuffer()) : null });
    const r = await addVideo(user, productId, { file: upload, alt: form.get("alt") });
    return json(200, { ok: true, id: r.id });
  } catch (e) {
    if (e instanceof NotFoundError) return json(404, { error: e.message });
    if (e instanceof DomainError) return json(400, { error: e.message, field: e.field ?? null });
    console.error("[produto:video]", (e as Error).name);                          // sem conteúdo, nome de arquivo nem caminho
    return json(500, { error: "Não foi possível enviar agora. Tente de novo em instantes." });
  }
}
