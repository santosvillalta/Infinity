import { customerAccount } from "@config/customer-account";
import { AuthShell } from "@/components/store/account/auth-shell";
import { ResetPasswordForm } from "@/components/store/account/auth-forms";

export const dynamic = "force-dynamic";
export const metadata = { title: "Redefinir senha", robots: { index: false } };

/** Para quem já tem o código (voltou depois ou abriu o e-mail em outro momento). */
export default function ResetPasswordPage() {
  return (<AuthShell title="Redefinir senha" lead="Informe o código recebido por e-mail e escolha a nova senha." benefits={false}>
    <ResetPasswordForm minutes={customerAccount.code.ttlMinutes} />
  </AuthShell>);
}
