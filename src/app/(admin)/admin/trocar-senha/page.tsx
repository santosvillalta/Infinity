import { requireCurrentUser } from "@/lib/auth";
import { Card } from "@/components/admin/ui";
import { ChangePasswordForm } from "@/components/admin/change-password-form";
import { changePasswordAction } from "./actions";
import { ImpactPanel } from "@/components/admin/impact-panel";

export const dynamic = "force-dynamic";

export default async function ChangePasswordPage() {
  const user = await requireCurrentUser();
  return (
    <Card className="p-6">
      <h1 className="text-lg font-semibold">{user.mustChangePassword ? "Defina sua senha" : "Trocar senha"}</h1>
      <p className="mt-1 mb-4 text-sm text-slate-600 dark:text-slate-400">
        {user.mustChangePassword ? "Você entrou com uma senha provisória. Para usar o painel, defina agora uma senha só sua." : "Depois de trocar, você entrará de novo com a nova senha."}
      </p>
      <div className="mb-4"><ImpactPanel action="access.own_password" compact /></div>
      <ChangePasswordForm action={changePasswordAction} />
    </Card>
  );
}
