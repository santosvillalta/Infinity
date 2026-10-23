import Link from "next/link";
import { Download, Mail, Trash2 } from "lucide-react";
import { privacyAccount } from "@config/privacy-account";
import { currentSessionToken, requireCustomer } from "@/lib/customer-session";
import { getCustomerSecurity } from "@/modules/customers/customer-auth.service";
import { deletionStatus } from "@/modules/privacy/privacy-account.service";
import { pendingEmailChange } from "@/modules/privacy/email-change.service";
import { DeleteAccountForm, DownloadDataForm, EmailChangeForm } from "@/components/store/account/privacy-forms";

export const dynamic = "force-dynamic";
export const metadata = { title: "Seus dados e privacidade", robots: { index: false } };

const fmt = (d: Date) => new Intl.DateTimeFormat("pt-BR", { dateStyle: "long", timeZone: "America/Sao_Paulo" }).format(d);

/**
 * "Seus dados e privacidade" (LGPD, PR-L3 — docs/05-seguranca/R-08_LGPD_DIREITOS_DO_TITULAR.md §15): baixar os dados (o mesmo arquivo do
 * atendimento), trocar o e-mail (código nos dois endereços) e excluir a conta (7 dias de carência, D-4). A regra mora nos serviços.
 */
export default async function AccountPrivacy({ searchParams }: { searchParams: Promise<{ baixar?: string }> }) {
  const me = await requireCustomer(privacyAccount.paths.page);
  const token = await currentSessionToken();
  const [{ baixar }, sec, del, change] = await Promise.all([searchParams, getCustomerSecurity(me.id), deletionStatus(token), pendingEmailChange(token)]);
  const box = "rounded-2xl border border-st-line bg-st-surface p-5 sm:p-6";
  return (<div className="grid gap-8">
    <header>
      <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Seus dados e privacidade</h1>
      <p className="mt-1 text-sm text-st-muted">Você pode ver, levar, corrigir e excluir os seus dados a qualquer momento (LGPD). Saiba mais na <Link href="/institucional/privacidade" className="ui-link">política de privacidade</Link>.</p>
    </header>

    <section aria-labelledby="baixar-t" className={box}>
      <h2 id="baixar-t" className="flex items-center gap-2 text-lg font-semibold"><Download className="h-5 w-5" aria-hidden />Baixar meus dados</h2>
      <p className="mb-5 mt-1 text-sm text-st-muted">Um arquivo com o que a sua conta mostra: cadastro, endereços, pedidos, orçamentos e conversas (e as anotações da equipe sobre eles). O texto é fácil de ler; o completo serve para levar a outro lugar. Mandamos um aviso ao seu e-mail sempre que o arquivo é baixado.</p>
      <DownloadDataForm limited={baixar === "limite"} failed={baixar === "erro"} />
    </section>

    <section aria-labelledby="email-t" className={box}>
      <h2 id="email-t" className="flex items-center gap-2 text-lg font-semibold"><Mail className="h-5 w-5" aria-hidden />Trocar e-mail</h2>
      <p className="mb-5 mt-1 text-sm text-st-muted">O e-mail da conta hoje é <span className="break-all font-medium text-st-ink">{me.email}</span>. Depois da troca, os avisos da conta e dos seus pedidos vão para o novo, as sessões em outros aparelhos são encerradas e o e-mail antigo recebe um aviso com o botão “Não fui eu”, que vale por {privacyAccount.emailChange.revertDays} dias.</p>
      {del?.pending ? <p className="text-sm text-st-muted">A exclusão da sua conta está marcada. Para trocar o e-mail, cancele a exclusão primeiro.</p>
        : <EmailChangeForm current={me.email} pendingTarget={change?.target ?? null} hasPassword={sec.hasPassword} />}
    </section>

    <section aria-labelledby="excluir-t" className={box}>
      <h2 id="excluir-t" className="flex items-center gap-2 text-lg font-semibold"><Trash2 className="h-5 w-5" aria-hidden />Excluir minha conta</h2>
      <div className="mb-5 mt-1 grid gap-2 text-sm text-st-muted">
        <p>A exclusão acontece <strong className="text-st-ink">{privacyAccount.deletion.graceDays} dias</strong> depois do pedido. Até lá, você pode cancelar aqui ou pelo link que mandamos por e-mail.</p>
        <p><strong className="text-st-ink">O que apagamos:</strong> nome, telefone, CPF/CNPJ, endereços salvos, senha e o acesso pelo site. Suas mensagens viram “removido a pedido do titular”.</p>
        <p><strong className="text-st-ink">O que fica guardado:</strong> pedidos e notas fiscais, até o fim do 5º ano depois da compra, sem acesso pelo site, porque a lei exige.</p>
        <p>Com pedido em andamento, pagamento a confirmar, devolução ou conversa aberta, a exclusão espera tudo terminar (e 7 dias depois da entrega).</p>
        {del?.lastBlockedAt && !del.pending && <p className="text-amber-900 dark:text-amber-200">O último pedido de exclusão, em {fmt(del.lastBlockedAt)}, não foi concluído porque havia algo em andamento. Você pode pedir de novo.</p>}
      </div>
      <DeleteAccountForm pendingDate={del?.pending ? fmt(del.pending.executeAfter) : null} word={privacyAccount.deletion.confirmWord} />
    </section>
  </div>);
}
