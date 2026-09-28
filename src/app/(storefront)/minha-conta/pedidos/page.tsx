import Link from "next/link";
import { ArrowLeft, ArrowRight, Package } from "lucide-react";
import { requireCustomer } from "@/lib/customer-session";
import { listCustomerOrderSummaries } from "@/modules/customers/customer-account.service";
import { analyticsContext } from "@/modules/analytics/session";
import { recordServerEvent } from "@/modules/analytics/collect";
import { OrderCard } from "@/components/store/account/order-ui";

export const dynamic = "force-dynamic";
export const metadata = { title: "Meus pedidos", robots: { index: false } };

/** Todos os pedidos da conta, em cards (sem pedir número/e-mail). Paginado no banco. */
export default async function AccountOrders({ searchParams }: { searchParams: Promise<{ pagina?: string }> }) {
  const me = await requireCustomer("/minha-conta/pedidos");
  const { pagina } = await searchParams;
  const r = await listCustomerOrderSummaries(me.id, pagina);
  try { await recordServerEvent(await analyticsContext({ create: false }), { type: "customer_orders_view" }); } catch { /* não bloqueia */ }
  return (<div>
    <header className="mb-5 flex flex-wrap items-baseline justify-between gap-2">
      <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Meus pedidos</h1>
      {r.total > 0 && <p className="text-sm text-st-muted">{r.total} {r.total === 1 ? "pedido" : "pedidos"}</p>}
    </header>
    {r.total === 0 ? (<div className="rounded-2xl border border-dashed border-st-line-strong bg-st-surface p-8 text-center">
      <Package className="mx-auto h-6 w-6" aria-hidden />
      <p className="mt-3 font-semibold">Você ainda não fez nenhum pedido.</p>
      <Link href="/c" className="st-btn st-btn-primary mt-4 min-h-12">Ver produtos<ArrowRight className="h-4 w-4" aria-hidden /></Link>
    </div>) : (<>
      <div className="grid gap-4 xl:grid-cols-2">{r.items.map((o) => <OrderCard key={o.number} o={o} headingLevel={2} />)}</div>
      {r.pages > 1 && <nav aria-label="Páginas" className="mt-6 flex items-center justify-between gap-3">
        {r.page > 1 ? <Link href={`/minha-conta/pedidos?pagina=${r.page - 1}`} className="st-btn st-btn-secondary min-h-11"><ArrowLeft className="h-4 w-4" aria-hidden />Mais recentes</Link> : <span />}
        <span className="text-sm text-st-muted">Página {r.page} de {r.pages}</span>
        {r.page < r.pages ? <Link href={`/minha-conta/pedidos?pagina=${r.page + 1}`} className="st-btn st-btn-secondary min-h-11">Mais antigos<ArrowRight className="h-4 w-4" aria-hidden /></Link> : <span />}
      </nav>}
    </>)}
  </div>);
}
