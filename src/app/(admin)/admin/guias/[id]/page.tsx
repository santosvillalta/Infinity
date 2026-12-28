import { notFound } from "next/navigation";
import { requireCurrentUser } from "@/lib/auth";
import { NotFoundError, ValidationError } from "@/lib/errors";
import { hasPermission } from "@/modules/auth/rbac";
import { stepUpView } from "@/modules/auth/step-up";
import { listPublishedGuides } from "@/modules/guides/guides.public-repo";
import { getGuideForAdmin, getGuideTargets, getGuideTextsForAdmin } from "@/modules/guides/guides.service";
import { siteUrl } from "@/modules/seo/seo.service";
import { GuideEditor } from "@/components/admin/guides/guide-editor";
import { EmptyState, PageHeader } from "@/components/admin/ui";
import { answerGuideCheckAction, publishGuideAction, saveGuideDraftAction } from "../actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Editar guia" };

export default async function GuideEditPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireCurrentUser();
  const { id } = await params;
  const header = <PageHeader title="Editar guia" breadcrumbs={[{ label: "Guias", href: "/admin/guias" }, { label: "Editar" }]} />;
  if (!hasPermission(user, "settings.write")) return (<div>{header}<EmptyState title="Sem permissão" description="Os guias são só da Administração." /></div>);
  let guide: Awaited<ReturnType<typeof getGuideForAdmin>>;
  try { guide = await getGuideForAdmin(user, id); }
  catch (e) {
    if (e instanceof NotFoundError) notFound();
    if (e instanceof ValidationError) return (<div>{header}<EmptyState title="Rascunho com defeito" description={e.message} /></div>);
    throw e;
  }
  const [targets, { texts }, published] = await Promise.all([getGuideTargets(user, guide.doc), getGuideTextsForAdmin(user), listPublishedGuides()]);
  const others = published.filter((g) => g.id !== guide.id).map((g) => ({ label: g.cardTitle, href: `/guias/${g.slug}` }));
  return (<GuideEditor key={guide.id}
    guide={{ ...guide, updatedAt: guide.updatedAt.toISOString(), publishedAt: guide.publishedAt?.toISOString() ?? null }}
    targets={targets} texts={texts} others={others} siteHost={new URL(siteUrl().base).host} stepUp={stepUpView(user)}
    saveAction={saveGuideDraftAction} publishAction={publishGuideAction} checkAction={answerGuideCheckAction} />);
}
