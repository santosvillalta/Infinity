import { requireCurrentUser } from "@/lib/auth";
import { hasPermission } from "@/modules/auth/rbac";
import { ACCESS_CODE_PURPOSE_LABEL } from "@/modules/customers/access-codes-admin.service";
import { PageHeader, Card, EmptyState } from "@/components/admin/ui";
import { ImpactPanel } from "@/components/admin/impact-panel";
import { UnlockCodesForm } from "@/components/admin/unlock-codes-form";
import { stepUpView } from "@/modules/auth/step-up";
import { unlockCodesAction } from "./actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Liberar códigos de um e-mail" };

/**
 * R-88 — cliente travado no código (10 tentativas erradas em 24 h, ou limite diário de envio): o atendimento libera ANTES
 * das 24 h, com pedido do próprio cliente e identidade conferida. Mesmo desbloqueio do `pnpm ops:unlock-codes`.
 */
export default async function UnlockCodesPage() {
  const user = await requireCurrentUser();
  const header = <PageHeader title="Liberar códigos de um e-mail" breadcrumbs={[{ label: "Atendimento", href: "/admin/atendimento" }, { label: "Liberar códigos" }]}
    description="Quando o cliente erra o código muitas vezes, os códigos daquele e-mail ficam travados por 24 horas. Se ele pedir ajuda, libere aqui." />;
  if (!hasPermission(user, "customers.write"))
    return (<div>{header}<EmptyState title="Sem permissão" description="Liberar códigos é do Atendimento ou da Administração." /></div>);
  const purposes = Object.entries(ACCESS_CODE_PURPOSE_LABEL).map(([value, label]) => ({ value, label }));
  return (<div>
    {header}
    <div className="grid max-w-3xl gap-4">
      <ImpactPanel action="customer.unlock_codes" />
      <Card className="p-4 sm:p-6"><UnlockCodesForm action={unlockCodesAction} purposes={purposes} stepUp={stepUpView(user)} /></Card>
    </div>
  </div>);
}
