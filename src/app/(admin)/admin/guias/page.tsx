import { requireCurrentUser } from "@/lib/auth";
import { hasPermission } from "@/modules/auth/rbac";
import { listGuidesForAdmin } from "@/modules/guides/guides.service";
import { GuideList } from "@/components/admin/guides/guide-list";
import { ImpactPanel } from "@/components/admin/impact-panel";
import { EmptyState, PageHeader } from "@/components/admin/ui";
import { archiveGuideAction, createGuideAction, moveGuideAction, restoreGuideAction, unpublishGuideAction } from "./actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Guias" };

/** GUIAS (docs/03-funcionalidades/GUIAS.md §PR B) — textos de ajuda da loja e do Google. Só o Administrador (`settings.write`). */
export default async function GuidesAdminPage({ searchParams }: { searchParams: Promise<{ ver?: string }> }) {
  const user = await requireCurrentUser();
  const header = <PageHeader title="Guias" description="Textos de ajuda que aparecem na loja e no Google. Nada vai ao ar sem você tocar em “Publicar”." />;
  if (!hasPermission(user, "settings.write")) return (<div>{header}<EmptyState title="Sem permissão" description="Os guias são só da Administração." /></div>);
  const archived = (await searchParams).ver === "arquivados";
  const { active, archived: kept } = await listGuidesForAdmin(user);
  return (<div className="max-w-4xl">
    {header}
    <GuideList guides={archived ? kept : active} archivedView={archived} counts={{ active: active.length, archived: kept.length }}
      createAction={createGuideAction} moveAction={moveGuideAction} unpublishAction={unpublishGuideAction} archiveAction={archiveGuideAction} restoreAction={restoreGuideAction}
      unpublishImpact={<ImpactPanel action="guide.unpublish" compact />} />
  </div>);
}
