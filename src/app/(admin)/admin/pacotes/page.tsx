import { requireCurrentUser } from "@/lib/auth";
import { hasPermission } from "@/modules/auth/rbac";
import { stepUpView } from "@/modules/auth/step-up";
import { getMaintenancePlansForAdmin } from "@/modules/maintenance-plans/maintenance-plans.service";
import { EmptyState, Feedback, PageHeader } from "@/components/admin/ui";
import { ImpactPanel } from "@/components/admin/impact-panel";
import { MaintenancePlansForm } from "@/components/admin/maintenance-plans-form";
import { saveMaintenancePlansAction } from "./actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Pacotes de manutenção" };

/**
 * PACOTES DA MANUTENÇÃO (docs/03-funcionalidades/TRABALHOS_E_MANUTENCAO.md §11) — o dono muda os pacotes da preventiva e o que cada um tem,
 * e os textos comuns da seção na página de Manutenção. Só o Administrador (`settings.write`); salvar pede o código do aplicativo.
 */
export default async function MaintenancePlansPage() {
  const user = await requireCurrentUser();
  const header = <PageHeader title="Pacotes de manutenção" breadcrumbs={[{ label: "Páginas do site" }, { label: "Pacotes de manutenção" }]}
    description="Os pacotes da manutenção preventiva que aparecem na página de Manutenção: nome, para quem é, frequência, o que cada um tem, selo e ordem. O preço fica sempre sob consulta." />;
  if (!hasPermission(user, "settings.write")) return (<div>{header}<EmptyState title="Sem permissão" description="Os pacotes de manutenção são só da Administração." /></div>);
  const { doc, isDefault, version } = await getMaintenancePlansForAdmin(user);
  return (<div className="max-w-4xl">
    {header}
    {isDefault && <div className="mb-4"><Feedback kind="info">Ainda valem os pacotes da prévia aprovada. Mude o que quiser e salve: a sua versão passa a valer na loja.</Feedback></div>}
    <div className="mb-5"><ImpactPanel action="store.maintenance_plans" /></div>
    <MaintenancePlansForm action={saveMaintenancePlansAction} initial={doc} version={version} stepUp={stepUpView(user)} />
  </div>);
}
