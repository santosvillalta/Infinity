import { customerAccount } from "@config/customer-account";
import { AuthShell } from "@/components/store/account/auth-shell";
import { ForgotPasswordFlow } from "@/components/store/account/auth-forms";

export const dynamic = "force-dynamic";
export const metadata = { title: "Esqueci minha senha", robots: { index: false } };

/** Recuperação: e-mail → código (resposta neutra) → nova senha. Também serve para quem ainda não tem senha. */
export default function ForgotPasswordPage() {
  return (<AuthShell title="Recuperar acesso" lead="Crie uma nova senha com um código enviado ao seu e-mail." benefits={false}>
    <ForgotPasswordFlow minutes={customerAccount.code.ttlMinutes} />
  </AuthShell>);
}
