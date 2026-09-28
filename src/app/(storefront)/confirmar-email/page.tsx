import Link from "next/link";
import { redirect } from "next/navigation";
import { customerAccount } from "@config/customer-account";
import { currentCustomer, readConfirmationCookie, safeBack } from "@/lib/customer-session";
import { AuthShell } from "@/components/store/account/auth-shell";
import { Card, ConfirmEmailForm } from "@/components/store/account/auth-forms";

export const dynamic = "force-dynamic";
export const metadata = { title: "Confirmar e-mail", robots: { index: false } };

/**
 * Confirmação de e-mail. Só funciona no navegador que acabou de criar a conta ou de acertar a senha (cookie httpOnly).
 * Sem esse cookie, pede para entrar de novo — lá, conta não confirmada recebe um novo código.
 */
export default async function ConfirmEmailPage({ searchParams }: { searchParams: Promise<{ voltar?: string }> }) {
  const { voltar } = await searchParams;
  const back = safeBack(voltar);
  if (await currentCustomer()) redirect(back);
  const pending = await readConfirmationCookie();
  return (<AuthShell title="Confirmar e-mail" lead="Último passo para ativar sua conta." benefits={false}>
    {pending ? <ConfirmEmailForm email={pending.email} back={back} minutes={customerAccount.code.ttlMinutes} />
      : <Card>
        <h2 className="text-lg font-semibold">Entre para receber um novo código</h2>
        <p className="mt-1 text-sm text-st-muted">Por segurança, a confirmação só vale no aparelho em que você criou a conta ou entrou com a senha. Entre com seu e-mail e senha: se faltar confirmar, enviamos um código novo.</p>
        <Link href="/entrar" className="st-btn st-btn-primary mt-5 min-h-12 w-full">Entrar</Link>
      </Card>}
  </AuthShell>);
}
