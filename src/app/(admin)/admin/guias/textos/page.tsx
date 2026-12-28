import { requireCurrentUser } from "@/lib/auth";
import { hasPermission } from "@/modules/auth/rbac";
import { stepUpView } from "@/modules/auth/step-up";
import { getGuideTargets, getGuideTextsForAdmin } from "@/modules/guides/guides.service";
import { GuideTextsForm } from "@/components/admin/guides/guide-texts-form";
import { ImpactPanel } from "@/components/admin/impact-panel";
import { EmptyState, PageHeader } from "@/components/admin/ui";
import { saveGuideTextsAction } from "../actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Textos dos guias" };

export default async function GuideTextsPage() {
  const user = await requireCurrentUser();
  const crumbs = [{ label: "Guias", href: "/admin/guias" }, { label: "Textos" }];
  if (!hasPermission(user, "settings.write"))
    return (<div><PageHeader title="Textos que levam aos guias" breadcrumbs={crumbs} /><EmptyState title="Sem permissão" description="Os guias são só da Administração." /></div>);
  const [{ texts, version }, targets] = await Promise.all([getGuideTextsForAdmin(user), getGuideTargets(user)]);
  return (<div className="max-w-3xl">
    <GuideTextsForm action={saveGuideTextsAction} initial={texts} version={version} stepUp={stepUpView(user)} breadcrumbs={crumbs}
      guides={targets.guides.map((g) => ({ id: g.id, name: g.name, live: !!g.href }))} categories={targets.categories.map((c) => ({ id: c.id, slug: c.slug, name: c.name }))}
      impact={<ImpactPanel action="store.guide_texts" compact />} />
  </div>);
}
