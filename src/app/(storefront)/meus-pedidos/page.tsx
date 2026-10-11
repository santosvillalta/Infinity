import Link from "next/link";
import { ArrowRight, FileText, History, PackageCheck } from "lucide-react";
import { customerAccount } from "@config/customer-account";
import { currentCustomer } from "@/lib/customer-session";
import { GuestLookup } from "@/components/store/account/guest-lookup";

export const dynamic = "force-dynamic";
export const metadata = { title: "Meus pedidos", robots: { index: false } };

/**
 * Sem conta → convite para entrar + consulta avulsa com código. COM conta (R-87, revisão do PR #38): atalho para a conta E a
 * consulta com código — pedido feito sem entrar na conta (ou de orçamento) só se paga pela página do pedido, aberta pelo código.
 * `?numero=` preenche o número (link "Pagar este pedido" da conta, orçamento convertido).
 */
export default async function MyOrdersPage({ searchParams }: { searchParams: Promise<{ numero?: string }> }) {
  const me = await currentCustomer();
  const numero = String((await searchParams).numero ?? "").replace(/\D/g, "").slice(0, 12);
  return (<div className="mx-auto grid max-w-3xl gap-8 py-2">
    {me ? <section aria-labelledby="conta-t" className="rounded-2xl border border-st-line bg-st-surface p-6 sm:p-8">
      <h1 id="conta-t" className="text-2xl font-semibold tracking-tight sm:text-3xl">Seus pedidos</h1>
      <p className="mt-2 text-sm text-st-muted">Os pedidos feitos com a sua conta estão na sua área.</p>
      <Link href={customerAccount.paths.orders} className="st-btn st-btn-primary mt-4 min-h-12 w-full sm:w-auto">Ver os pedidos da minha conta<ArrowRight className="h-4 w-4" aria-hidden /></Link>
    </section> : <section aria-labelledby="entrar-t" className="rounded-2xl border border-st-line bg-st-surface p-6 sm:p-8">
      <h1 id="entrar-t" className="text-2xl font-semibold tracking-tight sm:text-3xl">Entre para acompanhar todos os seus pedidos</h1>
      <ul className="mt-4 grid gap-2 text-sm sm:grid-cols-3">
        {[{ Icon: PackageCheck, t: "Status de pagamento e envio" }, { Icon: History, t: "Histórico de compras" }, { Icon: FileText, t: "Documentos do pedido" }].map(({ Icon, t }) =>
          <li key={t} className="flex items-center gap-2 text-st-muted"><Icon className="h-4 w-4 shrink-0 text-st-ink" aria-hidden />{t}</li>)}
      </ul>
      <Link href={`${customerAccount.paths.login}?voltar=/minha-conta/pedidos`} className="st-btn st-btn-primary mt-6 min-h-12 w-full sm:w-auto">Entrar ou criar conta<ArrowRight className="h-4 w-4" aria-hidden /></Link>
      <p className="mt-2 text-xs text-st-muted">Pedidos feitos sem entrar na conta, com o mesmo e-mail, também aparecem na conta (depois que você confirma o e-mail), marcados e sem endereço e nota fiscal; o pagamento deles continua por esta consulta.</p>
    </section>}
    <section aria-labelledby="avulsa-t">
      <h2 id="avulsa-t" className="text-lg font-semibold">{me ? "Pedido feito sem entrar na conta ou de orçamento?" : "Prefere consultar sem entrar?"}</h2>
      <p className="mb-4 mt-1 text-sm text-st-muted">Informe o número do pedido e o e-mail da compra. Para proteger seus dados, confirmamos com um código enviado ao e-mail.{me ? " Por esta consulta você abre a página do pedido para pagar, acompanhar e pedir cancelamento, troca ou devolução." : ""}</p>
      <GuestLookup codeMinutes={customerAccount.code.ttlMinutes} initialNumber={numero} />
    </section>
  </div>);
}
