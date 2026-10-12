import { redirect } from "next/navigation";
import { currentCustomer, safeBack } from "@/lib/customer-session";
import { AuthShell } from "@/components/store/account/auth-shell";
import { LoginForm } from "@/components/store/account/auth-forms";
import { googleSignInAvailable } from "@/modules/customers/customer-oauth.service";

export const dynamic = "force-dynamic";
export const metadata = { title: "Minha conta — entrar", robots: { index: false } };

/** Entrar com e-mail e senha (24B.2) ou com o Google (chave desligada por padrão — LOGIN_GOOGLE.md). Comprar sem conta continua permitido. */
export default async function LoginPage({ searchParams }: { searchParams: Promise<{ voltar?: string; google?: string }> }) {
  const { voltar, google } = await searchParams;
  const back = safeBack(voltar);
  if (await currentCustomer()) redirect(back);
  return (<AuthShell title="Minha conta" lead="Acompanhe seus pedidos e facilite suas próximas compras.">
    <LoginForm back={back} google={googleSignInAvailable()} googleError={google === "erro"} />
  </AuthShell>);
}
