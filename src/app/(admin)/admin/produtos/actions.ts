"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireStepUp } from "@/modules/auth/step-up";
import { runAdminAction, formToObject, type ActionState } from "@/lib/admin-action";
import { backWith } from "@/lib/admin-feedback";
import { fromDecimal } from "@/lib/money";
import { db } from "@/lib/db";
import * as P from "@/modules/products/products.service";
import { setChannelPrice } from "@/modules/pricing/pricing.service";
import { adjustStock } from "@/modules/inventory/inventory.service";
import { getFileStorage, MAX_IMAGE_BYTES } from "@/modules/storage/storage.service";
import { InvalidImageError, sanitizeImage, type SanitizedImage } from "@/modules/quotes/image-sanitize";
import { requirePermission } from "@/modules/auth/rbac";
import { uuid } from "@/modules/products/products.schema";
import { ProductStatus } from "@/generated/prisma/enums";
import { productStatusLabels } from "@config/labels";

const CHECKS = ["allowBackorder", "isFeatured", "needsReview"];
/** Volta para a aba de origem do produto com a mensagem da ação. */
const back = (id: string, tab: string, r: { error?: string }, ok: string) => {
  revalidatePath(`/admin/produtos/${id}`); revalidatePath("/admin/produtos");
  backWith(`/admin/produtos/${id}?aba=${tab}`, r, ok);
};
const tabOf = (fd: FormData, fallback: string) => String(fd.get("$tab") || fallback);

export async function createProductAction(_: ActionState, fd: FormData): Promise<ActionState> {
  let id = "";
  const r = await runAdminAction(async (u) => { id = (await P.createProduct(u, formToObject(fd, CHECKS))).id; });
  if (r.error) return r;
  redirect(`/admin/produtos/${id}?msg=${encodeURIComponent("Produto criado como rascunho. Complete as abas para poder publicar.")}`);
}

/** Salva os campos de UMA aba — o rascunho pode ficar incompleto (nada exigido só na publicação é cobrado aqui). */
/**
 * 2ª revisão do #69 (N-3): troca de categoria (a promoção da categoria passa a valer no preço do produto). 3ª revisão (R3-4): em
 * QUALQUER situação do produto — antes só no publicado, e tirar da loja → mudar → publicar (sem código) contornava.
 */
async function categoryChange(id: string, raw: Record<string, unknown>) {
  if (!("categoryId" in raw)) return false;
  const p = await db.product.findUnique({ where: { id }, select: { categoryId: true } });
  return !!p && (p.categoryId ?? "") !== String(raw.categoryId ?? "");
}

export async function updateProductAction(fd: FormData) {
  const id = String(fd.get("$id")); const tab = tabOf(fd, "informacoes");
  const checks = String(fd.get("$checks") ?? "").split(",").filter(Boolean);
  const raw = formToObject(fd, checks) as Record<string, unknown>;
  // medidas chegam em unidades de gente (kg, cm) e viram g/mm no servidor
  if (tab === "medidas") {
    const g = (k: string, f: number) => { const v = String(fd.get(k) ?? "").replace(",", ".").trim(); return v ? Math.round(Number(v) * f) : null; };
    Object.assign(raw, { weightGrams: g("weightKg", 1000), heightMm: g("heightCm", 10), widthMm: g("widthCm", 10), lengthMm: g("lengthCm", 10) });
    for (const k of ["weightKg", "heightCm", "widthCm", "lengthCm"]) delete raw[k];
  }
  const r = await runAdminAction(async (u) => {
    await requireStepUp(u, fd, (await categoryChange(id, raw)) ? "product.category" : "product.edit_live");
    delete raw.stepUpCode; await P.updateProduct(u, id, raw); });
  back(id, tab, r, "Alterações salvas.");
}

export async function setStatusAction(fd: FormData) {
  const id = String(fd.get("$id")); const status = String(fd.get("status")) as ProductStatus;
  const r = await runAdminAction(async (u) => { await P.setProductStatus(u, id, status); });
  back(id, tabOf(fd, "informacoes"), r, status === "active" ? "Produto publicado: já aparece na loja." : `Situação alterada para “${productStatusLabels[status]?.label ?? status}”.`);
}

/** Ação rápida da lista (publicar/tirar do ar/destacar) — mesmos services da edição completa. */
export async function quickProductAction(fd: FormData) {
  const id = String(fd.get("$id")); const op = String(fd.get("op"));
  const r = await runAdminAction(async (u) => {
    if (op === "publish") await P.setProductStatus(u, id, "active");
    else if (op === "unpublish") await P.setProductStatus(u, id, "inactive");
    else if (op === "feature") await P.updateProduct(u, id, { isFeatured: fd.get("value") === "true" });
  });
  revalidatePath("/admin/produtos");
  const nome = (await db.product.findUnique({ where: { id }, select: { name: true } }))?.name ?? "Produto";
  backWith(`/admin/produtos${String(fd.get("$qs") ?? "")}`, r, op === "publish" ? `“${nome}” publicado.` : op === "unpublish" ? `“${nome}” saiu da loja.` : `Destaque de “${nome}” atualizado.`);
}

export async function addOfferAction(fd: FormData) {
  const id = String(fd.get("$id"));
  const r = await runAdminAction(async (u) => { await P.addOffer(u, id, formToObject(fd, ["isDefault", "isActive", "needsReview"])); });
  back(id, "venda", r, `Opção “${String(fd.get("label") ?? "")}” criada. Defina o preço dela abaixo.`);
}
export async function toggleOfferAction(fd: FormData) {
  const id = String(fd.get("$id")); const offerId = String(fd.get("offerId")); const isActive = fd.get("isActive") === "true";
  const r = await runAdminAction(async (u) => {
    const offer = await db.productOffer.findUnique({ where: { id: offerId }, select: { productId: true } });
    if (!offer || offer.productId !== id) return { error: "Esta opção de venda não pertence a este produto." };
    await P.updateOffer(u, offerId, { isActive });
  });
  back(id, "venda", r, isActive ? "Opção de venda reativada." : "Opção de venda desativada.");
}

/** Preço da opção: o mesmo `setChannelPrice` da tela de Preços (histórico + auditoria), preservando promo/atacado. */
export async function setOfferPriceAction(fd: FormData) {
  const id = String(fd.get("$id")); const offerId = String(fd.get("offerId"));
  const r = await runAdminAction(async (u) => {
    await requireStepUp(u, fd, "price.set");                         // revisão do #69 (P-2): preço muda o que o cliente paga
    const price = String(fd.get("price") ?? "").trim();
    if (!price) return { error: "Informe o preço de venda." };
    const offer = await db.productOffer.findUnique({ where: { id: offerId }, select: { productId: true } });
    if (!offer || offer.productId !== id) return { error: "Esta opção de venda não pertence a este produto." }; // anti-IDOR
    const current = await db.channelPrice.findFirst({ where: { offerId, channel: { code: "site" } } });
    await setChannelPrice(u, { channelCode: "site", offerId, regularPriceCents: fromDecimal(price), isActive: true,
      promoPriceCents: current?.promoPriceCents, promoStartsAt: current?.promoStartsAt, promoEndsAt: current?.promoEndsAt,
      wholesalePriceCents: current?.wholesalePriceCents, wholesaleMinQty: current?.wholesaleMinQty });
  });
  back(id, "venda", r, "Preço salvo. O histórico de preços foi registrado.");
}

export async function adjustStockAction(fd: FormData) {
  const id = String(fd.get("$id"));
  const r = await runAdminAction(async (u) => { await adjustStock(u, { productId: id, kind: fd.get("kind"), quantity: fd.get("quantity"), reason: fd.get("reason"), note: fd.get("note") || null }); });
  const k = String(fd.get("kind"));
  back(id, "estoque", r, k === "entrada" ? "Entrada registrada." : k === "saida" ? "Saída registrada." : "Contagem registrada: o estoque foi corrigido para o valor informado.");
}

export async function addBundleComponentAction(fd: FormData) {
  const id = String(fd.get("$id"));
  const r = await runAdminAction(async (u) => {
    await requireStepUp(u, fd, "bundle.change");                         // 2ª revisão do #69 (N-3): a composição do kit muda o que ele custa
    const atuais = await db.bundleItem.findMany({ where: { bundleProductId: id } });
    const comp = String(fd.get("componentProductId") ?? ""); const qty = Number(fd.get("quantity") ?? 0);
    if (!comp) return { error: "Escolha a peça que faz parte do kit." };
    const semEle = atuais.filter((a) => a.componentProductId !== comp).map((a) => ({ componentProductId: a.componentProductId, quantity: a.quantity }));
    await P.setBundleItems(u, id, [...semEle, { componentProductId: comp, quantity: qty }]);
  });
  back(id, "venda", r, "Composição do kit atualizada.");
}
export async function removeBundleComponentAction(fd: FormData) {
  const id = String(fd.get("$id")); const comp = String(fd.get("componentProductId"));
  const r = await runAdminAction(async (u) => {
    await requireStepUp(u, fd, "bundle.change");                         // 2ª revisão do #69 (N-3): a composição do kit muda o que ele custa
    const atuais = await db.bundleItem.findMany({ where: { bundleProductId: id } });
    await P.setBundleItems(u, id, atuais.filter((a) => a.componentProductId !== comp).map((a) => ({ componentProductId: a.componentProductId, quantity: a.quantity })));
  });
  back(id, "venda", r, "Peça removida do kit.");
}

export async function addAliasAction(fd: FormData) {
  const id = String(fd.get("$id"));
  const r = await runAdminAction(async (u) => { await P.addAlias(u, id, formToObject(fd)); });
  back(id, "seo", r, "Identificador externo adicionado.");
}
export async function removeAliasAction(fd: FormData) {
  const id = String(fd.get("$id"));
  const r = await runAdminAction(async (u) => { await P.removeAlias(u, String(fd.get("alias"))); });
  back(id, "seo", r, "Identificador externo removido.");
}

/**
 * Envio de uma ou várias fotos (arrastar e soltar ou escolher). R-10: o tipo vem do CONTEÚDO (`sanitizeImage`, a mesma
 * dos anexos de cliente), nunca do `file.type` do navegador; EXIF/GPS e textos embutidos saem; a extensão e o
 * Content-Type seguem o tipo detectado. O lote inteiro é conferido antes de gravar qualquer arquivo.
 */
export async function uploadImageAction(fd: FormData) {
  const id = String(fd.get("$id"));
  const r = await runAdminAction(async (u) => {
    requirePermission(u, "products.write");                           // antes de gravar: `P.addImage` só confere DEPOIS do arquivo no ar
    if (!uuid.safeParse(id).success) return { error: "Produto não encontrado." };   // o id vira prefixo da chave no armazenamento
    const files = fd.getAll("file").filter((f): f is File => f instanceof File && f.size > 0);
    if (files.length === 0) return { error: "Selecione ao menos uma foto." };
    for (const file of files) if (file.size > MAX_IMAGE_BYTES) return { error: `“${file.name}” tem mais de 5 MB.` };
    const images: SanitizedImage[] = [];
    for (const file of files) {
      try { images.push(sanitizeImage(Buffer.from(await file.arrayBuffer()))); }
      catch (e) { if (e instanceof InvalidImageError) return { error: `“${file.name}” não é uma imagem JPG, PNG ou WebP válida.` }; throw e; }
    }
    for (const img of images) {
      const { url } = await getFileStorage().put(`products/${id}/${crypto.randomUUID()}.${img.ext}`, img.data, img.type);
      await P.addImage(u, id, { url, alt: String(fd.get("alt") ?? "") || null });
    }
  });
  back(id, "fotos", r, "Foto(s) enviada(s).");
}
async function imageBelongs(imageId: string, productId: string) {
  return (await db.productImage.findUnique({ where: { id: imageId }, select: { productId: true } }))?.productId === productId;
}
export async function removeImageAction(fd: FormData) {
  const id = String(fd.get("$id")); const imageId = String(fd.get("imageId"));
  const r = await runAdminAction(async (u) => { if (!(await imageBelongs(imageId, id))) return { error: "Foto não encontrada neste produto." }; await P.removeImage(u, imageId); });
  back(id, "fotos", r, "Foto removida.");
}
export async function setPrimaryImageAction(fd: FormData) {
  const id = String(fd.get("$id")); const imageId = String(fd.get("imageId"));
  const r = await runAdminAction(async (u) => { if (!(await imageBelongs(imageId, id))) return { error: "Foto não encontrada neste produto." }; await P.setPrimaryImage(u, imageId); });
  back(id, "fotos", r, "Foto principal definida.");
}
export async function moveImageAction(fd: FormData) {
  const id = String(fd.get("$id")); const imageId = String(fd.get("imageId"));
  const r = await runAdminAction(async (u) => { if (!(await imageBelongs(imageId, id))) return { error: "Foto não encontrada neste produto." }; await P.moveImage(u, imageId, fd.get("dir") === "up" ? "up" : "down"); });
  back(id, "fotos", r, "Ordem das fotos atualizada.");
}
