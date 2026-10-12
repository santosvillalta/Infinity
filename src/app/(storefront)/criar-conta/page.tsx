import { redirect } from "next/navigation";
import { currentCustomer, safeBack } from "@/lib/customer-session";
import { AuthShell } from "@/components/store/account/auth-shell";
import { SignupForm } from "@/components/store/account/auth-forms";
import { googleSignInAvailable } from "@/modules/customers/customer-oauth.service";

export const dynamic = "force-dynamic";
export const metadata = { title: "Criar conta", robots: { index: false } };

export default async function SignupPage({ searchParams }: { searchParams: Promise<{ voltar?: string }> }) {
  const { voltar } = await searchParams;
  const back = safeBack(voltar);
  if (await currentCustomer()) redirect(back);
  return (<AuthShell title="Criar conta" lead="Seus pedidos, entregas e documentos num só lugar.">
    <SignupForm back={back} google={googleSignInAvailable()} />
  </AuthShell>);
}
