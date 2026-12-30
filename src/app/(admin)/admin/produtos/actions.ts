"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireStepUp } from "@/modules/auth/step-up";
import { runAdminAction, formToObject, type ActionState } from "@/lib/admin-action";
import { backWith } from "@/lib/admin-feedback";
import { revalidateStore } from "@/lib/store-revalidate";
import { fromDecimal } from "@/lib/money";
import { db } from "@/lib/db";
import * as P from "@/modules/products/products.service";
import { deleteArchivedProduct } from "@/modules/products/delete-product";
import { setChannelPrice, zeroPriceWarning } from "@/modules/pricing/pricing.service";
import { adjustStock } from "@/modules/inventory/inventory.service";
import { ProductStatus } from "@/generated/prisma/enums";
import { productStatusLabels } from "@config/labels";
import { STALE_WEIGHT_FORM, unitWeightGramsFromGrams } from "@/modules/products/weight-input";
import { applyEmptyClears } from "@/modules/products/clearable-fields";
import { uuid } from "@/modules/products/products.schema";
import { labelPackConflict } from "@/modules/products/offer-label";
import { requirePermission } from "@/modules/auth/rbac";
import { moveVideo, removeVideo, updateVideoAlt } from "@/modules/product-videos/product-videos.service";

const CHECKS = ["allowBackorder", "isFeatured", "needsReview"];
/** Volta para a aba de origem do produto com a mensagem da ação. */
/** `loja`: a ação muda o que a loja mostra (estoque, kit, preço, publicação, fotos, textos) — renova as páginas da loja SÓ se deu certo. */
const back = (id: string, tab: string, r: { error?: string }, ok: string, loja = true, warning?: string) => {
  revalidatePath(`/admin/produtos/${id}`); revalidatePath("/admin/produtos");
  if (loja && !r.error) revalidateStore();
  backWith(`/admin/produtos/${id}?aba=${tab}`, r, ok, warning);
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
  // auditoria 18/11/2026: Garantia e Prazo de despacho prometem "vazio = padrão da loja" — vazio grava null (só esses dois campos)
  const raw = applyEmptyClears(formToObject(fd, checks), (k) => fd.get(k)) as Record<string, unknown>;
  // medidas chegam em unidades de gente (kg, cm) e viram g/mm no servidor
  if (tab === "medidas") {
    const g = (k: string, f: number) => { const v = String(fd.get(k) ?? "").replace(",", ".").trim(); return v ? Math.round(Number(v) * f) : null; };
    // R-235: o peso da peça é digitado em GRAMAS (campo weightG). Aba aberta antes da atualização manda weightKg e não manda weightG:
    // recusa, para NÃO apagar o peso já gravado (PESO_UM_LUGAR.md §4).
    if (!fd.has("weightG")) return back(id, tab, { error: STALE_WEIGHT_FORM }, "", false);
    const peso = unitWeightGramsFromGrams(fd.get("weightG"));
    if ("error" in peso) return back(id, tab, { error: peso.error }, "", false);
    Object.assign(raw, { weightGrams: peso.grams, heightMm: g("heightCm", 10), widthMm: g("widthCm", 10), lengthMm: g("lengthCm", 10) });
    for (const k of ["weightG", "weightKg", "heightCm", "widthCm", "lengthCm"]) delete raw[k];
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
    else if (op === "restore") { if (!(await P.restoreArchivedProduct(u, id))) return { error: "Este produto não está mais em Arquivados. Recarregue a página." }; }
    else if (op === "feature") await P.updateProduct(u, id, { isFeatured: fd.get("value") === "true" });
    else return { error: "Ação desconhecida." };                           // B-5 da revisão do #166: nada a fazer não é sucesso
  });
  revalidatePath("/admin/produtos");
  if (!r.error) revalidateStore();                                       // publicar, tirar da loja ou destacar muda a vitrine
  const nome = (await db.product.findUnique({ where: { id }, select: { name: true } }))?.name ?? "Produto";
  backWith(`/admin/produtos${String(fd.get("$qs") ?? "")}`, r, op === "restore" ? `“${nome}” voltou para a lista como rascunho.` : op === "publish" ? `“${nome}” publicado.` : op === "unpublish" ? `“${nome}” saiu da loja.` : `Destaque de “${nome}” atualizado.`);
}

/** R-227 B2: excluir produto arquivado (só Administrador; o service confere tudo de novo com a linha do produto travada). */
export async function deleteProductAction(fd: FormData) {
  let nome = "Produto";
  const r = await runAdminAction(async (u) => { nome = (await deleteArchivedProduct(u, String(fd.get("$id")))).name; });
  revalidatePath("/admin/produtos");
  if (!r.error) revalidateStore();
  backWith(`/admin/produtos${String(fd.get("$qs") || "?status=archived")}`, r, `“${nome}” foi excluído.`);
}

export async function addOfferAction(fd: FormData) {
  const id = String(fd.get("$id"));
  const r = await runAdminAction(async (u) => { await P.addOffer(u, id, formToObject(fd, ["isDefault", "isActive", "needsReview"])); });
  back(id, "venda", r, `Opção “${String(fd.get("label") ?? "")}” criada. Defina o preço dela abaixo.`);
}
/** Arq 41 (18/11/2026): renomear a opção de venda — SÓ o rótulo (`updateOffer` recebe apenas `label`: preço, unidades, estoque e ordem não são tocados). */
export async function renameOfferAction(fd: FormData) {
  const id = String(fd.get("$id")); const offerId = String(fd.get("offerId")); const label = String(fd.get("label") ?? "").trim();
  const r = await runAdminAction(async (u) => {
    requirePermission(u, "products.write");                                 // antes de qualquer mensagem que cite o pacote
    if (!uuid.safeParse(offerId).success) return { error: "Esta opção de venda não pertence a este produto." };
    const offer = await db.productOffer.findUnique({ where: { id: offerId }, select: { productId: true, packQty: true } });
    if (!offer || offer.productId !== id) return { error: "Esta opção de venda não pertence a este produto." };   // anti-IDOR
    // r236 M-2: o nome é o que o cliente lê como quantidade — não pode contradizer o pacote (o preço é o do pacote)
    const conflito = labelPackConflict(label, offer.packQty);
    if (conflito) return { error: conflito };
    // r236 B-2: dois "Unidade" no mesmo seletor confundem quem compra
    if (await db.productOffer.findFirst({ where: { productId: id, id: { not: offerId }, label: { equals: label, mode: "insensitive" } }, select: { id: true } })) return { error: "Já existe uma opção com esse nome neste produto." };
    await P.updateOffer(u, offerId, { label });
  });
  back(id, "venda", r, `Opção renomeada para “${label}”.`);
}

export async function toggleOfferAction(fd: FormData) {
  const id = String(fd.get("$id")); const offerId = String(fd.get("offerId")); const isActive = fd.get("isActive") === "true";
  let antes: { id: string } | null | undefined;
  const r = await runAdminAction(async (u) => {
    const offer = await db.productOffer.findUnique({ where: { id: offerId }, select: { productId: true } });
    if (!offer || offer.productId !== id) return { error: "Esta opção de venda não pertence a este produto." };
    // onde a página abria ANTES (para avisar se mudou — OPCAO_PADRAO_PAINEL.md). r223 B-5: só DEPOIS da sessão conferida;
    // só informação: falha de leitura não bloqueia (undefined = não sabe, e não avisa)
    antes = await P.storeOpeningOffer(id).catch(() => undefined);
    await P.updateOffer(u, offerId, { isActive });
  });
  let aviso: string | undefined;
  if (!r.error && antes !== undefined) {
    const abre = await P.storeOpeningOffer(id).catch(() => undefined);
    // r224 B-3: desativar OU reativar — se a opção em que a página abre mudou, o painel diz qual é a nova (preço exibido e item do Google mudam)
    if (abre !== undefined && abre?.id !== antes?.id) aviso = !isActive
      ? (abre ? `Opção desativada. A página do produto e o Google Shopping abriam nela e agora abrem em “${abre.label}”. Para mudar, use as setas da coluna Ordem.`
        : "Opção desativada. A página do produto abria nela e nenhuma outra opção à venda tem preço: o produto fica sem preço na loja.")
      : (abre ? `Opção reativada (foi para o fim da lista). A página do produto e o Google Shopping passam a abrir em “${abre.label}”. Para mudar, use as setas da coluna Ordem.`
        : "Opção reativada (foi para o fim da lista).");
  }
  back(id, "venda", r, isActive ? "Opção de venda reativada. Ela foi para o fim da lista; use as setas para mudar a posição." : "Opção de venda desativada.", true, aviso);
}

const pesoTexto = (g: number) => (g >= 1000 ? `${(g / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 3 })} kg` : `${g.toLocaleString("pt-BR")} g`);
const cmTexto = (mm: number | null) => (mm == null ? "" : (mm / 10).toLocaleString("pt-BR", { maximumFractionDigits: 1 }));

/** R-216/R-235: peso e medidas do PACOTE inteiro de uma opção (aba Frete e medidas; antes ficava na aba Venda). Os quatro em branco = volta à regra da unidade × pacote. */
export async function setOfferPackageAction(fd: FormData) {
  const id = String(fd.get("$id")); const offerId = String(fd.get("offerId"));
  const raw = { weightGrams: fd.get("packageWeightGrams"), heightCm: fd.get("packageHeightCm"), widthCm: fd.get("packageWidthCm"), lengthCm: fd.get("packageLengthCm") };
  let salvo = "";
  const r = await runAdminAction(async (u) => { const o = await P.setOfferPackage(u, id, offerId, raw);
    // r224 M-1: a confirmação REPETE o que foi gravado (um "1.200" lido errado aparece na hora, não só na linha "Hoje o frete usa")
    salvo = o.packageWeightGrams === null ? "" : `${pesoTexto(o.packageWeightGrams)}, ${cmTexto(o.packageHeightMm)} × ${cmTexto(o.packageWidthMm)} × ${cmTexto(o.packageLengthMm)} cm`; });
  back(id, "medidas", r, salvo ? `Pacote salvo: ${salvo}. As próximas cotações de frete já usam esses valores.` : "Pacote em branco: o frete desta opção volta a usar o peso da unidade × o tamanho do pacote.");
}

/** Setas da coluna Ordem: a opção de cima (à venda, com preço) é a que a página do produto e o Google Shopping mostram primeiro (`moveOffer`). */
export async function moveOfferAction(fd: FormData) {
  const id = String(fd.get("$id")); const offerId = String(fd.get("offerId")); const swapWith = String(fd.get("swapWith"));
  const dir = fd.get("dir") === "up" ? "up" : "down";
  let label = ""; let changed = false;
  const r = await runAdminAction(async (u) => { ({ label, changed } = await P.moveOffer(u, id, offerId, dir, swapWith)); });
  // r223 B-6: reenvio (clique duplo) que não mudou nada não diz "subiu" nem renova a loja
  back(id, "venda", r, changed ? `“${label}” ${dir === "up" ? "subiu" : "desceu"} na lista. A loja mostra as opções nesta ordem.` : "A lista já estava nessa ordem.", changed);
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
  // RG-3: promoção vigente que zera o preço salvo = aviso (a opção sai da venda, sob consulta)
  back(id, "venda", r, "Preço salvo. O histórico de preços foi registrado.", true, r.error ? undefined : await zeroPriceWarning(offerId).then((w) => (w ? `Preço salvo, mas atenção: ${w}` : undefined), () => undefined));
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
  back(id, "seo", r, "Identificador externo adicionado.", false);                // alias é interno: não aparece na loja
}
export async function removeAliasAction(fd: FormData) {
  const id = String(fd.get("$id"));
  const r = await runAdminAction(async (u) => { await P.removeAlias(u, String(fd.get("alias"))); });
  back(id, "seo", r, "Identificador externo removido.", false);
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
/** VÍDEOS do produto (aba Fotos; docs/03-funcionalidades/VIDEO_NO_PRODUTO.md). `products.write` é checada no SERVIÇO; o ENVIO não passa por aqui (Server Action limita o corpo a 1 MB): é a rota `/api/painel/produtos/[id]/videos`. */
export async function removeVideoAction(fd: FormData) {
  const id = String(fd.get("$id"));
  const r = await runAdminAction(async (u) => { await removeVideo(u, String(fd.get("videoId")), { productId: id }); });
  back(id, "fotos", r, "Vídeo removido.");
}
export async function moveVideoAction(fd: FormData) {
  const id = String(fd.get("$id"));
  const r = await runAdminAction(async (u) => { await moveVideo(u, String(fd.get("videoId")), fd.get("dir") === "up" ? "up" : "down", { productId: id }); });
  back(id, "fotos", r, "Ordem dos vídeos atualizada.");
}
export async function updateVideoAltAction(fd: FormData) {
  const id = String(fd.get("$id"));
  const r = await runAdminAction(async (u) => { await updateVideoAlt(u, String(fd.get("videoId")), { alt: fd.get("alt") }, { productId: id }); });
  back(id, "fotos", r, "Descrição do vídeo salva.");
}
export async function moveImageAction(fd: FormData) {
  const id = String(fd.get("$id")); const imageId = String(fd.get("imageId"));
  const r = await runAdminAction(async (u) => { if (!(await imageBelongs(imageId, id))) return { error: "Foto não encontrada neste produto." }; await P.moveImage(u, imageId, fd.get("dir") === "up" ? "up" : "down"); });
  back(id, "fotos", r, "Ordem das fotos atualizada.");
}
