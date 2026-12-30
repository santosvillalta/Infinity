import Link from "next/link";
import { ArrowRight, Headset, Package, UserRound, Wrench } from "lucide-react";
import { WhatsAppIcon } from "@/components/store/whatsapp-icon";
import { requireCustomer } from "@/lib/customer-session";
import { getAccountOverview } from "@/modules/customers/customer-account.service";
import { storeContact } from "@/modules/catalog/catalog.service";
import { analyticsContext } from "@/modules/analytics/session";
import { recordServerEvent } from "@/modules/analytics/collect";
import { OrderCard, StatusBadge, dateBR } from "@/components/store/account/order-ui";
import { formatBRL } from "@/lib/money";
import { brand } from "@config/brand-text";

export const dynamic = "force-dynamic";
export const metadata = { title: "Minha conta", robots: { index: false } };

/** Visão geral: o que está em andamento primeiro; depois o último pedido, atalhos e atendimento. Nada inventado. */
export default async function AccountHome() {
  const me = await requireCustomer("/minha-conta");
  const [ov, contact] = await Promise.all([getAccountOverview(me.id), storeContact()]);
  try { await recordServerEvent(await analyticsContext({ create: false }), { type: "account_dashboard_view" }); } catch { /* não bloqueia */ }
  if (!ov) return null;
  const first = ov.name.trim().split(/\s+/)[0] || "cliente";
  const last = ov.lastOrder && !ov.lastOrder.active ? ov.lastOrder : null;

  return (<div className="grid grid-cols-[minmax(0,1fr)] gap-8">
    <header>
      <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Olá, {first}</h1>
      <p className="mt-1 text-st-muted">{ov.ordersCount === 0 ? "Sua conta está pronta." : `${ov.ordersCount} ${ov.ordersCount === 1 ? "pedido" : "pedidos"} na sua conta.`}</p>
    </header>

    {ov.ordersCount === 0 && <section className="rounded-2xl border border-dashed border-st-line-strong bg-st-surface p-6 text-center sm:p-10">
      <span aria-hidden className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-st-soft"><Package className="h-6 w-6" /></span>
      <h2 className="mt-4 text-lg font-semibold">Você ainda não fez nenhum pedido.</h2>
      <p className="mt-1 text-sm text-st-muted">Quando você comprar, o acompanhamento aparece aqui.</p>
      <div className="mt-5 flex flex-col items-center gap-2 sm:flex-row sm:justify-center">
        <Link href="/c" className="st-btn st-btn-primary min-h-12">Ver produtos<ArrowRight className="h-4 w-4" aria-hidden /></Link>
        <Link href="/manutencao" className="st-btn min-h-11 text-st-muted hover:text-st-ink"><Wrench className="h-4 w-4" aria-hidden />Precisa de manutenção?</Link>
      </div>
    </section>}

    {ov.activeOrders.length > 0 && <section aria-labelledby="andamento-t">
      <h2 id="andamento-t" className="mb-3 text-lg font-semibold">{ov.activeOrders.length === 1 ? "Pedido em andamento" : "Pedidos em andamento"}</h2>
      <div className="grid gap-4 xl:grid-cols-2">{ov.activeOrders.map((o) => <OrderCard key={o.number} o={o} />)}</div>
      {ov.hasMoreActive && <Link href="/minha-conta/pedidos" className="ui-link mt-3 inline-flex min-h-10 items-center text-sm">Ver todos os pedidos em andamento</Link>}
    </section>}

    {last && <section aria-labelledby="ultimo-t">
      <h2 id="ultimo-t" className="mb-3 text-lg font-semibold">Último pedido</h2>
      <Link href={`/minha-conta/pedidos/${last.number}`} className="group flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-st-line bg-st-surface p-4 hover:border-st-line-strong sm:p-5">
        <span className="min-w-0"><span className="block font-semibold tabular-nums">Pedido #{last.number} <span className="font-normal text-st-muted">· {dateBR(last.placedAt)}</span></span>
          <span className="block truncate text-sm text-st-muted">{last.items[0]?.name}{last.moreItems + last.items.length > 1 ? ` e mais ${last.moreItems + last.items.length - 1}` : ""}</span></span>
        <span className="flex items-center gap-3"><StatusBadge label={last.headline.label} tone={last.headline.tone} /><span className="font-semibold tabular-nums">{formatBRL(last.totalCents)}</span>
          <ArrowRight className="h-4 w-4 text-st-muted transition-transform group-hover:translate-x-0.5" aria-hidden /></span>
      </Link>
    </section>}

    <section aria-labelledby="atalhos-t">
      <h2 id="atalhos-t" className="mb-3 text-lg font-semibold">Atalhos</h2>
      <ul className="grid gap-3 sm:grid-cols-3">
        {[{ href: "/minha-conta/pedidos", label: "Meus pedidos", text: "Histórico e acompanhamento", Icon: Package },
          { href: "/minha-conta/dados", label: "Meus dados", text: "Nome, telefone e endereços", Icon: UserRound },
          { href: "/minha-conta/suporte", label: "Atendimento", text: `Converse ${brand.with} e acompanhe as respostas`, Icon: Headset }].map(({ href, label, text, Icon }) => (
          <li key={href}><Link href={href} className="flex min-h-[4.5rem] items-center gap-3 rounded-2xl border border-st-line bg-st-surface p-4 hover:border-st-line-strong">
            <span aria-hidden className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-st-soft"><Icon className="h-5 w-5" /></span>
            <span><span className="block font-medium">{label}</span><span className="block text-sm text-st-muted">{text}</span></span></Link></li>))}
      </ul>
      {contact.whatsappUrl && <a href={contact.whatsappUrl} target="_blank" rel="noopener noreferrer" className="ui-link mt-3 inline-flex min-h-10 items-center gap-2 text-sm"><WhatsAppIcon className="h-4 w-4" />Falar no WhatsApp</a>}
    </section>
  </div>);
}
