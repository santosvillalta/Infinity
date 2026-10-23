import Link from "next/link";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { customerAccount } from "@config/customer-account";
import { currentCustomer, safeBack } from "@/lib/customer-session";
import { googleSignInAvailable } from "@/modules/customers/customer-oauth.service";
import { openGoogleCodeTicket } from "@/modules/customers/customer-auth.service";
import { AuthShell } from "@/components/store/account/auth-shell";
import { Card, GoogleCodeForm } from "@/components/store/account/auth-forms";

export const dynamic = "force-dynamic";
export const metadata = { title: "Confirmar e-mail", robots: { index: false } };

/**
 * M-1 do "Entrar com o Google" (docs/05-seguranca/LOGIN_GOOGLE.md §10): conta existente com e-mail que não é do Gmail. O código
 * só vale no navegador que voltou do Google (cookie httpOnly das rotas do Google). Chave desligada → 404, como as rotas.
 */
export default async function GoogleCodePage({ searchParams }: { searchParams: Promise<{ voltar?: string }> }) {
  if (!googleSignInAvailable()) notFound();
  const { voltar } = await searchParams;
  const back = safeBack(voltar);
  if (await currentCustomer()) redirect(back);
  const pending = openGoogleCodeTicket((await cookies()).get(customerAccount.google.codeCookie)?.value);
  return (<AuthShell title="Entrar com o Google" lead="Falta só confirmar o seu e-mail." benefits={false}>
    {pending ? <GoogleCodeForm email={pending.email} back={back} minutes={customerAccount.code.ttlMinutes} />
      : <Card>
        <h2 className="text-lg font-semibold">Entre de novo para receber um código</h2>
        <p className="mt-1 text-sm text-st-muted">Por segurança, o código só vale no navegador em que você escolheu entrar com o Google, e por pouco tempo. Entre com o Google de novo para receber outro código.</p>
        <Link href={`/entrar?voltar=${encodeURIComponent(back)}`} className="st-btn st-btn-primary mt-5 min-h-12 w-full">Voltar para Entrar</Link>
      </Card>}
  </AuthShell>);
}
