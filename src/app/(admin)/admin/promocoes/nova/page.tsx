import { requireCurrentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { requirePermission } from "@/modules/auth/rbac";
import { getSuggestions, SUGGESTION_LABEL } from "@/modules/promotions/suggestions";
import { listCalendar } from "@/modules/promotions/calendar";
import { stepUpView } from "@/modules/auth/step-up";
import { PageHeader, BackLink } from "@/components/admin/ui";
import { PromotionWizard, type WizardInitial } from "@/components/admin/promotion-wizard";
import { previewPromotionAction, savePromotionAction } from "../actions";
import { spLocalInput } from "../format";

export const dynamic = "force-dynamic";
export const metadata = { title: "Nova promoção" };

/**
 * Nova promoção. `?sugestao=<chave>` / `?evento=<chave>` / `?duplicar=<id>` só PRÉ-PREENCHEM — o conteúdo vem do SERVIDOR
 * (a sugestão é recalculada pela chave; nada da URL vira valor sem passar pela prévia e pela validação ao salvar).
 */
export default async function NewPromotion({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requireCurrentUser(); requirePermission(user, "products.write");
  const sp = await searchParams;
  const now = new Date();
  const tomorrow = new Date(now.getTime() + 86_400_000);
  let init: WizardInitial = { name: "", description: "", type: "percent", valueText: "10", scope: "products", categoryId: "", productIds: [],
    startsAtLocal: spLocalInput(tomorrow, "00:00"), endsAtLocal: spLocalInput(new Date(tomorrow.getTime() + 6 * 86_400_000), "23:59"), origin: "manual", suggestionType: null };
  let note: string | null = null;
  if (sp.sugestao && /^[a-z]+:[0-9a-z:-]{1,200}$/i.test(sp.sugestao)) {
    const s = (await getSuggestions(user, { onlyKey: sp.sugestao })).suggestions[0];
    if (s && s.cta.kind === "wizard" && s.discount) {
      init = { ...init, name: s.title.slice(0, 120), description: `${SUGGESTION_LABEL[s.type]}: ${s.reason}`.slice(0, 500), valueText: String(s.discount.value),
        scope: s.category && s.products.length >= 20 ? "category" : "products", categoryId: s.category?.id ?? "", productIds: s.products.map((p) => p.id),
        startsAtLocal: `${s.period.start}T00:00`, endsAtLocal: `${s.period.end}T23:59`, origin: "suggestion", suggestionType: s.type };
      init.originNote = `${SUGGESTION_LABEL[s.type]} — ${s.reason}`;
    } else note = "Esta sugestão não está mais disponível (os dados mudaram). Crie a promoção manualmente.";
  } else if (sp.evento && /^[a-z0-9-]{1,120}$/i.test(sp.evento)) {
    const e = (await listCalendar(user, now)).find((x) => x.key === sp.evento);
    if (e) { init = { ...init, name: `Campanha ${e.name}`.slice(0, 120), startsAtLocal: `${e.start}T00:00`, endsAtLocal: `${e.end}T23:59`, description: e.note ?? "" }; init.originNote = `Data do calendário: ${e.name}`; }
  } else if (sp.duplicar && /^[0-9a-f-]{36}$/i.test(sp.duplicar)) {
    const p = await db.promotion.findUnique({ where: { id: sp.duplicar }, include: { items: { select: { productId: true } } } });
    if (p) init = { ...init, name: `${p.name} (cópia)`.slice(0, 120), description: p.description ?? "", type: p.type, valueText: p.type === "percent" ? String(p.value) : (p.value / 100).toFixed(2).replace(".", ","),
      scope: p.scope, categoryId: p.categoryId ?? "", productIds: p.items.map((x) => x.productId) };
  }
  const [products, categories] = await Promise.all([
    db.product.findMany({ where: { deletedAt: null }, orderBy: [{ status: "asc" }, { name: "asc" }], select: { id: true, name: true, sku: true, status: true }, take: 2000 }),
    db.category.findMany({ where: { deletedAt: null }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);
  return (<div className="mx-auto max-w-5xl">
    <BackLink href="/admin/promocoes">Central de promoções</BackLink>
    <PageHeader title="Nova promoção" description="Em 5 etapas. Nada muda na loja até você publicar — e a publicação mostra antes o impacto calculado." />
    {note && <p role="status" className="mb-4 rounded-lg border border-ad-line bg-ad-subtle px-3 py-2 text-sm">{note}</p>}
    <PromotionWizard stepUp={stepUpView(user)} initial={init} previewAction={previewPromotionAction} saveAction={savePromotionAction}
      products={products.map((p) => ({ id: p.id, label: p.name, sub: `${p.sku}${p.status !== "active" ? " · não publicado" : ""}` }))}
      categories={categories.map((c) => ({ id: c.id, label: c.name }))} />
  </div>);
}
