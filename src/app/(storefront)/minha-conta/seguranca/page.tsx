import Link from "next/link";
import { KeyRound, MonitorSmartphone } from "lucide-react";
import { customerAccount } from "@config/customer-account";
import { requireCustomer } from "@/lib/customer-session";
import { getCustomerSecurity } from "@/modules/customers/customer-auth.service";
import { ChangePasswordForm } from "@/components/store/account/change-password-form";

export const dynamic = "force-dynamic";
export const metadata = { title: "Segurança", robots: { index: false } };

const fmt = (d: Date) => new Intl.DateTimeFormat("pt-BR", { dateStyle: "long", timeZone: "America/Sao_Paulo" }).format(d);

/** Senha e sessões. Conta antiga (entrava só por código) cria a senha pelo e-mail — nunca sem provar o e-mail de novo. */
export default async function AccountSecurity() {
  const me = await requireCustomer("/minha-conta/seguranca");
  const sec = await getCustomerSecurity(me.id);
  return (<div className="grid grid-cols-[minmax(0,1fr)] gap-8">
    <header><h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Segurança</h1></header>
    <section aria-labelledby="senha-t" className="rounded-2xl border border-st-line bg-st-surface p-5 sm:p-6">
      <h2 id="senha-t" className="flex items-center gap-2 text-lg font-semibold"><KeyRound className="h-5 w-5" aria-hidden />Alterar senha</h2>
      {sec.hasPassword ? <>
        <p className="mb-5 mt-1 text-sm text-st-muted">{sec.passwordChangedAt ? `Última alteração em ${fmt(sec.passwordChangedAt)}. ` : ""}Ao alterar, você continua conectado aqui e as sessões em outros aparelhos são encerradas.</p>
        <ChangePasswordForm />
      </> : <>
        <p className="mt-1 text-sm text-st-muted">Sua conta ainda não tem senha. Para criar uma, enviamos um código ao seu e-mail.</p>
        <Link href="/esqueci-minha-senha" className="st-btn st-btn-primary mt-5 min-h-12 w-full sm:w-auto">Criar senha</Link>
      </>}
    </section>
    <section aria-labelledby="sessoes-t" className="rounded-2xl border border-st-line bg-st-surface p-5 sm:p-6">
      <h2 id="sessoes-t" className="flex items-center gap-2 text-lg font-semibold"><MonitorSmartphone className="h-5 w-5" aria-hidden />Sessões</h2>
      <p className="mt-1 text-sm text-st-muted">{sec.activeSessions === 1 ? "Sua conta está conectada só neste aparelho." : `Sua conta está conectada em ${sec.activeSessions} sessões (incluindo esta).`} Cada sessão vale por até {customerAccount.session.ttlDays} dias; “Sair” encerra a sessão deste aparelho, e trocar ou redefinir a senha encerra as dos outros.</p>
    </section>
  </div>);
}
