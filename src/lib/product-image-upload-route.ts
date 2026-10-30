/**
 * ENVIO de UMA foto de PRODUTO pelo painel (`POST /api/painel/produtos/[id]/fotos`). Rota própria porque Server Actions limitam o
 * corpo a 1 MB: a foto de 1–5 MB derrubava a página com a tela de erro do Next (Arquiteto 13,
 * docs/03-funcionalidades/ARQ13_FOTO_GRANDE_E_VITRINE.md). Molde: `portfolio-upload-route.ts`.
 * Defesas, nesta ordem, ANTES de ler o corpo: mesma origem (CSRF) → tamanho declarado (sem ele, recusa) → `products.write` →
 * multipart → limite por pessoa → produto existe. Depois: tamanho real → tipo pelo CONTEÚDO e metadados fora (`sanitizeImage`, R-10)
 * → armazenamento → `addImage` (auditoria `product.image.added`).
 */
import { db } from "@/lib/db";
import { createRateLimiter } from "@/lib/rate-limit";
import { hasPermission, type SessionUser } from "@/modules/auth/rbac";
import * as P from "@/modules/products/products.service";
import { uuid } from "@/modules/products/products.schema";
import { getFileStorage, MAX_IMAGE_BYTES, MAX_IMAGE_REQUEST_BYTES } from "@/modules/storage/storage.service";
import { InvalidImageError, sanitizeImage } from "@/modules/quotes/image-sanitize";

/** envios por pessoa do painel (instância única — ver lib/rate-limit); folgado para o cadastro de um catálogo inteiro */
export const PRODUCT_IMAGE_RATE = { max: 120, windowMs: 10 * 60_000 };
const limiter = createRateLimiter(PRODUCT_IMAGE_RATE);
/** descrição da foto (atributo `alt` na loja): curta; sem teto, o envio de 5,5 MB levaria megabytes de texto ao banco (B-1 da revisão do #159) */
export const ALT_MAX = 300;
const TOO_BIG = "A foto tem mais de 5 MB. Diminua a foto (ou tire uma captura da tela) e envie de novo.";
const json = (status: number, body: Record<string, unknown>) => Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
const isFile = (v: FormDataEntryValue): v is File => typeof v === "object" && v !== null && "arrayBuffer" in v;

export async function handleProductImageUpload(req: Request, user: SessionUser, productId: string): Promise<Response> {
  const origin = req.headers.get("origin"); const host = req.headers.get("host") ?? new URL(req.url).host;
  let originHost: string | null = null; try { originHost = origin ? new URL(origin).host : null; } catch { /* inválida */ }
  if (!originHost || originHost !== host) return json(403, { error: "Origem não permitida." });
  const declared = Number(req.headers.get("content-length") ?? "NaN");
  if (!Number.isFinite(declared) || declared > MAX_IMAGE_REQUEST_BYTES) return json(413, { error: TOO_BIG });
  if (!hasPermission(user, "products.write")) return json(403, { error: "Sem permissão para cadastrar fotos de produto." });
  if (!(req.headers.get("content-type") ?? "").startsWith("multipart/form-data")) return json(415, { error: "Formato inválido." });
  const hit = limiter.hit(`produto-foto:${user.id}`);
  if (!hit.allowed) return json(429, { error: `Muitos envios seguidos. Tente de novo em ${Math.ceil(hit.retryAfterSeconds / 60)} min.` });
  // o id vira prefixo da chave no armazenamento; produto inexistente não deixa arquivo órfão
  if (!uuid.safeParse(productId).success || !(await db.product.findFirst({ where: { id: productId, deletedAt: null }, select: { id: true } }))) {
    return json(404, { error: "Produto não encontrado." });
  }

  let form: FormData;
  try { form = await req.formData(); } catch { return json(400, { error: "Não foi possível ler o envio." }); }
  const files = form.getAll("file").filter(isFile).filter((f) => f.size > 0);
  if (files.length !== 1) return json(400, { error: files.length ? "Envie uma foto por vez." : "Escolha uma foto." });
  const file = files[0];
  const alt = String(form.get("alt") ?? "").trim();
  if (alt.length > ALT_MAX) return json(400, { error: `A descrição da foto pode ter até ${ALT_MAX} caracteres.`, field: "alt" });
  if (file.size > MAX_IMAGE_BYTES) return json(413, { error: `“${file.name}” tem mais de 5 MB. Diminua a foto e envie de novo.` });
  try {
    const img = sanitizeImage(Buffer.from(await file.arrayBuffer()));
    const { url } = await getFileStorage().put(`products/${productId}/${crypto.randomUUID()}.${img.ext}`, img.data, img.type);
    await P.addImage(user, productId, { url, alt: alt || null });
    return json(200, { ok: true });
  } catch (e) {
    if (e instanceof InvalidImageError) return json(400, { error: `“${file.name}”: ${e.message}` });
    console.error("[produto:foto]", (e as Error).name);                        // sem conteúdo, nome de arquivo nem caminho
    return json(500, { error: "Não foi possível enviar agora. Tente de novo em instantes." });
  }
}
