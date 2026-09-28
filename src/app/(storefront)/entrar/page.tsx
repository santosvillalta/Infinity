import { redirect } from "next/navigation";
import { currentCustomer, safeBack } from "@/lib/customer-session";
import { AuthShell } from "@/components/store/account/auth-shell";
import { LoginForm } from "@/components/store/account/auth-forms";

export const dynamic = "force-dynamic";
export const metadata = { title: "Minha conta — entrar", robots: { index: false } };

/** Entrar com e-mail e senha (24B.2). Comprar sem conta continua permitido. */
export default async function LoginPage({ searchParams }: { searchParams: Promise<{ voltar?: string }> }) {
  const { voltar } = await searchParams;
  const back = safeBack(voltar);
  if (await currentCustomer()) redirect(back);
  return (<AuthShell title="Minha conta" lead="Acompanhe seus pedidos e facilite suas próximas compras.">
    <LoginForm back={back} />
  </AuthShell>);
}
