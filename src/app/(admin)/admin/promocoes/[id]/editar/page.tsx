import { notFound } from "next/navigation";
import { requireCurrentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { NotFoundError } from "@/lib/errors";
import { requirePermission } from "@/modules/auth/rbac";
import { getPromotion } from "@/modules/promotions/promotions.service";
import { statusOf } from "@/modules/promotions/promotion-model";
import { stepUpView } from "@/modules/auth/step-up";
import { PageHeader, BackLink, Feedback } from "@/components/admin/ui";
import { PromotionWizard } from "@/components/admin/promotion-wizard";
import { previewPromotionAction, savePromotionAction } from "../../actions";
import { spLocalInput } from "../../format";

export const dynamic = "force-dynamic";
export const metadata = { title: "Editar promoção" };

/** Editar: rascunho salva sem efeito; promoção PUBLICADA exige nova prévia (o preço do cliente muda). Encerrada não edita. */
export default async function EditPromotion({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireCurrentUser(); requirePermission(user, "products.write");
  const { id } = await params;
  const p = await getPromotion(user, id).catch((e) => { if (e instanceof NotFoundError) notFound(); throw e; });
  const st = statusOf(p, new Date());
  const [products, categories] = await Promise.all([
    db.product.findMany({ where: { deletedAt: null }, orderBy: [{ status: "asc" }, { name: "asc" }], select: { id: true, name: true, sku: true, status: true }, take: 2000 }),
    db.category.findMany({ where: { deletedAt: null }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);
  return (<div className="mx-auto max-w-5xl">
    <BackLink href={`/admin/promocoes/${p.id}`}>{p.name}</BackLink>
    <PageHeader title="Editar promoção" description={p.publishedAt ? "Esta promoção está PUBLICADA: salvar muda o preço na loja — a revisão mostra o impacto antes." : "Rascunho: salvar não muda nada na loja."} />
    {st === "ended" ? <Feedback kind="warning">Promoção encerrada não é editada. Volte e use “Duplicar” para criar outra igual.</Feedback>
      : <PromotionWizard stepUp={stepUpView(user)} previewAction={previewPromotionAction} saveAction={savePromotionAction}
        initial={{ id: p.id, version: p.version, published: !!p.publishedAt, name: p.name, description: p.description ?? "", type: p.type,
          valueText: p.type === "percent" ? String(p.value) : (p.value / 100).toFixed(2).replace(".", ","), scope: p.scope, categoryId: p.categoryId ?? "",
          productIds: p.items.map((x) => x.productId), startsAtLocal: spLocalInput(p.startsAt), endsAtLocal: p.endsAt ? spLocalInput(p.endsAt) : "",
          origin: p.origin === "suggestion" ? "suggestion" : "manual", suggestionType: p.suggestionType }}
        products={products.map((x) => ({ id: x.id, label: x.name, sub: `${x.sku}${x.status !== "active" ? " · não publicado" : ""}` }))}
        categories={categories.map((c) => ({ id: c.id, label: c.name }))} />}
  </div>);
}
